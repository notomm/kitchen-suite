// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Colander - the page: wiring of the two workspaces (Main, Customize Theme), the panels, menus, the build drop target,
// the Pre-run Debug Options, the run status, the quit confirmation and the last-run recovery.
// The runner, fuzzer, recorder and VM detector live outside the page (desktop app, app/core/*); this file only shows them.
import { $, $$, esc, NATIVE, SET, loadSettings, setSetting, browserSettings, toast, ask, choose, menuAt, menu, closeMenus, openDocs, wireTips,
  wireContextMenus, onContext, isDialogOpen, download, fmtBytes, fmtTime } from './ui.js';
import { ic } from './icons.js';
import { initTheme, renderTheme, importThemeFile, applyTheme, THEME, applySuiteChoice } from './theme.js';
import { registerPanel, initPanels, renderDocks, refreshPanel, togglePanel, showPanel, resetLayout, isShown, panelIds, panelTitle } from './panels.js';
import { DEFAULTS, PRESETS, PRESET_INFO, normalize, fromPreset, same, seedValue, randomSeed, splitArgs, parseEnv, problems, durationText, KEYSETS, clone, CHECK_ORDER, CHECK_INFO, checkPlan, checkOptions, checkTime } from './options.js';
import { startTour, maybeTour } from './tour.js';
import * as K from '/kitchen-ui/kitchen-ui.js';   // the suite's shared interface kit (packages/suite-core/ui)

// errors in this window, for bug reports (the last 20)
const ERRLOG = [];
const logErr = (t) => { ERRLOG.push(new Date().toTimeString().slice(0, 8) + ' ' + String(t).slice(0, 400)); if (ERRLOG.length > 20) ERRLOG.shift(); };
window.addEventListener('error', (e) => { if (e.message) logErr(e.message + ' @ ' + String(e.filename || '').split('/').pop() + ':' + e.lineno); });
window.addEventListener('unhandledrejection', (e) => { const r = e.reason; logErr('promise: ' + (r?.stack ? r.stack.split('\n').slice(0, 3).join(' | ') : r?.message || r)); });
{ const ce = console.error.bind(console); console.error = (...a) => { try { logErr(a.map(x => x?.stack ? x.stack.split('\n').slice(0, 3).join(' | ') : typeof x === 'object' ? JSON.stringify(x)?.slice(0, 200) : String(x)).join(' ')); } catch { } ce(...a); }; }
const VERSION = '1.0.0-beta.12';
const S = {
  info: { host: guessHost(), hostName: '', documents: '' },
  build: null,            // the inspected build (desktop app: app/core/target.js) or null
  opts: normalize(DEFAULTS),
  preset: 'Standard',
  resume: null,           // { elapsed } when continuing the last run
  lastRun: null,          // the recovery record (ColanderData\lastrun.json)
  run: { active: false, startedAt: 0, seed: '', state: 'idle' },
  logs: [], events: [], report: null,
  ws: 'main',
};
window.COLANDER = S;     // handy in the developer tools (F12); the actions are added at the end of this file
function guessHost() { const p = navigator.userAgentData?.platform || navigator.platform || ''; return /win/i.test(p) ? 'windows' : /mac/i.test(p) ? 'macos' : 'linux'; }
const PLATFORM = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };
const VM_WARNING = 'Running a cross-platform build via VM/compatibility layer. Best results and accurate crash/performance data happen natively (e.g., .exe on Windows, .dmg on macOS, native binary on Linux).';

// ================================================================ undo / redo (about 80 steps of the run setup)
const UNDO = [], REDO = [];
let lastCheckpoint = 0;
const snap = () => JSON.stringify({ opts: S.opts, preset: S.preset, build: S.build, resume: S.resume });
function checkpoint(force = false) {
  const now = performance.now(); if (!force && now - lastCheckpoint < 700) return;   // one step per burst of slider moves
  lastCheckpoint = now; UNDO.push(snap()); if (UNDO.length > 80) UNDO.shift(); REDO.length = 0;
}
function restore(s) { const o = JSON.parse(s); S.opts = normalize(o.opts); S.preset = o.preset; S.build = o.build; S.resume = o.resume; persist(); renderAll(); }
function undo() { if (!UNDO.length) return toast('Nothing to undo'); REDO.push(snap()); restore(UNDO.pop()); }
function redo() { if (!REDO.length) return toast('Nothing to redo'); UNDO.push(snap()); restore(REDO.pop()); }

// the setup is always kept (no project files): options, preset and build path survive a restart
let persistT = null;
function persist() {
  clearTimeout(persistT);
  persistT = setTimeout(() => { setSetting('opts', S.opts); setSetting('preset', S.preset); setSetting('build', S.build?.ok ? S.build.path : undefined); }, 250);
}
function setOpts(mutator, { rerender = true, force = false } = {}) {
  checkpoint(force); S.blocked = null; const o = clone(S.opts); mutator(o); S.opts = normalize(o); persist();
  if (rerender) renderAll(); else { refreshPanel('run'); updateTop(); presetMark(); }
}

// ================================================================ log + events
function log(text, src = 'col') {
  const t = new Date(), line = { t: t.toTimeString().slice(0, 8), src, text: String(text) };
  S.logs.push(line); if (S.logs.length > 20000) S.logs.splice(0, 5000);
  const c = $('#consoleOut');
  if (SET.previewTextOnly && $('#pvLog')) fillPreviewLog();
  if (c && passes(line)) { const stick = c.scrollTop + c.clientHeight >= c.scrollHeight - 8; c.insertAdjacentHTML('beforeend', lineHtml(line)); if (stick) c.scrollTop = c.scrollHeight; }
}
let consoleFilter = 'all';
const passes = (l) => consoleFilter === 'all' || (consoleFilter === 'game' ? l.src === 'out' || l.src === 'err' : l.src === 'col' || l.src === 'warn');
const lineHtml = (l) => `<div class="l s-${l.src}"><span class="t">${l.t}</span>${l.src === 'col' || l.src === 'warn' ? '[colander] ' : ''}${esc(l.text)}</div>`;
const logText = () => S.logs.map(l => `${l.t} ${l.src === 'err' ? '[stderr] ' : l.src === 'out' ? '[stdout] ' : '[colander] '}${l.text}`).join('\n');

