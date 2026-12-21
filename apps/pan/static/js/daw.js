// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Importing Ableton Live, Logic Pro and GarageBand projects into a (simplified) Pan mixer session.
import { ic } from './icons.js';
import { $, $$, esc, jpost, toast } from './ui.js';
import { P, assetOf, addFileAsset, newTrack, newId, newProject, confirmLeave, markDirty, updateTitle } from './project.js';
import { readZip, AUDIO_EXT } from './audio/codec.js';
import { fxItem, FX } from './audio/fx.js';
import { busy } from './audio/shared.js';

const INFO = {
  als: { name: 'Ableton Live', ext: '.als', keep: ['audio clips with their position, length, trims, loops, fades and clip gain', 'track names, volume, pan and mute, and the tempo',
    'common Ableton effects, converted to the closest Pan effect (EQ Eight, Auto Filter, Compressor, Glue, Saturator, Overdrive, Redux, Reverb, Delay/Echo, Utility…)'],
    lose: ['MIDI tracks and instruments (freeze and flatten them in Live first)', 'third-party plug-ins and effects Pan doesn\'t have', 'automation, sends and return tracks, groups', 'warping/time-stretch (clips play at their original speed)'],
    how: 'Choose the <b>project folder</b> (the one with the .als file and the Samples folder) so Pan can find the audio, or a .zip of it.' },
  logicx: { name: 'Logic Pro', ext: '.logicx', keep: ['every audio file of the project, one per track', 'the tempo'],
    lose: ['where the clips are on the timeline (Apple keeps that in a closed format): every file starts at the beginning', 'software instruments, MIDI, effects, plug-ins, automation and the mix'],
    how: 'Choose the <b>.logicx</b> project (on Windows it shows as a folder), or a .zip of it. Best result: in Logic use <i>File ▸ Export ▸ All Tracks as Audio Files</i> and import those files instead (Import ▸ Audio files as aligned stems).' },
  band: { name: 'GarageBand', ext: '.band', keep: ['every audio file of the project, one per track', 'the tempo', 'the full-song preview, if GarageBand saved one'],
    lose: ['where the clips are on the timeline (Apple keeps that in a closed format): every file starts at the beginning', 'software instruments, MIDI, effects, plug-ins, automation and the mix'],
    how: 'Choose the <b>.band</b> project (on Windows it shows as a folder), or a .zip of it. Best result: in GarageBand use <i>Share ▸ Export Song to Disk</i> per track (solo each track) and import those files.' },
};

