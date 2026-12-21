// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Audio tools shared by the Mixer and Quick FX: noise reduction and the stem splitter (built-in or Demucs).
import { ic } from './icons.js';
import { $, $$, esc, toast, SET, setSetting, choose } from './ui.js';
import { dsp, toBuffer, busy, engine } from './audio/shared.js';
import { decodeAudio, encodeWav, normalize } from './audio/codec.js';

function dialog(html) {          // resolves with the values of every input (by id or name), or null when cancelled
  return new Promise((resolve) => {
    const m = $('#bigModal'); m.innerHTML = html; m.classList.add('open');
    const close = (v) => { m.classList.remove('open'); m.innerHTML = ''; resolve(v); };
    const read = () => { const o = {}; $$('input,select', m).forEach(i => { if (i.type === 'radio') { if (i.checked) o[i.name] = i.value; } else o[i.id || i.name] = i.type === 'checkbox' ? i.checked : i.value; }); return o; };
    $('[data-x]', m).onclick = () => close(null); $('[data-ok]', m).onclick = () => close(read());
    m.onkeydown = (e) => { if (e.key === 'Escape') close(null); };
  });
}

/** Noise reduction. region = [a, b] seconds of pure noise (optional). Returns a new AudioBuffer or null. */
export async function denoise(buffer, region = null) {
  const o = SET.denoise || { amount: 0.7, sensitivity: 0.5 };
  const m = await dialog(`<div class="mini wide" data-doc="denoise"><b>Noise reduction</b>
    <div class="muted">Removes steady background noise: hiss, hum, fans, room tone. Pan learns what the noise sounds like ${region ? '<b>from the part you selected</b>' : 'from the quietest moments of the sound'} and turns it down everywhere.</div>
    <div class="sliders"><label title="How much the noise is turned down"><span>Reduction</span><input type="range" id="dnA" min="0.1" max="1" step="0.05" value="${o.amount}"><em>${Math.round(o.amount * 30)} dB</em></label>
    <label title="Higher removes more, but can make quiet sounds watery"><span>Sensitivity</span><input type="range" id="dnS" min="0" max="1" step="0.05" value="${o.sensitivity}"><em>${Math.round(o.sensitivity * 100)}%</em></label></div>
    ${region ? '' : '<div class="hint">Tip: select a short bit with only noise in it first (drag on the waveform) for a better result.</div>'}
    <div class="row end"><button data-x>Cancel</button><button class="primary" data-ok>Clean</button></div></div>`);
  if (!m) return null;
  const amount = +m.dnA, sensitivity = +m.dnS; setSetting('denoise', { amount, sensitivity });
  try { const out = await dsp('denoise', buffer, { amount, sensitivity, region }, 'Noise reduction'); return toBuffer(out, buffer.sampleRate); }
  catch (e) { toast(e.message, 'warn'); return null; }
}
// live label update for the sliders above
document.addEventListener('input', (e) => { if (e.target.id === 'dnA') e.target.nextElementSibling.textContent = Math.round(e.target.value * 30) + ' dB'; if (e.target.id === 'dnS') e.target.nextElementSibling.textContent = Math.round(e.target.value * 100) + '%'; });

export const STEMS = [['vocals', 'Vocals', 'mic-vocal'], ['drums', 'Drums', 'drum'], ['bass', 'Bass', 'guitar'], ['music', 'Music (everything else)', 'piano']];