// ================================================================ the build
async function chooseBuild() {
  if (!NATIVE) return toast('Drop the build on the window (the browser preview cannot open files by path)', 'warn');
  // one filter with everything Colander takes (games and Godot / Unreal project files), so nobody has to switch filters
  const filters = S.info.host === 'windows' ? [{ name: 'Games and projects', ext: ['exe', 'bat', 'cmd', 'godot', 'uproject'] }, { name: 'All files', ext: ['*'] }]
    : S.info.host === 'macos' ? [{ name: 'Apps, programs and projects', ext: ['app', 'dmg', 'godot', 'uproject', '*'] }] : [{ name: 'All files', ext: ['*'] }];
  const p = await NATIVE.dialog({ title: 'Choose your game (.exe / .app / program), or project.godot / .uproject', filters, defaultPath: S.build?.path });
  if (p) loadBuild(p);
}
async function loadBuild(p, { quiet = false, undoable = true } = {}) {
  if (S.run.active) { toast('A run is going: stop it before changing the build', 'warn'); return false; }
  let r = NATIVE ? await NATIVE.inspect(p) : null;
  if (r && r.folder && r.candidates) {
    if (r.candidates.length === 1) r = r.candidates[0];
    else {
      const pick = await pickCandidate(p, r.candidates); if (!pick) return false; r = pick;
    }
  }
  if (!r || !r.ok) { if (!quiet) { toast(r?.why || 'That build could not be read', 'warn'); log(r?.why || 'That build could not be read', 'warn'); } return false; }
  if (undoable) checkpoint(true);
  S.build = r; S.resume = null; S.blocked = null;
  addRecent(r);
  if (r.engine) log(`Made with ${{ unity: 'Unity', godot: 'Godot', unreal: 'Unreal Engine' }[r.engine]}.`);
  log(`Build loaded: ${r.name} (${r.kindLabel}, ${r.platformName}${r.arch && r.arch !== 'unknown' && r.arch !== 'any' ? ', ' + r.arch : ''}, ${fmtBytes(r.size)})`);
  if (!r.native) { log(`This build is for ${r.platformName}; this computer runs ${r.hostName}. ${VM_WARNING}`, 'warn'); if (!quiet) toast(VM_WARNING, 'warn'); }
  for (const n of r.notes || []) log(n);
  persist(); renderAll();
  if (r.project) {
    const fav = (SET.engines || {})[r.project], gone = fav && S.engines?.[r.project]?.favouriteOk === false;
    if (!quiet && (!SET.projects || !fav || gone)) projectSetup(r); else if (fav) checkEngineVersion(r);
  }
  return true;
}
// ---- engines: scanned once at startup (and from Preferences); the favourite's version against the project's
async function scanEngines(fresh = false) {
  if (!NATIVE?.scanEngines) return;
  S.engines = await NATIVE.scanEngines(fresh);
  for (const k of ['godot', 'unreal']) { const e = S.engines[k]; if (e.favourite && !e.favouriteOk) log(`Your ${ENG[k]} editor is no longer at ${e.favourite}: Colander will ask you to pick another when you drop a ${ENG[k]} project.`, 'warn'); }
  if (S.build?.project) checkEngineVersion(S.build);
}
const engineKey = (b) => ((SET.engines || {})[b.project] || '') + '|' + (b.projectInfo?.version || '');
async function checkEngineVersion(b = S.build) {
  if (!b?.project || !NATIVE?.engineVersion) return;
  const fav = (SET.engines || {})[b.project]; if (!fav) return;
  const r = await NATIVE.engineVersion(b.project, fav, b.projectInfo?.version || '');
  (S.engineVer = S.engineVer || {})[engineKey(b)] = r; S.engineVer[fav] = r;
  if (r.compare.level === 'block' || r.compare.level === 'warn') log(r.compare.text, 'warn');
  renderAll();
}
const vcmp = (a, b) => { const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number); for (let i = 0; i < 2; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
// ---- Godot / Unreal projects: one friendly dialog that finds the editor and explains the two ways to test
const ENG = { godot: 'Godot', unreal: 'Unreal Engine' };
async function projectSetup(b = S.build) {
  if (!b?.project || !NATIVE) return;
  const kind = b.project, name = ENG[kind], info = b.projectInfo || {};
  const list = await NATIVE.findEngines(kind, info.version), cur = (SET.engines || {})[kind];
  const curGone = cur && S.engines?.[kind]?.favouriteOk === false && !list.some(c => c.path === cur);
  if (cur && !curGone && !list.some(c => c.path === cur)) list.unshift({ path: cur, label: `${name} (your favourite)`, version: '' });
  // a candidate older than the project can't open it: marked, and never picked first
  for (const c of list) c.tooOld = !!(c.version && info.version && vcmp(info.version, c.version) > 0) || !!(c.version && info.version && String(c.version).split('.')[0] !== String(info.version).split('.')[0]);
  list.sort((a, b) => (a.tooOld ? 1 : 0) - (b.tooOld ? 1 : 0));
  const m = $('#askModal'); m.classList.add('open');
  const steps = kind === 'godot'
    ? ['In Godot: <b>Project › Export…</b>', '<b>Add… › Windows Desktop</b> (or your system), and tick <b>Export Console Wrapper</b> so Colander sees the game’s messages', '<b>Export Project…</b>, pick a folder, save', 'Drop the exported <b>.exe</b> (or that folder) on Colander']
    : ['In Unreal: <b>Platforms › Windows › Package Project</b>', 'Pick a folder and wait for the packaging to finish', 'Drop that folder on Colander: it finds the game inside'];
  const warn = kind === 'godot' && !info.mainScene ? `<div class="callout err">${ic('circle-x', 15)}<div>This project has no main scene yet, so it can’t run. In Godot: <b>Project › Project Settings › Application › Run › Main Scene</b>, pick a scene, save.</div></div>`
    : kind === 'unreal' && info.cxx && !info.built ? `<div class="callout">${ic('triangle-alert', 15)}<div>This project has C++ code that hasn’t been built. Open it once in Unreal Editor (it offers to build it), then come back.</div></div>` : '';
  m.innerHTML = `<div class="mini wide" data-doc="engine-howto"><b>This is ${kind === 'unreal' ? 'an' : 'a'} ${name} project, not an exported game</b>
    <div class="muted">You dropped the project “${esc(b.name)}”${info.version ? ` (made with ${name} ${esc(info.version)})` : ''}. Colander can test it in two ways:</div>${warn}
    ${curGone ? `<div class="callout">${ic('triangle-alert', 15)}<div>Your favourite ${name} (${esc(cur)}) is no longer there: it was moved or deleted. ${list.length ? 'Pick another one below.' : 'Choose where it is now.'}</div></div>` : ''}
    <div class="box"><b>${ic('zap', 15)} Quick: run the project with your ${name} editor</b><div class="hint" style="margin:2px 0 8px">Nothing to export. Good for everyday testing; the first start can be slow.</div>
      <div id="psList"></div>
      <div class="row wrap" style="margin-top:6px"><button id="psSearch" title="Look through every drive for ${name} (up to a minute)">${ic('search', 14)} Search my drives</button>${kind === 'unreal' ? `<button id="psFolder" title="The engine’s folder, for example C:\\Program Files\\Epic Games\\UE_5.4">${ic('folder', 14)} Choose its folder…</button>` : ''}<button id="psPick">${ic('folder-open', 14)} Choose the program…</button></div>
      ${kind === 'unreal' ? `<div class="hint">${ic('info', 12)} <b>Use the Epic Games Launcher?</b> You don’t need to know where Unreal is: Colander reads the launcher’s list of installed engines. If it’s not listed, press <b>Search my drives</b>, or choose the engine folder (the launcher puts it in <i>Epic Games\\UE_5.x</i>, usually under C:\\Program Files), or drop an Unreal Engine shortcut on this window.</div>` : `<div class="hint">${ic('info', 12)} You can also drop the Godot program or a shortcut to it on this window.</div>`}
      <div class="hint" id="psPath"></div></div>
    <div class="box"><b>${ic('package', 15)} Exact: test the exported game</b><div class="hint" style="margin:2px 0 6px">What your players get. Do this before a release.</div>
      <ol style="margin:0;padding-left:20px">${steps.map(x => `<li>${x}</li>`).join('')}</ol></div>
    <div class="row end"><button data-x>Cancel</button><button data-docs>${ic('circle-help', 14)} Manual</button><button class="primary" id="psUse" ${list.length ? '' : 'disabled'}>Use as my ${name}</button></div>
    <div class="hint" style="text-align:right">Saved as your favourite ${name}: Colander uses it automatically next time.</div></div>`;
  let chosen = list[0]?.path || '';
  const close = () => { m.classList.remove('open'); m.innerHTML = ''; S.onEditorDrop = S.onEngineFound = null; };
  const label = (c) => `${esc(c.label || `${name} ${c.version || ''}`)}${c.matches ? ' ✓ same version as the project' : c.tooOld ? ' ✗ older than the project: can’t open it' : ''} — ${esc(c.path)}`;
  const drawList = () => {
    $('#psList', m).innerHTML = list.length ? `<select id="psEng" style="width:100%">${list.map((c, i) => `<option value="${i}" ${c.path === chosen ? 'selected' : ''}>${label(c)}</option>`).join('')}</select>`
      : `<div class="muted">${name} wasn’t found in the usual places${kind === 'unreal' ? ' or in the Epic Games Launcher’s list' : ''}. Use one of the buttons below.</div>`;
    const sel = $('#psEng', m); if (sel) sel.onchange = () => { chosen = list[+sel.value].path; $('#psPath', m).textContent = ''; };
    $('#psUse', m).disabled = !chosen;
  };
  // anything picked, dropped or found is turned into the editor program (shortcut, launcher shortcut, engine folder…)
  const take = async (p, how) => {
    const exe = await NATIVE.resolveEditor(kind, p);
    if (!exe) return toast(kind === 'unreal' ? `No Unreal Editor in “${p.split(/[\\/]/).pop()}”: choose the UE_5.x folder or UnrealEditor.exe` : 'That is not a program', 'warn');
    if (!list.some(c => c.path === exe)) { const v = await NATIVE.engineVersion(kind, exe, info.version || ''); list.unshift({ path: exe, version: v.version, label: `${name} ${v.version || ''} (${how})`, matches: !!(v.version && info.version && v.version.startsWith(info.version)), tooOld: v.compare.level === 'block' }); }
    chosen = exe; drawList(); $('#psPath', m).textContent = 'Chosen: ' + exe;
  };
  drawList();
  $('#psPick', m).onclick = async () => {
    const p = await NATIVE.dialog({ title: kind === 'unreal' ? 'Choose UnrealEditor.exe (Epic Games › UE_5.x › Engine › Binaries › Win64)' : 'Choose the Godot program', filters: S.info.host === 'windows' ? [{ name: 'Programs and shortcuts', ext: ['exe', 'lnk', 'url'] }] : [] });
    if (p) take(p, 'chosen by you');
  };
  $('#psFolder', m) && ($('#psFolder', m).onclick = async () => { const p = await NATIVE.dialog({ mode: 'folder', title: 'Choose the Unreal Engine folder (for example Epic Games › UE_5.4)' }); if (p) take(p, 'chosen by you'); });
  $('#psSearch', m).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = `${ic('loader', 14)} Searching every drive…`; let n = 0;
    S.onEngineFound = async (c) => { if (c.kind !== kind) return; n++; await take(c.path, 'found on disk'); b.innerHTML = `${ic('loader', 14)} Searching… ${n} found`; };
    await NATIVE.searchEngines(kind);
    S.onEngineFound = null; b.disabled = false; b.innerHTML = `${ic('search', 14)} Search my drives`;
    toast(n ? `Found ${n} ${name} editor${n === 1 ? '' : 's'}: pick one and press Use` : `${name} wasn’t found on any drive. Is it installed? In the Epic Games Launcher: Unreal Engine › Library › Engine Versions`, n ? '' : 'warn');
  };
  S.onEditorDrop = (p) => take(p, 'dropped');
  // nothing found: Godot users downloaded the program themselves, so the file picker opens; for Unreal (installed by the Epic
  // launcher, nobody knows where) the dialog's own buttons are the way: search the drives, the engine folder, or a shortcut
  if (!list.length && kind === 'godot') setTimeout(() => $('#psPick', m)?.click(), 400);
  $('[data-x]', m).onclick = close; $('[data-docs]', m).onclick = () => { close(); openDocs('engine-howto'); };
  m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $('#psUse', m).onclick = () => {
    if (!chosen) return;
    setSetting('projects', true); setSetting('engines', { ...(SET.engines || {}), [kind]: chosen }); close();
    if (NATIVE.scanEngines) NATIVE.scanEngines(true).then(e => { S.engines = e; });
    if (S.engines?.[kind]) { S.engines[kind].favourite = chosen; S.engines[kind].favouriteOk = true; }
    checkEngineVersion(b); renderAll();
    log(`${b.name} will run with ${chosen}`); toast(kind === 'godot' && !info.mainScene ? 'Set a main scene in Godot first, then press Start Run' : 'Ready: press Start Run');
  };
}
function pickCandidate(folder, list) {
  return new Promise((res) => {
    const m = $('#askModal'); m.classList.add('open');
    m.innerHTML = `<div class="mini"><b>Which program in “${esc(folder.split(/[\\/]/).pop())}” should Colander test?</b><div class="muted">The folder has several programs. The one for this computer is listed first.</div>
      <div class="cands">${list.map((c, i) => `<button data-i="${i}" title="${esc(c.path)}">${ic(platIcon(c.platform), 16)}<b>${esc(c.name)}</b><span class="muted">${esc(c.kindLabel)} · ${fmtBytes(c.size)}</span></button>`).join('')}</div>
      <div class="row end"><button data-x>Cancel</button></div></div>`;
    const done = (v) => { m.classList.remove('open'); m.innerHTML = ''; res(v); };
    $$('[data-i]', m).forEach(b => b.onclick = () => done(list[+b.dataset.i])); $('[data-x]', m).onclick = () => done(null);
    m.onkeydown = (e) => { if (e.key === 'Escape') done(null); };
  });
}
// in a plain browser there are no paths: describe the dropped file from its name only (manual screenshots, quick tries)
function browserBuild(file) {
  const n = file.name, ext = (n.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  const map = { '.exe': ['exe', 'Windows program', 'windows'], '.app': ['app', 'macOS app bundle', 'macos'], '.dmg': ['dmg', 'macOS disk image', 'macos'], '.appimage': ['appimage', 'Linux AppImage', 'linux'], '.x86_64': ['elf', 'Linux program', 'linux'] };
  const k = map[ext]; if (!k) return { ok: false, why: `“${n}” is not a program Colander can run.` };
  return { ok: true, path: n, name: n, kind: k[0], kindLabel: k[1], platform: k[2], platformName: PLATFORM[k[2]], arch: 'x64', size: file.size, host: S.info.host, hostName: PLATFORM[S.info.host], native: k[2] === S.info.host, notes: [] };
}
function clearBuild() { if (!S.build || S.run.active) return; checkpoint(true); S.build = null; S.resume = null; persist(); renderAll(); log('Build removed'); }
function addRecent(r) {
  const list = (SET.recent || []).filter(x => x.path !== r.path);
  list.unshift({ path: r.path, name: r.name, platform: r.platform, time: Date.now() });
  setSetting('recent', list.slice(0, 12));
}
const platIcon = (p) => ({ windows: 'app-window', macos: 'monitor', linux: 'terminal' }[p] || 'box');

// ================================================================ panels
registerPanel({ id: 'build', title: 'Build', icon: 'package', doc: 'build', tip: 'The build to test: drop it here or choose it (Ctrl+O)', render: renderBuild });
registerPanel({ id: 'options', title: 'Debug Options', icon: 'sliders-horizontal', doc: 'options', tip: 'How the run behaves: duration, input fuzzing, capture, launch flags and seed', render: renderOptions });
registerPanel({ id: 'run', title: 'Run', icon: 'circle-play', doc: 'run', tip: 'Start and stop the run, timer and quick buttons', render: renderRun });
registerPanel({ id: 'preview', title: 'Preview', icon: 'monitor', doc: 'preview', tip: 'A live picture of the game during a run (2 per second), with its status; or text and logs only', render: renderPreview });
registerPanel({ id: 'console', title: 'Console', icon: 'terminal', doc: 'console', tip: 'Everything the game prints (stdout and stderr) and what Colander does', render: renderConsole });
registerPanel({ id: 'events', title: 'Events', icon: 'bug', doc: 'events', tip: 'Crashes, freezes and other events of the run, with their time', render: renderEvents });
registerPanel({ id: 'report', title: 'Report', icon: 'file-text', doc: 'report', tip: 'The summary of the last run and its Run Bundle folder', render: renderReport });
registerPanel({ id: 'bundles', title: 'Run Bundles', icon: 'archive', doc: 'bundles', tip: 'Every saved run: open its report, folder or video, or delete its files', render: renderBundles });

function renderBuild(el) {
  const b = S.build;
  if (!b) {
    el.innerHTML = `<div class="drop" id="dropZone" title="Click to choose a build, or drop it anywhere on the window (Ctrl+O)">${ic('upload', 34, 'class="ic big-ic"')}
      <div><b>Drop your game here</b><span>an exported game (.exe, .app, .dmg, Linux program) or its folder · or a Godot / Unreal project folder</span><a data-howto>How do I test my Godot or Unreal game?</a></div>
      <button class="primary" id="chooseBuild">${ic('folder-open', 15)} Choose build…</button></div>`;
    $('#dropZone', el).onclick = (e) => { if (e.target.closest('[data-howto]')) return openDocs('engine-howto'); if (!e.target.closest('button') || e.target.closest('#chooseBuild')) chooseBuild(); };
    return;
  }
  const mode = !b.native ? 'VM / compatibility layer' : 'Native';
  el.innerHTML = `<div class="build"><div class="plat" title="${esc(b.platformName)} build">${ic(platIcon(b.platform), 30)}</div>
    <div class="meta"><b title="${esc(b.name)}">${esc(b.name)}</b><div class="path" title="${esc(b.path)}">\u200e${esc(b.path)}</div>
      <div class="chips"><span class="chip">${esc(b.kindLabel)}</span><span class="chip">${esc(b.platformName)}${b.arch && !['unknown', 'any'].includes(b.arch) ? ' · ' + esc(b.arch) : ''}</span>${b.project ? '' : `<span class="chip">${fmtBytes(b.size)}</span>`}
      ${b.project ? `<select data-k="launch.projectMode" class="chipsel" title="How the editor runs the project. Low GPU: simpler rendering for weak or virtual graphics cards. Headless: no window and no rendering (only crashes and logs are tested: no input, no video).">${[['window', 'Window'], ['lowgpu', 'Low GPU'], ['headless', 'Headless (no window)']].map(([v, l]) => `<option value="${v}" ${S.opts.launch.projectMode === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`
        : `<span class="chip ${b.native ? 'acc' : 'warn'}" title="${b.native ? 'This build runs directly on this computer' : 'This build is for another platform: it needs a virtual machine or a compatibility layer'}">${mode}</span>`}${S.resume ? `<span class="chip acc" title="The next run continues the last one">continues from ${fmtTime(S.resume.elapsed)}</span>` : ''}</div></div>
    <div class="row"><button id="chooseBuild" title="Choose another build (Ctrl+O)">${ic('folder-open', 14)} Change…</button>${NATIVE ? `<button id="showBuild" title="Show the build in its folder">${ic('folder', 14)} Show</button>` : ''}<button id="clearBuild" class="ghost" title="Remove this build from Colander (the file is not touched)">${ic('x', 14)} Remove</button></div></div>`;
  $('#chooseBuild', el).onclick = chooseBuild; $('#clearBuild', el).onclick = clearBuild;
  const pm = $('[data-k="launch.projectMode"]', el); if (pm) pm.onchange = () => setOpts(o => { o.launch.projectMode = pm.value; }, { force: true });
  $('#showBuild', el) && ($('#showBuild', el).onclick = () => NATIVE.showItem(b.path));
}

// ---- Debug Options
const MIN_STEPS = [1, 5, 15];
const word = (r) => r <= 3 ? 'gentle' : r <= 12 ? 'normal' : r <= 30 ? 'fast' : 'frantic';
function presetNames() { return [...Object.keys(PRESETS), ...Object.keys(SET.presets || {})]; }
const presetOpts = (n) => fromPreset(n, SET.presets || {});
const modified = () => !presetNames().includes(S.preset) || !same({ ...presetOpts(S.preset), seed: '' }, { ...S.opts, seed: '' });
function presetMark() { const s = $('#presetSel'); if (!s) return; const o = s.querySelector(`option[value="${CSS.escape(S.preset)}"]`); if (o) o.textContent = S.preset + (modified() ? '  (modified)' : ''); }
function renderOptions(el) {
  const o = S.opts, custom = o.duration.mode === 'fixed' && !MIN_STEPS.includes(o.duration.minutes), mine = SET.presets || {};
  const ck = (k, label, tip, v) => `<label class="ck" title="${esc(tip)}"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}>${label}</label>`;
  el.innerHTML = `<div class="optbar" data-doc="presets"><span class="muted">Preset</span>
    <select id="presetSel" title="Ready-made setups, like the presets of Adobe Media Encoder. Change anything after picking one.">
      <optgroup label="Built in">${Object.keys(PRESETS).map(n => `<option value="${esc(n)}" ${n === S.preset ? 'selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>
      ${Object.keys(mine).length ? `<optgroup label="My presets">${Object.keys(mine).map(n => `<option value="${esc(n)}" ${n === S.preset ? 'selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>` : ''}
      ${!presetNames().includes(S.preset) ? `<option value="${esc(S.preset)}" selected>${esc(S.preset)}</option>` : ''}</select>
    <span class="muted tiny" id="presetInfo">${esc(PRESET_INFO[S.preset] || (mine[S.preset] ? 'Your preset' : ''))}</span><span class="grow"></span>
    <button id="presetReset" title="Put every option back to the selected preset">${ic('rotate-ccw', 14)} Reset</button>
    <button id="presetSave" title="Keep the current options as a preset of your own (Ctrl+S)">${ic('save', 14)} Save preset…</button></div>
  <div class="optgrid">
    <div class="card wide" data-doc="checks"><h4>${ic('list-checks', 16)} Checks <span class="muted tiny" style="font-weight:400">zero AI · each ticked check is its own run and Run Bundle, one after another</span><span class="grow"></span><button id="runAll" title="Tick every check (they still run one after another)">${ic('check', 13)} Run All</button></h4>
      <div class="checkgrid">${CHECK_ORDER.map(k => `<label class="ck chk ${o.checks[k] ? 'on' : ''}" title="${esc(CHECK_INFO[k].tip)}"><input type="checkbox" data-k="checks.${k}" ${o.checks[k] ? 'checked' : ''}>${ic(CHECK_INFO[k].icon, 14)} <span>${CHECK_INFO[k].label}</span><em>${esc(checkTime(o, k))}</em></label>`).join('')}</div>
      <div class="row wrap adv" style="gap:10px;margin-top:6px">
        <label class="mini-f" title="How long the Smoke / Launch check waits">Smoke <input type="number" min="5" max="600" data-k="checkCfg.smokeSec" data-t="num" value="${o.checkCfg.smokeSec}"> s</label>
        <label class="mini-f" title="How long the Asset / Log Audit runs">Audit <input type="number" min="10" max="1800" data-k="checkCfg.auditSec" data-t="num" value="${o.checkCfg.auditSec}"> s</label>
        <label class="mini-f" title="How long the Resource / Leak Watch runs">Leak watch <input type="number" min="1" max="240" data-k="checkCfg.leakMin" data-t="num" value="${o.checkCfg.leakMin}"> min</label>
        <label class="mini-f" title="Memory growing faster than this (steadily, and by 50 MB or more) is reported as a possible leak">Leak above <input type="number" min="1" max="1000" data-k="checkCfg.leakMbPerMin" data-t="num" value="${o.checkCfg.leakMbPerMin}"> MB/min</label>
        <label class="mini-f" title="How long the Soak / Stability check runs">Soak <input type="number" min="1" max="1440" data-k="checkCfg.soakMin" data-t="num" value="${o.checkCfg.soakMin}"> min</label></div>
      <div class="ai-row ${S.ai?.ready ? '' : 'locked'}" data-doc="ai-testing">${ck('ai.critique', `${ic('sparkles', 14)} AI playtest critique after the checks (optional)`, S.ai?.ready ? 'A language model looks at frames and logs of the run and gives opinions on onboarding, fun, UI, difficulty, bugs, accessibility, juice and softlocks. It is an opinion, not a measurement.' : 'Needs an OpenRouter API key or a Claude (MCP) connection: Preferences › AI testing', o.ai.critique && !!S.ai?.ready)}
        <span class="muted tiny">${S.ai?.ready ? `with ${S.ai.provider === 'openrouter' ? 'OpenRouter · ' + esc(S.ai.model) : 'Claude (MCP)'} · AI opinion, check it with people` : 'off: add an OpenRouter key or connect Claude'}</span><button id="aiSetup" class="ghost">${ic('settings', 13)} ${S.ai?.ready ? 'Change' : 'Set up'}…</button></div></div>
    <div class="card" data-doc="duration"><h4>${ic('timer', 16)} Run duration</h4>
      <div class="seg" title="How long Colander keeps the game running and sending input">${MIN_STEPS.map(m => `<button data-dur="${m}" class="${o.duration.mode === 'fixed' && o.duration.minutes === m ? 'on' : ''}">${m} min</button>`).join('')}<button data-dur="custom" class="${custom ? 'on' : ''}">Custom</button><button data-dur="crash" class="${o.duration.mode === 'untilCrash' ? 'on' : ''}" title="Run until the game crashes or freezes, or until you press Stop">Until crash</button></div>
      ${custom ? `<div class="f"><span>Minutes</span><div class="row"><input type="number" min="0.25" max="1440" step="0.25" data-k="duration.minutes" data-t="num" value="${o.duration.minutes}" title="Any length from 15 seconds (0.25) to 24 hours (1440)" style="width:90px"><span class="muted">${esc(durationText(o))}</span></div></div>` : ''}
      <div class="f adv"><span>Freeze after</span><div class="row"><input type="range" min="3" max="120" step="1" data-k="hang.timeout" data-t="num" value="${o.hang.timeout}" title="When the game window stops responding for this long, the run ends as a freeze"><em>${o.hang.timeout} s</em></div></div>
      <div class="hint">${o.duration.mode === 'untilCrash' ? 'Runs until a crash or a freeze, or until you press Stop.' : `Stops by itself after ${esc(durationText(o))}. A crash or freeze ends it earlier.`}</div></div>

    <div class="card ${o.fuzz.on ? '' : 'off'}" data-doc="fuzzing"><h4>${ic('keyboard', 16)} Input fuzzing (monkey testing)<label class="ck sw" title="Send random, seeded input to the game. Off: Colander only launches and watches it."><input type="checkbox" data-k="fuzz.on" ${o.fuzz.on ? 'checked' : ''}>On</label></h4>
      <div class="checks">${ck('fuzz.keyboard', `${ic('keyboard', 14)} Keyboard`, 'Random key presses from the key set below', o.fuzz.keyboard)}${ck('fuzz.mouse', `${ic('mouse', 14)} Mouse`, 'Random moves, clicks, drags and wheel inside the game window', o.fuzz.mouse)}${ck('fuzz.gamepad', `${ic('gamepad-2', 14)} Gamepad`, 'Random buttons, sticks, triggers and d-pad on a virtual Xbox 360 pad (Windows: ViGEmBus driver; Linux: /dev/uinput; not possible on macOS). Without it the gamepad actions are skipped and the rest goes on', o.fuzz.gamepad)}</div>
      ${o.fuzz.gamepad ? `<div class="hint" id="padHint">${padStatus ? `${ic(padStatus.ok ? 'circle-check' : 'circle-alert', 13)} ${esc(padStatus.text)}` : 'Checking the virtual gamepad…'}</div>` : ''}
      <div class="f"><span>Intensity</span><div class="row"><input type="range" min="1" max="60" step="1" data-k="fuzz.rate" data-t="num" value="${o.fuzz.rate}" title="Input actions per second. Gentle (1–3) for menus, frantic (30+) to stress the game"><em>${o.fuzz.rate}/s · ${word(o.fuzz.rate)}</em></div></div>
      <div class="f"><span>Keys</span><select data-k="fuzz.keys" title="Which keys may be pressed">${[['game', 'Game keys'], ['all', 'All keys'], ['custom', 'Custom list']].map(([v, l]) => `<option value="${v}" ${o.fuzz.keys === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      ${o.fuzz.keys === 'custom' ? `<div class="f"><span>Key list</span><input data-k="fuzz.customKeys" value="${esc(o.fuzz.customKeys)}" title="Key names separated by spaces, e.g. W A S D Space Enter Up Down F5"></div>` : `<div class="hint">${esc(KEYSETS[o.fuzz.keys])}</div>`}
      <div class="f"><span>Safe zone</span>${ck('fuzz.safeZone', 'Keep inputs inside the game window', 'The pointer never leaves the game window and keys go only to it. Switch off only in a VM you can throw away.', o.fuzz.safeZone)}</div>
      <div class="f adv"><span>Edge margin</span><div class="row"><input type="range" min="0" max="100" step="1" data-k="fuzz.margin" data-t="num" value="${o.fuzz.margin}" title="Keep the pointer this many pixels away from the window edges (title bar, resize borders)"><em>${o.fuzz.margin} px</em></div></div>
      <div class="f"><span>Protection</span>${ck('fuzz.blockSystemKeys', 'Never press system or file shortcuts', 'Never Alt+F4, Alt+Tab, the Windows key, Alt+Shift / Ctrl+Shift (they switch the keyboard layout), Ctrl+S / O / N / P (save, open, new, print); only one of Shift, Ctrl, Alt is held at a time', o.fuzz.blockSystemKeys)}</div>
      <div class="f" data-doc="stopping"><span>When I use the PC</span><select data-k="fuzz.onUser" title="${S.info.host === 'windows' ? 'What happens when you move the mouse, click or press a key during a run' : 'Only Windows can tell your input from Colander’s: on this system stop with Ctrl+Alt+S'}" ${S.info.host === 'windows' ? '' : 'disabled'}>${[['stop', 'Stop the run'], ['pause', 'Pause until I’m away 10 s'], ['ignore', 'Keep going']].map(([v, l]) => `<option value="${v}" ${o.fuzz.onUser === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="f adv"><span>Esc key</span>${ck('fuzz.allowEsc', 'Allow Esc', 'Many games open a quit menu with Esc; allow it to test pause and quit menus', o.fuzz.allowEsc)}</div></div>

    <div class="card" data-doc="capture"><h4>${ic('video', 16)} Capture</h4>
      <div class="col">${ck('capture.video', `${ic('video', 14)} Record the game window (.mp4)`, 'A video of the whole run, saved in the Run Bundle', o.capture.video)}
      ${ck('capture.logs', `${ic('file-text', 14)} Capture stdout / stderr and crash logs`, 'Everything the game prints, plus the crash report the system writes', o.capture.logs)}
      ${ck('capture.screenshot', `${ic('camera', 14)} Screenshot on crash or exit`, 'The last picture of the game window', o.capture.screenshot)}
      ${ck('capture.telemetry', `${ic('gauge', 14)} CPU / RAM telemetry`, 'Processor and memory use of the game, saved as telemetry.csv in the Run Bundle (the frame rate can’t be measured from outside the game)', o.capture.telemetry)}</div>
      <div class="f adv"><span>Still picture</span>${ck('capture.stillEnds', 'End the run when the picture stays still', 'When the recorded picture doesn’t change for the freeze timeout, end the run as a freeze. Off: it is only noted in Events (menus and pause screens can be still on purpose).', o.capture.stillEnds)}</div>
      <div class="f adv"><span>Video FPS</span><select data-k="capture.fps" data-t="num" title="Frames per second of the recording">${[15, 24, 30, 60].map(v => `<option ${o.capture.fps === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="f adv"><span>Telemetry every</span><div class="row"><input type="range" min="1" max="60" step="1" data-k="capture.telemetryEvery" data-t="num" value="${o.capture.telemetryEvery}" title="Seconds between two telemetry snapshots"><em>${o.capture.telemetryEvery} s</em></div></div>
      <div class="f"><span>Run bundles</span><div class="row"><input id="outDir" readonly value="${esc(o.capture.outDir || defaultOut())}" title="Every run gets its own folder here: video, log, screenshot and summary"><button id="outDirBtn" title="Choose the folder for Run Bundles">${ic('folder-open', 14)}</button></div></div></div>

    <div class="card" data-doc="launch"><h4>${ic('terminal', 16)} Launch flags</h4>
      ${(S.info.screens || []).length > 1 ? `<div class="f" data-doc="screens"><span>Run on screen</span><select data-k="launch.screen" data-t="num" title="Move the game’s window to this screen when it opens, so you can watch it there (Windows and Linux)"><option value="-1" ${o.launch.screen < 0 ? 'selected' : ''}>Wherever it opens</option>${S.info.screens.map(d => `<option value="${d.i}" ${o.launch.screen === d.i ? 'selected' : ''}>Screen ${d.i + 1}${d.primary ? ' (main)' : ''} · ${d.w}×${d.h}</option>`).join('')}</select></div>` : ''}
      <div class="f"><span>Arguments</span><input data-k="launch.args" value="${esc(o.launch.args)}" placeholder="e.g. --windowed --skip-intro" title="Passed to the game on its command line. Use quotes for values with spaces."></div>
      <div class="f"><span>Environment</span><textarea data-k="launch.env" rows="2" placeholder="NAME=value, one per line" title="Environment variables for the game, one NAME=value per line. Lines starting with # are ignored.">${esc(o.launch.env)}</textarea></div>
      <div class="f adv"><span>Working folder</span><div class="row"><input id="cwd" readonly value="${esc(o.launch.cwd)}" placeholder="the build's own folder" title="The folder the game starts in. Empty = the folder of the build (what most games expect)."><button id="cwdBtn" title="Choose the working folder">${ic('folder-open', 14)}</button>${o.launch.cwd ? `<button id="cwdX" title="Use the build's own folder">${ic('x', 14)}</button>` : ''}</div></div>
      <div class="f adv"><span>Platform mode</span><select data-k="platformMode" title="Auto runs native builds directly and other platforms' builds in a VM or compatibility layer">${[['auto', 'Auto'], ['native', 'Native only'], ['compat', 'Always VM / compatibility layer']].map(([v, l]) => `<option value="${v}" ${o.platformMode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      ${argsPreview(o)}</div>

    <div class="card" data-doc="seed"><h4>${ic('dice-5', 16)} Seed</h4>
      <div class="f seedrow"><span>Seed</span><div class="row"><input data-k="seed" value="${esc(o.seed)}" placeholder="random each run" title="The same seed with the same build and options sends exactly the same inputs, so a crash can be reproduced. Numbers or words both work."><button id="seedDice" title="Pick a random seed and keep it">${ic('dice-5', 14)}</button>${o.seed ? `<button id="seedX" title="Back to a new random seed for every run">${ic('x', 14)}</button>` : ''}</div></div>
      <div class="hint">${o.seed ? `Every run uses seed ${esc(o.seed)}${/^\d+$/.test(o.seed) ? '' : ` (value ${seedValue(o.seed)})`}: same build + same options = same inputs.` : 'Empty: every run gets a new random seed. It is saved in the run summary, so any run can be repeated.'}</div></div>
  </div>`;
  wireOptions(el);
}
let padStatus = null;
async function checkPad() { if (!NATIVE?.padStatus) return; padStatus = await NATIVE.padStatus(); const h = $('#padHint'); if (h) h.innerHTML = `${ic(padStatus.ok ? 'circle-check' : 'circle-alert', 13)} ${esc(padStatus.text)}`; }
function argsPreview(o) {
  const a = splitArgs(o.launch.args), env = parseEnv(o.launch.env);
  if (!a.length && !Object.keys(env.env).length && !env.bad.length) return '';
  return `<div class="hint adv" style="display:block">${a.length ? `${a.length} argument${a.length > 1 ? 's' : ''}: ${a.map(x => `<code>${esc(x)}</code>`).join(' ')}` : ''}${Object.keys(env.env).length ? ` · ${Object.keys(env.env).length} variable${Object.keys(env.env).length > 1 ? 's' : ''}` : ''}${env.bad.length ? ` · <span style="color:var(--danger)">line ${env.bad.join(', ')} is not NAME=value</span>` : ''}</div>`;
}
const defaultOut = () => (S.info.documents ? S.info.documents + (S.info.host === 'windows' ? '\\' : '/') : '') + 'Colander Runs';
function setPath(o, k, v) { const ks = k.split('.'); let t = o; for (const x of ks.slice(0, -1)) t = t[x]; t[ks.at(-1)] = v; }
function wireOptions(el) {
  $$('[data-k]', el).forEach(i => {
    const k = i.dataset.k, val = () => i.type === 'checkbox' ? i.checked : i.dataset.t === 'num' ? +i.value : i.value;
    const live = i.type === 'range' || i.tagName === 'TEXTAREA' || (i.tagName === 'INPUT' && i.type !== 'checkbox');
    if (live) {
      // typing and dragging update the value at once; the panel re-renders only when the change is complete
      i.oninput = () => { setOpts(o => setPath(o, k, val()), { rerender: false }); const em = i.parentElement.querySelector('em'); if (em) em.textContent = emText(k); };
      i.onchange = () => renderAll();
    } else i.onchange = () => setOpts(o => setPath(o, k, val()), { force: true });
  });
  $$('[data-dur]', el).forEach(b => b.onclick = () => setOpts(o => {
    const v = b.dataset.dur;
    if (v === 'crash') o.duration.mode = 'untilCrash';
    else if (v === 'custom') { o.duration.mode = 'fixed'; if (MIN_STEPS.includes(o.duration.minutes)) o.duration.minutes = 30; }
    else { o.duration.mode = 'fixed'; o.duration.minutes = +v; }
  }, { force: true }));
  $('#runAll', el) && ($('#runAll', el).onclick = () => setOpts(o => { for (const k of CHECK_ORDER) o.checks[k] = true; }, { force: true }));
  $('#aiSetup', el) && ($('#aiSetup', el).onclick = () => openPrefs('ai'));
  const aiBox = $('[data-k="ai.critique"]', el); if (aiBox && !S.ai?.ready) aiBox.disabled = true;
  $('#presetSel', el).onchange = (e) => pickPreset(e.target.value);
  $('#presetReset', el).onclick = () => pickPreset(S.preset);
  $('#presetSave', el).onclick = savePreset;
  $('#seedDice', el).onclick = () => setOpts(o => { o.seed = randomSeed(); }, { force: true });
  $('#seedX', el) && ($('#seedX', el).onclick = () => setOpts(o => { o.seed = ''; }, { force: true }));
  $('#outDirBtn', el).onclick = async () => { if (!NATIVE) return; const p = await NATIVE.dialog({ mode: 'folder', title: 'Folder for Run Bundles', defaultPath: S.opts.capture.outDir || defaultOut() }); if (p) setOpts(o => { o.capture.outDir = p; }, { force: true }); };
  $('#cwdBtn', el) && ($('#cwdBtn', el).onclick = async () => { if (!NATIVE) return; const p = await NATIVE.dialog({ mode: 'folder', title: 'Working folder for the game' }); if (p) setOpts(o => { o.launch.cwd = p; }, { force: true }); });
  $('#cwdX', el) && ($('#cwdX', el).onclick = () => setOpts(o => { o.launch.cwd = ''; }, { force: true }));
  presetMark();
}
function emText(k) { const o = S.opts; return { 'fuzz.rate': `${o.fuzz.rate}/s · ${word(o.fuzz.rate)}`, 'hang.timeout': o.hang.timeout + ' s', 'fuzz.margin': o.fuzz.margin + ' px', 'capture.telemetryEvery': o.capture.telemetryEvery + ' s' }[k] || ''; }
function pickPreset(n) {
  checkpoint(true);
  const keep = { seed: S.opts.seed, outDir: S.opts.capture.outDir, launch: S.opts.launch };      // presets don't wipe the build's own flags, folder or seed
  S.opts = presetOpts(n); S.opts.seed = keep.seed; S.opts.capture.outDir = keep.outDir; S.opts.launch = keep.launch; S.preset = n;
  persist(); renderAll(); toast(`Preset “${n}”`);
}
async function savePreset() {
  const mine = SET.presets || {};
  const r = await ask('Save options as a preset', [{ label: 'Name', value: mine[S.preset] ? S.preset : 'My preset' }, { type: 'note', label: 'The seed, launch flags and Run Bundle folder stay with the build and are not part of the preset.' }], 'Save');
  if (!r) return; const n = r[0].trim().slice(0, 40); if (!n) return;
  if (PRESETS[n]) return toast(`“${n}” is a built-in preset: choose another name`, 'warn');
  const { seed, launch, ...rest } = clone(S.opts); rest.capture.outDir = '';
  setSetting('presets', { ...mine, [n]: rest }); S.preset = n; persist(); renderAll(); toast(`Preset “${n}” saved`);
}
async function deletePreset() {
  const mine = Object.keys(SET.presets || {}); if (!mine.length) return toast('You have no presets of your own yet');
  const r = await ask('Delete a preset', [{ label: 'Preset', type: 'select', value: mine.includes(S.preset) ? S.preset : mine[0], options: mine }], 'Delete');
  if (!r) return; const p = { ...SET.presets }; delete p[r[0]]; setSetting('presets', p); if (S.preset === r[0]) S.preset = 'Standard'; persist(); renderAll(); toast(`Preset “${r[0]}” deleted`);
}

// ---- Run panel
const PROJECT_SETUP = (eng) => `This is ${/^[AEIOU]/i.test(eng) ? 'an' : 'a'} ${eng} project: choose how to test it.`;
function runCheck() {
  const pr = problems(S.opts, S.build);
  const b = S.build, eng = b?.project === 'godot' ? 'Godot' : 'Unreal';
  if (b?.project && (!SET.projects || !(SET.engines || {})[b.project])) pr.errors.push(PROJECT_SETUP(eng));
  else if (b?.project === 'godot' && b.projectInfo && !b.projectInfo.mainScene) pr.errors.push('This Godot project has no main scene: in Godot, Project › Project Settings › Application › Run › Main Scene, then save.');
  const ev = b?.project && SET.projects && (SET.engines || {})[b.project] ? S.engineVer?.[engineKey(b)] : null;
  if (ev?.compare.level === 'missing') pr.errors.push(`Your ${eng} editor is no longer there (moved or deleted): Set up another one.`);
  else if (ev?.compare.level === 'block') pr.errors.push(ev.compare.text + ' Set up another editor.');
  else if (ev?.compare.level === 'warn') pr.warnings.push(ev.compare.text);
  if (b?.project === 'unreal' && b.projectInfo?.cxx && !b.projectInfo.built) pr.warnings.push('This Unreal project has C++ code that hasn’t been built: open it once in Unreal Editor, then run it here.');
  if (S.build?.ok && !S.build.native && S.opts.platformMode === 'native') pr.errors.push(`This is a ${S.build.platformName} build: “Native only” cannot run it on ${S.build.hostName || PLATFORM[S.info.host]}. Set Platform mode to Auto (Advanced view).`);
  return pr;
}
function renderRun(el) {
  const o = S.opts, b = S.build, pr = runCheck(), r = S.run;
  const total0 = (r.active && S.queue ? checkOptions(o, S.queue.list[S.queue.i]) : o), total = total0.duration.mode === 'untilCrash' ? '' : fmtTime(total0.duration.minutes * 60000);
  const elapsed = r.active ? runElapsed(r) : (S.resume?.elapsed || 0), q = S.queue, plan = S.resume ? [S.resume.check || 'monkey'] : checkPlan(o);
  const cur = r.active && q ? q.list[q.i] : '', co = cur ? checkOptions(o, cur) : o;
  const devices = [o.fuzz.keyboard && 'keyboard', o.fuzz.mouse && 'mouse', o.fuzz.gamepad && 'gamepad'].filter(Boolean).join(' + ');
  const caps = [o.capture.video && 'video', o.capture.logs && 'logs', o.capture.screenshot && 'screenshot', o.capture.telemetry && 'telemetry'].filter(Boolean).join(', ') || 'nothing';
  const lr = S.report?.bundle;
  el.innerHTML = `<div class="runbox">
    <div class="state" data-doc="run-status"><div class="lbl" id="runLbl">${r.active ? ({ starting: 'Starting…', stopping: 'Stopping…' }[r.state] || (r.pausedAt ? 'Paused' : 'Running')) : pr.errors.length ? 'Not ready' : S.resume ? 'Ready to continue' : 'Ready'}</div>
      ${cur ? `<div class="lbl tiny" data-doc="checks">${q.list.length > 1 ? `Check ${q.i + 1} of ${q.list.length}: ` : ''}<b>${esc(CHECK_INFO[cur].label)}</b></div>` : ''}
      <div class="big" id="runTimer">${fmtTime(elapsed)}</div><div class="lbl">${total ? 'of ' + total : 'until crash or Stop'}</div>
      ${r.active && co.fuzz.on ? `<div class="lbl tiny" id="runActions">${actionsText(r)}</div>` : ''}
      ${r.active && o.capture.telemetry ? `<div class="lbl tiny" id="runTele">${r.tele ? `CPU ${r.tele.cpu} % · RAM ${r.tele.mem} MB` : 'CPU and RAM…'}</div>` : ''}</div>
    <div class="runbtns"><button class="primary" id="startBtn" ${r.active || pr.errors.length || !NATIVE ? 'disabled' : ''} title="Start the test run (Space)">${ic('play', 16)} ${S.resume ? 'Continue run' : 'Start Run'}</button>
      <button class="danger" id="stopBtn" ${r.active && r.state !== 'stopping' ? '' : 'disabled'} title="Stop now: ends the game cleanly and releases every key and button, and skips the checks still waiting (Space, or Ctrl+Alt+S anywhere)">${ic('square', 14)} Stop</button></div>
    <div class="row" data-doc="pause"><button class="tog ${r.pausedAt ? 'on' : ''}" id="pauseBtn" ${r.active && r.state === 'running' ? '' : 'disabled'} title="Pause: no input, held keys and buttons released, the clock stops; the game keeps running. Resume carries on with the same seed (Ctrl+Alt+P anywhere)" style="flex:1;justify-content:center">${ic(r.pausedAt ? 'play' : 'pause', 14)} ${r.pausedAt ? 'Resume' : 'Pause'}</button></div>
    <div class="hint" data-doc="stopping" style="text-align:center;margin-top:-4px">Stop anytime: <b>Ctrl+Alt+S</b>${S.info.host === 'windows' && o.fuzz.onUser !== 'ignore' ? ', or just move your mouse or press a key' : ''} · pause: <b>Ctrl+Alt+P</b></div>
    <div class="row" data-doc="recording"><button class="tog ${o.capture.video ? 'on' : ''}" id="recTog" ${r.active ? 'disabled' : ''} title="Record the game window to video.mp4 in the Run Bundle (also in Debug Options › Capture)" style="flex:1;justify-content:center">${ic(o.capture.video ? 'video' : 'eye-off', 14)} ${o.capture.video ? 'Record video: on' : 'Record video: off'}</button></div>
    ${!NATIVE ? `<div class="callout info">${ic('info', 15)}<div>This is the browser preview: runs start only in the desktop app.</div></div>` : ''}
    ${S.blocked && !r.active ? `<div class="callout err" data-doc="cross-platform">${ic('circle-x', 15)}<div>${esc(S.blocked.why)}${S.blocked.missing?.length ? `<ul>${S.blocked.missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}</div></div>` : ''}
    ${pr.errors.map(e => (/^This is an? /.test(e) && e.endsWith('choose how to test it.')) || / Set up( another (one|editor))?\.$/.test(e) ? `<div class="callout err" data-doc="engine-howto">${ic('circle-x', 15)}<div>${esc(e)} <button id="psOpen" class="primary">Set up…</button></div></div>` : `<div class="callout err">${ic('circle-x', 15)}<div>${esc(e)}</div></div>`).join('')}
    ${b?.project && SET.projects && (SET.engines || {})[b.project] ? `<div class="callout info" data-doc="projects">${ic('info', 15)}<div>Runs the project with <b title="${esc(SET.engines[b.project])}">${esc(SET.engines[b.project].split(/[\\/]/).pop())}</b>, no export needed. <button id="psChange">Change…</button></div></div>` : ''}
    ${pr.warnings.includes('cross-platform') ? `<div class="callout" data-doc="cross-platform">${ic('triangle-alert', 15)}<div>${esc(VM_WARNING)}<div class="hint">This is a ${esc(b.platformName)} build and this computer runs ${esc(b.hostName || PLATFORM[S.info.host])}. When the run starts, Colander looks for a VM or compatibility layer (Wine, QEMU, VirtualBox, Hyper-V, UTM).</div></div></div>` : ''}
    ${pr.warnings.filter(w => w !== 'cross-platform').map(w => `<div class="callout">${ic('triangle-alert', 15)}<div>${esc(w)}</div></div>`).join('')}
    ${engineTip()}
    <div class="kv"><span>Build</span><span title="${esc(b?.path || '')}">${b ? esc(b.name) : '—'}</span>
      <span>Mode</span><span>${r.active && r.via ? esc(r.via) : b ? (b.native && o.platformMode !== 'compat' ? 'Native (' + esc(b.platformName) + ')' : 'VM / compatibility layer') : '—'}</span>
      <span>Checks</span><span title="${esc(plan.map(k => CHECK_INFO[k].label + ': ' + checkTime(o, k)).join('\n'))}">${plan.length ? esc(plan.map(k => CHECK_INFO[k].label).join(', ')) : '—'}${S.opts.ai.critique && S.ai?.ready ? ' + AI critique' : ''}</span>
      <span>Duration</span><span>${esc(plan.length > 1 ? plan.map(k => checkTime(o, k)).join(' + ') : plan[0] ? checkTime(o, plan[0]) : durationText(o))}</span>
      <span>Input</span><span>${o.fuzz.on ? `${o.fuzz.rate}/s, ${devices || 'no device'}` : 'off (watch only)'}</span>
      <span>Capture</span><span>${esc(caps)}</span>
      <span>Seed</span><span>${o.seed ? esc(o.seed) : 'random each run'}</span>
      <span>Bundles</span><span title="${esc(o.capture.outDir || defaultOut())}">${esc(o.capture.outDir || defaultOut())}</span></div>
    <div class="quick" data-doc="bundle"><button id="openLog" ${lr ? '' : 'disabled'} title="Open the full log of the last run (run.log)">${ic('file-text', 14)} Open log</button>
      <button id="openVideo" ${lr && S.report.files?.video ? '' : 'disabled'} title="Play the last run's recording (video.mp4)">${ic('video', 14)} Open video</button>
      <button id="openBundles" title="Open the folder that holds every Run Bundle" style="grid-column:span 2">${ic('folder-open', 14)} Open Run Bundles folder</button></div></div>`;
  $('#startBtn', el).onclick = () => startRun(); $('#stopBtn', el).onclick = () => stopRun('user');
  $('#pauseBtn', el).onclick = () => pauseRun(!S.run.pausedAt);
  $('#psOpen', el) && ($('#psOpen', el).onclick = () => projectSetup());
  $('#psChange', el) && ($('#psChange', el).onclick = () => projectSetup());
  $('#recTog', el).onclick = () => setOpts(o => { o.capture.video = !o.capture.video; }, { force: true });
  $('#addFlag', el) && ($('#addFlag', el).onclick = () => setOpts(o => { o.launch.args = (o.launch.args.trim() + ' ' + ENGINE_TIPS[S.build.engine].flag).trim(); }, { force: true }));
  $('#openBundles', el).onclick = () => openFolder(S.opts.capture.outDir || defaultOut());
  $('#openLog', el).onclick = () => openBundleFile('log');
  $('#openVideo', el).onclick = () => openBundleFile('video');
}
// Engines that keep their log away from stdout: one click adds the flag that sends it to the Console
const ENGINE_TIPS = {
  unity: { name: 'Unity', flag: '-logFile -', has: /(^|\s)-logFile\b/i, text: 'Unity writes its log to a file, not to the Console.' },
  unreal: { name: 'Unreal', flag: '-stdout -FullStdOutLogOutput', has: /-stdout\b/i, text: 'Unreal builds print their log only when asked.' },
};
function engineTip() {
  const b = S.build; if (!b?.engine || b.project || S.run.active) return '';      // projects get their own guidance
  if (b.engine === 'godot' && b.platform === 'windows' && !/\.console\.exe$/i.test(b.name))
    return `<div class="callout info" data-doc="engines">${ic('info', 15)}<div>Godot game: on Windows its window build prints nothing. To see its output here, drop <b>${esc(b.name.replace(/\.exe$/i, '.console.exe'))}</b> instead (Godot: Export › “Export Console Wrapper”).</div></div>`;
  const t = ENGINE_TIPS[b.engine]; if (!t || t.has.test(S.opts.launch.args)) return '';
  return `<div class="callout info" data-doc="engines">${ic('info', 15)}<div>${t.name} game: ${esc(t.text)} <button id="addFlag" title="Add ${esc(t.flag)} to the launch arguments">Add ${esc(t.flag)}</button></div></div>`;
}
async function openFolder(p) { if (!NATIVE) return toast('Folders open in the desktop app'); const r = await NATIVE.openPath(p); if (r) toast('Could not open ' + p + ': ' + r, 'warn'); }

// ---- Preview: the latest frame from the recorder (or text and logs only)
let lastFrame = '';
function renderPreview(el, extra) {
  const r = S.run, textOnly = !!SET.previewTextOnly;
  el.classList.add('flush');
  el.innerHTML = `<div class="preview ${textOnly ? 'text' : ''}">
    ${textOnly ? `<div class="console pvlog" id="pvLog"></div>` : `<div class="pvimg">${lastFrame ? `<img id="pvImg" src="data:image/jpeg;base64,${lastFrame}" alt="">` : `<div class="empty" id="pvEmpty">${ic('monitor', 26)}<div>${r.active ? 'Waiting for the first picture…' : 'The game appears here during a run.'}</div><div class="tiny">The game keeps its own window: Colander shows a copy of it here (putting a game’s window inside Colander would break its input focus and screen scaling).</div></div>`}</div>`}
    <div class="pvstatus" id="pvStatus">${previewStatus()}</div></div>`;
  if (textOnly) fillPreviewLog();
  if (extra) {
    extra.innerHTML = `<button class="tog ${textOnly ? 'on' : ''}" id="pvText" title="Hide the picture and show only the status and the latest log lines (lighter: no frames are sent)">${ic('file-text', 13)} Text/Logs only</button>`;
    $('#pvText', extra).onclick = () => { setSetting('previewTextOnly', !SET.previewTextOnly); syncPreview(); refreshPanel('preview'); renderDocks(); };
  }
}
function previewStatus() {
  const r = S.run, b = S.build;
  if (!r.active) return S.report ? `<span class="badge ${esc(S.report.result)}">${esc(S.report.result)}</span> ${esc(S.report.summary)}` : (b ? `${esc(b.name)} · ready` : 'No build');
  return `<b>${esc({ starting: 'Starting', stopping: 'Stopping' }[r.state] || 'Running')}</b> · ${fmtTime(r.startedAt ? Date.now() - r.startedAt + (r.from || 0) : r.from || 0)}${r.actions ? ' · ' + esc(actionsText(r)) : ''}${r.tele ? ` · CPU ${r.tele.cpu} % · RAM ${r.tele.mem} MB` : ''}`;
}
function fillPreviewLog() { const el = $('#pvLog'); if (el) { el.innerHTML = S.logs.slice(-18).map(lineHtml).join(''); el.scrollTop = el.scrollHeight; } }
// frames are only sent while the picture is visible
function syncPreview() { NATIVE?.setPreview?.(isShown('preview') && !SET.previewTextOnly); }
setInterval(() => { if (S.run.active) { const st = $('#pvStatus'); if (st) st.innerHTML = previewStatus(); } }, 500);

// ---- Console / Events / Report
function renderConsole(el, extra) {
  el.classList.add('flush');
  el.innerHTML = `<div class="console" id="consoleOut">${S.logs.filter(passes).map(lineHtml).join('') || ''}</div>`;
  const c = $('#consoleOut', el); c.scrollTop = c.scrollHeight;
  if (extra) {
    extra.innerHTML = `<span class="seg" title="Which lines to show">${[['all', 'All'], ['game', 'Game'], ['col', 'Colander']].map(([v, l]) => `<button data-cf="${v}" class="${consoleFilter === v ? 'on' : ''}">${l}</button>`).join('')}</span>
      <button id="logCopy" title="Copy the whole log">${ic('copy', 13)}</button><button id="logSave" title="Save the log as a text file">${ic('save', 13)}</button><button id="logClear" title="Clear the console (the run's log file is not affected)">${ic('trash-2', 13)}</button>`;
    $$('[data-cf]', extra).forEach(b => b.onclick = () => { consoleFilter = b.dataset.cf; refreshConsole(); });
    $('#logCopy', extra).onclick = () => { navigator.clipboard.writeText(logText()); toast('Log copied'); };
    $('#logSave', extra).onclick = saveLog; $('#logClear', extra).onclick = clearConsole;
  }
}
function refreshConsole() { if (isShown('console')) renderDocks(); }
function clearConsole() { S.logs = []; refreshConsole(); }
async function saveLog() {
  const name = `colander-log-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
  if (NATIVE) { const p = await NATIVE.saveText(name, logText(), [{ name: 'Text', extensions: ['txt', 'log'] }]); if (p) toast('Log saved: ' + p); } else download(new Blob([logText()], { type: 'text/plain' }), name);
}
function renderEvents(el) {
  if (!S.events.length) { el.innerHTML = `<div class="empty">${ic('bug', 26)}<div>No crashes, freezes or other events yet.</div><div class="tiny">While a run is going, every crash, freeze and exit is listed here with its time.</div></div>`; return; }
  el.classList.add('flush');
  el.innerHTML = `<table class="ev"><tr><th>Time</th><th>Type</th><th>What happened</th></tr>${S.events.map(e => `<tr><td>${esc(e.time)}</td><td><span class="badge ${esc(e.type)}">${esc(e.type)}</span></td><td>${esc(e.text)}</td></tr>`).join('')}</table>`;
}
// ---------------- Claude Code (MCP), like Whisk's button: switch, status, the command to run once ----------------
async function openClaude() {
  const m = $('#askModal');
  if (!NATIVE?.mcpEnable) { m.innerHTML = `<div class="mini wide"><b>${ic('bot', 16)} Claude Code (MCP)</b><div class="muted">Available in the desktop app only.</div><div class="row end"><button data-x class="primary">OK</button></div></div>`; m.classList.add('open'); $('[data-x]', m).onclick = () => m.classList.remove('open'); return; }
  S.ai = await NATIVE.aiStatus(); const mc = S.ai.mcp || {};
  m.innerHTML = `<div class="mini wide" data-doc="claude-code"><b>${ic('bot', 16)} Claude Code (MCP)</b>
    <div class="muted">With this, Claude Code can read your Run Bundles (summary, log, frames of the video) and write a playtest critique back into Colander. It can’t start, stop or delete anything, and Colander’s checks never use AI.</div>
    <label class="ck"><input type="checkbox" id="cMcp" ${mc.enabled ? 'checked' : ''}> Allow Claude Code to read my runs (local only, port 47813, with a token)</label>
    <div class="hint" style="margin-top:-2px">Status: ${mc.error ? `<b style="color:var(--danger)">${esc(mc.error)}</b>` : mc.connected ? '<b style="color:var(--ok)">connected</b>' : mc.listening ? '<b style="color:var(--warn)">listening, waiting for Claude Code</b>' : '<b>off</b>'}</div>
    ${mc.enabled ? `<div class="lbl">1. Run this once in a terminal (Command Prompt or PowerShell)</div><div class="row"><div class="cmd" style="flex:1">${esc(mc.command || '')}</div><button id="cCopy">${ic('copy', 14)} Copy</button></div>
    <div class="lbl">2. Keep Colander open, start <code>claude</code> and ask things like</div>
    <div class="muted">“Critique my latest Colander run” · “Which of my last runs crashed, and what does the log say just before?” · “Compare the leak watch runs of today”</div>` : ''}
    <div class="callout info">${ic('sparkles', 15)}<div>Whatever Claude writes is a <b>predictive AI opinion</b>: take it with a grain of salt and check it with real players before big changes.</div></div>
    <div class="row end"><button id="cAi">${ic('settings', 14)} AI testing settings…</button><button data-x class="primary">Close</button></div></div>`;
  m.classList.add('open');
  const close = () => { m.classList.remove('open'); m.innerHTML = ''; };
  $('[data-x]', m).onclick = close; m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  K.claudeChat($('.mini', m), $('.row.end', m)); $('#cAi', m).onclick = () => { close(); openPrefs('ai'); };
  $('#cCopy', m) && ($('#cCopy', m).onclick = () => navigator.clipboard.writeText(mc.command).then(() => toast('Command copied: paste it in a terminal')));
  $('#cMcp', m).onchange = async (e) => { await NATIVE.mcpEnable(e.target.checked); if (e.target.checked && !SET.ai?.provider && !S.ai.hasKey) setSetting('ai', { ...(SET.ai || {}), provider: 'claude' }); S.ai = await NATIVE.aiStatus(); renderAll(); openClaude(); };
}
// ---------------- system information for bug reports (K.openBugReport adds it under the user's text) ----------------
async function feedbackText(kind, text) {
  const i = NATIVE?.feedbackInfo ? await NATIVE.feedbackInfo() : {}, b = S.build, r = S.report, o = S.opts;
  return [`[${kind}]`, text || '(no description)', '', '---',
    `Colander ${VERSION}${i.packaged === false ? ' (from source)' : ''}`, `System: ${i.os || navigator.userAgent} · ${i.cpu || ''} · ${i.ram || ''}`,
    `Electron ${i.electron || '?'} · Chrome ${i.chrome || '?'} · GPU: ${i.gpu || '?'} · ffmpeg: ${i.ffmpeg || '?'}`,
    `Screens: ${i.displays || `${screen.width}×${screen.height}`} · window ${innerWidth}×${innerHeight} · view: ${SET.view || 'simple'}`,
    `Build: ${b ? `${b.name} (${b.kindLabel}${b.project ? ', ' + ENG[b.project] + ' project ' + (b.projectInfo?.version || '') : ''}) on ${b.platformName}${b.native ? '' : ', not native'}` : 'none'}`,
    `Editors: ${i.engines || 'none'}`,
    `Checks: ${checkPlan(o).join(', ') || 'none'} · input ${o.fuzz.on ? `${o.fuzz.rate}/s ${['keyboard', 'mouse', 'gamepad'].filter(k => o.fuzz[k]).join('+')}` : 'off'} · when I use the PC: ${o.fuzz.onUser}`,
    `Last run: ${r ? `${r.result} (${r.reason}) · ${r.check || 'monkey'} · ${r.summary}` : 'none'}`, `Claude (MCP): ${i.mcp || 'off'} · AI critique: ${S.ai?.ready ? S.ai.provider : 'off'}`,
    '', 'Console (last 15 lines):', ...(S.logs || []).slice(-15).map(l => `  ${l.t || ''} [${l.src || ''}] ${l.text}`),
    '', 'Recent errors:', ...([...ERRLOG, ...(i.errors || [])].length ? [...ERRLOG, ...(i.errors || [])] : ['(none)'])].join('\n');
}
// the AI critique, always under its disclaimer
function critiqueHtml(c) {
  const CAT = { onboarding: 'Onboarding clarity', fun_pacing: 'Fun / pacing', ui_ux: 'UI / UX friction', difficulty: 'Difficulty curve', bugs: 'Bugs / edge cases', accessibility: 'Accessibility / readability', audio_juice: 'Audio / juice cues', softlock: 'Softlock / dead-end risk' };
  return `<div class="critique" data-doc="ai-testing"><div class="callout ai">${ic('sparkles', 15)}<div><b>AI playtest critique: predictive AI opinion</b> · ${esc(c.provider)} · ${esc(c.model)}<div class="hint">${esc(c.disclaimer)}</div></div></div>
    ${c.summary ? `<p>${esc(c.summary)}</p>` : ''}
    <table class="ev"><tr><th>Category</th><th>Score</th><th>Confidence</th><th>Notes</th></tr>${Object.entries(CAT).map(([k, l]) => { const x = c.scores?.[k] || {}; return `<tr><td>${l}</td><td><b>${x.score ?? '–'}</b>${x.score ? '<span class="muted">/10</span>' : ''}</td><td class="muted">${esc(x.confidence || '')}</td><td>${esc(x.notes || '')}</td></tr>`; }).join('')}</table>
    ${c.bugs?.length ? `<div class="sect sm">Possible bugs</div><ul>${c.bugs.map(b => `<li><b>${esc(b.title)}</b> <span class="muted">(${esc(b.severity || '?')})</span> ${esc(b.evidence)}</li>`).join('')}</ul>` : ''}
    ${c.ideas?.length ? `<div class="sect sm">Feature and tuning ideas</div><ul>${c.ideas.map(i => `<li><b>${esc(i.title)}</b> ${esc(i.why)}</li>`).join('')}</ul>` : ''}</div>`;
}
// Delete… : the run's video, screenshot, logs, or the whole Run Bundle; to the Recycle Bin / Trash (permanent only if that fails, asked again)
function deleteMenu(btn, dir, files, done) {
  const has = (k) => k === 'logs' ? !!(files.log || files.inputs || files.telemetry) : !!files[k];
  menuAt(btn, [['Video', () => deleteAssets(dir, 'video', done), '', !has('video'), false, 'video'], ['Screenshot', () => deleteAssets(dir, 'screenshot', done), '', !has('screenshot'), false, 'image'],
    ['Logs (run.log, inputs, telemetry)', () => deleteAssets(dir, 'logs', done), '', !has('logs'), false, 'file-text'], null, ['Whole Run Bundle…', () => deleteAssets(dir, 'all', done), '', false, false, 'trash-2', 'var(--danger)']]);
}
async function deleteAssets(dir, what, done) {
  const name = dir.split(/[\\/]/).pop(), bin = S.info.host === 'macos' ? 'Trash' : S.info.host === 'windows' ? 'Recycle Bin' : 'Trash';
  const label = { video: 'the video', screenshot: 'the screenshot', logs: 'the logs (run.log, inputs.csv, telemetry.csv)', all: 'the whole Run Bundle folder' }[what];
  const c = await choose(`Delete ${label}?`, `From “${esc(name)}”. ${what === 'all' ? 'Video, screenshot, logs and summary all go.' : 'summary.json and summary.txt stay, so the run keeps its result.'} The files go to the ${bin}, so you can still get them back.`, [['cancel', 'Cancel'], ['trash', `Move to ${bin}`, true]]);
  if (c !== 'trash') return;
  let r = await NATIVE.bundleDelete(dir, what, false);
  if (!r.ok && r.trashFailed) {
    const c2 = await choose(`The ${bin} can’t take these files`, `${esc(r.why)}<br><br><b>Delete them permanently?</b> They can’t be recovered afterwards.`, [['cancel', 'Cancel'], ['perm', 'Delete permanently']]);
    if (c2 !== 'perm') return; r = await NATIVE.bundleDelete(dir, what, true);
  }
  if (!r.ok) return toast(r.why, 'warn');
  toast(what === 'all' ? `Run Bundle deleted (${bin})` : `Deleted ${label}`); log(`Deleted ${label} of ${name}.`);
  done?.(r); if (isShown('bundles')) refreshBundles();
}
// ---- Run Bundles panel: every saved run in the Run Bundles folder
let bundleRows = null, bundleBusy = false;
async function refreshBundles() {
  if (!NATIVE?.bundleList || bundleBusy) return; bundleBusy = true;
  try { bundleRows = await NATIVE.bundleList(S.opts.capture.outDir || ''); } finally { bundleBusy = false; }
  if (isShown('bundles')) refreshPanel('bundles');
}
async function showCritique(dir) {
  const c = await NATIVE.readCritique(dir); if (!c) return toast('This run has no AI critique', 'warn');
  const m = $('#askModal'); m.classList.add('open');
  m.innerHTML = `<div class="mini wide"><b>AI critique · ${esc(dir.split(/[\\/]/).pop())}</b>${critiqueHtml(c)}<div class="row end"><button id="crMd">${ic('file-text', 14)} Open ai-critique.md</button><button class="primary" id="crOk">Close</button></div></div>`;
  const close = () => { m.classList.remove('open'); m.innerHTML = ''; };
  $('#crOk', m).onclick = close; m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $('#crMd', m).onclick = async () => { const r = await NATIVE.openFile(dir, 'ai-critique.md'); if (r) toast('Could not open it: ' + r, 'warn'); };
}
function renderBundles(el) {
  if (!NATIVE) { el.innerHTML = `<div class="empty">${ic('archive', 26)}<div>Run Bundles are listed in the desktop app.</div></div>`; return; }
  if (!bundleRows) { el.innerHTML = `<div class="empty">${ic('archive', 26)}<div>Reading the Run Bundles folder…</div></div>`; refreshBundles(); return; }
  const total = bundleRows.reduce((a, b) => a + b.size, 0);
  el.classList.add('flush');
  el.innerHTML = `<div class="optbar" style="padding:6px 8px"><span class="muted">${bundleRows.length} run${bundleRows.length === 1 ? '' : 's'} · ${fmtBytes(total)} in</span><span class="tiny" title="${esc(S.opts.capture.outDir || defaultOut())}">${esc(shortPath((S.opts.capture.outDir || defaultOut()) + '/x'))}</span><span class="grow"></span>
    <button id="bRefresh" title="Read the folder again">${ic('refresh-cw', 14)} Refresh</button><button id="bFolder">${ic('folder-open', 14)} Open folder</button></div>
  ${bundleRows.length ? `<table class="ev"><tr><th>Result</th><th>Check</th><th>Run</th><th>Length</th><th>Size</th><th></th></tr>${bundleRows.map((b, i) => `<tr><td><span class="badge ${esc(b.result)}">${esc(b.result)}</span></td><td>${esc(b.check)}${b.critique ? ` ${ic('sparkles', 12, 'title="Has an AI critique"')}` : ''}</td>
    <td title="${esc(b.dir)}">${esc(b.run)}</td><td>${b.durationMs ? fmtTime(b.durationMs) : ''}</td><td>${fmtBytes(b.size)}</td>
    <td class="acts">${b.critique ? `<button data-bc="${i}" title="Read its AI critique (an opinion, not a measurement)">${ic('sparkles', 13)}</button>` : ''}<button data-bv="${i}" title="Play the video" ${b.files.video ? '' : 'disabled'}>${ic('video', 13)}</button><button data-bo="${i}" title="Open the folder">${ic('folder-open', 13)}</button><button data-bd="${i}" title="Delete its video, screenshot, logs or the whole Run Bundle">${ic('trash-2', 13)}</button></td></tr>`).join('')}</table>`
    : `<div class="empty">${ic('archive', 26)}<div>No Run Bundles in this folder yet.</div></div>`}`;
  $('#bRefresh', el).onclick = () => { bundleRows = null; refreshPanel('bundles'); };
  $('#bFolder', el).onclick = () => openFolder(S.opts.capture.outDir || defaultOut());
  $$('[data-bv]', el).forEach(b => b.onclick = async () => { const x = bundleRows[+b.dataset.bv]; const r = await NATIVE.openFile(x.dir, x.files.video); if (r) toast('Could not open it: ' + r, 'warn'); });
  $$('[data-bo]', el).forEach(b => b.onclick = () => openFolder(bundleRows[+b.dataset.bo].dir));
  $$('[data-bc]', el).forEach(b => b.onclick = () => showCritique(bundleRows[+b.dataset.bc].dir));
  $$('[data-bd]', el).forEach(b => b.onclick = (e) => { const x = bundleRows[+b.dataset.bd]; deleteMenu(e.currentTarget, x.dir, x.files, (res) => { if (S.report?.bundle === x.dir) { if (res.removed === 'all') { S.report.bundle = ''; S.report.files = {}; } else if (res.files) S.report.files = res.files; } renderAll(); }); });
}
function renderReport(el) {
  const r = S.report;
  if (!r) { el.innerHTML = `<div class="empty">${ic('file-text', 26)}<div>No report yet.</div><div class="tiny">After a run, its summary appears here: pass, crash or freeze, duration, exit code, seed and platform mode, with buttons to open the video and the log of its Run Bundle.</div></div>`; return; }
  const btns = r.bundle ? [['video', 'video', 'Video'], ['screenshot', 'image', 'Screenshot'], ['log', 'file-text', 'Log'], ['text', 'list', 'Summary'], ['folder', 'folder-open', 'Folder']]
    .filter(([k]) => k === 'folder' || r.files?.[k]).map(([k, i, l]) => `<button data-bf="${k}" title="Open ${k === 'folder' ? 'the Run Bundle folder' : 'the ' + l.toLowerCase() + ' of this run'}">${ic(i, 14)} ${l}</button>`).join('') : '';
  const q = S.queue || S.lastQueue, list = q && q.results.length > 1 && q.results.includes(r) ? q.results : null;
  el.innerHTML = `${list ? `<div class="qlist" data-doc="checks">${list.map((x, i) => `<button class="qitem ${x === r ? 'on' : ''}" data-qi="${i}" title="${esc(x.summary)}"><span class="badge ${esc(x.result)}">${esc(x.result)}</span>${esc(CHECK_INFO[x.check]?.label || 'Run')}</button>`).join('')}${S.queue ? `<span class="muted tiny">${S.queue.list.length - S.queue.results.length} still to run…</span>` : ''}</div>` : ''}
  <div class="row wrap"><span class="badge ${esc(r.result)}">${esc(r.result)}</span>${r.check ? `<span class="chip">${esc(CHECK_INFO[r.check]?.label || r.check)}</span>` : ''}<b>${esc(r.build)}</b><span class="muted">${esc(r.summary)}</span><span class="grow"></span>${btns}
    ${r.bundle ? `<button id="repAi" ${S.ai?.ready && !r.critiqueState ? '' : 'disabled'} title="${S.ai?.ready ? 'Ask the AI for a playtest critique of this run (an opinion, not a measurement)' : 'Needs an OpenRouter key or a Claude connection: Preferences › AI testing'}">${ic('sparkles', 14)} ${r.critiqueState === 'working' ? 'Asking…' : r.critiqueState === 'waiting' ? 'Waiting for Claude…' : 'AI critique'}</button>
    <button id="repDel" class="danger-ghost" title="Delete this run’s video, screenshot, logs or the whole Run Bundle">${ic('trash-2', 14)} Delete…</button>` : ''}</div>
    <div class="kv" style="margin-top:8px"><span>Duration</span><span>${fmtTime(r.duration)}${r.from ? ` (continued from ${fmtTime(r.from)})` : ''}</span><span>Exit</span><span>${esc(r.exit)}</span><span>Input</span><span>${r.actions ? `actions ${(r.firstAction || 0).toLocaleString()}–${r.actions.toLocaleString()}${r.stats ? ` (${['click', 'move', 'drag', 'wheel', 'tap', 'hold', 'combo'].filter(k => r.stats[k]).map(k => r.stats[k] + ' ' + k).join(', ')})` : ''}` : 'none'}</span>
    <span>Error lines</span><span>${r.errors ? r.errors + ' (see Events)' : 'none'}</span><span>Seed</span><span>${esc(r.seed)}</span><span>Platform mode</span><span>${esc(r.mode)}</span><span>Ended</span><span>${esc(r.when)}</span>
    ${r.telemetry ? `<span>Telemetry</span><span>CPU average ${r.telemetry.cpuAvg} %, peak ${r.telemetry.cpuPeak} % · RAM peak ${r.telemetry.memPeak} MB</span>` : ''}
    ${r.pausedMs ? `<span>Paused</span><span>${fmtTime(r.pausedMs)} (not counted)</span>` : ''}
    <span>Run Bundle</span><span title="${esc(r.bundle || '')}">${r.bundle ? esc(r.bundle) : 'being saved…'}</span></div>
  ${r.findings?.length ? `<div class="sect sm" data-doc="checks">What the check found</div><ul class="findings">${r.findings.map(f => `<li class="f-${esc(f.kind)}"><span class="badge ${f.kind === 'asset' || f.kind === 'error' ? 'crash' : f.kind === 'warning' ? 'still' : 'info'}">${esc(f.kind)}</span>${f.count > 1 ? `<b>×${f.count}</b> ` : ''}${esc(f.text)}</li>`).join('')}</ul>` : ''}
  ${r.critique ? critiqueHtml(r.critique) : r.files?.critique ? `<button id="repCrit">${ic('sparkles', 14)} Show the AI critique</button>` : ''}`;
  $('#repCrit', el) && ($('#repCrit', el).onclick = async () => { r.critique = await NATIVE.readCritique(r.bundle); refreshPanel('report'); });
  $$('[data-bf]', el).forEach(b => b.onclick = () => openBundleFile(b.dataset.bf));
  $$('[data-qi]', el).forEach(b => b.onclick = () => { S.report = list[+b.dataset.qi]; refreshPanel('report'); });
  $('#repAi', el) && ($('#repAi', el).onclick = () => aiCritique(r));
  $('#repDel', el) && ($('#repDel', el).onclick = (e) => deleteMenu(e.currentTarget, r.bundle, r.files || {}, (res) => {
    if (res.removed === 'all') { r.bundle = ''; r.files = {}; r.deleted = true; } else if (res.files) r.files = { ...res.files, text: 'summary.txt' };
    renderAll();
  }));
}

// ================================================================ running (Milestone 1: pre-flight check, last-run record, quit protection)
// Start Run: the ticked checks, one run each, one after another (a queue). Continue last run: only the check that was interrupted.
async function startRun(opts = {}) {
  if (S.run.active) return stopRun('user');
  const pr = runCheck();
  if (pr.errors.length) { showPanel('run'); return toast(pr.errors[0], 'warn'); }
  if (!opts.force && S.build?.appLike && !(SET.appOk || {})[S.build.path] && !(await appWarning(S.build))) return;
  const list = S.resume ? [S.resume.check || 'monkey'] : checkPlan(S.opts);
  S.queue = { id: Date.now().toString(36), list, i: 0, results: [], seed: S.opts.seed || S.resume?.seed || randomSeed(), ai: S.opts.ai.critique && !!S.ai?.ready, force: !!opts.force, versionOk: false };
  if (list.length > 1) log(`${list.length} checks, one after another: ${list.map(k => CHECK_INFO[k].label).join(' → ')}`);
  return startOne(opts);
}
async function startOne(opts = {}) {
  const q = S.queue, id = q.list[q.i];
  const b = S.build, o = checkOptions(S.opts, id), seed = q.seed, from = S.resume?.elapsed || 0;
  opts = { ...opts, force: opts.force || q.force, versionOk: opts.versionOk || q.versionOk };
  if (q.list.length > 1) log(`Check ${q.i + 1} of ${q.list.length}: ${CHECK_INFO[id].label} (${checkTime(S.opts, id)})`);
  const mode = b.native && o.platformMode !== 'compat' ? 'native' : 'compat';
  if (mode === 'compat') toast(VM_WARNING, 'warn');      // non-blocking: the run goes on
  log(`${from ? 'Continue' : 'Start'} run: ${b.name} · ${mode === 'native' ? 'native' : 'VM / compatibility layer'} · ${durationText(o)}${from ? ' · from ' + fmtTime(from) : ''} · seed ${seed} (value ${seedValue(seed)})`);
  if (mode === 'compat') log(VM_WARNING, 'warn');
  const args = splitArgs(o.launch.args), env = parseEnv(o.launch.env).env;
  if (args.length) log(`Arguments: ${args.map(a => /\s/.test(a) ? `"${a}"` : a).join(' ')}`);
  if (Object.keys(env).length) log(`Environment: ${Object.keys(env).join(', ')}`);
  if (!o.fuzz.on) log('Input fuzzing is off: Colander only launches and watches the game.');
  const record = { status: 'stopped', target: { path: b.path, name: b.name, platform: b.platform, kind: b.kind }, seed, elapsed: from,
    duration: o.duration.mode === 'untilCrash' ? null : o.duration.minutes * 60000, mode, preset: S.preset, options: S.opts, check: id, time: Date.now() };
  if (!NATIVE?.run) return toast('Runs start only in the desktop app', 'warn');
  S.blocked = null; S.events = [];
  const skip = S.resume?.actions || 0;
  record.actions = skip;
  S.run = { active: true, state: 'starting', startedAt: 0, seed, from, record, via: '', actions: skip, errors: 0, check: id, pausedMs: 0, pausedAt: 0 };
  NATIVE.setRunActive(true); renderAll();
  addEvent('info', `${CHECK_INFO[id].label} started · seed ${seed}${from ? ' · continues from ' + fmtTime(from) : ''}`);
  const res = await NATIVE.run.start({ path: b.path, platformMode: o.platformMode, args, env, cwd: o.launch.cwd,
    durationMs: record.duration, resumeFrom: from, fuzz: o.fuzz, seed: seedValue(seed), seedText: seed, skip, hangSeconds: o.hang.timeout, capture: o.capture, options: o, screen: o.launch.screen, force: !!opts.force,
    preview: isShown('preview') && !SET.previewTextOnly, projectMode: o.launch.projectMode,
    check: id, queue: { n: q.i + 1, of: q.list.length, id: q.id }, leak: { mbPerMin: S.opts.checkCfg.leakMbPerMin, minGrowth: 50 }, notify: q.i === q.list.length - 1 && !q.ai, versionOk: !!opts.versionOk });
  const idle = () => { S.run = { active: false, startedAt: 0, seed: '', state: 'idle' }; NATIVE.setRunActive(false); };
  if (!res.ok && (res.versionWarn || res.versionBlock)) {
    idle(); S.queue = null; S.events.pop(); renderAll();
    if (res.versionBlock) { await choose('This editor can’t open the project', `${esc(res.why)}`, [['setup', 'Choose another editor…'], ['ok', 'OK', true]]).then(c => c === 'setup' && projectSetup()); return; }
    const c = await choose('The editor and the project have different versions', esc(res.why), [['setup', 'Choose another editor…'], ['cancel', 'Cancel'], ['go', 'Start anyway', true]]);
    if (c === 'setup') projectSetup();
    if (c === 'go') { S.queue = q; q.versionOk = true; startOne({ ...opts, versionOk: true }); }
    return;
  }
  if (!res.ok && res.alreadyRunning) {
    idle(); S.events.pop(); renderAll();
    const c = await choose(`${res.name} is already open`, `Colander starts its own copy of the program. Programs that allow only one copy (Spatula and most Electron apps) hand over to the open copy and close at once, so the test would end after a second, and random input could reach your open work.<br><br><b>Save your work in ${esc(res.name)}, close it, then press Start Run again.</b>`,
      [['cancel', 'OK, I’ll close it'], ['force', 'Start anyway']]);
    if (c === 'force') { q.force = true; startOne({ ...opts, force: true }); } else S.queue = null;
    return;
  }
  if (!res.ok) {
    idle(); S.queue = null;
    S.blocked = { why: res.why, missing: res.missing || [] };
    log(res.why, 'warn'); for (const m of res.missing || []) log('  · ' + m, 'warn');
    addEvent('failed', res.why); renderAll(); showPanel('run');
    if (res.missing?.length) {
      const found = (res.layers || []).filter(l => l.found).map(l => l.name);
      const c = await choose('This build can’t run on this computer yet', `${esc(res.why)}<ul>${res.missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul>${found.length ? `Installed here: ${esc(found.join(', '))}.` : 'No compatibility layer or virtual machine was found.'}`,
        [['prefs', 'Preferences…'], ['ok', 'OK', true]]);
      if (c === 'prefs') openPrefs();
    } else toast(res.why, 'warn');
    return;
  }
  S.run.via = res.project ? `${b.kindLabel} in its editor${res.headless ? ' (headless)' : ''}` : res.how === 'native' ? 'Native (' + b.platformName + ')' : res.layer.name;
  lastFrame = ''; if (isShown('preview') && !SET.previewTextOnly && !res.headless) showPanel('preview');
  saveLastRun({ ...record, status: 'interrupted' });        // if Colander itself goes away, the run counts as interrupted
  if (o.fuzz.on && q.i === 0) toast(`Stop anytime with Ctrl+Alt+S${S.info.host === 'windows' && o.fuzz.onUser === 'stop' ? ', or just move your mouse or press a key' : ''} · pause with Ctrl+Alt+P.`);
  renderAll();
}
// everything the launcher reports
function onRunEvent(ev) {
  const r = S.run;
  if (ev.type === 'out' || ev.type === 'err') {
    log(ev.text, ev.type);
    // lines that look like errors are listed in Events (the first 30), the rest are counted
    if (r.active && ERROR_LINE.test(ev.text)) { r.errors = (r.errors || 0) + 1; if (r.errors <= 30) addEvent('error', ev.text.slice(0, 300)); else if (r.errors === 31) addEvent('error', 'More error lines: see the Console.'); }
    return;
  }
  if (ev.type === 'progress') { if (r.active) { r.actions = ev.actions; r.stats = ev.stats; const el = $('#runActions'); if (el) el.textContent = actionsText(r); } return; }
  if (ev.type === 'still') { log(ev.text, 'warn'); addEvent('still', ev.text); return; }
  if (ev.type === 'telemetry') { if (r.active) { r.tele = ev; const el = $('#runTele'); if (el) el.textContent = `CPU ${ev.cpu} % · RAM ${ev.mem} MB`; } return; }
  if (ev.type === 'bundle') return gotBundle(ev);
  if (ev.type === 'paused') { if (r.active) { r.pausedMs = ev.pausedMs; r.pausedAt = ev.paused ? Date.now() : 0; addEvent(ev.paused ? 'paused' : 'resumed', ev.paused ? 'Paused: no input, the clock stops' : 'Resumed'); log(ev.paused ? 'Paused: no input until you resume (Ctrl+Alt+P or Resume).' : 'Resumed.'); renderAll(); } return; }
  if (ev.type === 'ai-status') { S.ai = ev; renderAll(); return; }
  if (ev.type === 'engine-found') { S.onEngineFound?.(ev); return; }
  if (ev.type === 'critique') { gotCritique(ev.dir, ev.critique); return; }
  if (ev.type === 'frame') { lastFrame = ev.jpg; const img = $('#pvImg'); if (img) img.src = 'data:image/jpeg;base64,' + ev.jpg; else if ($('#pvEmpty')) refreshPanel('preview'); return; }
  if (ev.type === 'fullscreen') { log(ev.text, 'warn'); addEvent('fullscreen', ev.text); toast(ev.text, 'warn'); return; }
  if (ev.type === 'freeze' || ev.type === 'crash') { log((ev.type === 'freeze' ? 'Freeze: ' : 'Crash: ') + ev.text, 'warn'); addEvent(ev.type, ev.text[0].toUpperCase() + ev.text.slice(1)); return; }
  if (ev.type === 'info' || ev.type === 'warn') return log(ev.text, ev.type === 'warn' ? 'warn' : 'col');
  if (ev.type === 'state') { if (!r.active) return; r.state = ev.state; if (ev.startedAt) r.startedAt = ev.startedAt; if (ev.state === 'running') addEvent('info', 'The game is running'); renderAll(); return; }
  if (ev.type === 'end') endRun(ev);
}
// the Run Bundle is finished a moment after the run ends (video closed, last picture, summary)
function gotBundle(ev) {
  log(`Run Bundle saved: ${ev.dir}`);
  if (S.report) { S.report.bundle = ev.dir; S.report.files = ev.files || {}; S.report.telemetry = ev.telemetry; }
  if (S.lastRun) saveLastRun({ ...S.lastRun, bundle: ev.dir });
  if (bundleDone) { bundleDone(); bundleDone = null; }
  if (isShown('bundles')) refreshBundles();
  queueAfterBundle();
  renderAll();
}
let bundleDone = null;
async function openBundleFile(kind) {
  const r = S.report; if (!r?.bundle || !NATIVE) return;
  const res = kind === 'folder' ? await NATIVE.openPath(r.bundle) : await NATIVE.openFile(r.bundle, r.files?.[kind] || '');
  if (res) toast(res === 'missing' ? 'That file is no longer in the Run Bundle (moved or deleted?)' : 'Could not open it: ' + res, 'warn');
}
const ERROR_LINE = /(exception\b|\bfatal\b|assert(ion)? failed|\bpanic(ked)?\b|segmentation fault|stack ?trace|\bunhandled\b|\bcrash(ed)?\b|\berror\s*:)/i;
const actionsText = (r) => `${(r.actions || 0).toLocaleString()} actions sent${r.stats?.skipped ? ` · ${r.stats.skipped} skipped (game not in front)` : ''}`;
function endRun(ev) {
  const r = S.run, rec = r.record || S.lastRun || {}, elapsed = (r.from || 0) + (ev.ranMs || 0);
  const result = ev.result || (ev.reason === 'failed' ? 'failed' : ev.reason === 'freeze' ? 'freeze' : ev.reason === 'crash' ? 'crash' : ev.reason === 'exited' ? ((ev.code === 0 && !ev.signal) ? 'exit' : 'crash') : 'pass');
  const summary = result === 'issues' ? 'issues found: ' + ev.problem : { done: 'every sweep input was sent and the game survived', timeout: 'time is up, the game was still running', user: 'stopped by you', quit: 'stopped because Colander closed', exited: ev.problem ? 'the program ' + ev.problem : ev.code === 0 && !ev.signal ? 'the game closed by itself' : 'the game ended with an error',
    failed: ev.failed || 'the game could not start', freeze: 'the game froze: ' + ev.problem, crash: 'the game crashed: ' + ev.problem }[ev.reason] || '';
  addEvent(result, `${summary[0].toUpperCase() + summary.slice(1)} · ${ev.exit} · ${fmtTime(ev.ranMs || 0)}`);
  log(`Run ended: ${summary} (${ev.exit}) after ${fmtTime(ev.ranMs || 0)}.`, result === 'crash' || result === 'failed' ? 'warn' : 'col');
  S.report = { result, summary, build: rec.target?.name || S.build?.name || '', duration: elapsed, from: r.from || 0, exit: ev.exit, seed: rec.seed || r.seed, mode: r.via || rec.mode, when: new Date().toLocaleString(), bundle: '',
    actions: ev.actions || r.actions || 0, firstAction: rec.actions || 0, errors: r.errors || 0, stats: r.stats || null,
    check: ev.check || r.check || '', findings: ev.findings || [], memory: ev.memory || null, sweep: ev.sweep || null, pausedMs: ev.pausedMs || 0, critique: null };
  const status = { user: 'stopped', quit: 'interrupted', timeout: 'finished', done: 'finished', exited: 'ended', failed: 'ended', freeze: 'ended', crash: 'ended' }[ev.reason] || 'stopped';
  // the queue: the next check starts when this one's Run Bundle is finished (gotBundle); Stop, quit or a failed start end the queue
  const q = S.queue;
  if (q) {
    q.results.push(S.report);
    q.next = !['user', 'quit', 'failed'].includes(ev.reason) && q.i + 1 < q.list.length;
    if (!q.next && q.i + 1 < q.list.length) { const left = q.list.slice(q.i + 1).map(k => CHECK_INFO[k].label); log(`Skipped ${left.length === 1 ? 'the last check' : `the other ${left.length} checks`}: ${left.join(', ')}.`, 'warn'); }
  }
  if (rec.target) saveLastRun({ ...rec, status, elapsed, actions: ev.actions || r.actions || 0, result, exit: ev.exit, problem: ev.problem || '', time: Date.now() });
  S.run = { active: false, startedAt: 0, seed: '', state: 'idle' }; S.resume = null; NATIVE?.setRunActive(false);
  if (runEnded) { runEnded(); runEnded = null; }
  if (q?.next) toast(`${CHECK_INFO[S.report.check]?.label || 'Check'}: ${result}. Next: ${CHECK_INFO[q.list[q.i + 1]].label}…`, BAD.has(result) ? 'warn' : '');
  else {
    toast(result === 'crash' ? `The game ended with an error (${ev.exit})` : result === 'failed' ? (ev.failed || 'The game could not start') : `Run ended: ${summary}`, BAD.has(result) ? 'warn' : '');
    if (isShown('report')) showPanel('report');
    if (!q?.ai) chime((q?.results || [S.report]).some(x => BAD.has(x.result)));
  }
  renderAll();
}
const BAD = new Set(['crash', 'freeze', 'failed', 'issues']);
// after a check's Run Bundle is saved: the next check, or the end of the queue (and the optional AI critique)
function queueAfterBundle() {
  const q = S.queue; if (!q) return;
  if (q.next) { q.next = false; q.i++; setTimeout(() => { if (S.queue === q && !S.run.active) startOne(); }, 1500); return; }
  S.lastQueue = q; S.queue = null;
  if (q.results.length > 1) { const bad = q.results.filter(x => BAD.has(x.result)); log(`All checks done: ${q.results.map(x => `${CHECK_INFO[x.check]?.label || x.check} ${x.result}`).join(' · ')}`, bad.length ? 'warn' : 'col'); }
  if (q.ai) aiCritique(pickForCritique(q.results)).finally(() => chime(q.results.some(x => BAD.has(x.result))));
  renderAll();
}
// the run with the most to look at: real play (monkey, soak, sweep…) with a video
const pickForCritique = (list) => [...list].filter(x => x.bundle).sort((a, b) => ['monkey', 'soak', 'sweep', 'leak', 'audit', 'smoke'].indexOf(a.check || 'monkey') - ['monkey', 'soak', 'sweep', 'leak', 'audit', 'smoke'].indexOf(b.check || 'monkey') || (b.files?.video ? 1 : 0) - (a.files?.video ? 1 : 0))[0];
async function aiCritique(rep = S.report) {
  if (!rep?.bundle || !NATIVE?.aiCritique) return;
  if (!S.ai?.ready) return toast('AI critique needs an OpenRouter key or a Claude connection (Preferences › AI testing)', 'warn');
  rep.critiqueState = 'working'; renderAll(); log(`AI critique of ${rep.bundle.split(/[\\/]/).pop()}…`);
  const r = await NATIVE.aiCritique(rep.bundle);
  if (!r.ok) { rep.critiqueState = ''; log('AI critique: ' + r.why, 'warn'); toast(r.why, 'warn'); renderAll(); return; }
  if (r.pending) { rep.critiqueState = 'waiting'; log('Waiting for Claude: in Claude Code, ask “Critique my latest Colander run”.'); toast('Ask Claude: “Critique my latest Colander run”'); renderAll(); return; }
  gotCritique(rep.bundle, r.critique);
}
function gotCritique(dir, c) {
  for (const rep of [S.report, ...(S.lastQueue?.results || [])]) if (rep && rep.bundle === dir) { rep.critique = c; rep.critiqueState = ''; }
  log(`AI critique saved in ${dir.split(/[\\/]/).pop()} (ai-critique.md). It is an AI opinion: check it with people.`);
  if (S.report?.bundle !== dir) { const q = S.lastQueue?.results.find(x => x.bundle === dir); if (q) S.report = q; }
  if (isShown('bundles')) refreshBundles();
  if (S.report?.bundle === dir) { toast('AI critique ready in the Report (an opinion, not a measurement)'); showPanel('report'); }
  else toast(`AI critique saved for ${dir.split(/[\\/]/).pop()}: open it from the Run Bundles panel`);
  renderAll();
}
function addEvent(type, text) { S.events.push({ time: new Date().toTimeString().slice(0, 8), type, text }); if (isShown('events')) refreshPanel('events'); }
let runEnded = null;
// Before the first run of a program that works with files (Blender, an Electron app…): say plainly what random input can do
function appWarning(b) {
  return new Promise((res) => {
    const m = $('#askModal'); m.classList.add('open');
    const what = b.appLike === 'electron' ? 'an application (built with Electron, like the Kitchen tools)' : 'an application that works with files';
    m.innerHTML = `<div class="mini wide" data-doc="apps"><b>${esc(b.name)} looks like ${what}, not a game</b>
      <div class="muted">Random input clicks menus and presses keys. Colander blocks save / open / new / print shortcuts, never switches your keyboard layout, and closes Save and Open dialogs without choosing anything, but a click on <b>File › Save</b> or a recent file in the program’s own menus can still open or change your files.</div>
      <div class="box"><b>Before you start</b><ul style="margin:4px 0 0;padding-left:18px">
        <li>Close ${esc(b.name)} if it is open, and save your work.</li>
        <li>Test with <b>copies</b> of your files, a fresh project, or a separate Windows user / a virtual machine.</li>
        <li>Stop anytime with <b>Ctrl+Alt+S</b>${S.info.host === 'windows' ? ', or by moving your mouse' : ''}.</li></ul></div>
      <label class="ck"><input type="checkbox" id="awNo"> Don’t ask again for this program</label>
      <div class="row end"><button data-r="cancel">Cancel</button><button class="primary" data-r="go">I understand, start</button></div></div>`;
    const done = (v) => { if (v && $('#awNo', m).checked) setSetting('appOk', { ...(SET.appOk || {}), [b.path]: true }); m.classList.remove('open'); m.innerHTML = ''; res(v); };
    $$('[data-r]', m).forEach(x => x.onclick = () => done(x.dataset.r === 'go'));
    m.onkeydown = (e) => { if (e.key === 'Escape') done(false); };
  });
}
// a soft two-note chime when a run ends (made with Web Audio: no sound file)
function chime(bad) {
  if (SET.notifySound === false) return;
  try {
    const a = new AudioContext(), t = a.currentTime;
    (bad ? [660, 440] : [660, 880]).forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(a.destination);
      g.gain.setValueAtTime(0.0001, t + i * 0.18); g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.5); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.55); });
    setTimeout(() => a.close(), 1500);
  } catch { }
}
// Stop: the launcher closes the game (forcefully after 3 s); resolves when the run has ended (or after 8 s)
function stopRun(why = 'user') {
  if (!S.run.active) return Promise.resolve();
  const done = new Promise((res) => { runEnded = res; setTimeout(res, 8000); });
  if (S.run.state !== 'stopping') { S.run.state = 'stopping'; renderAll(); NATIVE?.run?.stop(why); }
  if (!NATIVE?.run) endRun({ reason: why, code: null, signal: null, exit: 'stopped', ranMs: 0 });
  return done;
}
function saveLastRun(r) {
  S.lastRun = r;
  if (NATIVE) NATIVE.setLastRun(r); else try { localStorage.setItem('colander-lastrun', JSON.stringify(r)); } catch { }
  renderRecover();
}
// the run's clock: paused time doesn't count
function runElapsed(r) { return r.startedAt ? Date.now() - r.startedAt - (r.pausedMs || 0) - (r.pausedAt ? Date.now() - r.pausedAt : 0) + (r.from || 0) : (r.from || 0); }
setInterval(() => { if (!S.run.active || !S.run.startedAt) return; const t = $('#runTimer'); if (t) t.textContent = fmtTime(runElapsed(S.run)); }, 250);
async function pauseRun(on) {
  if (!S.run.active || !NATIVE?.runPause) return;
  if (!(await NATIVE.runPause(on))) toast(on ? 'Pause works once the game is running' : 'The run is not paused', 'warn');
}
// while a run is going, the last-run record follows it, so a crash of Colander itself loses at most 5 seconds
setInterval(() => { const r = S.run; if (r.active && r.startedAt && r.record && r.state === 'running') saveLastRun({ ...r.record, status: 'interrupted', elapsed: runElapsed(r), actions: r.actions || 0, time: Date.now() }); }, 5000);

// ---- quit while a run is going
async function requestClose() {
  if (S.run.active) {
    const r = await choose('A test run is still in progress. Are you sure you want to quit?',
      'Stop &amp; Quit ends the game cleanly, releases every key and mouse button Colander is holding, and keeps this run as the last run, so you can continue it next time.',
      [['cancel', 'Cancel'], ['stop', 'Stop & Quit', true]]);
    if (r !== 'stop') return;
    const saved = new Promise((res) => { bundleDone = res; setTimeout(res, 12000); });
    await stopRun('quit'); await saved;
  }
  clearTimeout(persistT); setSetting('opts', S.opts); setSetting('preset', S.preset); setSetting('build', S.build?.ok ? S.build.path : undefined);
  if (NATIVE) NATIVE.closeNow(); else toast('Close the browser tab to quit');
}

// ================================================================ last-run recovery
function renderRecover() {
  const bar = $('#recoverBar'), r = S.lastRun;
  if (!r || !['interrupted', 'stopped', 'ended'].includes(r.status) || S.run.active) { bar.hidden = true; return; }
  const ago = timeAgo(r.time || Date.parse(r.saved) || Date.now());
  bar.hidden = false;
  bar.innerHTML = `${ic('history', 16)}<span><b>Last run ${r.status === 'interrupted' ? 'was interrupted' : r.status === 'ended' ? ({ crash: 'crashed', freeze: 'froze', failed: 'could not start' }[r.result] || 'ended by itself') : 'was stopped'}</b> ${esc(ago)}: ${esc(r.target?.name || 'unknown build')} · seed ${esc(r.seed)} · ${fmtTime(r.elapsed || 0)}${r.duration ? ' of ' + fmtTime(r.duration) : ''}</span><span class="grow"></span>
    ${r.status !== 'ended' ? `<button class="primary" id="recContinue" title="Load that build and its options and continue from where it stopped">${ic('circle-play', 14)} Continue last run</button>` : ''}
    <button id="recRerun" title="Load that build and its options and run again from the start with the same seed">${ic('rotate-ccw', 14)} Re-run same seed</button>
    <button class="ghost" id="recX" title="Forget the last run">${ic('x', 14)}</button>`;
  $('#recContinue') && ($('#recContinue').onclick = () => recoverLastRun(true)); $('#recRerun').onclick = () => recoverLastRun(false);
  $('#recX').onclick = () => { if (NATIVE) NATIVE.setLastRun(null); else localStorage.removeItem('colander-lastrun'); S.lastRun = null; renderRecover(); };
}
function timeAgo(t) { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; }
async function recoverLastRun(cont) {
  const r = S.lastRun; if (!r) return toast('There is no last run to recover');
  closeSplash();
  checkpoint(true);
  S.opts = normalize({ ...r.options, seed: String(r.seed || '') }); S.preset = r.preset || 'Standard';
  const ok = r.target?.path && await loadBuild(r.target.path, { quiet: true, undoable: false });
  if (!ok) { S.build = null; toast(`The build of the last run (${r.target?.name || '?'}) was not found. Its options and seed are loaded: drop the build again.`, 'warn'); }
  const left = r.duration ? r.duration - (r.elapsed || 0) : Infinity;
  S.resume = cont && r.status !== 'ended' && r.elapsed > 0 && left > 1000 ? { elapsed: r.elapsed, actions: r.actions || 0, check: r.check || 'monkey', seed: String(r.seed || '') } : null;
  if (cont && r.duration && left <= 1000) toast('That run had already reached its end: it will start again from the beginning with the same seed');
  persist(); renderAll(); showPanel('run');
  log(`${cont ? 'Recovered the last run' : 'Loaded the last run to run again'}: seed ${r.seed}${S.resume ? `, continues from ${fmtTime(S.resume.elapsed)} and input action ${S.resume.actions}` : ''}`);
}

// ================================================================ top bar, menus, workspaces
function updateTop() {
  const pr = runCheck(), pill = $('#runPill');
  pill.className = 'pill ' + (S.run.active ? 'running' : pr.errors.length ? 'blocked' : 'ready');
  pill.textContent = S.run.active ? (S.run.state === 'stopping' ? 'Stopping…' : 'Running') : pr.errors.length ? (S.build ? 'Check options' : 'No build') : 'Ready';
  pill.title = S.run.active ? 'A run is going' : pr.errors[0] || 'Everything is set: press Start Run (Space)';
  $('#buildName').textContent = S.build ? S.build.name : '';
  $('#viewModeBtn').textContent = SET.view === 'advanced' ? 'Advanced' : 'Simple';
  const mc = S.ai?.mcp || {};
  K.setClaudeState(!mc.enabled ? 'off' : mc.connected ? 'on' : 'waiting');   // the dot on the suite's shared Claude button
  document.title = (S.run.active ? '● ' : '') + (S.build ? S.build.name + ' — ' : '') + 'Colander';
  NATIVE?.setTitle(document.title);
  const st = $('#status');
  st.innerHTML = S.ws === 'theme' ? '<span>Pick a theme or change any colour · Done goes back to Main · themes are .uitheme files shared with the other Kitchen programs</span>'
    : `<span>Ctrl+O open build</span><span class="sep">·</span><span>Space start / stop</span><span class="sep">·</span><span>Ctrl+Z undo</span><span class="sep">·</span><span>drag panel tabs to rearrange</span><span class="sep">·</span><span>F1 manual</span><span class="grow"></span><span>${esc(S.info.hostName || PLATFORM[S.info.host])} · Colander ${VERSION}</span>`;
}
function renderAll() { document.body.classList.toggle('running', S.run.active); renderDocks(); updateTop(); renderRecover(); if (S.run.active) syncPreview(); }

function useWorkspace(ws) {
  S.ws = ws; closeMenus();
  $$('#wsTabs button').forEach(b => b.classList.toggle('on', b.dataset.ws === ws));
  $('#mainWS').classList.toggle('on', ws === 'main'); $('#themeWS').classList.toggle('on', ws === 'theme');
  if (ws === 'theme') renderTheme($('#themePanel'), () => useWorkspace('main'));
  updateTop();
}
function setView(v) { setSetting('view', v); document.body.classList.toggle('advanced', v === 'advanced'); renderAll(); }

function fileMenu(btn) {
  const rec = (SET.recent || []).slice(0, 8);
  menuAt(btn, [
    ['Open build…', chooseBuild, 'Ctrl+O', false, false, 'folder-open'],
    ...rec.map(r => [r.name + '   ' + shortPath(r.path), () => loadBuild(r.path), '', false, false, platIcon(r.platform)]),
    rec.length ? ['Clear recent builds', () => setSetting('recent', []), '', false, false, 'trash-2'] : null,
    null,
    ['New run setup', newSetup, 'Ctrl+N', false, false, 'plus'],
    ['Remove build', clearBuild, '', !S.build, false, 'x'],
    null,
    ['Open Run Bundles folder', () => openFolder(S.opts.capture.outDir || defaultOut()), '', !NATIVE, false, 'folder'],
    ['Open data folder', () => NATIVE?.openDataDir(), '', !NATIVE, false, 'folder'],
    ['Preferences…', openPrefs, 'Ctrl+,', false, false, 'settings'],
    null,
    ['Quit', requestClose, 'Ctrl+Q', false, false, 'log-out']].filter((x, i, a) => !(x === null && a[i - 1] === null)));
}
const shortPath = (p) => { const s = String(p).split(/[\\/]/); return s.length > 3 ? '…/' + s.slice(-3, -1).join('/') : s.slice(0, -1).join('/'); };
function appMenu(btn) {
  const names = presetNames();
  menuAt(btn, [
    [S.run.active ? 'Stop run' : 'Start run', startRun, 'Space', !S.run.active && runCheck().errors.length > 0, false, S.run.active ? 'square' : 'play'],
    ['Recover / Continue last run', () => recoverLastRun(true), '', !S.lastRun, false, 'history'],
    ['Re-run last run (same seed)', () => recoverLastRun(false), '', !S.lastRun, false, 'rotate-ccw'],
    null,
    ['Random seed (keep it)', () => setOpts(o => { o.seed = randomSeed(); }, { force: true }), '', false, false, 'dice-5'],
    ['New random seed every run', () => setOpts(o => { o.seed = ''; }, { force: true }), '', !S.opts.seed, false, 'refresh-cw'],
    null,
    ...names.map(n => [n, () => pickPreset(n), '', false, n === S.preset, '']),
    null,
    ['Save options as preset…', savePreset, 'Ctrl+S', false, false, 'save'],
    ['Delete a preset…', deletePreset, '', !Object.keys(SET.presets || {}).length, false, 'trash-2']]);
}
function viewMenu(btn) {
  menuAt(btn, [
    ['Simple view', () => setView('simple'), '', false, SET.view !== 'advanced', ''],
    ['Advanced view', () => setView('advanced'), '', false, SET.view === 'advanced', ''],
    null,
    ['Start window', openSplash, '', false, false, 'app-window'],
    ['Clear console', clearConsole, '', false, false, 'trash-2'],
    ['Manual', () => openDocs(), 'F1', false, false, 'circle-help']]);
}
function windowMenu(btn) {
  menuAt(btn, [...panelIds().map(id => [panelTitle(id), () => togglePanel(id), '', false, isShown(id), '']), null,
    ['Reset panels', () => { resetLayout(); toast('Panels are back in their default places'); }, '', false, false, 'rotate-ccw']]);
}
function workspaceMenu(btn) {
  menuAt(btn, [
    ['Main', () => useWorkspace('main'), '', false, S.ws === 'main', ''],
    ['Customize Theme', () => useWorkspace('theme'), '', false, S.ws === 'theme', ''],
    null,
    ['Reset layout', () => { resetLayout(); toast('Layout reset'); }, '', false, false, 'rotate-ccw'],
    ['Take the tour', () => startTour(tourCtx), '', false, false, 'compass']]);
}
function newSetup() {
  checkpoint(true); S.build = null; S.resume = null; S.preset = 'Standard'; S.opts = presetOpts('Standard'); persist(); renderAll(); toast('New run setup (Ctrl+Z brings the old one back)');
}

// ================================================================ start window, welcome, preferences
function openSplash() {
  const m = $('#splash'), rec = (SET.recent || []).slice(0, 8), lr = S.lastRun && ['interrupted', 'stopped', 'ended'].includes(S.lastRun.status) ? S.lastRun : null;
  m.innerHTML = `<div class="splash"><div class="left"><img src="assets/logo.svg" alt=""><h1>Colander</h1><div class="ver">${VERSION} · finds the holes in your build</div>
      <div class="col" style="margin-top:14px"><button class="primary" id="spOpen">${ic('folder-open', 15)} Choose build…</button>
      ${lr ? `<button id="spRecover" title="${esc(lr.target?.name || '')} · seed ${esc(lr.seed)}">${ic('history', 15)} Recover last run</button>` : ''}
      <button id="spTour">${ic('compass', 15)} Take the tour</button><button id="spDocs">${ic('circle-help', 15)} Manual</button></div></div>
    <div class="right"><div class="drop" id="spDrop">${ic('upload', 28, 'class="ic big-ic"')}<div><b>Drop your game</b><span>exported game or its folder · Godot / Unreal project folder</span><a data-howto>How do I test my Godot or Unreal game?</a></div></div>
      <div class="muted">Recent builds</div>
      <div class="recent">${rec.length ? rec.map((r, i) => `<button data-r="${i}" title="${esc(r.path)}">${ic(platIcon(r.platform), 15)}<span class="n">${esc(r.name)}</span><span class="p">\u200e${esc(r.path)}</span></button>`).join('') : '<span class="muted tiny">Builds you test appear here.</span>'}</div>
      <div class="foot"><label class="ck"><input type="checkbox" id="spShow" ${SET.splash !== false ? 'checked' : ''}> Show this window at startup</label><button id="spClose">Close</button></div></div></div>`;
  m.classList.add('open');
  $('#spOpen').onclick = () => { closeSplash(); chooseBuild(); }; $('#spDrop').onclick = (e) => { closeSplash(); if (e.target.closest('[data-howto]')) openDocs('engine-howto'); else chooseBuild(); };
  $('#spRecover') && ($('#spRecover').onclick = () => recoverLastRun(true));
  $('#spTour').onclick = () => { closeSplash(); startTour(tourCtx); }; $('#spDocs').onclick = () => { closeSplash(); openDocs(); };
  $('#spClose').onclick = closeSplash; $('#spShow').onchange = (e) => setSetting('splash', e.target.checked);
  $$('[data-r]', m).forEach(b => b.onclick = () => { closeSplash(); loadBuild(rec[+b.dataset.r].path); });
  m.onkeydown = (e) => { if (e.key === 'Escape') closeSplash(); };
  m.onmousedown = (e) => { if (e.target === m) closeSplash(); };
  setTimeout(() => $('#spOpen')?.focus(), 30);
}
function closeSplash() { const m = $('#splash'); m.classList.remove('open'); m.innerHTML = ''; }
function welcome() {
  return new Promise((res) => {
    const m = $('#askModal'); m.classList.add('open');
    m.innerHTML = `<div class="mini"><b>Welcome to Colander</b><div class="muted">Drop a game build, pick a preset, press Start Run: Colander launches it, presses random keys and clicks inside its window, and keeps the video, the log and a summary of every crash or freeze. No AI, no cloud, nothing leaves this computer.</div>
      ${NATIVE && S.info.host === 'windows' ? `<label class="ck"><input type="checkbox" id="wDesk" checked> Put a Colander shortcut on the desktop</label>
      <label class="ck"><input type="checkbox" id="wTheme"> Open theme files (.uitheme) with Colander</label>` : ''}
      <div class="row end"><button class="primary" id="wOk">Start</button></div></div>`;
    $('#wOk').focus();
    $('#wOk').onclick = async () => {
      const desk = $('#wDesk')?.checked, th = $('#wTheme')?.checked;
      m.classList.remove('open'); m.innerHTML = '';
      if (desk) { const r = await NATIVE.desktopShortcut(true); if (!r.ok) toast('Desktop shortcut: ' + r.why, 'warn'); }
      if (th) { const r = await NATIVE.registerThemeFiles(); if (!r.ok) toast('File association: ' + r.why, 'warn'); }
      NATIVE?.firstRunDone({ desktopShortcut: !!desk, uitheme: !!th }); res();
    };
  });
}
let PREF_TAB = 'general';   // the Preferences section shown last
async function openPrefs(focus = '') {
  const m = $('#askModal'); m.classList.add('open');
  const desk = NATIVE && S.info.host === 'windows' ? await NATIVE.desktopShortcut(false) : null;
  if (NATIVE?.aiStatus) S.ai = await NATIVE.aiStatus();
  const ai = S.ai || {}, eng = S.engines || {};
  const engRow = (k, label, ph) => { const e = eng[k] || {}, fav = (SET.engines || {})[k] || '', found = (e.list || []).filter(c => c.path !== fav).slice(0, 4), v = S.engineVer?.[fav];
    return `<div class="f"><span>${label}</span><div class="row"><input id="p${k}" readonly value="${esc(fav)}" placeholder="${ph}" style="flex:1"><button data-eng="${k}" title="Choose it yourself">${ic('folder-open', 14)}</button></div></div>
    ${fav ? `<div class="hint" style="margin:-2px 0 2px">${fav && e.favouriteOk === false ? `${ic('circle-x', 12)} This ${label.toLowerCase()} is no longer there: pick one below or choose it again.` : v?.version ? `${ic('circle-check', 12)} Favourite · version ${esc(v.version)}` : 'Favourite'}</div>` : ''}
    ${found.length ? `<div class="hint" style="margin:0 0 4px">Found: ${found.map((c, i) => `<button class="link" data-use="${k}:${i}" title="${esc(c.path)}">${esc(c.label)}${c.version ? '' : ''}</button>`).join(' · ')}</div>` : e.list ? `<div class="hint" style="margin:0 0 4px">None found on this computer.</div>` : ''}`; };
  const aiSect = NATIVE ? `<div class="sect sm" id="prefAi" data-doc="ai-testing">${ic('sparkles', 14)} AI testing (optional)</div>
    <div class="callout info">${ic('info', 15)}<div>Colander’s checks never use AI. Only the optional <b>AI playtest critique</b> does, and only after you add an OpenRouter key or connect Claude. Everything it says is a <b>predictive AI opinion</b>: take it with a grain of salt and get human review before big changes. It sends a few frames, the end of the log and the run summary to the provider you choose.</div></div>
    <div class="f"><span>Critique with</span><span class="seg"><button data-aip="openrouter" class="${ai.provider === 'openrouter' ? 'on' : ''}">OpenRouter</button><button data-aip="claude" class="${ai.provider === 'claude' ? 'on' : ''}">Claude (MCP)</button></span></div>
    <div class="f"><span>OpenRouter key</span><div class="row"><input id="pAiKey" type="password" placeholder="${ai.hasKey ? 'saved (encrypted) - type to change' : 'sk-or-… (openrouter.ai › Keys)'}" style="flex:1"><button id="pAiKeySave">Save</button>${ai.hasKey ? `<button id="pAiKeyX" title="Remove the saved key">${ic('x', 14)}</button>` : ''}</div></div>
    <div class="f"><span>Model</span><div class="row"><input id="pAiModel" list="pAiModels" value="${esc(ai.model || 'openrouter/auto')}" title="An OpenRouter model that reads images. openrouter/auto lets OpenRouter pick one." style="flex:1"><datalist id="pAiModels"></datalist><button id="pAiLoad" ${ai.hasKey ? '' : 'disabled'} title="Load the models that can read images, cheapest first">${ic('refresh-cw', 14)} Models</button></div></div>
    <label class="ck"><input type="checkbox" id="pMcp" ${ai.mcp?.enabled ? 'checked' : ''}> Let Claude Code read my runs and write critiques (MCP on 127.0.0.1:47813, with a token)</label>
    ${ai.mcp?.enabled ? `<div class="hint" style="margin-top:0">${ai.mcp.error ? ic('circle-x', 12) + ' ' + esc(ai.mcp.error) : ai.mcp.connected ? ic('circle-check', 12) + ' Claude is connected.' : 'Waiting for Claude Code. Run this once in a terminal, then start Claude Code:'}</div>
    <div class="row"><div class="cmd" style="flex:1">${esc(ai.mcp.command || '')}</div><button id="pMcpCopy">${ic('copy', 14)} Copy</button></div>
    <div class="hint">Claude can only read Run Bundles and save critiques; it can’t start, stop or delete anything.</div>` : ''}` : '';
  // the suite's shared Preferences frame (packages/suite-core/ui). All sections are built at once and the side tabs
  // only show one, so every control below keeps its wiring; Add-ons (built in) and Plug-ins (installed) are the suite's panes.
  const TABS = [{ id: 'general', label: 'General' }, { id: 'testing', label: 'Testing setup', icon: 'cpu' }, K.languageTab(), { id: 'addons', label: 'Add-ons' }, { id: 'plugins', label: 'Plug-ins' }];
  const tab = focus === 'ai' ? 'addons' : TABS.some(t => t.id === focus) ? focus : PREF_TAB;
  const ui = K.prefs(m, { tabs: TABS, tab, onTab: (t) => showPane(t), body: `<section data-pane="general">
    <div class="sect sm">General</div>
    <label class="ck"><input type="checkbox" id="pSplash" ${SET.splash !== false ? 'checked' : ''}> Show the start window when Colander opens</label>
    <label class="ck"><input type="checkbox" id="pReopen" ${SET.reopenLast !== false ? 'checked' : ''}> Load the last build again when Colander opens</label>
    <label class="ck" data-doc="notifications"><input type="checkbox" id="pSound" ${SET.notifySound !== false ? 'checked' : ''}> Play a sound when a run ends</label>
    <label class="ck" data-doc="notifications"><input type="checkbox" id="pPopup" ${SET.notifyPopup !== false ? 'checked' : ''}> Show a notification and flash the taskbar when a run ends while Colander is in the background</label>
    <label class="ck" data-doc="overlay"><input type="checkbox" id="pOverlay" ${SET.overlay !== false ? 'checked' : ''}> Show “Colander is using your computer” at the top of the screen during a run</label>
    <div class="sect sm">View</div>
    <div class="row"><span class="muted">Options shown</span><span class="seg"><button data-v="simple" class="${SET.view !== 'advanced' ? 'on' : ''}">Simple</button><button data-v="advanced" class="${SET.view === 'advanced' ? 'on' : ''}">Advanced</button></span></div><div class="hint" style="margin-top:0">Advanced adds freeze timeout, edge margin, Esc, video FPS, telemetry interval, working folder and platform mode.</div>
    <div class="sect sm">Run Bundles</div>
    <div class="row"><input id="pOut" readonly value="${esc(S.opts.capture.outDir || defaultOut())}" style="flex:1"><button id="pOutBtn" ${NATIVE ? '' : 'disabled'}>${ic('folder-open', 14)} Choose…</button></div>
    ${NATIVE ? `<div class="sect sm">This computer</div>
    <div class="row wrap">${desk ? `<button id="pDesk" ${desk.exists ? 'disabled' : ''}>${ic('monitor', 14)} ${desk.exists ? 'Desktop shortcut exists' : 'Make a desktop shortcut'}</button><button id="pTheme">${ic('palette', 14)} Open .uitheme files with Colander</button>` : ''}
      <button id="pData">${ic('folder', 14)} Open data folder</button></div>
    <div class="hint">Settings, presets and the last-run record are in ${esc(S.info.data || '')}. Deleting the Colander folder never deletes them.</div>` : ''}
    <div class="sect sm">Help</div>
    <div class="row wrap"><button id="pTour">${ic('compass', 14)} Take the tour again</button><button id="pDocs">${ic('circle-help', 14)} Manual</button></div></section>
    <section data-pane="testing">${NATIVE ? '' : '<div class="hint">Compatibility layers, virtual machines and editors are set up in the desktop app.</div>'}
    ${NATIVE ? `<div class="sect sm" data-doc="compat-layers">Compatibility layers and virtual machines</div>
    <div id="pLayers" class="box muted">Looking for Wine, WSL, VirtualBox, Hyper-V, QEMU, UTM, Parallels…</div>
    <div class="sect sm" data-doc="vm-setup">Virtual machine (VirtualBox)</div>
    <div class="hint" style="margin-top:0">For builds that no compatibility layer can run, or to keep random input inside a throw-away machine. The VM needs the Guest Additions, a user account, and a shared folder that holds your builds.</div>
    <div class="f"><span>VM</span><select id="pVm"><option value="">— none —</option>${SET.vm?.name ? `<option selected>${esc(SET.vm.name)}</option>` : ''}</select></div>
    <div class="f"><span>Guest user</span><input id="pVmUser" value="${esc(SET.vm?.user || '')}" placeholder="the account logged in inside the VM"></div>
    <div class="f"><span>Password</span><div class="row"><input id="pVmPw" type="password" placeholder="${SET.vmHasSecret ? 'saved (encrypted) - type to change' : 'not saved'}" style="flex:1"><button id="pVmPwSave">Save</button></div></div>
    <div class="f"><span>Shared folder</span><div class="row"><input id="pVmHost" readonly value="${esc(SET.vm?.hostRoot || '')}" placeholder="the folder on this computer" style="flex:1"><button id="pVmHostBtn">${ic('folder-open', 14)}</button></div></div>
    <div class="f"><span>Seen in the VM as</span><input id="pVmGuest" value="${esc(SET.vm?.guestRoot || '')}" placeholder="e.g. E:\\Builds or /media/sf_Builds"></div>` : ''}
    ${NATIVE ? `<div class="sect sm" data-doc="projects">Projects (run Godot and Unreal projects without exporting)</div>
    <label class="ck"><input type="checkbox" id="pProj" ${SET.projects ? 'checked' : ''}> Allow dropping a Godot project (project.godot) or an Unreal project (.uproject)</label>
    ${engRow('godot', 'Godot editor', 'Godot_v4…exe (the _console.exe shows the game’s output)')}
    ${engRow('unreal', 'Unreal editor', '…/Engine/Binaries/Win64/UnrealEditor.exe')}
    <div class="row"><button id="pScan">${ic('search', 14)} Scan for editors again</button><span class="hint" style="margin:0">Downloads, Desktop, Program Files, Steam, scoop, winget, the Epic launcher’s list…</span></div>
    <div class="hint" style="margin-top:0">The editor runs the project as a game (Godot: --path; Unreal: -game). Unexported projects start slower (imports, shader compiling) and can differ from the export. On weak or virtual graphics cards use the Low GPU mode, or Headless (no window: only crashes and logs are tested).</div>
    <div class="sect sm" data-doc="gamepad">Virtual gamepad</div><div class="box" id="pPad">${padStatus ? esc(padStatus.text) : 'Checking…'}</div>` : ''}</section>
    <section data-pane="language"></section><section data-pane="addons"></section><section data-pane="plugins"></section>` });
  $('[data-pane=language]', m).appendChild(K.languagePane({ rerender: () => openPrefs('language') }));
  const showPane = (t) => { PREF_TAB = t; $$('[data-pane]', m).forEach(p => (p.hidden = p.dataset.pane !== t)); $$('[data-kptab]', m).forEach(b => b.classList.toggle('on', b.dataset.kptab === t)); };
  $('[data-pane=addons]', m).appendChild(K.addonsPane({ addons: NATIVE ? [{ id: 'ai', name: 'AI playtest critique', icon: 'sparkles', on: !!(S.ai?.provider || S.ai?.mcp?.enabled),
    summary: 'Writes a <b>predictive AI opinion</b> of a run with OpenRouter or Claude Code. Off until you add a key or connect Claude.',
    settings: aiSect.replace(/<div class="sect sm" id="prefAi"[^]*?<\/div>/, '<span id="prefAi"></span>'),
    toggle: async (on) => { if (on) return toast('Pick OpenRouter or Claude below to finish switching it on');
      setSetting('ai', { ...(SET.ai || {}), provider: '' }); if (S.ai?.mcp?.enabled) await NATIVE.mcpEnable(false); S.ai = await NATIVE.aiStatus(); renderAll(); } }] : [] }));
  $('[data-pane=plugins]', m).appendChild(K.pluginsPane({ ...K.suitePluginStore, canInstall: !!NATIVE, rerender: () => openPrefs('plugins'),
    onReload: () => { if (S.run?.active) return toast('Stop the run first', 'warn'); location.reload(); },
    folderNote: 'Plug-ins are JavaScript modules: each exports <code>activate(api)</code> and gets <code>toast</code>, <code>version</code> and Colander’s run events. A plug-in is a <b>.zip</b> or a folder with a <code>plugin.json</code>, or a single <b>.js</b> file. Changes apply after reloading Colander.' }));
  showPane(tab);
  const close = ui.close;
  $('#pSplash').onchange = (e) => setSetting('splash', e.target.checked);
  $('#pReopen').onchange = (e) => setSetting('reopenLast', e.target.checked);
  $('#pSound').onchange = (e) => { setSetting('notifySound', e.target.checked); if (e.target.checked) chime(false); };
  $('#pPopup').onchange = (e) => setSetting('notifyPopup', e.target.checked);
  $('#pOverlay').onchange = (e) => setSetting('overlay', e.target.checked);
  $$('[data-v]', m).forEach(b => b.onclick = () => { setView(b.dataset.v); $$('[data-v]', m).forEach(x => x.classList.toggle('on', x === b)); });
  $('#pOutBtn').onclick = async () => { const p = await NATIVE.dialog({ mode: 'folder', title: 'Folder for Run Bundles', defaultPath: S.opts.capture.outDir || defaultOut() }); if (p) { setOpts(o => { o.capture.outDir = p; }, { force: true }); $('#pOut').value = p; } };
  $('#pDesk') && ($('#pDesk').onclick = async (e) => { const r = await NATIVE.desktopShortcut(true); if (r.ok) { e.target.disabled = true; toast('Desktop shortcut made'); } else toast(r.why, 'warn'); });
  $('#pTheme') && ($('#pTheme').onclick = async () => { const r = await NATIVE.registerThemeFiles(); toast(r.ok ? '.uitheme files now open with Colander' : r.why, r.ok ? '' : 'warn'); });
  $('#pData') && ($('#pData').onclick = () => NATIVE.openDataDir());
  $('#pTour').onclick = () => { close(); startTour(tourCtx); }; $('#pDocs').onclick = () => { close(); openDocs('preferences'); };
  if (NATIVE) {
    wireVmPrefs(m);
    $('#pProj', m).onchange = (e) => { setSetting('projects', e.target.checked); renderAll(); };
    const reopen = () => { close(); openPrefs(PREF_TAB); };
    const setFav = async (k, p) => { setSetting('engines', { ...(SET.engines || {}), [k]: p }); setSetting('projects', true); await scanEngines(true); renderAll(); reopen(); };
    $$('[data-eng]', m).forEach(b => b.onclick = async () => {
      const k = b.dataset.eng, p = await NATIVE.dialog({ title: k === 'godot' ? 'Choose the Godot editor' : 'Choose UnrealEditor.exe (Epic Games › UE_5.x › Engine › Binaries › Win64)', filters: S.info.host === 'windows' ? [{ name: 'Programs and shortcuts', ext: ['exe', 'lnk', 'url'] }] : [] });
      if (!p) return; const exe = await NATIVE.resolveEditor(k, p); if (!exe) return toast('No editor found there', 'warn'); setFav(k, exe);
    });
    $$('[data-use]', m).forEach(b => b.onclick = () => { const [k, i] = b.dataset.use.split(':'); const c = (S.engines[k].list || []).filter(c => c.path !== (SET.engines || {})[k])[+i]; if (c) setFav(k, c.path); });
    $('#pScan', m).onclick = async (e) => { e.currentTarget.disabled = true; await scanEngines(true); reopen(); };
    $$('[data-aip]', m).forEach(b => b.onclick = () => { setSetting('ai', { ...(SET.ai || {}), provider: b.dataset.aip }); NATIVE.aiStatus().then(a => { S.ai = a; renderAll(); reopen(); }); });
    $('#pAiKeySave', m).onclick = async () => { const v = $('#pAiKey', m).value.trim(); if (!v) return toast('Paste the key first', 'warn'); const r = await NATIVE.setAiKey(v); if (!r.ok) return toast(r.why, 'warn'); setSetting('ai', { ...(SET.ai || {}), provider: 'openrouter' }); toast('OpenRouter key saved (encrypted)'); S.ai = await NATIVE.aiStatus(); renderAll(); reopen(); };
    $('#pAiKeyX', m) && ($('#pAiKeyX', m).onclick = async () => { await NATIVE.setAiKey(''); S.ai = await NATIVE.aiStatus(); toast('OpenRouter key removed'); renderAll(); reopen(); });
    $('#pAiModel', m).onchange = (e) => { setSetting('ai', { ...(SET.ai || {}), model: e.target.value.trim() || 'openrouter/auto' }); NATIVE.aiStatus().then(a => { S.ai = a; renderAll(); }); };
    $('#pAiLoad', m).onclick = async (e) => { e.currentTarget.disabled = true; const r = await NATIVE.aiModels(); e.currentTarget.disabled = false; if (!r.ok) return toast(r.why, 'warn'); $('#pAiModels', m).innerHTML = ['openrouter/auto', ...r.list.map(x => x.id)].map(id => `<option value="${esc(id)}">`).join(''); toast(`${r.list.length} models that read images: click the Model box to pick one`); };
    $('#pMcp', m).onchange = async (e) => { S.ai = { ...S.ai, mcp: await NATIVE.mcpEnable(e.target.checked) }; if (e.target.checked && !SET.ai?.provider && !S.ai.hasKey) setSetting('ai', { ...(SET.ai || {}), provider: 'claude' }); S.ai = await NATIVE.aiStatus(); renderAll(); reopen(); };
    $('#pMcpCopy', m) && ($('#pMcpCopy', m).onclick = () => { navigator.clipboard.writeText(S.ai.mcp.command); toast('Command copied: paste it in a terminal'); });
    checkPad().then(() => { const el = $('#pPad', m); if (el && padStatus) el.textContent = padStatus.text; });
  }
}

// the compatibility-layer list and the VirtualBox settings in Preferences
async function wireVmPrefs(m) {
  const saveVm = () => setSetting('vm', { kind: 'virtualbox', name: $('#pVm', m).value, user: $('#pVmUser', m).value.trim(), hostRoot: $('#pVmHost', m).value, guestRoot: $('#pVmGuest', m).value.trim() });
  ['#pVm', '#pVmUser', '#pVmGuest'].forEach(id => $(id, m).onchange = saveVm);
  $('#pVmHostBtn', m).onclick = async () => { const p = await NATIVE.dialog({ mode: 'folder', title: 'The folder shared with the VM' }); if (p) { $('#pVmHost', m).value = p; saveVm(); } };
  $('#pVmPwSave', m).onclick = async () => { const r = await NATIVE.setVmSecret($('#pVmPw', m).value); if (r.ok) { setSetting('vmHasSecret', !!$('#pVmPw', m).value); $('#pVmPw', m).value = ''; $('#pVmPw', m).placeholder = SET.vmHasSecret ? 'saved (encrypted) - type to change' : 'not saved'; toast('VM password saved (encrypted)'); } else toast(r.why, 'warn'); };
  const fill = async () => {
    const box = $('#pLayers', m); if (!box) return; box.innerHTML = 'Looking…';
    const list = await NATIVE.compatDetect(); if (!document.contains(box)) return;
    box.classList.remove('muted');
    box.innerHTML = (list.length ? list.map(l => `<div class="row" style="margin:3px 0">${ic(l.found ? 'circle-check' : 'circle-x', 15, `style="color:var(${l.found ? '--ok' : '--muted'})"`)}<b style="min-width:86px">${esc(l.name)}</b><span class="muted tiny" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${l.found ? esc(l.path) + (l.distros?.length ? ' · ' + esc(l.distros.join(', ')) : '') + (l.vms ? ` · ${l.vms.length} VM${l.vms.length === 1 ? '' : 's'}` : '') : 'not installed'}${l.note ? ' · ' + esc(l.note) : ''}</span></div>`).join('') : '<span class="muted">Nothing to check on this system.</span>')
      + `<div class="row end" style="margin-top:4px"><button id="pLayersRe">${ic('refresh-cw', 13)} Check again</button></div>`;
    $('#pLayersRe', m).onclick = fill;
    const vb = list.find(l => l.id === 'virtualbox'), sel = $('#pVm', m), cur = SET.vm?.name || '';
    if (vb?.vms) sel.innerHTML = `<option value="">— none —</option>` + vb.vms.map(v => `<option ${v.name === cur ? 'selected' : ''}>${esc(v.name)}</option>`).join('') + (cur && !vb.vms.some(v => v.name === cur) ? `<option selected>${esc(cur)}</option>` : '');
  };
  fill();
}

// ================================================================ drag and drop (anywhere on the window)
function wireDrop() {
  let depth = 0;
  const isFiles = (e) => e.dataTransfer?.types?.includes('Files');
  addEventListener('dragenter', (e) => { if (!isFiles(e)) return; e.preventDefault(); depth++; document.body.classList.add('dropping'); });
  addEventListener('dragleave', (e) => { if (!isFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dropping'); });
  addEventListener('dragover', (e) => { if (isFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', async (e) => {
    if (!isFiles(e)) return; e.preventDefault(); depth = 0; document.body.classList.remove('dropping');
    const f = e.dataTransfer.files[0]; if (!f) return;
    closeSplash();
    if (/\.uitheme$|\.json$/i.test(f.name) && !/\.(exe|app)$/i.test(f.name)) { if (await importThemeFile(f) && S.ws === 'theme') useWorkspace('theme'); return; }
    if (NATIVE) { const p = NATIVE.pathForFile(f); if (p && S.onEditorDrop) return S.onEditorDrop(p); if (p) return loadBuild(p); return toast('Could not read the dropped file', 'warn'); }
    const r = browserBuild(f); if (!r.ok) return toast(r.why, 'warn'); checkpoint(true); S.build = r; addRecent(r); log(`Build loaded: ${r.name} (${r.kindLabel})`); persist(); renderAll();
  });
}
async function openPaths(list) {
  for (const f of list || []) {
    if (f.theme) { const text = await NATIVE.readText(f.path); if (text != null) await importThemeFile({ text: async () => text }); }
    else await loadBuild(f.path);
  }
}

// ================================================================ keyboard
function wireKeys() {
  addEventListener('keydown', (e) => {
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, inField = e.target.closest('input,textarea,select,[contenteditable]');
    // a program, not a browser: no reload, no zoom, no back
    if (k === 'F5' || (ctrl && /^[r+=\-0]$/i.test(k)) || (e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight'))) { e.preventDefault(); return; }
    if (k === 'F1') { e.preventDefault(); return openDocs(e.target.closest('[data-doc]')?.dataset.doc || ''); }
    if ($('#tour').classList.contains('on')) return;
    if (isDialogOpen() || $('#splash').classList.contains('open')) return;
    if (ctrl && k.toLowerCase() === 'o') { e.preventDefault(); return chooseBuild(); }
    if (ctrl && k.toLowerCase() === 'n') { e.preventDefault(); return newSetup(); }
    if (ctrl && k.toLowerCase() === 's') { e.preventDefault(); return savePreset(); }
    if (ctrl && k.toLowerCase() === 'q') { e.preventDefault(); return requestClose(); }
    if (ctrl && k === ',') { e.preventDefault(); return openPrefs(); }
    if (inField) return;
    if (ctrl && !e.shiftKey && k.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
    if (ctrl && (k.toLowerCase() === 'y' || (e.shiftKey && k.toLowerCase() === 'z'))) { e.preventDefault(); return redo(); }
    if (k === ' ' && S.ws === 'main') { e.preventDefault(); return S.run.active ? stopRun('user') : startRun(); }
  });
  addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
}

// ================================================================ right-click menus for Colander's own things
onContext('#consoleOut', (e) => {
  const sel = String(getSelection());
  menu(e, [['Copy', () => navigator.clipboard.writeText(sel), 'Ctrl+C', !sel, false, 'copy'], ['Copy whole log', () => navigator.clipboard.writeText(logText()), '', !S.logs.length, false, 'clipboard'],
    ['Save log…', saveLog, '', !S.logs.length, false, 'save'], null, ['Clear console', clearConsole, '', false, false, 'trash-2']]);
});
onContext('.build', (e) => menu(e, [['Change build…', chooseBuild, 'Ctrl+O', false, false, 'folder-open'], ['Show in folder', () => NATIVE?.showItem(S.build.path), '', !NATIVE, false, 'folder'],
  ['Copy path', () => { navigator.clipboard.writeText(S.build.path); toast('Path copied'); }, '', false, false, 'copy'], null, ['Remove build', clearBuild, '', false, false, 'x']]));
onContext('#dropZone, #dock-top', (e) => menu(e, [['Choose build…', chooseBuild, 'Ctrl+O', false, false, 'folder-open']]));
onContext('.ptab', (e, el) => menu(e, [['Hide this panel', () => togglePanel(el.dataset.ptab, false), '', false, false, 'eye-off'], ['Reset panels', resetLayout, '', false, false, 'rotate-ccw']]));
onContext('#dock-center .optbar, #dock-center .card', (e) => menu(e, [['Reset to preset', () => pickPreset(S.preset), '', false, false, 'rotate-ccw'], ['Save options as preset…', savePreset, 'Ctrl+S', false, false, 'save'], null,
  [SET.view === 'advanced' ? 'Simple view' : 'Advanced view', () => setView(SET.view === 'advanced' ? 'simple' : 'advanced'), '', false, false, 'sliders-horizontal']]));

// ================================================================ boot
const tourCtx = { current: () => S.ws, use: (ws) => useWorkspace(ws), closeSplash };
async function boot() {
  let data;
  if (NATIVE) data = await NATIVE.boot();
  else { let lr = null; try { lr = JSON.parse(localStorage.getItem('colander-lastrun') || 'null'); } catch { } data = { settings: browserSettings(), lastRun: lr, info: { host: guessHost() } }; }
  loadSettings(data.settings); S.ai = data.ai || null; S.info = { ...S.info, ...data.info }; S.info.hostName = S.info.hostName || PLATFORM[S.info.host];
  S.lastRun = data.lastRun;
  S.opts = normalize(SET.opts || fromPreset('Standard')); S.preset = SET.preset || 'Standard';
  document.body.classList.toggle('advanced', SET.view === 'advanced');
  initTheme(); initPanels(); wireTips(); wireContextMenus(); wireDrop(); wireKeys();
  $('#fileBtn').onclick = (e) => fileMenu(e.currentTarget); $('#appBtn').onclick = (e) => appMenu(e.currentTarget);
  $('#viewBtn').onclick = (e) => viewMenu(e.currentTarget); $('#windowBtn').onclick = (e) => windowMenu(e.currentTarget); $('#workspaceBtn').onclick = (e) => workspaceMenu(e.currentTarget);
  $$('#wsTabs button').forEach(b => b.onclick = () => useWorkspace(b.dataset.ws));
  $('#viewModeBtn').onclick = () => setView(SET.view === 'advanced' ? 'simple' : 'advanced');
  $('#helpBtn').onclick = () => openDocs();
  $('#mcpBtn').onclick = openClaude;
  // Claude · Report a bug · Help, as in every Kitchen program; bug reports include Colander's build, last run and console
  K.init({ id: 'colander', name: 'Colander', version: S.info?.version, toast, i18nRoots: ['.topbar', '#wsTabs', '.menu', '.modal', '#tip', '#tour'], bugExtra: async () => (await feedbackText('Bug', '')).split('---\n')[1] || '' }); K.syncSuiteTheme(applySuiteChoice);
  K.topbar({ claude: $('#mcpBtn'), help: $('#helpBtn'), bug: $('#fbBtn') });
  // plug-ins (ColanderData/plugins): each switched-on module's activate(api) runs once at start
  K.loadSuitePlugins({ app: 'colander', version: VERSION, toast, kitchen: window.kitchen, onRunEvent: (cb) => NATIVE?.run.onEvent(cb) }, '/plugins/');
  log(`Colander ${VERSION} on ${S.info.hostName}. Drop a build to begin.`);
  let files = [];
  if (NATIVE) {
    NATIVE.onCloseRequest(requestClose);
    NATIVE.run?.onEvent(onRunEvent);
    checkPad(); scanEngines();
    NATIVE.onOpenPaths(openPaths);
    files = await NATIVE.startupFiles();
    if (SET.reopenLast !== false && SET.build && !files.some(f => !f.theme)) await loadBuild(SET.build, { quiet: true, undoable: false });
  }
  renderAll();
  if (NATIVE && S.info.firstRun) await welcome();
  if (files.length) await openPaths(files);
  else if (SET.splash !== false) openSplash();
  maybeTour(tourCtx);
}
boot().catch((e) => { console.error(e); toast('Colander could not start its interface: ' + e.message, 'warn'); });
// developer tools (F12) and automated checks: COLANDER.requestClose() asks exactly what closing the window asks
Object.assign(S, { requestClose, startRun, stopRun, loadBuild, recoverLastRun, useWorkspace, setView, openPrefs, pauseRun, aiCritique, refreshBundles, deleteAssets, projectSetup, scanEngines, showCritique });
export { S as state };
