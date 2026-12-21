// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Start window, first-start Welcome (shortcut, file types, the local mocap model), Preferences and the Claude dialog.
import { $, $$, esc, toast, SET, setSetting, NATIVE, choose, fileDialog } from './ui.js';
import { P, emit } from './core/doc.js';
import { ic } from './icons.js';
import * as K from '/kitchen-ui/kitchen-ui.js';   // the suite's shared interface kit (packages/suite-core/ui)
import { info } from './bridge.js';
import { CATALOG, PACKS, refreshPacks, installed, installPack, installPackZip, removePack, cancelPack, onPacks, packModels } from './packs.js';
import { MOCAP, refreshMocap, installModel, installModelFromFile, removeModel, cancelInstall, onMocap, modelBlurb } from './mocap.js';
import { LIPM, refreshLip } from './lipsync.js';
import { FACEM, onFaceModel, refreshFace, installFace, installFaceFromFile, removeFace, cancelFace } from './facetrack.js';

const modal = () => $('#askModal');
function openModal(html, cls = '') { const m = $('#bigModal'); m.innerHTML = `<div class="mini ${cls}">${html}</div>`; m.classList.add('open'); return m; }
function closeModal() { const m = $('#bigModal'); m.classList.remove('open'); m.innerHTML = ''; }
const when = (t) => { const d = new Date(t), now = Date.now(), s = (now - t) / 1000; return s < 90 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : d.toLocaleDateString(); };

// ---------------------------------------------------------------- start window
export async function startWindow(A) {
  const inf = await info(), rec = NATIVE ? await NATIVE.recoveryInfo() : null, recent = (SET.recent || []).slice(0, 12);
  const m = $('#splash'); m.innerHTML = `<div class="splash" data-doc="start-window"><div class="l">
    <div class="brand"><img src="assets/icon.png" alt=""><div><b>Spatula</b><br><span>2D &amp; 3D rigging and animation · ${esc(inf.version)}</span></div></div>
    <div class="lbl">New project</div>
    <div class="tpl"><button data-t="3d" title="A Node3D and an idle animation, the 3D view">${ic('person-standing', 28)}<b>3D character</b><i>models, bones, Godot tracks</i></button>
      <button data-t="2d" title="A Node2D puppet root and an idle animation, the 2D view">${ic('image', 28)}<b>2D puppet</b><i>pictures and layers</i></button>
      <button data-t="empty" title="Nothing at all">${ic('file', 28)}<b>Empty</b><i>start from scratch</i></button></div>
    <div class="row center samples"><span class="muted small">Samples:</span><button class="ghost" data-mascot="3d" title="A new 3D project with Spat, the Spatula mascot: a low-poly model, auto-rigged with Mixamo bone names, with a swappable face, Idle, Wave, Walk and Run, and a ready-made Animation Tree">${ic('person-standing', 14)} Spat 3D</button><button class="ghost" data-mascot="2d" title="A new 2D project with Spat, the Spatula mascot: the vector drawing as puppets (body, arms and legs with bones) with a swappable face, Idle, Wave, Walk and Run, and a ready-made Animation Tree">${ic('image', 14)} Spat 2D</button></div>
    <div class="row wrap"><button class="icb" data-a="open">${ic('folder-open', 14)} Open…</button><button class="icb" data-a="import">${ic('file-input', 14)} Import…</button><button class="icb" data-a="tour">${ic('graduation-cap', 14)} Take the tour</button>
      ${rec ? `<button class="icb primary" data-a="recover" title="Reopen the work you had not saved (${esc(rec.name || 'untitled')}, ${when(rec.time)})">${ic('history', 14)} Recover last session</button>` : ''}</div>
    <div class="dropzone" data-a="drop">${ic('upload', 16)} <b>Drop files here</b><span>a .spat project, models (.glb .gltf .fbx .wsk), pictures (.png, layered .psd .procreate .ai .ora), a .uitheme</span></div>
    <label class="chk"><input type="checkbox" id="spShow" ${SET.show_start !== false ? 'checked' : ''}> Show this window at startup</label></div>
   <div class="r"><div class="lbl">Recent projects</div><div class="recent">${recent.length ? '' : '<span class="muted">Projects you save or open show up here.</span>'}</div></div></div>`;
  const list = $('.recent', m);
  for (const r of recent) { const st = NATIVE ? await NATIVE.statFile(r.path) : { exists: true }; const row = document.createElement('div'); row.className = 'rrow' + (st.exists ? '' : ' gone');
    row.innerHTML = `<button title="${esc(r.path)}"><b>${esc(r.name)}</b><span>${st.exists ? esc(r.path) : 'missing: ' + esc(r.path)} · ${when(r.time)}</span></button><i title="Remove from the list">${ic('x', 12)}</i>`;
    $('button', row).onclick = () => { close(); A.openPath(r.path); }; $('i', row).onclick = () => { setSetting('recent', (SET.recent || []).filter(x => x.path !== r.path)); row.remove(); }; list.appendChild(row); }
  m.classList.add('open'); const close = () => { m.classList.remove('open'); m.innerHTML = ''; };
  $$('[data-t]', m).forEach(b => b.onclick = async () => { close(); await A.newProject(b.dataset.t); });
  $$('[data-mascot]', m).forEach(b => b.onclick = async () => { close(); const d = b.dataset.mascot; if (await A.newProject(d) === false) return; P.doc.name = 'Spat ' + d.toUpperCase();
    P.doc.objects = P.doc.objects.filter(o => !(['Character', 'Puppet'].includes(o.name) && !P.doc.objects.some(c => c.parent === o.id)));   // the template's empty node: Spat replaces it
    (await import('./scene.js')).addMascotUI(d); });
  $$('[data-a]', m).forEach(b => b.onclick = async () => { const a = b.dataset.a; if (a !== 'drop') close();
    if (a === 'open') A.open(); if (a === 'import') A.importDialog(); if (a === 'tour') A.tour(); if (a === 'recover') A.recover(); if (a === 'drop') A.importDialog().then(close); });
  const dz = $('[data-a=drop]', m); dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); close(); A.dropFiles([...e.dataTransfer.files]); };
  $('#spShow', m).onchange = (e) => setSetting('show_start', e.target.checked);
  m.onkeydown = (e) => { if (e.key === 'Escape') close(); }; m.tabIndex = -1; m.focus();
  m.onmousedown = (e) => { if (e.target === m) close(); };
}