/** Split into stems. Returns {vocals, drums, bass, music: AudioBuffer} or null. */
export async function splitStems(buffer, hint = {}) {
  const KEYS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'], sn = SET.split_snap || {};
  const st = await (await fetch('/api/startup')).json();
  const m = await dialog(`<div class="mini wide" data-doc="splitter"><b>Split into stems</b>
    <div class="muted">Separates a song into <b>vocals</b>, <b>drums</b>, <b>bass</b> and <b>music</b> (everything else). The four parts always add back up to the original.</div>
    <label class="chk"><input type="radio" name="sm" value="pan" ${st.demucs ? '' : 'checked'}> <span><b>Built-in splitter</b> — fast, works everywhere. It is approximate: it works best on stereo mixes with the voice in the centre; reverb and cymbals may leak between stems.</span></label>
    <label class="chk"><input type="radio" name="sm" value="demucs" ${st.demucs ? 'checked' : ''}> <span><b>Demucs</b> (AI, much cleaner) — ${st.demucs ? 'installed on this computer. Can take a few minutes.' : 'not installed yet. Pan can install it for you (about 1 GB download, once).'}</span></label>
    <div class="split-snap" data-doc="splitter-snap"><b>${ic('magnet', 14)} Snapping <span class="muted" style="font-weight:400">(built-in splitter) makes the split follow the music</span></b>
      <label class="chk" title="Drum hits are taken only on the beat grid; a kick drum is pulled out of the bass"><input type="checkbox" id="snGrid" ${sn.grid !== false ? 'checked' : ''}> Snap drums to the beat grid</label>
      <div class="row wrap" style="margin:0 0 0 24px"><span class="muted">Tempo</span><input type="number" id="snBpm" min="0" max="300" step="0.1" value="${hint.bpm || 0}" style="width:70px" title="0 = find it"><span class="muted">BPM (0 = find it)</span><span class="muted">Grid</span><select id="snDiv"><option value="1">1/4</option><option value="0.5" selected>1/8</option><option value="0.25">1/16</option></select></div>
      <label class="chk" title="Follows the melody and the bass line note by note, snapped to the key, and takes all the harmonics of each note"><input type="checkbox" id="snNotes" ${sn.notes !== false ? 'checked' : ''}> Snap vocals and bass to the notes</label>
      <div class="row wrap" style="margin:0 0 0 24px"><span class="muted">Key</span><select id="snKey"><option value="-1">find it</option>${KEYS.map((k, i) => `<option value="${i}">${k}</option>`).join('')}</select><select id="snScale"><option value="auto">major / minor: find it</option><option value="major">major</option><option value="minor">minor</option><option value="chromatic">any note</option></select></div>
      <div class="sliders"><label title="How strongly the split follows the grid and the notes (0% = like no snapping)"><span>Strength</span><input type="range" id="snStr" min="0" max="100" step="5" value="${sn.strength ?? 100}"><em>%</em></label></div>
      <div class="hint">Best on music with a steady beat and a clear lead melody. Turn the grid off for free-tempo music.</div></div>
    <div class="row end"><button data-x>Cancel</button><button class="primary" data-ok>Split</button></div></div>`);
  if (!m) return null;
  const method = m.sm || 'pan';
  try {
    if (method === 'demucs') {
      if (!st.demucs && !(await installDemucs())) return null;
      const done = busy('Splitting with Demucs…', 'This can take a few minutes for a full song.');
      try {
        const r = await (await fetch('/api/stems/demucs', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: encodeWav(buffer, 16) })).json();
        if (r.error) throw new Error(r.error);
        const out = {};
        for (const [k, url] of Object.entries(r.stems)) out[k === 'other' ? 'music' : k] = await decodeAudio(new Uint8Array(await (await fetch(url)).arrayBuffer()), k + '.wav');
        return out;
      } finally { done(); }
    }
    const st = +m.snStr / 100; setSetting('split_snap', { grid: m.snGrid, notes: m.snNotes, strength: +m.snStr });
    const snap = { grid: m.snGrid ? { bpm: +m.snBpm || 0, div: +m.snDiv, strength: st } : null, notes: m.snNotes ? { key: +m.snKey, scale: m.snScale, strength: st } : null };
    const res = await dsp('split', buffer, { snap }, 'Splitting into stems'); const info = res.info || {}; delete res.info;
    const KN = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
    if (info.bpm || info.key >= 0) toast(`Snapped to ${info.bpm ? info.bpm + ' BPM' : ''}${info.bpm && info.key >= 0 ? ' · ' : ''}${info.key >= 0 ? KN[info.key] + ' ' + info.scale : ''}`);
    return Object.fromEntries(Object.entries(res).map(([k, ch]) => [k, toBuffer(ch, buffer.sampleRate)]));
  } catch (e) { toast(e.message, 'warn'); return null; }
}