function chooser(kind) {
  const i = INFO[kind];
  return new Promise((resolve) => {
    const m = $('#bigModal');
    m.innerHTML = `<div class="mini wide" data-doc="importing"><b>Import ${/^[AEIOU]/.test(i.name) ? "an" : "a"} ${i.name} project</b>
      <div class="xwarn"><b><span class="xw">${ic('tb-alert-triangle', 15)}</span> Pan will simplify this project.</b> Pan is not ${i.name}: the project is converted into Pan's simpler mixer, and some things can't come along.</div>
      <div class="cols2"><div><div class="lbl">Comes along</div><ul class="ok">${i.keep.map(x => `<li>${x}</li>`).join('')}</ul></div><div><div class="lbl">Left out or changed</div><ul class="no">${i.lose.map(x => `<li>${x}</li>`).join('')}</ul></div></div>
      <div class="hint">${i.how} Your original project is never changed.</div>
      <div class="row end"><button data-x>Cancel</button><button data-pick="zip" title="A .zip of the project folder">Choose a .zip…</button>${kind === 'als' ? '<button data-pick="file" title="Only the .als file: Pan will ask for the missing audio">Choose the .als file…</button>' : ''}<button class="primary" data-pick="dir">Choose the project folder…</button></div></div>`;
    m.classList.add('open');
    const close = (v) => { m.classList.remove('open'); m.innerHTML = ''; resolve(v); };
    $('[data-x]', m).onclick = () => close(null);
    $$('[data-pick]', m).forEach(b => b.onclick = () => close(b.dataset.pick));
  });
}
function pick(mode, kind) {
  return new Promise((resolve) => {
    const inp = document.createElement('input'); inp.type = 'file';
    if (mode === 'dir') { inp.webkitdirectory = true; } else if (mode === 'zip') inp.accept = '.zip'; else { inp.accept = '.als'; }
    inp.onchange = () => resolve([...inp.files]); inp.oncancel = () => resolve([]); inp.click();
  });
}
/** -> { files: Map(relPath -> () => Promise<Uint8Array>), root: name } */
async function collect(mode, files) {
  const map = new Map(); let rootName = '';
  if (mode === 'zip') {
    const z = readZip(new Uint8Array(await files[0].arrayBuffer())); rootName = files[0].name.replace(/\.zip$/i, '');
    const names = Object.keys(z), top = names.every(n => n.split('/')[0] === names[0].split('/')[0]) ? names[0].split('/')[0] + '/' : '';
    for (const n of names) if (!/__MACOSX|\/\._/.test(n)) map.set(n.slice(top.length), z[n]);
  } else {
    for (const f of files) { const rel = (f.webkitRelativePath || f.name).replace(/\\/g, '/'); const parts = rel.split('/'); if (!rootName) rootName = parts.length > 1 ? parts[0] : f.name;
      map.set(parts.length > 1 ? parts.slice(1).join('/') : rel, async () => new Uint8Array(await f.arrayBuffer())); }
  }
  return { map, rootName };
}
const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const findFile = (map, ref) => {
  const norm = (s) => (s || '').replace(/\\/g, '/').toLowerCase(), keys = [...map.keys()], lk = keys.map(norm);
  for (const want of [ref.relative, ref.absolute]) { if (!want) continue; const w = norm(want); const i = lk.findIndex(k => w.endsWith(k) || k.endsWith(w)); if (i >= 0) return keys[i]; }
  if (ref.name) { const i = lk.findIndex(k => k.endsWith('/' + norm(ref.name)) || k === norm(ref.name)); if (i >= 0) return keys[i]; }
  return null;
};