// ---------------------------------------------------------------- first start: Welcome to Spatula
export function welcome() {
  return new Promise((resolve) => {
    const m = openModal(`<b class="big">${ic('party-popper', 18)} Welcome to Spatula</b>
      <div class="muted">A few choices before you start. You can change all of them later in Preferences.</div>
      <label class="chk"><input type="checkbox" id="wDesk" checked> <span>Add a desktop shortcut</span></label>
      <label class="chk"><input type="checkbox" id="wAssoc" checked> <span>Open .spat projects and .uitheme themes with Spatula (double-click in Explorer)</span></label>
      <div class="sect sm" data-doc="mocap-model">${ic('cpu', 13)} Motion capture from video</div>
      <label class="chk"><input type="radio" name="wMo" value="install" checked> <span><b>Install the local motion-capture model</b> (${esc(modelBlurb())})</span></label>
      <label class="chk"><input type="radio" name="wMo" value="skip"> <span>Don't install it now</span></label>
      <div class="okbox">${ic('shield-check', 14)} <span>The model is <b>installed and executed locally on this computer</b>, with <b>zero API calls</b>: no account, no cloud, your videos never leave your PC. Spatula downloads it once from the official MediaPipe model storage, then it works offline.</span></div>
      <div class="xwarn" id="wWarn" hidden>${ic('triangle-alert', 14)} <span>Without the model, the whole <b>Mocap</b> workspace (motion capture from video) is <b>disabled</b>. You can install it later in Preferences ▸ Motion capture.</span></div>
      <div id="wProg" hidden><div class="progress"><i></i></div><div class="muted" id="wMsg"></div></div>
      ${NATIVE ? '' : '<div class="muted">(Running in a browser: shortcuts, file types and the model are available in the desktop app.)</div>'}
      <div class="row end"><button id="wCancel" hidden>Cancel download</button><button class="primary" id="wGo">Start Spatula</button></div>`, 'wide');
    const warn = () => { $('#wWarn', m).hidden = $('input[name=wMo]:checked', m).value !== 'skip'; }; $$('input[name=wMo]', m).forEach(r => r.onchange = warn);
    let done = false;
    $('#wGo', m).onclick = async () => {
      if (done) { closeModal(); resolve(); return; }
      const go = $('#wGo', m); go.disabled = true; const choice = $('input[name=wMo]:checked', m).value; let mocap = choice === 'install' ? 'pending' : 'declined';
      if (NATIVE) { if ($('#wDesk', m).checked) { const r = await NATIVE.desktopShortcut(true); if (!r.ok) toast('Desktop shortcut: ' + r.why, 'warn'); }
        if ($('#wAssoc', m).checked) { const r = await NATIVE.registerFiles(); if (!r.ok) toast('File types: ' + r.why, 'warn'); } }
      if (choice === 'install' && NATIVE) {
        $('#wProg', m).hidden = false; $('#wCancel', m).hidden = false; $('#wCancel', m).onclick = () => cancelInstall();
        const off = onMocapProgress(m); const r = await installModel(); off(); $('#wCancel', m).hidden = true;
        if (r.ok) { mocap = 'installed'; $('#wMsg', m).innerHTML = `${ic('check', 13)} Installed. The Mocap workspace is ready.`; }
        else { mocap = 'failed'; $('#wMsg', m).innerHTML = `${ic('triangle-alert', 13)} The download did not work (${esc(r.why)}). Mocap stays disabled for now: try again later in Preferences ▸ Motion capture (there you can also install the model from a file you downloaded).`; $('#wWarn', m).hidden = false; }
      }
      if (NATIVE) await NATIVE.firstRunDone({ mocap }); else localStorage.setItem('spatula-first', '1');
      setSetting('mocap_choice', mocap); done = true; go.disabled = false; go.textContent = 'Continue';
      if (choice !== 'install' || !NATIVE) { closeModal(); resolve(); }
    };
  });
}
function onMocapProgress(m) {
  let live = true; const f = () => { if (!live) return; const p = MOCAP.progress || {}; const bar = $('.progress i', m), msg = $('#wMsg', m); if (!bar) return;
    if (p.total) { bar.style.width = Math.min(100, p.got / p.total * 100) + '%'; msg.textContent = `Downloading the model… ${(p.got / 1e6).toFixed(1)} of ${(p.total / 1e6).toFixed(1)} MB`; } else msg.textContent = 'Connecting…'; };
  onMocap(f); return () => { live = false; };
}