/** Ask, then install Demucs locally (PanData/pylib) with a progress window. Returns true when ready. */
export async function installDemucs() {
  const S = await (await fetch('/api/stems/install/status')).json().catch(() => ({}));
  if (S.installed) return true;
  if (S.can_install === false) { toast('This build of Pan cannot install Demucs by itself. Use the Pan desktop app, or run: pip install demucs', 'warn'); return false; }
  const ok = await choose('Install Demucs?', `If <b>Demucs</b> (the AI stem splitter) is not installed it will be installed locally on your device, do you want to proceed?<br><br><span class="muted">It downloads about 1 GB (Demucs and PyTorch, CPU version) into Pan's data folder, only once. It does not change anything else on your computer, and you can remove it any time by deleting the <code>pylib</code> folder in Pan's data folder.</span>`,
    [['no', 'Cancel'], ['yes', 'Install', true]]);
  if (ok !== 'yes') return false;
  const m = $('#bigModal');
  m.innerHTML = `<div class="mini" data-doc="splitter"><b>${ic('download', 16)} Installing Demucs</b><div class="muted" id="diLog" style="min-height:2.6em;word-break:break-all">Starting…</div><div class="progress"><i id="diBar" style="width:2%"></i></div><div class="hint">You can keep working while it installs. It needs an internet connection.</div><div class="row end"><button data-x>Hide</button></div></div>`;
  m.classList.add('open'); let hidden = false; $('[data-x]', m).onclick = () => { hidden = true; m.classList.remove('open'); };
  await fetch('/api/stems/install', { method: 'POST', body: '' });
  for (;;) {
    await new Promise(r => setTimeout(r, 1200));
    const r = await (await fetch('/api/stems/install/status')).json().catch(() => ({ state: 'error', log: 'Pan stopped answering' }));
    if (!hidden) { $('#diLog').textContent = r.log || ''; $('#diBar').style.width = (r.pct || 2) + '%'; }
    if (r.state === 'done') { m.classList.remove('open'); m.innerHTML = ''; toast('Demucs is installed'); return true; }
    if (r.state === 'error') { m.classList.remove('open'); m.innerHTML = ''; toast('Demucs could not be installed: ' + r.log, 'warn'); return false; }
  }
}

/** Simple 3-band EQ + gain, rendered offline. eq = {low, mid, high, gain} in dB */
export const EQ_BANDS = [['low', 'Low', 'lowshelf', 200], ['mid', 'Mid', 'peaking', 1000], ['high', 'High', 'highshelf', 4500]];
function eqChain(ctx, input, eq) {
  let n = input; const bands = {}; for (const [k, , type, f] of EQ_BANDS) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (type === 'peaking') b.Q.value = 0.8; b.gain.value = eq[k] || 0; n.connect(b); n = b; bands[k] = b; }
  const g = ctx.createGain(); g.gain.value = Math.pow(10, (eq.gain || 0) / 20); n.connect(g); g._b = bands; return g;
}
export async function eqBuffer(buf, eq) {
  if (!eq || EQ_BANDS.every(([k]) => !eq[k]) && !eq.gain) return buf;
  const ctx = new OfflineAudioContext(buf.numberOfChannels, buf.length, buf.sampleRate), s = ctx.createBufferSource(); s.buffer = buf;
  eqChain(ctx, s, eq).connect(ctx.destination); s.start(); return ctx.startRendering();
}
const eqFlat = () => ({ low: 0, mid: 0, high: 0, gain: 0 });

/** Shows the stems with play buttons, a mute ("use") box and a small EQ for each; returns the chosen action.
 *  The EQ is applied to the stems object in place, so callers get the EQ'd stems. */
