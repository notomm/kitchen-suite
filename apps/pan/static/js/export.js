// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Exporting: quick WAV, "Export sound…" dialog and "Export kit…" dialog (WAV or MP3, folders kept).
import { ic } from './icons.js';
import { $, $$, esc, api, SET, setSetting, toast, safeName, download } from './ui.js';
import { encodeWav, normalize as normBuf, trimSilence, SR } from './audio/codec.js';
import { renderMidi } from './audio/engine.js';
import { writeMidi } from './audio/midifile.js';
import { RES } from './audio/shared.js';

const RATES = [[0, 'Native (22 050 Hz)'], [22050, '22 050 Hz (retro)'], [32000, '32 000 Hz'], [44100, '44 100 Hz (CD)'], [48000, '48 000 Hz']];
let nativeLabel = 'Native (22 050 Hz)';
const KBPS = [[64, '64 kbps — smallest file'], [96, '96 kbps — small'], [128, '128 kbps — good'], [160, '160 kbps'], [192, '192 kbps — high'], [256, '256 kbps — very high'], [320, '320 kbps — best quality']];
const DEFAULTS = { format: 'wav', sample_rate: 0, bits: 16, kbps: 128, normalize: true, trim: false, peak_db: -1, subfolders: true, numbered: false, manifest: false };
const opts = () => ({ ...DEFAULTS, ...(SET.export_opts || {}) });
const hasDirPicker = () => typeof window.showDirectoryPicker === 'function';
const hasSavePicker = () => typeof window.showSaveFilePicker === 'function';
let ctx = null;
export const initExport = (c) => { ctx = c; };

// ---------- rendering one sound to file bytes
async function renderBytes(sound, o) {
  if (sound.kind === 'midi') return encodeBuffer(await renderMidi(sound.midi, sound.instrument, sound.bpm, RES), o);
  const wavOpts = { sample_rate: o.sample_rate, bits: o.format === 'mp3' ? 16 : o.bits, normalize: o.normalize, trim: o.trim, peak_db: o.peak_db };
  const buf = new Uint8Array(await (await api('/api/export/render', { sound, options: wavOpts })).arrayBuffer());
  if (o.format !== 'mp3') return { bytes: buf, ext: 'wav', mime: 'audio/wav' };
  return { bytes: await encodeMp3(buf, o.kbps), ext: 'mp3', mime: 'audio/mpeg' };
}

let lameLoading = null;
function loadLame() {
  if (window.lamejs) return Promise.resolve();
  return lameLoading ||= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = '/static/vendor/lame.min.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load the MP3 encoder'));
    document.head.appendChild(s);
  });
}
async function encodeMp3(wav, kbps) {
  const dv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const sr = dv.getUint32(24, true), ch = dv.getUint16(22, true); let p = 12, start = 0, len = 0;
  while (p + 8 <= wav.length) { const id = String.fromCharCode(...wav.subarray(p, p + 4)), n = dv.getUint32(p + 4, true); if (id === 'data') { start = p + 8; len = n; break; } p += 8 + n + (n & 1); }
  const pcm = new Int16Array(wav.buffer.slice(wav.byteOffset + start, wav.byteOffset + start + (len & ~1)));
  const chans = Array.from({ length: ch }, (_, c) => { const o = new Int16Array(Math.floor(pcm.length / ch)); for (let i = 0; i < o.length; i++) o[i] = pcm[i * ch + c]; return o; });
  return mp3FromPcm(chans, sr, kbps);
}
async function mp3FromPcm(chans, sr, kbps) {
  await loadLame();
  const st = chans.length > 1, enc = new window.lamejs.Mp3Encoder(st ? 2 : 1, sr, kbps); const out = []; const B = 1152;
  for (let i = 0; i < chans[0].length; i += B) { const c = st ? enc.encodeBuffer(chans[0].subarray(i, i + B), chans[1].subarray(i, i + B)) : enc.encodeBuffer(chans[0].subarray(i, i + B)); if (c.length) out.push(c); }
  const f = enc.flush(); if (f.length) out.push(f);
  let tot = 0; for (const c of out) tot += c.length; const res = new Uint8Array(tot); let o = 0; for (const c of out) { res.set(c, o); o += c.length; }
  return res;
}