// ---------------------------------------------------------------- Preferences (Ctrl+,)
const TABS = [['general', 'General', 'settings'], ['interface', 'Interface', 'layout-dashboard'], ['animation', 'Animation', 'film'], ['mocap', 'Motion capture', 'cpu'], ['packs', 'Libraries', 'library'], ['addons', 'Add-ons', 'puzzle'], ['plugins', 'Plug-ins', 'plug'], ['claude', 'Claude', 'bot']];
export async function preferences(A, tab = 'general') {
  // the suite's shared Preferences frame (packages/suite-core/ui): sections down the side, Done at the bottom
  const ui = K.prefs($('#bigModal'), { tabs: TABS.map(([id, label, icon]) => ({ id, label, icon })), tab, body: '', onTab: (t) => show(t) });
  const m = ui.root; ui.body.classList.add('pbody');
  const show = async (t) => { tab = t; $$('[data-kptab]', m).forEach(b => b.classList.toggle('on', b.dataset.kptab === t)); const body = $('.pbody', m); body.innerHTML = '…'; await PREF[t](body, A); };
  // the mocap tab redraws only when the model's state changes (installed / downloading); progress only moves the bar. (Redrawing on
  // every notice looped: drawing refreshes the status, which notifies again, and kept Spatula busy, so Done seemed stuck.)
  let key = null; onMocap(() => { if (!m.isConnected || !$('#bigModal').classList.contains('open') || tab !== 'mocap') return; const k = `${MOCAP.installed}|${!!MOCAP.downloading}`;
    if (k !== key) { key = k; PREF.mocap($('.pbody', m), A, true); } else progressOnly(m); });
  let fkey = null; onFaceModel(() => { if (!m.isConnected || !$('#bigModal').classList.contains('open') || tab !== 'mocap') return; const k = `${FACEM.installed}|${!!FACEM.downloading}|${Math.round((FACEM.progress?.got || 0) / 2e5)}|${FACEM.progress?.status || ''}`; if (k !== fkey) { fkey = k; PREF.mocap($('.pbody', m), A, true); } });
  show(tab);
}
function progressOnly(m) { const p = MOCAP.progress || {}, bar = $('.pbody .progress i', m), msg = $('.pbody #moMsg', m); if (bar) { bar.style.width = p.total ? (p.got / p.total * 100) + '%' : '8%'; bar.parentElement.classList.toggle('indet', !p.total); }
  if (msg) msg.textContent = p.error ? 'Stopped: ' + p.error : p.status && (!p.total || p.got >= p.total) ? p.status : p.total ? `Downloading… ${(p.got / 1e6).toFixed(1)} / ${(p.total / 1e6).toFixed(1)} MB (${Math.round(p.got / p.total * 100)} %)` : p.got ? `Downloading… ${(p.got / 1e6).toFixed(1)} MB` : (p.status || 'Connecting to the download server…'); }
