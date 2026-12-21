// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Mocap ▸ Record: a take from the webcam, with a countdown, straight into the Mocap editor. Video only, unless "Record sound"
// is ticked (off by default): then the microphone is asked for and recorded too, kept as a WAV next to the take (lip-sync).
// The preview is mirrored like a mirror, so moving feels natural; the recording is not mirrored, so the person's left stays left.
// Nothing leaves this computer: the take is kept in memory and saved only if you choose to.
import { $, esc, toast, SET, setSetting } from './ui.js';
import { ic } from './icons.js';

const DEF = { device: '', res: 720, countdown: 5, length: 0, beep: true, mic: false };
let stream = null, rec = null, chunks = [], timers = [], audio = null, mic = null, arec = null, achunks = [];
const stopMic = () => { try { arec?.state !== 'inactive' && arec?.stop(); } catch { } mic?.getTracks().forEach(t => t.stop()); mic = null; };
const stopAll = () => { timers.forEach(clearTimeout); timers = []; try { rec?.state !== 'inactive' && rec?.stop(); } catch { } stream?.getTracks().forEach(t => t.stop()); stream = null; stopMic(); };
/** decoded sound → 16-bit PCM WAV bytes (Godot and Unreal read WAV directly) */
export function toWav(buf) { const ch = Math.min(2, buf.numberOfChannels), n = buf.length, rate = buf.sampleRate, out = new DataView(new ArrayBuffer(44 + n * ch * 2)), w = (o, t) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, rate, true); out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const d = [...Array(ch)].map((_, c) => buf.getChannelData(c)); let o = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, d[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Uint8Array(out.buffer); }
function beep(f = 880, d = 0.12) { try { audio ||= new AudioContext(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.0001, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + d); o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + d + 0.02); } catch { } }
const pickType = () => ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => window.MediaRecorder?.isTypeSupported(t)) || '';