// ---------- tiny ZIP writer (store, no compression) - fallback when the browser can't write folders
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u) => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const d = new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)), dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate());
  for (const f of files) {
    const name = enc.encode(f.path), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true);
    h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true);
    c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + f.data.length;
  }
  let csize = 0; for (const c of central) csize += c.length;
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

// ---------- save one file (system "Save as" when available, else a normal download)
async function saveOne(bytes, name, ext, mime) {
  if (hasSavePicker()) {
    let h;
    try { h = await window.showSaveFilePicker({ suggestedName: name + '.' + ext, types: [{ description: ext.toUpperCase() + ' audio', accept: { [mime]: ['.' + ext] } }] }); }
    catch (e) { if (e.name === 'AbortError') return null; throw e; }
    const w = await h.createWritable(); await w.write(bytes); await w.close(); return h.name;
  }
  download(new Blob([bytes], { type: mime }), name + '.' + ext); return name + '.' + ext;
}

/** File ▸ Quick export as WAV (Ctrl+E): no dialog, uses your last WAV settings. */
export async function quickExportWav() {
  const sound = ctx.getSound(); const o = { ...opts(), format: 'wav' };
  try {
    let handle = null;
    const name = safeName(ctx.soundName());
    if (hasSavePicker()) {
      try { handle = await window.showSaveFilePicker({ suggestedName: name + '.wav', types: [{ description: 'WAV audio', accept: { 'audio/wav': ['.wav'] } }] }); }
      catch (e) { if (e.name === 'AbortError') return; throw e; }
    }
    const r = await renderBytes(sound, o);
    if (handle) { const w = await handle.createWritable(); await w.write(r.bytes); await w.close(); toast('Saved ' + handle.name); }
    else { download(new Blob([r.bytes], { type: r.mime }), name + '.wav'); toast('Downloaded ' + name + '.wav'); }
  } catch (e) { toast(e.message, 'warn'); }
}

