// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The optional AI add-on of Remove background: installing it (app/cutout.js) and asking it for the subject. Nothing here runs, or is loaded, before the person installs it.
import { $, esc, toast, NATIVE, SET, setSetting } from './ui.js';
import { ic } from './icons.js';
import { T } from './text.js';
const HOME = new URL('../ai-cutout/', import.meta.url).href; let seg = null, picture = null, state = { installed: false };
export const isOn = () => !!SET.addons?.cutai && !!state.installed; export const status = async () => (state = NATIVE?.cutoutStatus ? await NATIVE.cutoutStatus() : { installed: false }); export const known = () => state;
const put = (on) => setSetting('addons', { ...(SET.addons || {}), cutai: on });
/** Preferences ▸ Add-ons: on = install when it is not there, off = only switched off */
export async function toggle(on) { if (!on) { put(false); return true; } await status(); if (state.installed) { put(true); return true; } return installDialog(); }
/** asks first, then downloads with a bar → is it installed */
export function installDialog() {
  return new Promise((done) => {
    const m = document.createElement('div'); m.className = 'modal open'; document.body.append(m); let busy = false; const end = (v) => { m.remove(); done(v); };
    m.innerHTML = `<div class="mini wide" data-doc="cutout-ai"><b>${esc(T('cai.title'))}</b><div>${esc(T('cai.what'))}</div><ul class="caul"><li>${esc(T('cai.local'))}</li><li>${esc(T('cai.size', { mb: state.size || 42 }))}</li><li>${esc(T('cai.from'))}</li></ul><div class="cabar" hidden><i></i></div><div class="muted" data-msg></div><div class="row end"><button data-file>${esc(T('cai.file'))}</button><span class="grow"></span><button data-x>${esc(T('b.cancel'))}</button><button class="primary" data-ok>${ic('download', 14)} ${esc(T('cai.install'))}</button></div></div>`;
    const msg = $('[data-msg]', m), bar = $('.cabar', m), good = () => { status().then(() => { if (!state.installed) { msg.textContent = T(state.model ? 'cai.need_run' : 'cai.need_model'); return; } put(true); toast(T('cai.done')); end(true); }); };
    NATIVE.onCutout((o) => { if (!m.isConnected || !o.total) return; bar.firstChild.style.width = Math.round(o.got / o.total * 100) + '%'; msg.textContent = `${(o.got / 1e6).toFixed(1)} / ${(o.total / 1e6).toFixed(0)} MB`; });
    $('[data-x]', m).onclick = () => { if (busy) NATIVE.cutoutCancel(); else end(false); }; $('[data-ok]', m).onclick = async () => { busy = true; bar.hidden = false; $('[data-ok]', m).disabled = $('[data-file]', m).disabled = true; msg.textContent = T('cai.connect'); const r = await NATIVE.cutoutInstall(); busy = false; if (r.ok) return good(); $('[data-ok]', m).disabled = $('[data-file]', m).disabled = false; bar.hidden = true; msg.textContent = r.why === 'cancelled' ? '' : T('cai.failed', { why: r.why }); };
    $('[data-file]', m).onclick = async () => { const L = await NATIVE.dialog({ mode: 'open', multi: true, filters: [{ name: 'MediaPipe', ext: ['task', 'tgz'] }] }); for (const p of L || []) { const r = await NATIVE.cutoutFile(p); if (!r.ok) { msg.textContent = T('cai.failed', { why: r.why }); return; } } if (L?.length) good(); };
  });
}
export async function remove() { seg?.close?.(); seg = null; last = null; state = await NATIVE.cutoutRemove(); put(false); }
async function ready() { if (seg) return seg; const V = await import(HOME + 'vision_bundle.mjs'), bytes = new Uint8Array(await (await fetch(HOME + 'interactive_segmentation.task')).arrayBuffer()); seg = await V.InteractiveSegmenter.createFromOptions({ wasmLoaderPath: HOME + 'vision_wasm_internal.js', wasmBinaryPath: HOME + 'vision_wasm_internal.wasm' }, { baseOptions: { modelAssetBuffer: bytes, delegate: 'CPU' } }); return seg; }
let last = null;   // the picture the model has seen, and the strokes it knows: one more stroke is then quick
/** where the subject is. strokes = [{ keep: true | false, pts: [[x, y] in 0…1] }] → Uint8Array of the picture's size, 1 = stays */
export async function find(canvas, strokes) {
  const s = await ready(), more = last && last.canvas === canvas && strokes.length === last.S.length + 1 && last.S.every((q, i) => q === strokes[i]), big = Math.max(canvas.width, canvas.height), k = Math.min(1, 1024 / big), w = Math.max(1, Math.round(canvas.width * k)), h = Math.max(1, Math.round(canvas.height * k)); last = null;
  if (!more) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#808080'; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, w, h); picture = x.getImageData(0, 0, w, h); s.setImage(picture); }
  const m = s.segment((more ? strokes.slice(-1) : strokes).map((q) => ({ brushMode: q.keep ? 1 : 2, point: q.pts.map(([a, b]) => ({ x: a, y: b })), isCompleted: true }))), F = m.getAsFloat32Array(), W = m.width || w, H = m.height || h, n = canvas.width, out = new Uint8Array(n * canvas.height), X0 = new Int32Array(n), X1 = new Int32Array(n), FX = new Float32Array(n); last = { canvas, S: [...strokes] };
  for (let i = 0; i < n; i++) { const u = Math.max(0, Math.min(W - 1, (i + 0.5) * W / n - 0.5)); X0[i] = Math.floor(u); X1[i] = Math.min(W - 1, X0[i] + 1); FX[i] = u - X0[i]; }
  for (let j = 0; j < canvas.height; j++) { const v = Math.max(0, Math.min(H - 1, (j + 0.5) * H / canvas.height - 0.5)), a = Math.floor(v) * W, b = Math.min(H - 1, Math.floor(v) + 1) * W, fy = v - Math.floor(v); for (let i = 0; i < n; i++) { const fx = FX[i]; out[j * n + i] = (F[a + X0[i]] * (1 - fx) + F[a + X1[i]] * fx) * (1 - fy) + (F[b + X0[i]] * (1 - fx) + F[b + X1[i]] * fx) * fy > 0.5 ? 1 : 0; } }
  m.close(); return out;
}
/** for the tests: a stand-in with the same calls */
export const useSegmenter = (s) => { seg = s; state = { installed: true }; };