export async function importDaw(kind) {
  if (!kind) { const r = await new Promise((resolve) => { const m = $('#bigModal'); m.innerHTML = `<div class="mini"><b>Import a project from another program</b><div class="row wrap">${Object.entries(INFO).map(([k, i]) => `<button data-k="${k}">${i.name} (${i.ext})</button>`).join('')}</div><div class="row end"><button data-x>Cancel</button></div></div>`; m.classList.add('open'); const close = (v) => { m.classList.remove('open'); m.innerHTML = ''; resolve(v); }; $('[data-x]', m).onclick = () => close(null); $$('[data-k]', m).forEach(b => b.onclick = () => close(b.dataset.k)); }); if (!r) return; kind = r; }
  const mode = await chooser(kind); if (!mode) return;
  const files = await pick(mode, kind); if (!files.length) return;
  if (!(await confirmLeave())) return;
  let done = busy('Reading the project…');
  try {
    const { map, rootName } = await collect(mode, files);
    let res, report = { missing: [], files: 0 };
    if (kind === 'als') {
      const alsKey = [...map.keys()].filter(k => /\.als$/i.test(k) && !/(^|\/)Backup\//i.test(k)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
      if (!alsKey) throw new Error('No .als file in what you chose');
      res = await (await fetch('/api/import/als', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: await map.get(alsKey)() })).json();
      if (res.error) throw new Error(res.error);
      newProject('mix', alsKey.split('/').pop().replace(/\.als$/i, '')); const mx = P.doc.mixer; mx.tracks = []; mx.bpm = Math.round(res.tempo * 100) / 100;
      const cache = new Map();
      for (const [ti, t] of res.tracks.entries()) {
        const tr = newTrack(t.name, ti); Object.assign(tr, { vol: Math.max(-60, Math.min(12, t.vol)), pan: t.pan, mute: t.mute, fx: t.fx.filter(f => FX[f.type]).map(f => ({ ...fxItem(f.type, f.p), on: f.on })) });
        for (const c of t.clips) {
          const key = findFile(map, c.file); if (!key) { report.missing.push(c.file.name || c.name); continue; }
          if (!cache.has(key)) { try { cache.set(key, await addFileAsset(await map.get(key)(), key.split('/').pop(), { source: 'ableton' })); report.files++; } catch (e) { cache.set(key, null); report.missing.push(key.split('/').pop() + ' (' + e.message + ')'); } }
          const id = cache.get(key); if (!id) continue;
          tr.clips.push({ id: newId('c'), asset: id, start: c.start, offset: c.offset, len: c.len, gain: Math.max(-30, Math.min(18, c.gain || 0)), fadeIn: c.fadeIn || 0, fadeOut: c.fadeOut || 0, rate: 1, name: c.name });
        }
        mx.tracks.push(tr);
      }
      mx.master.vol = res.master.vol; mx.master.fx = res.master.fx.filter(f => FX[f.type]).map(f => ({ ...fxItem(f.type, f.p), on: f.on }));
      if (!mx.tracks.length) mx.tracks.push(newTrack('Audio 1'));
    } else {
      const plists = {};
      for (const [k, f] of map) if (/\.plist$/i.test(k) && /Alternatives\/0*0\/|^Resources\//i.test(k)) { const b = await f(); if (b.length < 2e6) plists[k] = b64(b); }
      res = await jpost('/api/import/apple', { format: kind, files: [...map.keys()], plists });
      newProject('mix', rootName.replace(/\.(logicx|band|zip)$/i, '')); const mx = P.doc.mixer; mx.tracks = []; mx.bpm = Math.round(res.tempo * 100) / 100;
      let list = res.audio; if (!list.length && res.output.length) { list = res.output; res.warnings.unshift('This project has no separate audio files; Pan imported the full-song preview GarageBand saved.'); }
      for (const [i, key] of list.entries()) {
        try { const id = await addFileAsset(await map.get(key)(), key.split('/').pop(), { source: kind }); report.files++;
          const tr = newTrack(key.split('/').pop().replace(/\.[a-z0-9]+$/i, '').replace(/#\d+$/, ''), i); const a = assetOf(id);
          tr.clips.push({ id: newId('c'), asset: id, start: 0, offset: 0, len: a.duration, gain: 0, rate: 1, name: a.name }); mx.tracks.push(tr); }
        catch (e) { report.missing.push(key.split('/').pop() + ' (' + e.message + ')'); }
      }
      if (!mx.tracks.length) mx.tracks.push(newTrack('Audio 1'));
    }
    done(); done = () => { };
    P.dirty = true; updateTitle(); markDirty(); window.pan?.afterImport();
    showReport(INFO[kind].name, res.warnings || [], report);
  } catch (e) { toast('Import failed: ' + e.message, 'warn'); }
  finally { done(); }
}
function showReport(name, warnings, rep) {
  const m = $('#bigModal');
  m.innerHTML = `<div class="mini wide" data-doc="importing"><b>${esc(name)} project imported</b>
    <div class="muted">${P.doc.mixer.tracks.length} tracks, ${rep.files} audio file${rep.files === 1 ? '' : 's'}, ${P.doc.mixer.bpm} BPM. Save it as a Pan project (Ctrl+S) to keep it.</div>
    ${warnings.length ? `<div class="lbl">What was simplified</div><ul class="no">${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    ${rep.missing.length ? `<div class="lbl">Audio that couldn't be found or read</div><ul class="no">${[...new Set(rep.missing)].slice(0, 30).map(w => `<li>${esc(w)}</li>`).join('')}</ul><div class="hint">Choose the whole project folder (with its Samples / Media folder) so Pan can find every file.</div>` : ''}
    <div class="row end"><button class="primary" data-x>OK</button></div></div>`;
  m.classList.add('open'); $('[data-x]', m).onclick = () => { m.classList.remove('open'); m.innerHTML = ''; };
}
