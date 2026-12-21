// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The screen recorder: ffmpeg films the game window's area into a fragmented .mp4 (still playable if anything is killed),
// and its freezedetect filter reports when the picture stops changing. Pure Node; ffmpeg is bundled on Windows,
// taken from the system on macOS and Linux. A second output sends small JPEG frames (2 per second) for the live Preview.
// Events: 'still' {after}, 'moving', 'frame' (Buffer, JPEG), 'error' {text}, 'closed'.
'use strict';
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');

let encoderCache = {};
function hasX264(ff) {
  if (ff in encoderCache) return Promise.resolve(encoderCache[ff]);
  return new Promise((res) => execFile(ff, ['-hide_banner', '-encoders'], { timeout: 8000, maxBuffer: 4e6, windowsHide: true }, (e, out) => res(encoderCache[ff] = !e && /libx264/.test(out))));
}
const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
// ffmpeg does not notice when Colander is killed (it would film forever): a tiny watcher, run by the same program in Node mode,
// ends ffmpeg as soon as Colander's process is gone, and ends itself with ffmpeg
const GUARD = "const fs=require('fs'),[pp,c]=process.argv.slice(-2).map(Number),alive=(x)=>{try{process.kill(x,0)}catch(e){if(e.code!=='EPERM')return false}try{return !/\\) Z/.test(fs.readFileSync('/proc/'+x+'/stat','utf8'))}catch(e){return true}};setInterval(()=>{if(!alive(c))process.exit(0);if(!alive(pp)){try{process.kill(c)}catch(e){}process.exit(0)}},1000)";
function guard(child) {
  try { const g = spawn(process.execPath, ['-e', GUARD, String(process.pid), String(child)], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore', detached: true, windowsHide: true }); g.unref(); } catch { }
}

class Recorder extends EventEmitter {
  /** o: {ffmpeg, file, fps, region {x,y,w,h} | null (whole screen), stillSec, mac {scale}} */
  constructor(o) { super(); this.o = o; this.proc = null; this.closed = null; this.tail = ''; this.started = 0; }
  async args(region) {
    const { fps } = this.o, v = [], vf = [];
    if (process.platform === 'win32') {
      v.push('-f', 'gdigrab', '-framerate', String(fps), '-draw_mouse', '1');
      if (region) v.push('-offset_x', String(region.x), '-offset_y', String(region.y), '-video_size', `${even(region.w)}x${even(region.h)}`);
      v.push('-i', 'desktop');
    } else if (process.platform === 'darwin') {
      // macOS films whole screens in pixels; window bounds are in points (×2 on Retina)
      v.push('-f', 'avfoundation', '-capture_cursor', '1', '-framerate', String(fps), '-i', 'Capture screen 0:none');
      const s = this.o.mac?.scale || 1;
      if (region) vf.push(`crop=${even(region.w * s)}:${even(region.h * s)}:${Math.round(region.x * s)}:${Math.round(region.y * s)}`);
    } else {
      v.push('-f', 'x11grab', '-framerate', String(fps), '-draw_mouse', '1');
      if (region) v.push('-video_size', `${even(region.w)}x${even(region.h)}`);
      v.push('-i', `${process.env.DISPLAY || ':0'}${region ? `+${region.x},${region.y}` : ''}`);
    }
    vf.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    if (this.o.stillSec) vf.push(`freezedetect=n=-45dB:d=${this.o.stillSec}`);
    const x264 = await hasX264(this.o.ffmpeg);
    const enc = x264 ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p'] : ['-c:v', 'mpeg4', '-q:v', '5'];
    // one capture, two outputs: the file, and a 480 px wide JPEG every half second on stdout for the Preview panel
    const graph = `[0:v]${vf.join(',')},split=2[rec][pv];[pv]fps=2,scale=480:-2[pvo]`;
    return ['-hide_banner', '-loglevel', 'info', ...v, '-filter_complex', graph,
      '-map', '[rec]', ...enc, '-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-y', this.o.file,
      '-map', '[pvo]', '-c:v', 'mjpeg', '-q:v', '7', '-f', 'image2pipe', 'pipe:1'];
  }
  /** start(region): resolves {ok} once ffmpeg is filming, or {ok:false, why}; a region that can't be filmed falls back to the whole screen */
  async start(region = this.o.region) {
    const r = await this.launch(region);
    if (r.ok || !region) return r;
    this.emit('error', { text: `The game’s area could not be filmed (${r.why}); filming the whole screen instead.` });
    return this.launch(null);
  }
  async launch(region) {
    const args = await this.args(region);
    return new Promise((res) => {
      let done = false; const finish = (v) => { if (!done) { done = true; res(v); } };
      const p = this.proc = spawn(this.o.ffmpeg, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      this.jpegs(p.stdout);
      if (p.pid) guard(p.pid);
      this.closed = new Promise((r) => p.once('close', (code) => { this.proc = null; r(code); this.emit('closed', code); finish({ ok: false, why: this.tail.trim().split('\n').slice(-2).join(' ').slice(0, 300) || 'ffmpeg stopped (' + code + ')' }); }));
      p.once('error', (e) => finish({ ok: false, why: e.message }));
      p.stderr.setEncoding('utf8');
      p.stderr.on('data', (d) => {
        this.tail = (this.tail + d).slice(-4000);
        if (!done && /frame=\s*\d+/.test(this.tail)) { this.started = Date.now(); finish({ ok: true, region }); }
        for (const m of d.matchAll(/freeze_(start|end):\s*([\d.]+)/g)) this.emit(m[1] === 'start' ? 'still' : 'moving', { at: +m[2] });
      });
    });
  }
  // split the MJPEG stream into whole pictures (each starts with FFD8 and ends with FFD9; FF inside the data is always escaped)
  jpegs(stream) {
    let buf = Buffer.alloc(0);
    stream.on('data', (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      for (;;) {
        const a = buf.indexOf(Buffer.from([0xFF, 0xD8])); if (a < 0) { buf = Buffer.alloc(0); return; }
        const b = buf.indexOf(Buffer.from([0xFF, 0xD9]), a + 2); if (b < 0) { if (a) buf = buf.subarray(a); if (buf.length > 4e6) buf = Buffer.alloc(0); return; }
        this.emit('frame', buf.subarray(a, b + 2)); buf = buf.subarray(b + 2);
      }
    });
  }
  /** kill(): Colander is closing right now - no waiting (the file stays playable: it is written in fragments) */
  kill() { try { this.proc?.kill(); } catch { } }
  /** stop(): ask ffmpeg to finish the file ("q"), kill it if it doesn't within 6 s */
  async stop() {
    const p = this.proc; if (!p) return;
    try { p.stdin.write('q\n'); } catch { }
    const t = setTimeout(() => { try { p.kill(); } catch { } }, 6000);
    await this.closed; clearTimeout(t);
  }
  /** lastFrame(video, png): the final picture of a recording (what the screen showed when the game crashed, froze or ended) */
  static lastFrame(ffmpeg, video, png) {
    const run = (pre) => new Promise((res) => execFile(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...pre, '-i', video, '-update', '1', '-y', png], { timeout: 60000, windowsHide: true }, () => res(fs.existsSync(png) && fs.statSync(png).size > 0)));
    return run(['-sseof', '-3']).then(ok => ok || run([]));
  }
}
module.exports = { Recorder };
