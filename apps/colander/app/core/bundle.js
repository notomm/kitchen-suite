// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Run Bundle: one plain folder per run, written while the run goes (so even a crash of Colander leaves the log behind).
//   run.log        everything the game printed and what Colander did, with times
//   inputs.csv     every random input: when, its number, what (lines up with the video's timeline)
//   telemetry.csv  CPU and memory of the game's processes (when telemetry is on)
//   video.mp4      the recording (when video is on)
//   screenshot.png the last picture before the game crashed, froze or ended
//   summary.json   the result in a machine-readable form (format "colander-run"), summary.txt the same for people
'use strict';
const fs = require('fs');
const path = require('path');

const safe = (s) => String(s || 'build').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'build';
const stamp = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}.${String(d.getSeconds()).padStart(2, '0')}`;
const csv = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

class Bundle {
  /** check: '' for a plain monkey run, else the check's short name, which goes in the folder name ("game 2026-… - smoke - pass") */
  constructor(root, buildName, check = '') {
    this.t0 = Date.now();
    fs.mkdirSync(root, { recursive: true });
    const base = `${safe(buildName)} ${stamp(new Date(this.t0))}${check ? ' - ' + check : ''}`;
    let dir = path.join(root, base), n = 2;
    while (fs.existsSync(dir)) dir = path.join(root, `${base} (${n++})`);
    fs.mkdirSync(dir); this.dir = dir;
    this.log = fs.createWriteStream(path.join(dir, 'run.log'), { flags: 'a' });
    this.inputs = null; this.tele = null; this.files = { log: 'run.log' };
  }
  ts() { const ms = Date.now() - this.t0; return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`; }
  line(src, text) { if (this.log) this.log.write(`${this.ts()} ${src.padEnd(8)} ${text}\n`); }
  input(a) {
    if (!this.inputs) { this.inputs = fs.createWriteStream(path.join(this.dir, 'inputs.csv')); this.inputs.write('time_ms,action,device,kind,details\n'); this.files.inputs = 'inputs.csv'; }
    const d = a.device === 'mouse' ? `${a.button || ''}${a.double ? ' double' : ''} x=${a.x} y=${a.y}${a.x2 != null ? ` to x=${a.x2} y=${a.y2}` : ''}${a.dy ? ' dy=' + a.dy : ''}`.trim() : `${a.mod ? a.mod + '+' : ''}${a.key} ${a.ms}ms`;
    this.inputs.write([Date.now() - this.t0, a.i, a.device, a.kind, csv(d)].join(',') + '\n');
  }
  sample(s) {
    if (!this.tele) { this.tele = fs.createWriteStream(path.join(this.dir, 'telemetry.csv')); this.tele.write('time_ms,cpu_percent,memory_mb,processes\n'); this.files.telemetry = 'telemetry.csv'; }
    this.tele.write([Date.now() - this.t0, s.cpu, s.mem, s.procs].join(',') + '\n');
  }
  file(kind, name) { this.files[kind] = name; return path.join(this.dir, name); }
  close() { return Promise.all([this.log, this.inputs, this.tele].filter(Boolean).map(s => new Promise(r => s.end(r)))).then(() => { this.log = this.inputs = this.tele = null; }); }

  /** finish(summary): writes summary.json + summary.txt, then adds the result to the folder's name (" - crash") */
  async finish(s) {
    await this.close();
    for (const [k, f] of Object.entries(this.files)) if (!fs.existsSync(path.join(this.dir, f))) delete this.files[k];
    const sum = { format: 'colander-run', version: 1, app: 'Colander', ...s, files: { ...this.files, summary: 'summary.json' } };
    fs.writeFileSync(path.join(this.dir, 'summary.json'), JSON.stringify(sum, null, 2));
    fs.writeFileSync(path.join(this.dir, 'summary.txt'), text(sum).replace(/\n/g, process.platform === 'win32' ? '\r\n' : '\n'));
    // the result in the folder name makes a list of runs readable at a glance; a locked folder keeps its name
    const to = `${this.dir} - ${s.result}`;
    for (let i = 0; i < 5; i++) { try { fs.renameSync(this.dir, to); this.dir = to; break; } catch { await new Promise(r => setTimeout(r, 400)); } }
    return { dir: this.dir, files: { ...this.files, summary: 'summary.json', text: 'summary.txt' } };
  }
}
const mmss = (ms) => { const s = Math.round((ms || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function text(s) {
  const t = s.telemetry;
  return [`COLANDER RUN - ${String(s.result).toUpperCase()}`, '='.repeat(40),
    `Build:      ${s.build.name}  (${s.build.kind}, ${s.build.platform}${s.build.engine ? ', ' + s.build.engine : ''})`, `Path:       ${s.build.path}`,
    `Result:     ${s.result} - ${s.summary}`, `Exit:       ${s.exit.text}`, `Started:    ${s.startedAt}`, `Ran for:    ${mmss(s.durationMs)}${s.continuedFrom ? ` (continued from ${mmss(s.continuedFrom)})` : ''}`,
    `Mode:       ${s.mode}`, `Seed:       ${s.seed} (value ${s.seedValue})`,
    `Input:      ${s.input.on ? `actions ${s.input.from} to ${s.input.to} at ${s.input.rate}/s` : 'off'}`,
    `Error lines in the output: ${s.errorLines}`,
    ...(s.check ? [`Check:      ${s.check.label}`, ...(s.check.findings || []).map(f => `  - [${f.kind}]${f.count > 1 ? ` ×${f.count}` : ''} ${f.text}`)] : []),
    ...(s.pausedMs ? [`Paused for: ${mmss(s.pausedMs)} (not counted in "Ran for")`] : []),
    ...(t ? [`CPU:        average ${t.cpuAvg} %, peak ${t.cpuPeak} %`, `Memory:     peak ${t.memPeak} MB`] : []),
    '', 'Events:', ...(s.events || []).map(e => `  ${e.time}  ${e.type.padEnd(7)} ${e.text}`),
    '', 'Files:', ...Object.entries(s.files).map(([k, f]) => `  ${f}`),
    '', `To repeat this run: open the build in Colander, set the seed to ${s.seed} and the same options (they are in summary.json), and start it.`].join('\n') + '\n';
}
module.exports = { Bundle };