/** open the recorder; resolves with { blob, name } or null when cancelled */
export function recordDialog() {
  return new Promise(async (done) => {
    const c = { ...DEF, ...(SET.mocap_cam || {}) }; const m = $('#bigModal');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { toast('This window cannot use a camera', 'warn'); return done(null); }
    m.innerHTML = `<div class="mini wide camrec" data-doc="mocap-record"><b class="big">${ic('video', 18)} Record with the webcam</b>
      <div class="camview"><video muted playsinline autoplay></video><div class="camcount" hidden></div><div class="camrec-dot" hidden>${ic('circle', 12)} REC <span></span></div><div class="hint center cammsg">Starting the camera…</div></div>
      <div class="opts">
        <span>Camera</span><select data-dev></select>
        <span>Quality</span><select data-res>${[[480, '480p (fastest tracking)'], [720, '720p'], [1080, '1080p']].map(([v, l]) => `<option value="${v}" ${+c.res === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span>Countdown</span><div class="seg2" data-cd>${[0, 3, 5, 10].map(v => `<button data-v="${v}" class="${+c.countdown === v ? 'on' : ''}">${v ? v + ' s' : 'none'}</button>`).join('')}</div>
        <span>Length</span><select data-len>${[[0, 'until I press Stop'], [5, '5 seconds'], [10, '10 seconds'], [20, '20 seconds'], [30, '30 seconds'], [60, '1 minute']].map(([v, l]) => `<option value="${v}" ${+c.length === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span></span><label class="chk"><input type="checkbox" data-beep ${c.beep ? 'checked' : ''}> <span>Beep during the countdown</span></label>
        <span>Sound</span><label class="chk" title="Off by default. On: the microphone is asked for and recorded with the take; the sound is put on the animation it makes (Director: lip-sync stays locked to the movement). It stays on this computer."><input type="checkbox" data-mic ${c.mic ? 'checked' : ''}> <span>Record sound (microphone) <span class="micstate muted"></span></span></label>
      </div>
      <div class="hint">Stand back so your <b>whole body</b> is in the picture, with the camera still and good light. The preview is mirrored like a mirror; the take is not, so your left stays your left. The take stays on this computer.</div>
      <div class="row end"><button data-x>Cancel</button><button class="primary" data-go>${ic('circle', 14)} Start</button></div></div>`;
    m.classList.add('open');
    const v = $('video', m), msg = $('.cammsg', m), go = $('[data-go]', m), cd = $('.camcount', m), dot = $('.camrec-dot', m);
    let state = 'idle';
    const close = (r) => { const was = state; state = 'closed'; if (was === 'closed') return;
      stopAll(); m.classList.remove('open'); m.innerHTML = ''; done(r); };
    const save = () => setSetting('mocap_cam', { device: $('[data-dev]', m).value, res: +$('[data-res]', m).value, countdown: c.countdown, length: +$('[data-len]', m).value, beep: $('[data-beep]', m).checked, mic: $('[data-mic]', m).checked });
    // the microphone only while the box is ticked (and the dialog open)
    const micOn = async () => { const st = $('.micstate', m); if (!$('[data-mic]', m).checked) { stopMic(); st.textContent = ''; return; }
      try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true }, video: false }); st.textContent = '(listening)'; }
      catch (e) { $('[data-mic]', m).checked = false; st.textContent = e.name === 'NotAllowedError' ? '(blocked: allow the microphone for Spatula in Windows Settings ▸ Privacy ▸ Microphone)' : '(no microphone)'; } };
    $('[data-mic]', m).onchange = () => { save(); micOn(); };
    async function open() {
      stopAll(); msg.hidden = false; msg.textContent = 'Starting the camera…'; const res = +$('[data-res]', m).value, dev = $('[data-dev]', m).value || c.device;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(dev ? { deviceId: { exact: dev } } : {}), height: { ideal: res }, width: { ideal: Math.round(res * 16 / 9) }, frameRate: { ideal: 30 } } }); }
      catch (e) { try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true }); } catch (e2) {
        msg.innerHTML = e2.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for Spatula in Windows Settings ▸ Privacy ▸ Camera (“Let desktop apps access your camera”).' : e2.name === 'NotFoundError' ? 'No camera was found on this computer.' : 'The camera could not start: ' + esc(e2.message) + ' (is another program using it?)'; go.disabled = true; return; } }
      v.srcObject = stream; msg.hidden = true; go.disabled = false;
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'), cur = stream.getVideoTracks()[0]?.getSettings().deviceId;
      $('[data-dev]', m).innerHTML = devs.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === cur ? 'selected' : ''}>${esc(d.label || 'Camera ' + (i + 1))}</option>`).join('');
    }
    $('[data-dev]', m).onchange = $('[data-res]', m).onchange = () => { if (state === 'idle') { save(); open(); } };
    m.querySelectorAll('[data-cd] button').forEach(b => b.onclick = () => { c.countdown = +b.dataset.v; m.querySelectorAll('[data-cd] button').forEach(x => x.classList.toggle('on', x === b)); save(); });
    $('[data-x]', m).onclick = () => close(null); m.onkeydown = (e) => { if (e.key === 'Escape') close(null); };
    const finish = () => new Promise((res) => { if (!rec || rec.state === 'inactive') return res(); rec.onstop = () => res(); rec.stop(); });
    go.onclick = async () => {
      if (state === 'recording') { go.disabled = true; await finish(); return; }
      if (state !== 'idle' || !stream) return; save(); state = 'counting'; go.innerHTML = `${ic('square', 14)} Stop`;
      const beepOn = $('[data-beep]', m).checked, length = +$('[data-len]', m).value;
      m.querySelectorAll('select, [data-cd] button, [data-beep], [data-mic]').forEach(x => x.disabled = true);
      for (let s = c.countdown; s > 0; s--) { if (state !== 'counting') return; cd.hidden = false; cd.textContent = s; if (beepOn) beep(660); await new Promise(r => timers.push(setTimeout(r, 1000))); }
      cd.hidden = true; if (state !== 'counting') return; if (beepOn) beep(1320, 0.25);
      chunks = []; const type = pickType(); rec = new MediaRecorder(stream, { mimeType: type || undefined, videoBitsPerSecond: 8e6 });
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const t0 = performance.now(); state = 'recording'; dot.hidden = false; const tick = () => { if (state !== 'recording') return; const s = (performance.now() - t0) / 1000; $('span', dot).textContent = s.toFixed(1) + ' s' + (length ? ' / ' + length + ' s' : ''); timers.push(setTimeout(tick, 100)); }; tick();
      if (length) timers.push(setTimeout(() => { if (state === 'recording') go.click(); }, length * 1000));
      let tv = 0, ta = 0; rec.addEventListener('start', () => { tv = performance.now(); }, { once: true });
      if (mic) { achunks = []; arec = new MediaRecorder(mic, { mimeType: ['audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t)) || undefined }); arec.ondataavailable = (e) => { if (e.data.size) achunks.push(e.data); }; arec.addEventListener('start', () => { ta = performance.now(); }, { once: true }); arec.start(250); }
      rec.start(250);
      rec.onstop = null; const stopped = new Promise(r => rec.addEventListener('stop', r, { once: true })); await stopped;
      if (state === 'closed') return; state = 'done'; const blob = new Blob(chunks, { type: (type || 'video/webm').split(';')[0] });
      const d = new Date(), p = (n) => String(n).padStart(2, '0'), name = `Webcam ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`;
      if (blob.size < 1000) { toast('Nothing was recorded', 'warn'); return close(null); }
      let sound = null;
      if (arec) { await new Promise(r => { if (arec.state === 'inactive') return r(); arec.addEventListener('stop', r, { once: true }); arec.stop(); });
        try { const ab = await new Blob(achunks).arrayBuffer(); audio ||= new AudioContext(); sound = { bytes: toWav(await audio.decodeAudioData(ab)), name: name.replace(/\.\w+$/, '.wav'), offset: tv && ta ? +((ta - tv) / 1000).toFixed(4) : 0 }; } /* offset: how much later the sound started than the picture */ catch (e) { toast('The sound could not be kept: ' + e.message, 'warn'); } }
      close({ blob, name, seconds: (performance.now() - t0) / 1000, sound });
    };
    await open(); if (c.mic) micOn();
  });
}