export async function stemsResult(stems, actions) {
  let playing = [], solo = null;
  const eqs = Object.fromEntries(STEMS.map(([k]) => [k, eqFlat()]));
  const m = $('#bigModal');
  const sl = (k, p, lbl, min, max, tip) => `<label title="${tip}"><span>${lbl}</span><input type="range" data-eq="${k}" data-p="${p}" min="${min}" max="${max}" step="0.5" value="0"><em>0 dB</em></label>`;
  m.innerHTML = `<div class="mini wide" data-doc="stems-eq"><b>Stems</b><div class="muted">Listen to each stem, untick the ones you don't want, and shape them with the EQ if needed. Play all plays the stems together, as you set them.</div>
    <div class="stems">${STEMS.map(([k, l, i]) => stems[k] ? `<div class="stem eq" data-stem="${k}"><div class="row" style="margin:0"><button class="icb" data-play="${k}" title="Play this stem alone">${ic('play', 14)}</button><span class="sname">${ic(i, 16)} ${l}</span><span class="spacer"></span><button class="ghost tiny" data-flat="${k}" title="Reset the EQ">flat</button><label class="chk"><input type="checkbox" data-keep="${k}" checked> use</label></div>
      <div class="sliders eqs">${sl(k, 'low', 'Low', -18, 18, 'Bass: below about 200 Hz')}${sl(k, 'mid', 'Mid', -18, 18, 'Body and presence: around 1 kHz')}${sl(k, 'high', 'High', -18, 18, 'Air and brightness: above about 4.5 kHz')}${sl(k, 'gain', 'Volume', -24, 12, 'Level of this stem')}</div></div>` : '').join('')}</div>
    <div class="row end"><button class="icb" data-all title="Play all the stems in use, with their EQ">${ic('play', 14)}Play all</button><span class="spacer"></span>${actions.map(([id, l, p]) => `<button data-act="${id}" class="${p ? 'primary' : ''}">${esc(l)}</button>`).join('')}<button data-x>Cancel</button></div></div>`;
  m.classList.add('open');
  const live = {};       // live EQ nodes while playing, so slider moves are heard at once
  return new Promise((resolve) => {
    const stop = () => { for (const p of playing) { try { p.stop(); } catch { } } playing = []; for (const k in live) delete live[k]; $$('[data-play]', m).forEach(b => b.innerHTML = ic('play', 14)); $('[data-all]', m).innerHTML = ic('play', 14) + 'Play all'; solo = null; };
    const start = async (keys) => { await engine.init(); stop(); const t = engine.ctx.currentTime + 0.05;
      for (const k of keys) { const s = engine.ctx.createBufferSource(); s.buffer = stems[k]; const out = eqChain(engine.ctx, s, eqs[k]); out.connect(engine.out); live[k] = out; s.start(t); playing.push(s); s.onended = () => { if (playing[0] === s) stop(); }; } };
    $$('[data-play]', m).forEach(b => b.onclick = async () => { const k = b.dataset.play; if (solo === k) return stop(); await start([k]); solo = k; b.innerHTML = ic('square', 14); });
    $('[data-all]', m).onclick = async (e) => { if (solo === '*') return stop(); await start(STEMS.map(s => s[0]).filter(k => stems[k] && $(`[data-keep="${k}"]`, m)?.checked)); solo = '*'; e.currentTarget.innerHTML = ic('square', 14) + 'Stop'; };
    const setNode = (k, p, v) => { const n = live[k]; if (!n?._b) return; if (p === 'gain') n.gain.value = Math.pow(10, v / 20); else n._b[p].gain.value = v; };
    $$('[data-eq]', m).forEach(r => { r.oninput = () => { const k = r.dataset.eq, p = r.dataset.p, v = +r.value; eqs[k][p] = v; r.nextElementSibling.textContent = (v > 0 ? '+' : '') + v + ' dB'; setNode(k, p, v); };
      r.ondblclick = () => { r.value = 0; r.oninput(); }; });
    $$('[data-flat]', m).forEach(b => b.onclick = () => $$(`[data-eq="${b.dataset.flat}"]`, m).forEach(r => { r.value = 0; r.oninput(); }));
    const close = async (v) => { stop(); if (v) { const done = busy('Applying the EQ…'); try { for (const k of v.keep) stems[k] = await eqBuffer(stems[k], eqs[k]); } finally { done(); } } m.classList.remove('open'); m.innerHTML = ''; resolve(v); };
    $('[data-x]', m).onclick = () => close(null);
    $$('[data-act]', m).forEach(b => b.onclick = () => close({ action: b.dataset.act, keep: $$('[data-keep]', m).filter(c => c.checked).map(c => c.dataset.keep), eq: eqs }));
  });
}
export { normalize };