const chk = (key, label, def, tip = '') => `<label class="chk" title="${esc(tip)}"><input type="checkbox" data-set="${key}" ${(SET[key] ?? def) ? 'checked' : ''}> <span>${label}</span></label>`;
function wireSet(el, A) { $$('[data-set]', el).forEach(i => i.onchange = () => { setSetting(i.dataset.set, i.type === 'checkbox' ? i.checked : i.type === 'number' ? +i.value : i.value); A.settingsChanged(i.dataset.set); }); }
const PREF = {
  async general(el, A) {
    const inf = await info(); const desk = NATIVE ? await NATIVE.desktopShortcut(false) : null;
    el.innerHTML = `<div class="sect sm">Starting</div>${chk('show_start', 'Show the start window when Spatula opens', true)}${chk('reopen_last', 'Reopen the last project instead', false, 'When on, Spatula opens the project you had open last (the start window is skipped)')}
      <div class="sect sm" data-doc="recovery">Safety</div><label class="num wide"><span>Recovery copy every</span><select data-set="autosave_s">${[5, 10, 30, 60].map(s => `<option value="${s}" ${(SET.autosave_s ?? 10) == s ? 'selected' : ''}>${s} seconds</option>`).join('')}</select></label>
      <div class="hint">While you have unsaved changes, Spatula keeps a recovery copy in its data folder. After a crash, the start window offers Recover last session.</div>
      <div class="sect sm" data-doc="windows-app">This computer</div>
      <div class="row wrap"><button data-desk ${NATIVE ? '' : 'disabled'}>${ic('monitor', 14)} ${desk?.exists ? 'Update' : 'Make'} the desktop shortcut</button><button data-assoc ${NATIVE ? '' : 'disabled'}>${ic('file-check', 14)} Open .spat and .uitheme files with Spatula</button></div>
      <div class="sect sm">Data</div><div class="hint">Settings, themes, plug-ins, the mocap model and recovery copies live in <code>${esc(inf.data)}</code>. Deleting the Spatula folder never deletes them.</div>
      <div class="row"><button data-data ${NATIVE ? '' : 'disabled'}>${ic('folder-open', 14)} Open data folder</button></div>
      <div class="hint">Spatula ${esc(inf.version)} · ${esc(inf.platform)}${inf.exe ? ' · ' + esc(inf.exe) : ''}</div>`;
    wireSet(el, A);
    const d = $('[data-desk]', el); if (d) d.onclick = async () => { const r = await NATIVE.desktopShortcut(true); toast(r.ok ? 'Desktop shortcut ready' : r.why, r.ok ? '' : 'warn'); };
    const a = $('[data-assoc]', el); if (a) a.onclick = async () => { const r = await NATIVE.registerFiles(); toast(r.ok ? 'Double-clicking .spat and .uitheme files now opens Spatula' : r.why, r.ok ? '' : 'warn'); };
    const dd = $('[data-data]', el); if (dd) dd.onclick = () => NATIVE.openDataDir();
  },
  interface(el, A) {
    el.innerHTML = `<div class="sect sm" data-doc="simple-advanced">View</div>
      <label class="chk"><input type="radio" name="pv" value="simple" ${SET.advanced ? '' : 'checked'}> <span><b>Simple</b>: what most people need</span></label>
      <label class="chk"><input type="radio" name="pv" value="advanced" ${SET.advanced ? 'checked' : ''}> <span><b>Advanced</b>: every property and track option (update mode, loop wrap, skew, z index…)</span></label>
      <div class="sect sm">Panels and help</div>${chk('status_bar', 'Show the status bar', true)}${chk('tooltips', 'Show tooltips when resting the mouse on a control', true)}${chk('lock_panels', 'Lock panels (no dragging)', false)}
      <div class="row"><button data-theme>${ic('palette', 14)} Customize Theme…</button><button data-tour>${ic('graduation-cap', 14)} Take the tour again</button></div>`;
    wireSet(el, A); $$('input[name=pv]', el).forEach(r => r.onchange = () => A.setAdvanced(r.value === 'advanced'));
    $('[data-theme]', el).onclick = () => { closeModal(); A.theme(); }; $('[data-tour]', el).onclick = () => { closeModal(); A.tour(); };
  },
  animation(el, A) {
    el.innerHTML = `<div class="sect sm" data-doc="keys">Keys</div>${chk('autokey', 'Auto-key: every change writes a key at the playhead', false)}${chk('reset_tracks', 'Make RESET tracks (Godot): remember the rest value of every property you animate', true, 'Godot uses the RESET animation to put nodes back in their rest pose')}
      <label class="num wide"><span>New tracks use</span><select data-set="default_interp">${[['linear', 'Linear'], ['cubic', 'Cubic'], ['nearest', 'Nearest']].map(([v, l]) => `<option value="${v}" ${(SET.default_interp || 'linear') === v ? 'selected' : ''}>${l} interpolation</option>`).join('')}</select></label>
      <div class="sect sm" data-doc="snap">Snapping in the viewport</div>
      <label class="num wide"><span>Move (3D, metres)</span><input type="number" step="0.01" min="0.001" data-set="snap3d" value="${SET.snap3d ?? 0.1}"></label>
      <label class="num wide"><span>Move (2D, pixels)</span><input type="number" step="1" min="1" data-set="snap2d" value="${SET.snap2d ?? 8}"></label>
      <label class="num wide"><span>Rotate (degrees)</span><input type="number" step="1" min="1" data-set="snapdeg" value="${SET.snapdeg ?? 15}"></label>`;
    wireSet(el, A);
  },
  async mocap(el, A, quiet = false) {
    if (!quiet && !MOCAP.downloading) await refreshMocap(); const s = MOCAP.status || {};
    el.innerHTML = `<div class="sect sm" data-doc="mocap-model">${ic('cpu', 13)} Local motion-capture model</div>
      <div class="okbox">${ic('shield-check', 14)} <span>The model is installed and executed <b>locally on this computer</b> with <b>zero API calls</b>. Your videos never leave your PC; after the one-time download it works offline.</span></div>
      <div class="modelcard ${MOCAP.installed ? 'ok' : ''}"><b>${esc(s.model?.name || 'MediaPipe Pose Landmarker (full)')}</b><span class="muted">by Google · ${esc(s.model?.license || 'Apache-2.0')} licence · about ${s.model?.approxMB || 9} MB · pose detection from video</span>
        <span>${MOCAP.installed ? `${ic('check', 13)} Installed${s.installed ? ' · ' + new Date(s.installed).toLocaleString() : ''} · ${(s.size / 1e6).toFixed(1)} MB · SHA-256 ${esc((s.sha256 || '').slice(0, 12))}…` : s.damaged ? `${ic('triangle-alert', 13)} The installed copy is damaged: install it again.` : `${ic('circle-slash', 13)} Not installed: the Mocap workspace is disabled.`}</span></div>
      ${MOCAP.downloading ? `<div class="progress ${MOCAP.progress?.total ? '' : 'indet'}"><i style="width:${MOCAP.progress?.total ? MOCAP.progress.got / MOCAP.progress.total * 100 : 8}%"></i></div><div class="muted" id="moMsg">${MOCAP.progress?.status || 'Connecting to the download server…'}</div><div class="hint">You can close Preferences: the download goes on and Spatula tells you when it is done.</div><div class="row"><button data-cancel>Cancel download</button></div>`
        : `<div class="row wrap">${MOCAP.installed ? `<button data-check>${ic('shield-check', 14)} Check the files</button><button data-remove class="danger">${ic('trash-2', 14)} Remove the model</button>` : `<button class="primary" data-install ${NATIVE ? '' : 'disabled'}>${ic('download', 14)} Download and install</button><button data-file ${NATIVE ? '' : 'disabled'} title="If this computer has no internet, download pose_landmarker_full.task on another one and choose it here">${ic('file-input', 14)} Install from a file…</button>`}</div>`}
      ${MOCAP.installed ? '' : '<div class="xwarn">' + ic('triangle-alert', 14) + ' <span>Without the model the whole Mocap workspace (motion capture from video) stays disabled.</span></div>'}
      <div class="hint">Source: <code>${esc(s.model?.url || 'storage.googleapis.com/mediapipe-models/…/pose_landmarker_full.task')}</code> (Google MediaPipe, Apache License 2.0). It is stored in the data folder under <code>models</code>.</div>`;
    if (!quiet && !FACEM.downloading) await refreshFace(); const fs = FACEM.status || {}, fp = FACEM.progress;
    el.insertAdjacentHTML('beforeend', `<div class="sect sm" data-doc="mocap-face">${ic('smile', 13)} Optional: face tracking model</div>
      <div class="modelcard ${FACEM.installed ? 'ok' : ''}"><b>${esc(fs.model?.name || 'MediaPipe Face Landmarker (52 blendshapes)')}</b><span class="muted">by Google · Apache-2.0 licence · about ${fs.model?.approxMB || 3.7} MB · the Face option of the Mocap window (52 ARKit face controls)</span>
        <span>${FACEM.installed ? `${ic('check', 13)} Installed · ${((fs.size || 0) / 1e6).toFixed(1)} MB · SHA-256 ${esc((fs.sha256 || '').slice(0, 12))}…` : `${ic('circle-slash', 13)} Not installed: body mocap works without it; the Face option stays off.`}</span></div>
      ${FACEM.downloading ? `<div class="progress ${fp?.total ? '' : 'indet'}"><i style="width:${fp?.total ? fp.got / fp.total * 100 : 8}%"></i></div><div class="muted">${esc(fp?.status || 'Connecting…')}</div><div class="row"><button data-fcancel>Cancel download</button></div>`
        : `<div class="row wrap">${FACEM.installed ? `<button data-fremove class="danger">${ic('trash-2', 14)} Remove the face model</button>` : `<button data-finstall ${NATIVE ? '' : 'disabled'}>${ic('download', 14)} Download and install</button><button data-ffile ${NATIVE ? '' : 'disabled'} title="Offline: choose a face_landmarker.task downloaded on another computer">${ic('file-input', 14)} From a file…</button>`}</div>`}
      <div class="hint">Source: <code>storage.googleapis.com/mediapipe-models/face_landmarker/…/face_landmarker.task</code>. Downloaded only when you click, stored under <code>models-face</code>, run on this computer only.</div>`);
    await refreshLip(); const ls = LIPM.status || {};
    el.insertAdjacentHTML('beforeend', `<div class="sect sm" data-doc="lipsync-model">${ic('audio-lines', 13)} Optional: lip-sync model</div>
      <div class="modelcard ${LIPM.installed ? 'ok' : ''}"><b>${esc(ls.model?.name || 'HeadAudio viseme detector (met4citizen)')}</b><span class="muted">by Mika Suominen · MIT licence · about 0.14 MB · the AI option of Director ▸ Lip-sync (15 visemes from speech, offline)</span>
        <span>${LIPM.installed ? `${ic('check', 13)} Installed · version ${esc(ls.version || '')}` : `${ic('circle-slash', 13)} Not installed: lip-sync still works with the Simple method (no AI).`}</span></div>
      <div class="row wrap">${LIPM.installed ? `<button data-lremove class="danger">${ic('trash-2', 14)} Remove the lip-sync model</button>` : `<button data-linstall ${NATIVE ? '' : 'disabled'}>${ic('download', 14)} Download and install</button><button data-lfile ${NATIVE ? '' : 'disabled'} title="Offline: choose the headaudio-1.1.0.tgz package downloaded on another computer">${ic('file-input', 14)} From a file…</button>`}</div>
      <div class="hint">Source: <code>registry.npmjs.org/@met4citizen/headaudio/-/headaudio-1.1.0.tgz</code>, checked against its SHA-256. Downloaded only when you click, stored under <code>models-lipsync</code>, run on this computer only.</div>`);
    const b = (q, f) => { const x = $(q, el); if (x) x.onclick = f; };
    b('[data-linstall]', async () => { const x = $('[data-linstall]', el); x.disabled = true; x.textContent = 'Downloading…'; const r = await NATIVE.lipModelInstall(); toast(r.ok ? 'Lip-sync model installed: Director ▸ Lip-sync has the AI option' : 'The lip-sync model download did not work: ' + r.why, r.ok ? '' : 'warn'); await refreshLip(); emit('lipmodel'); if (el.isConnected) PREF.mocap(el, A, true); });
    b('[data-lfile]', async () => { const f = await fileDialog({ mode: 'open', title: 'Choose headaudio-1.1.0.tgz', filters: [['npm package', ['tgz']]] }); if (!f.path) return; const r = await NATIVE.lipModelInstallFile(f.path); toast(r.ok ? 'Lip-sync model installed from the file' : 'This file cannot be used: ' + r.why, r.ok ? '' : 'warn'); await refreshLip(); emit('lipmodel'); PREF.mocap(el); });
    b('[data-lremove]', async () => { if ((await choose('Remove the lip-sync model?', 'Lip-sync keeps working with the Simple method.', [['c', 'Cancel'], ['r', 'Remove', true]])) !== 'r') return; await NATIVE.lipModelRemove(); await refreshLip(); emit('lipmodel'); PREF.mocap(el); });
    b('[data-finstall]', async () => { const job = installFace(); PREF.mocap(el, A, true); const r = await job; toast(r.ok ? 'Face model installed: the Mocap window has the Face option' : 'The face model download did not work: ' + r.why, r.ok ? '' : 'warn'); if (el.isConnected) PREF.mocap(el, A, true); });
    b('[data-ffile]', async () => { const f = await fileDialog({ mode: 'open', title: 'Choose the face_landmarker.task file', filters: [['MediaPipe model', ['task']]] }); if (!f.path) return; const r = await installFaceFromFile(f.path); toast(r.ok ? 'Face model installed from the file' : 'This file cannot be used: ' + r.why, r.ok ? '' : 'warn'); PREF.mocap(el); });
    b('[data-fcancel]', () => cancelFace());
    b('[data-fremove]', async () => { if ((await choose('Remove the face tracking model?', 'Body mocap keeps working; the Face option is off until you install it again.', [['c', 'Cancel'], ['r', 'Remove', true]])) !== 'r') return; await removeFace(); PREF.mocap(el); });
    b('[data-install]', async () => { const job = installModel(); PREF.mocap(el, A, true); progressOnly(el.closest('.modal') || document); const r = await job; if (!el.isConnected) return toast(r.ok ? 'Mocap model installed: the Mocap workspace is ready' : 'The mocap model download did not work: ' + r.why, r.ok ? '' : 'warn');
      toast(r.ok ? 'Model installed: the Mocap workspace is ready' : 'The download did not work: ' + r.why, r.ok ? '' : 'warn'); PREF.mocap(el, A, true); });
    b('[data-file]', async () => { const r = await installModelFromFile(); if (r.why !== 'cancelled') toast(r.ok ? 'Model installed from the file' : 'This file cannot be used: ' + r.why, r.ok ? '' : 'warn'); PREF.mocap(el); });
    b('[data-cancel]', () => cancelInstall());
    b('[data-check]', async () => { await refreshMocap(true); toast(MOCAP.installed ? 'The model files are fine' : 'The model is damaged: install it again', MOCAP.installed ? '' : 'warn'); PREF.mocap(el); });
    b('[data-remove]', async () => { if ((await choose('Remove the motion-capture model?', 'The Mocap workspace will be disabled until you install it again.', [['c', 'Cancel'], ['r', 'Remove', true]])) !== 'r') return; await removeModel(); PREF.mocap(el); });
  },
  async packs(el) {
    await refreshPacks(); const want = new Set(CATALOG.filter(c => c.starter && !installed(c.id)).map(c => c.id));
    const draw = () => { const busy = PACKS.busy, p = PACKS.progress || {};
      el.innerHTML = `<div class="sect sm" data-doc="packs">${ic('library', 13)} Animation and character libraries</div>
        <div class="hint">Free packs whose licence lets anyone use, change and share them (CC0, public domain), from their official pages on OpenGameArt. Tick the ones you want and press <b>Install</b>: Spatula downloads, unpacks and adds them to your library (Kits panel ▸ Packs), in <code>SpatulaData\\Library\\Packs</code>. The two <b>Starter</b> libraries are retargeted onto any humanoid. Two packs made with Spatula (CC0) come with the program and are already in your library (Kits panel ▸ Library): <b>Spatula Starter Humanoid</b> (Idle, Walk, Run, Wave, Sit on the Floor, on a human-proportioned mannequin, floor-safe) and <b>Spat Starter</b> (Spat\'s cartoon clips).</div>
        <div class="plist">${CATALOG.map(c => { const has = installed(c.id); return `<div class="lrow"><label class="chk"><input type="checkbox" data-pk="${c.id}" ${has ? 'checked disabled' : want.has(c.id) ? 'checked' : ''} ${busy || !NATIVE ? 'disabled' : ''}> <span class="ln"><b>${esc(c.name)}</b>${c.starter ? ' <span class="tag">Starter</span>' : ''} <span class="muted">· ${esc(c.by)} · ${esc(c.license)} · ${c.kind}</span><br><span class="muted">${esc(c.about)}</span>${has ? `<br><span class="ok">${ic('check', 12)} Installed ${new Date(has.installed).toLocaleDateString()} · ${packModels(has).length} models</span>` : busy === c.id ? `<br><span class="muted">${esc(p.status || (p.total ? `Downloading… ${(p.got / 1e6).toFixed(1)} / ${(p.total / 1e6).toFixed(1)} MB` : p.got ? `Downloading… ${(p.got / 1e6).toFixed(1)} MB` : 'Working…'))}</span>` : ''}</span></label>
          <span class="acts">${has ? `<i class="act" data-pkrm="${c.id}" title="Remove from the library">${ic('trash-2', 13)}</i>` : `<i class="act" data-pkzip="${c.id}" title="Install from a zip you downloaded yourself${c.itch ? ' (the newest version is on itch.io)' : ''}">${ic('file-input', 13)}</i>`}<i class="act" data-pkweb="${c.id}" title="Open the pack's page (licence, author, previews)">${ic('external-link', 13)}</i></span></div>`; }).join('')}</div>
        ${busy ? `<div class="progress ${p.total ? '' : 'indet'}"><i style="width:${p.total ? p.got / p.total * 100 : 8}%"></i></div><div class="row"><button data-pkx>Cancel</button></div>` : `<div class="row wrap"><button class="primary" data-pkgo ${NATIVE ? '' : 'disabled'}>${ic('download', 14)} Install the ticked packs</button></div>`}
        ${NATIVE ? '' : '<div class="xwarn">' + ic('triangle-alert', 14) + ' <span>Packs are installed in the desktop app.</span></div>'}
        <div class="hint">Not offered: packs that forbid redistribution or commercial use (for example Mixamo, or the Bandai Namco research motion dataset).</div>`;
      $$('[data-pk]', el).forEach(c => c.onchange = () => { c.checked ? want.add(c.dataset.pk) : want.delete(c.dataset.pk); });
      const b = (q, f) => $$(q, el).forEach(x => x.onclick = () => f(x));
      b('[data-pkweb]', (x) => { const c = CATALOG.find(k => k.id === x.dataset.pkweb); NATIVE ? NATIVE.openExternal(c.page) : window.open(c.page); });
      b('[data-pkrm]', async (x) => { await removePack(x.dataset.pkrm); draw(); });
      b('[data-pkzip]', async (x) => { const c = CATALOG.find(k => k.id === x.dataset.pkzip); const f = await fileDialog({ mode: 'open', title: 'Choose the zip of ' + c.name, filters: [['Zip', ['zip']]] }); if (!f.path) return;
        try { await installPackZip(c, f.path); toast(c.name + ' installed'); } catch (e) { toast(e.message, 'warn'); } draw(); });
      b('[data-pkx]', () => cancelPack());
      b('[data-pkgo]', async () => { const todo = CATALOG.filter(c => want.has(c.id) && !installed(c.id)); if (!todo.length) return toast('Tick a pack first');
        const off = onPacks(() => { if (el.isConnected) draw(); }); let ok = 0;
        for (const c of todo) { try { await installPack(c); ok++; want.delete(c.id); } catch (e) { toast(`${c.name}: ${e.message}`, 'warn'); if (/abort|cancel/i.test(e.message)) break; } }
        off(); if (ok) toast(`${ok} pack${ok > 1 ? 's' : ''} installed: find them in the Kits panel ▸ Packs`); if (el.isConnected) draw(); });
    };
    draw();
  },
  // Add-ons: characters and bodies that ship with Spatula, switched on here (suite rule: built in = Add-ons)
  async addons(el, A) {
    const extra = (key, name, icon, summary, def = false) => ({ id: key, name, icon, summary, on: !!(SET[key] ?? def),
      toggle: (on) => { setSetting(key, on); A.settingsChanged(key); toast(on ? `${name}: find it in the Scene panel's + Add menu` : `${name} is hidden from + Add`); } });
    el.innerHTML = ''; el.appendChild(K.addonsPane({ intro: 'Add-ons are parts of Spatula that are <b>already included</b> in the download (all CC0: free for any use). They are off until you switch them on; each one adds a ready-made character to the Scene panel\'s <b>+ Add</b> menu.', addons: [
      extra('extra_faber', 'Faber', 'film', 'A 2D side-scroller test character: hand-drawn, auto-rigged (side view), with the Side-view Humanoid animations.', !!SET.extra_ratchet),
      extra('extra_male', 'MakeHuman base mesh (male)', 'cpu', 'A realistic body with separate fingers, ready for the auto-rig (MakeHuman, CC0).'),
      extra('extra_female', 'MakeHuman base mesh (female)', 'cpu', 'A realistic body with separate fingers, ready for the auto-rig (MakeHuman, CC0).')] }));
  },
  // Plug-ins: the suite's shared list and installer; Spatula keeps its own on/off state (settings.plugins_on)
  async plugins(el, A) {
    el.innerHTML = ''; el.appendChild(K.pluginsPane({ canInstall: !!NATIVE, list: async () => (NATIVE ? NATIVE.pluginsList() : []),
      setEnabled: (id, on) => setSetting('plugins_on', { ...(SET.plugins_on || {}), [id]: on }), remove: (id) => NATIVE.pluginRemove(id),
      rerender: () => PREF.plugins(el, A), onReload: () => A.reload(),
      folderNote: 'JavaScript modules that add menu items and Inspector panels. A plug-in is a <b>.zip</b> or a folder with a <code>plugin.json</code>, or a single <b>.js</b> file; an example (hello-spatula) is in the plugin-examples folder. Changes apply after reloading Spatula.' }));
  },
  async claude(el) { await claudeBody(el); },
};