// ---------- dialog
function dialogHtml(title, kit, o) {
  const rates = RATES.map(r => r[0] === 0 ? [0, nativeLabel] : r).filter(r => !(nativeLabel.includes('44 100') && r[0] === 44100));
  const sel = (v, list) => list.map(([k, l]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${l}</option>`).join('');
  return `<div class="mini wide" data-doc="export"><b>${esc(title)}</b>
   <div class="opts">
    <span>Format</span><div class="seg2" id="xFmt"><button data-f="wav" class="${o.format === 'wav' ? 'on' : ''}" title="WAV: uncompressed, perfect quality, big files. Best for game engines and editing.">WAV</button><button data-f="mp3" class="${o.format === 'mp3' ? 'on' : ''}" title="MP3: compressed, small files. Choose the quality (bitrate) below.">MP3</button>${kit ? `<button data-f="mid" class="${o.format === 'mid' ? 'on' : ''}" title="MIDI: only the MIDI sounds of the kit, as .mid files">MIDI</button>` : ''}</div>
    <span class="xa">Sample rate</span><select id="xRate" class="xa" title="Pan synthesizes at 22 050 Hz (retro, crunchy) and mixes at 44 100 Hz. Higher rates only resample: they don't add detail, but some engines or tools want them.">${sel(o.sample_rate, rates)}</select>
    <span class="xw">Bit depth</span><select id="xBits" class="xw" title="WAV only. 16-bit is the standard. 8-bit is extra crunchy and half the size. 24-bit is for further editing.">${sel(o.bits, [[8, '8-bit (lo-fi, half size)'], [16, '16-bit (standard)'], [24, '24-bit (editing)']])}</select>
    <span class="xm">Compression</span><select id="xKbps" class="xm" title="MP3 only. Lower bitrate = smaller file but more artefacts. 128 kbps is fine for most game sounds.">${sel(o.kbps, KBPS)}</select>
    <span class="xa">Loudness</span><label class="chk xa" style="margin:0"><input type="checkbox" id="xNorm" ${o.normalize ? 'checked' : ''}> Normalize to <select id="xPeak">${sel(o.peak_db, [[0, '0 dB'], [-1, '-1 dB'], [-3, '-3 dB'], [-6, '-6 dB']])}</select> peak</label>
    <span class="xa">Silence</span><label class="chk xa" style="margin:0"><input type="checkbox" id="xTrim" ${o.trim ? 'checked' : ''}> Trim silence at the start and end</label>
    ${kit ? `<span>Folders</span><label class="chk" style="margin:0"><input type="checkbox" id="xSub" ${o.subfolders ? 'checked' : ''}> Keep the kit's sub-folders</label>
    <span>File names</span><select id="xNum" title="Numbering keeps the kit order when you sort by name.">${sel(o.numbered ? 1 : 0, [[0, 'Sound name'], [1, '001_Sound name (numbered per folder)']])}</select>
    <span>Extras</span><label class="chk" style="margin:0"><input type="checkbox" id="xMan" ${o.manifest ? 'checked' : ''}> Also write kit.json (list of sounds and patches)</label>` : ''}
   </div>
   <div class="hint" id="xHint"></div>
   <div class="progress" id="xProg" style="display:none"><i></i></div>
   <div class="row end"><button data-x>Cancel</button><button class="primary" id="xGo">${kit ? 'Choose folder & export' : 'Export…'}</button></div></div>`;
}
function openDialog(title, kit, native = 'Native (22 050 Hz)') {
  nativeLabel = native;
  return new Promise((resolve) => {
    const m = $('#bigModal'); const o = opts();
    m.innerHTML = dialogHtml(title, kit, o); m.classList.add('open');
    const read = () => ({ ...o, format: $('#xFmt .on')?.dataset.f || 'wav', sample_rate: +$('#xRate').value, bits: +$('#xBits').value, kbps: +$('#xKbps').value, normalize: $('#xNorm').checked, peak_db: +$('#xPeak').value, trim: $('#xTrim').checked,
      ...(kit ? { subfolders: $('#xSub').checked, numbered: $('#xNum').value === '1', manifest: $('#xMan').checked } : {}) });
    const sync = () => { const f = $('#xFmt .on')?.dataset.f || 'wav'; $$('.xw', m).forEach(e => e.style.display = f === 'wav' ? '' : 'none'); $$('.xm', m).forEach(e => e.style.display = f === 'mp3' ? '' : 'none');
      $$('.xa', m).forEach(e => e.style.display = f === 'mid' ? 'none' : '');
      $('#xHint').innerHTML = (kit ? `<div class="xwarn">${f === 'mid' ? '<span class="xw">' + ic('tb-alert-triangle', 15) + '</span> Only the <b>MIDI sounds</b> of the kit are exported, as .mid files. Audio files and synthesized sounds are <b>not converted to MIDI</b> and are skipped.' : `<span class="xw">${ic('tb-alert-triangle', 15)}</span> Every sound in the kit — synthesized sounds, MIDI parts and audio files — will be <b>converted to ${f.toUpperCase()}</b>.`} The Ignore folder is never exported.</div>` : '') +
        (f === 'wav' ? 'WAV is uncompressed: best quality and the format game engines like most.' : f === 'mp3' ? 'MP3 is compressed: much smaller files. Pan encodes it right here, no extra software needed.' : 'MIDI files keep the notes only; the game or another program chooses the instrument.'); };
    $$('#xFmt button').forEach(b => b.onclick = () => { $$('#xFmt button').forEach(x => x.classList.remove('on')); b.classList.add('on'); sync(); }); sync();
    const close = (v) => { m.classList.remove('open'); m.innerHTML = ''; resolve(v); };
    $('[data-x]', m).onclick = () => close(null);
    $('#xGo').onclick = () => { const v = read(); setSetting('export_opts', v); close(v); };
  });
}

function progress(frac) { const p = $('#xProg'); if (p) { p.style.display = ''; $('i', p).style.width = Math.round(frac * 100) + '%'; } }

/** File ▸ Export sound… */
export async function exportSoundDialog() {
  const o = await openDialog('Export this sound', false); if (!o) return;
  try {
    const sound = ctx.getSound(); const name = safeName(ctx.soundName());
    toast('Rendering…'); const r = await renderBytes(sound, o);
    const saved = await saveOne(r.bytes, name, r.ext, r.mime); if (saved) toast('Saved ' + saved);
  } catch (e) { toast(e.message, 'warn'); }
}

/** File ▸ Export kit… : writes <chosen folder>/<Kit name>/…sounds… with the same sub-folders. */
export async function exportKitDialog(kit) {
  if (!kit) return toast('Open or create a kit first (Kits tab)', 'warn');
  const items = []; let gi = 0; const walk = (nodes, path) => { let i = 0; for (const n of nodes) { if (n.type === 'folder') { if (!n.ignore) walk(n.children, [...path, n.name]); } else items.push({ path, node: n, idx: ++i, gidx: ++gi }); } }; walk(kit.root, []);
  if (!items.length) return toast('This kit has no sounds yet', 'warn');
  let o = await openDialog(`Export kit “${kit.name}” (${items.length} sound${items.length > 1 ? 's' : ''})`, true); if (!o) return;
  if (o.format === 'mid') { const n = items.length; items.splice(0, items.length, ...items.filter(it => it.node.sound.kind === 'midi')); if (!items.length) return toast('This kit has no MIDI sounds to export as .mid', 'warn'); if (items.length < n) toast(`${n - items.length} non-MIDI sound${n - items.length === 1 ? '' : 's'} skipped (audio isn't converted to MIDI)`); }
  let root = null;
  if (hasDirPicker()) {
    try { const parent = await window.showDirectoryPicker({ mode: 'readwrite', id: 'pan-export' }); root = await parent.getDirectoryHandle(safeName(kit.name, 'kit'), { create: true }); }
    catch (e) { if (e.name === 'AbortError') return; return toast(e.message, 'warn'); }
  }
  const m = $('#bigModal'); m.innerHTML = `<div class="mini wide"><b>Exporting “${esc(kit.name)}”…</b><div class="progress" id="xProg"><i></i></div><div class="muted" id="xNow">starting</div></div>`; m.classList.add('open'); progress(0);
  const zipFiles = []; const used = new Set(); let done = 0; const manifest = [];
  try {
    for (const it of items) {
      $('#xNow').textContent = [...it.path, it.node.name].join(' / ');
      const dirs = o.subfolders ? it.path.map(p => safeName(p, 'folder')) : [];
      let base = (o.numbered ? String(o.subfolders ? it.idx : it.gidx).padStart(3, '0') + '_' : '') + safeName(it.node.name);
      const key = (d, b) => (d.join('/') + '/' + b).toLowerCase(); let b = base, n = 2;
      const r = o.format === 'mid' ? { bytes: writeMidi([{ name: it.node.name, notes: it.node.sound.midi.notes, drums: it.node.sound.instrument?.type === 'drums' }], it.node.sound.bpm || 120), ext: 'mid' } : await renderBytes(it.node.sound, o);
      while (used.has(key(dirs, b + '.' + r.ext))) b = `${base} (${n++})`;
      used.add(key(dirs, b + '.' + r.ext));
      const rel = [...dirs, b + '.' + r.ext]; manifest.push({ file: rel.join('/'), name: it.node.name, sound: it.node.sound });
      if (root) { let d = root; for (const p of dirs) d = await d.getDirectoryHandle(p, { create: true }); const fh = await d.getFileHandle(b + '.' + r.ext, { create: true }); const w = await fh.createWritable(); await w.write(r.bytes); await w.close(); }
      else zipFiles.push({ path: safeName(kit.name, 'kit') + '/' + rel.join('/'), data: r.bytes });
      progress(++done / items.length);
    }
    if (o.manifest) {
      const txt = new TextEncoder().encode(JSON.stringify({ kit: kit.name, format: o.format, sounds: manifest }, null, 1));
      if (root) { const fh = await root.getFileHandle('kit.json', { create: true }); const w = await fh.createWritable(); await w.write(txt); await w.close(); } else zipFiles.push({ path: safeName(kit.name, 'kit') + '/kit.json', data: txt });
    }
    if (!root) download(makeZip(zipFiles), safeName(kit.name, 'kit') + '.zip');
    m.classList.remove('open'); m.innerHTML = '';
    toast(root ? `Exported ${done} sounds into the folder “${safeName(kit.name, 'kit')}”` : `Exported ${done} sounds as ${safeName(kit.name, 'kit')}.zip (your browser can't write folders directly)`);
  } catch (e) { m.classList.remove('open'); m.innerHTML = ''; toast('Export stopped: ' + e.message, 'warn'); }
}


// ---------------------------------------------------------------- AudioBuffers (Mixer bounce, Quick FX result)
async function resampleBuf(buf, sr) {
  if (!sr || sr === buf.sampleRate) return buf;
  const oc = new OfflineAudioContext(buf.numberOfChannels, Math.max(1, Math.ceil(buf.duration * sr)), sr); const s = oc.createBufferSource(); s.buffer = buf; s.connect(oc.destination); s.start(); return oc.startRendering();
}
export async function encodeBuffer(buf, o) {
  let b = buf;
  if (o.trim) b = trimSilence(b, -60);
  if (o.normalize) b = normBuf(b, o.peak_db ?? -1);
  b = await resampleBuf(b, o.sample_rate || SR);
  if (o.format === 'mp3') {
    const chans = Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, c) => { const d = b.getChannelData(c), r = new Int16Array(d.length); for (let i = 0; i < d.length; i++) r[i] = Math.max(-32768, Math.min(32767, Math.round(d[i] * 32767))); return r; });
    return { bytes: await mp3FromPcm(chans, b.sampleRate, o.kbps), ext: 'mp3', mime: 'audio/mpeg' };
  }
  return { bytes: encodeWav(b, o.bits), ext: 'wav', mime: 'audio/wav' };
}
/** Quick export of an AudioBuffer (getBuf may be async) as WAV with the last WAV settings. */
export async function quickExportBuffer(getBuf, name) {
  const o = { ...opts(), format: 'wav' }; name = safeName(name);
  try {
    let handle = null;
    if (hasSavePicker()) { try { handle = await window.showSaveFilePicker({ suggestedName: name + '.wav', types: [{ description: 'WAV audio', accept: { 'audio/wav': ['.wav'] } }] }); } catch (e) { if (e.name === 'AbortError') return; throw e; } }
    const r = await encodeBuffer(await getBuf(), o);
    if (handle) { const w = await handle.createWritable(); await w.write(r.bytes); await w.close(); toast('Saved ' + handle.name); }
    else { download(new Blob([r.bytes], { type: r.mime }), name + '.wav'); toast('Downloaded ' + name + '.wav'); }
  } catch (e) { toast(e.message, 'warn'); }
}
export async function exportBufferDialog(getBuf, name, title = 'Export') {
  const o = await openDialog(title, false, 'Project (44 100 Hz)'); if (!o) return false;
  try { toast('Rendering…'); const r = await encodeBuffer(await getBuf(), o); const saved = await saveOne(r.bytes, safeName(name), r.ext, r.mime); if (saved) toast('Saved ' + saved); return !!saved; }
  catch (e) { toast(e.message, 'warn'); return false; }
}
