// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Export the Mixer for Ableton Live, Logic Pro or GarageBand.
// Their project files (.als, .logicx, .band) are closed formats, so Pan writes what every DAW opens perfectly:
// one WAV per track, all starting at bar 1 and the same length (drag them in together and everything lines up),
// one .mid per MIDI track (with the tempo), and a "how to open" note for that DAW.
import { $, esc, toast, safeName, download, choose } from './ui.js';
import { P } from './project.js';
import { renderMix, projectEnd } from './audio/engine.js';
import { RES } from './audio/shared.js';
import { encodeWav } from './audio/codec.js';
import { writeMidi } from './audio/midifile.js';
import { makeZip } from './export.js';

const NAMES = { ableton: 'Ableton Live', logic: 'Logic Pro', garageband: 'GarageBand' };
const HOWTO = {
  ableton: `OPEN IN ABLETON LIVE
1. Make a new Live Set and set the tempo to {bpm} BPM ({sig}/4).
2. Switch to Arrangement View (Tab).
3. Select every .wav file in the "Audio" folder and drag them together onto the empty track area at bar 1:
   Live makes one track per file, all lined up from the start.
4. Drag each .mid file from the "MIDI" folder onto its own MIDI track at bar 1 and pick an instrument.
Tip: turn Warp off for the audio clips (they are already at {bpm} BPM) or leave it on to change the tempo later.`,
  logic: `OPEN IN LOGIC PRO
1. Make a new empty project and set the tempo to {bpm} BPM ({sig}/4).
2. Select every .wav file in the "Audio" folder in Finder and drag them together into the Tracks area at bar 1.
   In the dialog choose "Create new tracks" and "Place all files on one track each": everything lines up.
3. Drag the .mid files from the "MIDI" folder onto the Tracks area: Logic makes software-instrument tracks.
   (Or File > Import > MIDI File.) Then choose the instruments you like.`,
  garageband: `OPEN IN GARAGEBAND
1. Make a new Empty Project and set the tempo to {bpm} BPM ({sig}/4).
2. Drag every .wav file from the "Audio" folder into the tracks area at bar 1 (you can drag them together):
   GarageBand makes one audio track each, lined up from the start.
3. Drag the .mid files from the "MIDI" folder into the tracks area: they become software-instrument tracks.
   Pick a sound for each one in the Library.`,
};

async function pickRoot(name) {
  if (typeof window.showDirectoryPicker !== 'function') return null;
  const parent = await window.showDirectoryPicker({ mode: 'readwrite', id: 'pan-daw' }); return parent.getDirectoryHandle(name, { create: true });
}
async function writeTo(root, rel, bytes) { let d = root; const parts = rel.split('/'); for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true }); const fh = await d.getFileHandle(parts[parts.length - 1], { create: true }); const w = await fh.createWritable(); await w.write(bytes); await w.close(); }

export async function exportDaw(kind) {
  const mx = P.doc.mixer, end = projectEnd(mx); if (!end) return toast('The Mixer is empty: add some clips first', 'warn');
  const fx = await choose(`Export for ${NAMES[kind]}`, `Pan writes one WAV per track (all from bar 1, ${end.toFixed(1)} s long) and one .mid per MIDI track, plus instructions for ${NAMES[kind]}. ${esc(NAMES[kind])} project files are a closed format, so this is the way that always works: the tracks line up perfectly.<br><br>Keep Pan's effects in the audio, or export the tracks dry so you can add ${esc(NAMES[kind])}'s own effects?`,
    [['cancel', 'Cancel'], ['dry', 'Dry (no effects)'], ['wet', 'With Pan\'s effects', true]]);
  if (!fx || fx === 'cancel') return;
  const folder = safeName(P.doc.name || 'Pan song') + ' - for ' + NAMES[kind];
  let root = null; try { root = await pickRoot(folder); } catch (e) { if (e.name === 'AbortError') return; }
  const m = $('#bigModal'); m.innerHTML = `<div class="mini wide"><b>Exporting for ${esc(NAMES[kind])}…</b><div class="progress"><i></i></div><div class="muted" id="dxNow">starting</div></div>`; m.classList.add('open');
  const prog = (f, txt) => { $('.progress i', m).style.width = Math.round(f * 100) + '%'; $('#dxNow').textContent = txt; };
  const files = [], put = async (rel, bytes) => { if (root) await writeTo(root, rel, bytes); else files.push({ path: folder + '/' + rel, data: bytes }); };
  try {
    const dryMx = fx === 'dry' ? { ...mx, buses: [], master: { ...mx.master, fx: [] }, tracks: mx.tracks.map(t => ({ ...t, fx: [], sends: [], out: undefined })) } : mx;
    const tracks = mx.tracks.filter(t => t.clips.length && !t.mute); let i = 0; const list = [];
    for (const t of tracks) {
      const n = String(++i).padStart(2, '0') + ' ' + safeName(t.name, 'track'); prog((i - 1) / tracks.length, t.name);
      const buf = await renderMix(dryMx, RES, { only: new Set([t.id]), master: false, from: 0, to: end, tail: 0 });
      await put(`Audio/${n}.wav`, encodeWav(buf, 24)); list.push(`${n}.wav`);
      if (t.type === 'midi') {
        const sp = 60 / (mx.bpm || 120), notes = [];
        for (const c of t.clips) { if (c.mute) continue; const part = P.doc.midis[c.midi]; if (!part) continue; const loopB = part.beats || 4, off = (c.offset || 0) / sp, lenB = c.len / sp, reps = c.loop ? Math.ceil((lenB + off) / loopB) : 1;
          for (let r = 0; r < reps; r++) for (const x of part.notes) { const tb = r * loopB + x.t - off; if (tb < 0 || tb >= lenB) continue; notes.push({ ...x, t: c.start / sp + tb, d: Math.min(x.d, lenB - tb) }); } }
        await put(`MIDI/${n}.mid`, writeMidi([{ name: t.name, notes, drums: t.instrument?.type === 'drums' }], mx.bpm || 120)); list.push(`${n}.mid`);
      }
    }
    prog(0.95, 'the full mix (for reference)');
    const mix = await renderMix(mx, RES, { from: 0, to: end, tail: 2 }); await put(`${safeName(P.doc.name || 'mix')} - full mix (reference).wav`, encodeWav(mix, 24));
    const info = HOWTO[kind].replaceAll('{bpm}', mx.bpm || 120).replaceAll('{sig}', mx.sig || 4)
      + `\n\nFROM PAN\nProject: ${P.doc.name}\nTempo: ${mx.bpm || 120} BPM, ${mx.sig || 4}/4\nLength: ${end.toFixed(2)} s\nEffects: ${fx === 'wet' ? "Pan's effects are in the audio (sends and buses included)" : 'dry: no effects, no sends'}\nFiles:\n  ${list.join('\n  ')}\n`;
    await put(`HOW TO OPEN IN ${NAMES[kind].toUpperCase()}.txt`, new TextEncoder().encode(info.replace(/\n/g, '\r\n')));
    if (!root) download(makeZip(files), folder + '.zip');
    toast(root ? `Exported ${tracks.length} tracks into “${folder}”` : `Exported ${tracks.length} tracks as ${folder}.zip`);
  } catch (e) { toast('Export stopped: ' + e.message, 'warn'); }
  finally { m.classList.remove('open'); m.innerHTML = ''; }
}
