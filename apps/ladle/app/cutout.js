// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The optional AI add-on "Find the subject" (Remove background). Ladle ships WITHOUT any AI: only when you install the add-on are the
// runtime (MediaPipe Tasks Vision, Apache-2.0, from the npm registry) and the model (MagicTouch, Apache-2.0, from Hugging Face) downloaded, once,
// into LadleData/models-cutout. Every file is checked against its known SHA-256. After that it runs on this computer only: the page's security policy lets nothing out.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const RUN = { name: 'MediaPipe Tasks Vision', version: '1.4.0', license: 'Apache-2.0', approx: 11e6, url: 'https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.4.0.tgz', files: { 'vision_bundle.mjs': '17897aaa970254b67480e15e574a07eefff881b837e64e686e0b09ccd1db80e6', 'wasm/vision_wasm_internal.js': '6923fb81cd329cc178bf6431810b075a5318ed82d4727ed0c14b99b4657159bb', 'wasm/vision_wasm_internal.wasm': 'f576c8eb51efd419e700b13c5802cfb9df1d150e1ada442a73eb1194bb2683e3' } };
const MODEL = { name: 'MagicTouch interactive segmenter', license: 'Apache-2.0', file: 'interactive_segmentation.task', approx: 30525312, sha256: '38431bc66b883404e8397f74c3579404315b9b52b04a46c6346fe906a7309b03', url: 'https://huggingface.co/litert-community/MediaPipe-InteractiveSegmenter-MagicTouch/resolve/main/interactive_segmentation.task' };
module.exports = function cutout({ data, net, send }) {
  const DIR = path.join(data, 'models-cutout'), MAN = path.join(DIR, 'manifest.json'); let dl = null; const at = (f) => path.join(DIR, path.basename(f)), has = (f) => fs.existsSync(at(f));
  const runtime = () => Object.keys(RUN.files).every(has), status = () => { let m = {}; try { m = JSON.parse(fs.readFileSync(MAN, 'utf8')); } catch { /* not installed */ } return { installed: runtime() && has(MODEL.file), runtime: runtime(), model: has(MODEL.file), busy: !!dl, size: Math.round((RUN.approx + MODEL.approx) / 1e6), dir: DIR, ...m }; };
  const note = (patch) => { let m = {}; try { m = JSON.parse(fs.readFileSync(MAN, 'utf8')); } catch { /* first */ } fs.writeFileSync(MAN, JSON.stringify({ ...m, ...patch, when: new Date().toISOString() }, null, 1)); };
  const put = (f, b) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(at(f), b); };
  function untar(buf) { const out = new Map(), text = (a, b) => buf.toString('utf8', a, b).replace(/\0.*$/s, ''); for (let o = 0; o + 512 <= buf.length;) { const name = text(o, o + 100); if (!name) break; const size = parseInt(text(o + 124, o + 136).trim() || '0', 8), pre = text(o + 345, o + 500), type = buf[o + 156]; if (type === 48 || type === 0) out.set(((pre ? pre + '/' : '') + name).replace(/^package\//, ''), buf.subarray(o + 512, o + 512 + size)); o += 512 + Math.ceil(size / 512) * 512; } return out; }
  function keepRuntime(tgz, from) { const L = untar(zlib.gunzipSync(tgz)); for (const [f, h] of Object.entries(RUN.files)) { const b = L.get(f); if (!b) throw new Error(`the package has no ${f}`); if (sha(b) !== h) throw new Error(`${f} is not the expected file (its checksum differs)`); } for (const f of Object.keys(RUN.files)) put(f, L.get(f)); for (const [f, b] of L) if (/^(LICENSE|NOTICE)/i.test(f)) put(f, b); note({ runtime_version: RUN.version, runtime_from: from }); }
  /** mine = a file chosen by hand: a newer model is fine then, as long as it is a MediaPipe model */
  function keepModel(b, from, mine = false) { const h = sha(b); if (h !== MODEL.sha256) { if (!mine) throw new Error('the model on the server is not the one Ladle knows (its checksum differs)'); if (b.length < 1e6 || b.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')) < 0) throw new Error('this is not a MediaPipe .task model'); } put(MODEL.file, b); note({ model_sha256: h, model_from: from, model_size: b.length }); }
  async function get(url, signal, tell) {
    const res = await net.fetch(url, { signal, cache: 'no-store' }); if (!res.ok) throw new Error('the download server answered ' + res.status); const L = [], R = res.body.getReader(); let got = 0;
    for (;;) { let t; const r = await Promise.race([R.read(), new Promise((_, no) => { t = setTimeout(() => no(new Error('the download stopped (no data for 30 s)')), 30000); })]).finally(() => clearTimeout(t)); if (r.done) break; L.push(Buffer.from(r.value)); got += r.value.length; tell(got); } return Buffer.concat(L);
  }
  return {
    status, serve: (rel, file) => file(DIR, path.basename(rel)),
    async install() {
      if (dl) return { ok: false, why: 'busy' }; dl = new AbortController(); const all = (runtime() ? 0 : RUN.approx) + (has(MODEL.file) ? 0 : MODEL.approx); let base = 0; const tell = (got) => send({ got: Math.min(all, base + got), total: all });
      try { if (!runtime()) { keepRuntime(await get(RUN.url, dl.signal, tell), RUN.url); base += RUN.approx; } if (!has(MODEL.file)) keepModel(await get(MODEL.url, dl.signal, tell), MODEL.url); send({ done: true }); return { ok: true, status: { ...status(), busy: false } }; }
      catch (e) { const why = dl.signal.aborted ? 'cancelled' : e.message; return { ok: false, why }; } finally { dl = null; }
    },
    cancel() { dl?.abort(); return true; },
    /** the two files, downloaded by hand on another computer: the .tgz and the .task */
    fromFile(p) { try { const b = fs.readFileSync(p); if (b[0] === 0x1f && b[1] === 0x8b) keepRuntime(b, 'file: ' + path.basename(p)); else keepModel(b, 'file: ' + path.basename(p), true); return { ok: true, status: status() }; } catch (e) { return { ok: false, why: e.message }; } },
    remove() { fs.rmSync(DIR, { recursive: true, force: true }); return status(); }, urls: { runtime: RUN.url, model: MODEL.url },
  };
};