// ---------------------------------------------------------------- Claude (MCP)
export async function claudeDialog() { const m = openModal(`<b class="big">${ic('bot', 18)} Claude</b><div class="cbody"></div><div class="row end"><button class="primary" data-close>Done</button></div>`, 'wide'); $('[data-close]', m).onclick = closeModal; m.onkeydown = (e) => { if (e.key === 'Escape') closeModal(); }; await claudeBody($('.cbody', m)); }
async function claudeBody(el) {
  const inf = await info(); const mc = inf.mcp;
  if (!mc) { el.innerHTML = `<div class="hint" data-doc="claude">Claude can drive Spatula from Claude Code when Spatula runs as the desktop app.</div>`; return; }
  const tools = await NATIVE.mcpTools();
  el.innerHTML = `<div class="hint" data-doc="claude">Let Claude Code build animations in Spatula: “make a 1-second bounce for the Ball with ease-out keys”, “import robot.glb and key a wave with the right arm”. Spatula only listens on this computer (127.0.0.1) and needs the secret token in the command.</div>
    <label class="chk"><input type="checkbox" id="mcOn" ${mc.enabled ? 'checked' : ''}> <span>Let Claude connect ${mc.running ? `<span class="chip live">listening on ${esc(mc.url)}</span>` : '<span class="chip">off</span>'}</span></label>
    <div class="step"><b>1</b><span>Run this once in a terminal (Claude Code must be installed):</span></div>
    <div class="cmd"><code>${esc(mc.command)}</code><button class="icb" data-copy>${ic('copy', 13)} Copy</button></div>
    <div class="step"><b>2</b><span>Keep Spatula open and talk to <code>claude</code>. Changes appear live and can be undone with Ctrl+Z.</span></div>
    <div class="row"><button data-tok>${ic('key-round', 13)} New token</button><span class="muted">A new token disconnects the old command: copy it again.</span></div>
    <details><summary>${tools.length} tools Claude can use</summary><div class="muted small">${tools.map(t => `<b>${esc(t.name)}</b>: ${esc(t.description)}`).join('<br>')}</div></details>`;
  $('[data-copy]', el).onclick = () => navigator.clipboard.writeText(mc.command).then(() => toast('Command copied'));
  $('#mcOn', el).onchange = async (e) => { await NATIVE.mcpSet(e.target.checked); claudeBody(el); };
  $('[data-tok]', el).onclick = async () => { await NATIVE.mcpNewToken(); claudeBody(el); toast('New token made: copy the command again'); };
}
export { closeModal, modal };
