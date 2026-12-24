// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Preferences (Ctrl+,): General, Viewport, Animation, Files & Blender, This computer,
// Add-ons (built in), Plug-ins (installed), Claude. The frame and the Add-ons / Plug-ins panes are the suite's
// shared ones (packages/suite-core/ui), so they look the same in every Kitchen program.
import { $, $$, h, esc, icon, openDialog, toast, confirmBox, T } from './ui.js';
import { SET, setSetting, APP, bus } from './state.js';
import { bridge } from './bridge.js';
import { blenderMissing } from './files.js';
import { pluginList, setPluginEnabled } from './plugins.js';
import { claudeBody } from './mcp.js';
import * as K from '/kitchen-ui/kitchen-ui.js';   // the suite's shared interface kit (packages/suite-core/ui)

const TABS = [
  ['general', 'General', 'settings'], ['language', 'Language', 'languages'], ['viewport', 'Viewport', 'box'], ['animation', 'Animation', 'film'], ['files', 'Files & Blender', 'folder'],
  ['windows', 'This computer', 'monitor'], ['addons', 'Add-ons', 'puzzle'], ['plugins', 'Plug-ins', 'plug'], ['claude', 'Claude', 'bot'],
];
export async function showPrefs(tab = 'general') {
  // a Diffuser dialog (so its shortcuts stay off while Preferences is open) that holds the suite's shared frame
  const d = openDialog('<div></div>', { wide: true, onKey: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d.close(); } } });
  const ui = K.prefs(d.ov, { tabs: TABS.map(([id, label, ic]) => ({ id, label, icon: ic })), tab, body: '', onTab: (t) => show(t), onClose: () => d.close() });
  d.card = ui.root;
  const content = ui.body;
  const chk = (key, label, tip = '', after) => { const r = h(`<label class="row" style="margin:7px 0" data-tip="${esc(tip)}"><input type="checkbox" ${SET[key] ? 'checked' : ''}>${label}</label>`); $('input', r).onchange = (e) => { setSetting(key, e.target.checked); after && after(e.target.checked); }; return r; };
  const sel = (key, label, opts, tip = '') => { const r = h(`<div class="field-row" data-tip="${esc(tip)}"><label>${label}</label><select>${opts.map(([v, l]) => `<option value="${v}" ${String(SET[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`); $('select', r).onchange = (e) => setSetting(key, isNaN(+e.target.value) || e.target.value === '' ? e.target.value : +e.target.value); return r; };
  const show = async (t) => {
    $$('[data-kptab]', ui.root).forEach((x) => x.classList.toggle('on', x.dataset.kptab === t));
    content.innerHTML = ''; content.dataset.doc = 'preferences';
    if (t === 'language') { content.append(K.languagePane({ rerender: () => show('language') })); return; }
    if (t === 'general') {
      content.append(
        chk('showStart', 'Show the start window when Diffuser opens'),
        chk('reopenLayout', 'Reopen with the layout I closed with', 'Panels, docks and the active workspace come back as you left them.'),
        chk('advanced', 'Advanced view (every parameter: interpolation, update modes, Bezier tracks, Godot paths)', 'Simple view shows what most people need. You can also switch from View ▾.', (v) => document.body.classList.toggle('advanced', v)),
        sel('autosaveSec', 'Recovery copy every', [[10, '10 seconds'], [30, '30 seconds'], [60, '1 minute'], [300, '5 minutes'], [0, 'Never']], 'While you have unsaved changes, a recovery copy is written to the data folder. A real save clears it.'),
        h(`<p class="muted">Diffuser ${esc(bridge.version)} · data folder: ${esc(await bridge.dataDir())}</p>`),
      );
    } else if (t === 'viewport') {
      content.append(
        sel('navStyle', 'Mouse', [['whisk', 'Left-drag orbits, right-drag pans (like Whisk)'], ['blender', 'Middle-drag orbits, Shift+middle pans (like Blender)']], 'The wheel always zooms toward the mouse.'),
        chk('msaa', 'Smooth edges (anti-aliasing). Takes effect after a restart.'),
        h('<p class="muted">Shading, grid, snapping and the view are in the viewport header.</p>'),
      );
    } else if (t === 'animation') {
      content.append(chk('autoKey', 'Auto-key: moving or changing any property writes a key at the playhead'), chk('keyAnimated', 'Changing a property that is already animated writes a key at the playhead', 'When off, the change only lasts until the playhead moves, like Godot.'), chk('snapAnim', 'Snap keys and the playhead to the animation step'), chk('showFps', 'Show the step and the ruler in frames per second instead of seconds'));
    } else if (t === 'files') {
      const bp = bridge.native ? await bridge.findBlender() : null;
      const box = h(`<div><div class="field-row"><label>Blender</label><span>${bp ? esc(bp) : '<span class="warn-t">Not found</span>'}</span></div>
        <div class="row" style="margin:6px 0 12px 138px"><button data-a="bl" ${bridge.native ? '' : 'disabled'}>${icon('folder-open')}Choose blender.exe…</button></div>
        <p class="muted">Diffuser uses your own Blender (3.6 or newer) in the background to read .blend, .abc and .dae files. Nothing is installed.</p>
        <div class="row"><button data-a="data" ${bridge.native ? '' : 'disabled'}>${icon('folder-open')}Open data folder</button></div></div>`);
      $('[data-a=bl]', box).onclick = async () => { await blenderMissing(); show('files'); };
      $('[data-a=data]', box).onclick = () => bridge.openDataFolder();
      content.appendChild(box);
    } else if (t === 'windows') {
      const has = bridge.native ? await bridge.hasDesktopShortcut() : false;
      const box = h(`<div><p class="muted">Diffuser needs no installer and no admin rights. Its Start Menu shortcut is refreshed every time it starts.</p>
        <div class="row" style="margin:8px 0"><button data-a="desk" ${bridge.native ? '' : 'disabled'}>${icon('monitor')}${has ? 'Update' : 'Create'} desktop shortcut</button>${has ? `<button data-a="nodesk">${icon('x')}Remove it</button>` : ''}</div>
        <div class="row" style="margin:8px 0"><button data-a="assoc" ${bridge.native ? '' : 'disabled'}>${icon('link')}Open .dfsr and .uitheme files with Diffuser</button><button data-a="noassoc" ${bridge.native ? '' : 'disabled'}>${icon('x')}Remove</button></div>
        <p class="muted">The file association is for your Windows user only. Never copy Diffuser.exe alone: it needs the files next to it. Use the shortcut instead.</p></div>`);
      const run = async (fn, msg) => { try { await fn(); toast(msg); show('windows'); } catch (e) { toast(esc(e.message), 'warn'); } };
      $('[data-a=desk]', box).onclick = () => run(() => bridge.desktopShortcut(true), 'Desktop shortcut ready.');
      const nd = $('[data-a=nodesk]', box); if (nd) nd.onclick = () => run(() => bridge.desktopShortcut(false), 'Desktop shortcut removed.');
      $('[data-a=assoc]', box).onclick = () => run(() => bridge.fileAssociation(true), 'Done: .dfsr and .uitheme files now open with Diffuser.');
      $('[data-a=noassoc]', box).onclick = () => run(() => bridge.fileAssociation(false), 'File association removed.');
      content.appendChild(box);
    } else if (t === 'addons') {
      // Add-ons: parts of Diffuser that ship with it and are switched on here (suite rule: built in = Add-ons)
      const { pbrMakerOn, setPbrMaker } = await import('./pbrmaker.js'); const { inflatablesOn, setInflatables } = await import('./inflate.js');
      content.appendChild(K.addonsPane({ addons: [{ id: 'pbr', name: 'PBR Maker · material library', icon: 'palette', on: pbrMakerOn(), needsReload: true,
        summary: 'A <b>Materials</b> workspace for physically based materials: a library of presets (gold, marble, kintsugi, stone, metals, glass, liquids…), your project\'s materials and <b>My library</b> (saved in the data folder for every project).',
        details: 'A studio preview, every map (base colour, normal, roughness, metallic, ORM, height, AO, emission, opacity) and drag-and-drop onto meshes. Materials export to Godot (StandardMaterial3D), Blender (Principled BSDF) and Unreal (Material assets). Works offline.',
        toggle: (on) => setPbrMaker(on),
        onReload: async () => { const { P } = await import('./doc.js'); if (P.dirty && !(await confirmBox('Reload without saving?', 'The project has unsaved changes. They are lost if Diffuser reloads now.', 'Reload'))) return; const { flushSettings } = await import('./state.js'); await flushSettings(); bridge.reload(); } },
      { id: 'inflatables', name: T('inflate.addon'), icon: 'puzzle', on: inflatablesOn(), summary: T('inflate.addon_summary'), details: T('inflate.addon_details'), toggle: async (on) => { await setInflatables(on); bus.emit('sel'); } }] }));
    } else if (t === 'plugins') {
      // Plug-ins: the suite's shared list and installer; Diffuser keeps its own on/off state
      content.appendChild(K.pluginsPane({ canInstall: bridge.native, list: () => pluginList(), setEnabled: (id, on) => setPluginEnabled(id, on),
        rerender: () => show('plugins'), onReload: () => bridge.reload(),
        folderNote: 'Plug-ins are JavaScript modules that add menu items and panels. A plug-in is a <b>.zip</b> or a folder with a <code>plugin.json</code>, or a single <b>.js</b> file; an example (hello-diffuser) is in the examples/plugins folder. Changes apply after reloading Diffuser.' }));
    } else if (t === 'claude') {
      content.appendChild(await claudeBody());
    }
  };
  show(tab);
}
