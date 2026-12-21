// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Start window (guide §2.5) and the first-start Welcome dialog (guide §5).
import { $, $$, h, esc, icon, openDialog, toast } from './ui.js';
import { SET, setSetting, APP, bus } from './state.js';
import { TARGETS } from './doc.js';
import { bridge } from './bridge.js';
import { TEMPLATES, newProject, openDialogFiles, openPath, importDialog, recoveryInfo, recover, clearRecent, openFiles, clearRecovery } from './files.js';

let ACT = {};
export function setStartActions(a) { ACT = a; }
let current = null;
export function closeStart() { if (current) { current.close(); current = null; } }

export async function showStart() {
  closeStart();
  const rec = await recoveryInfo();
  const card = h(`<div class="start"><div class="side">
    <div class="brand"><img src="icons/logo.svg" alt=""><div><h2>${APP.name}</h2><div class="muted">Real-time VFX for games · ${APP.short}</div></div></div>
    <div class="section"><h4>New project</h4><div class="tpl-grid">${TEMPLATES.map((t) => `<div class="tpl" data-tpl="${t.id}" data-tip="${esc(t.desc)}" data-doc="projects"><span class="ti">${icon(t.icon)}</span><div><b>${esc(t.name)}</b><span>${esc(t.desc)}</span></div></div>`).join('')}</div></div>
    <div class="prop" style="grid-template-columns:auto 1fr;margin:4px 0 10px" data-doc="target"><label data-tip="The engine new projects are built for. Diffuser then only offers what exports cleanly to it, and marks anything that will be converted. Change it any time in the Inspector › Project.">Build for</label>
      <div class="seg">${Object.entries(TARGETS).map(([k, t]) => `<button data-tg="${k}" class="${(SET.defaultTarget || 'godot') === k ? 'on' : ''}" data-tip="${esc(t.tip)}">${esc(t.label)}</button>`).join('')}</div></div>
    <div class="dropzone" data-a="drop">${icon('download')} Drop a project, a .blend, a .wsk kit or a model here</div>
  </div><div class="side">
    <div class="row wrap" style="margin-bottom:12px">
      <button class="primary" data-a="open" data-sc="Ctrl+O" data-tip="Open a .dfsr project." data-doc="projects">${icon('folder-open')}Open…</button>
      <button data-a="import" data-tip="Import a .blend, .wsk, .glb, .gltf, .obj or .fbx into a new scene." data-doc="import">${icon('file-input')}Import…</button>
      <button data-a="tour" data-tip="A two-minute walk through the interface." data-doc="tour">${icon('compass')}Take the tour</button>
    </div>
    ${rec ? `<div class="tpl recover" data-a="recover" style="margin-bottom:10px;border-color:var(--warn)" data-tip="Reopens the unsaved work exactly as it was." data-doc="recovery"><span class="ti" style="color:var(--warn)">${icon('history')}</span><div><b>Recover last session</b><span>${esc(rec.name)} · ${new Date(rec.time).toLocaleString()}</span></div></div>` : ''}
    <div class="section"><h4>Recent projects ${SET.recent.length ? `<span class="grow"></span><button class="flat" data-a="clear" style="font-size:.85em;text-transform:none;letter-spacing:0">Clear the list</button>` : ''}</h4>
      <div class="recent">${SET.recent.length ? SET.recent.map((r, i) => `<div class="ri" data-i="${i}" title="${esc(r.path)}">${icon('file-box', '', 'var(--acc)')}<div style="min-width:0"><div>${esc(r.name)}</div><div class="p">${esc(r.path)}</div></div></div>`).join('') : `<div class="muted">${bridge.native ? 'Projects you open or save appear here.' : 'Recent projects appear here in the desktop app.'}</div>`}</div></div>
    <div class="row" style="margin-top:14px"><label data-tip="Turn off to start straight into the default scene." data-doc="projects"><input type="checkbox" data-a="show" ${SET.showStart ? 'checked' : ''}>Show this window at startup</label><span class="grow"></span><button data-a="close">Close</button></div>
  </div></div>`);
  const d = openDialog(card, { cls: 'start', onKey: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeStart(); } } });
  d.card.style.padding = '0'; current = d;
  const go = async (fn) => { const r = await fn(); if (r !== false) closeStart(); };
  $$('[data-tg]', card).forEach((b) => (b.onclick = () => { setSetting('defaultTarget', b.dataset.tg); $$('[data-tg]', card).forEach((x) => x.classList.toggle('on', x === b)); }));
  const WS = { animation: 'animation', vfx: 'effects', render: 'rendering' };
  $$('[data-tpl]', card).forEach((t) => (t.onclick = () => go(() => newProject(t.dataset.tpl).then((ok) => { if (ok && WS[t.dataset.tpl]) ACT.switchWorkspace?.(WS[t.dataset.tpl]); return ok; }))));
  $('[data-a=open]', card).onclick = () => { closeStart(); openDialogFiles(); };
  $('[data-a=import]', card).onclick = () => { closeStart(); importDialog(); };
  $('[data-a=tour]', card).onclick = () => { closeStart(); ACT.tour?.(); };
  $('[data-a=close]', card).onclick = closeStart;
  $('[data-a=show]', card).onchange = (e) => setSetting('showStart', e.target.checked);
  const rc = $('[data-a=recover]', card); if (rc) rc.onclick = () => { closeStart(); recover(); };
  const cl = $('[data-a=clear]', card); if (cl) cl.onclick = () => { clearRecent(); showStart(); };
  $$('.ri', card).forEach((r) => (r.onclick = () => { closeStart(); openPath(SET.recent[+r.dataset.i].path); }));
  const dz = $('[data-a=drop]', card);
  dz.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.add('hl'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('hl'));
  dz.addEventListener('drop', async (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.remove('hl'); const files = await ACT.readDropped(e); if (files.length) { closeStart(); await openFiles(files); } });
}

export async function firstRunWelcome() {
  if (!bridge.native) return;
  const st = await bridge.readJSON('desktop.json', {});
  if (st.asked) return;
  await new Promise((res) => {
    const d = openDialog(`<h3>Welcome to ${APP.name}</h3>
      <p class="expl">${APP.name} is a beta: please report bugs. Two quick choices (you can change them later in Preferences ▸ This computer):</p>
      <label class="row" style="margin:6px 0"><input type="checkbox" data-a="desk" checked>Put a ${APP.name} shortcut on the desktop</label>
      <label class="row" style="margin:6px 0"><input type="checkbox" data-a="assoc" checked>Open .dfsr projects (and .uitheme themes) with ${APP.name} when double-clicked</label>
      <div class="btns"><button class="primary" data-a="ok">Continue</button></div>`, { onKey: (e) => { if (e.key === 'Enter') $('[data-a=ok]', d.card).click(); } });
    $('[data-a=ok]', d.card).onclick = async () => {
      const desk = $('[data-a=desk]', d.card).checked, assoc = $('[data-a=assoc]', d.card).checked;
      d.close();
      try { if (desk) await bridge.desktopShortcut(true); if (assoc) await bridge.fileAssociation(true); } catch (e) { toast('Desktop integration: ' + esc(e.message), 'warn'); }
      await bridge.writeJSON('desktop.json', { asked: true, desktop: desk, association: assoc });
      res();
    };
  });
}
