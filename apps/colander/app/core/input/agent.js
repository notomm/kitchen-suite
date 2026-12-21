// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// A small helper program that speaks JSON lines on stdin/stdout (the Windows PowerShell agent and the macOS JXA agent).
'use strict';
const { spawn } = require('child_process');

class Agent {
  constructor(file, args, name) { this.file = file; this.args = args; this.name = name; this.proc = null; this.pending = new Map(); this.n = 0; this.buf = ''; this.info = {}; }
  start(timeout = 30000) {
    return new Promise((res) => {
      let done = false, err = '';
      const finish = (r) => { if (!done) { done = true; clearTimeout(t); res(r); } };
      const t = setTimeout(() => { finish({ ok: false, why: `The ${this.name} did not start within ${timeout / 1000} s.` }); this.close(); }, timeout);
      const p = this.proc = spawn(this.file, this.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      p.on('error', (e) => finish({ ok: false, why: `The ${this.name} could not start: ${e.message}` }));
      p.stderr.setEncoding('utf8'); p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
      p.stdout.setEncoding('utf8');
      p.stdout.on('data', (d) => {
        this.buf += d; let i;
        while ((i = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
          if (line.startsWith('READY')) { try { this.info = JSON.parse(line.slice(5).trim() || '{}'); } catch { } finish({ ok: true }); continue; }
          if (line.startsWith('FAIL')) { finish({ ok: false, why: `The ${this.name} could not start: ${line.slice(5)}` }); continue; }
          let m; try { m = JSON.parse(line); } catch { continue; }
          const w = this.pending.get(m.id); if (w) { this.pending.delete(m.id); w(m.ok ? m.r : null); }
        }
      });
      p.on('exit', (code) => { finish({ ok: false, why: `The ${this.name} stopped (${code}). ${err.trim().split('\n').slice(-3).join(' ')}` }); for (const w of this.pending.values()) w(null); this.pending.clear(); this.proc = null; });
    });
  }
  /** call(op, args) -> the answer, or null when the agent is gone or the command failed */
  call(op, args = {}) {
    if (!this.proc || !this.proc.stdin.writable) return Promise.resolve(null);
    const id = ++this.n;
    return new Promise((res) => { this.pending.set(id, res); this.proc.stdin.write(JSON.stringify({ id, op, ...args }) + '\n'); setTimeout(() => { if (this.pending.delete(id)) res(null); }, 5000); });
  }
  close() { const p = this.proc; this.proc = null; if (p) { try { p.stdin.end(); } catch { } setTimeout(() => { try { p.kill(); } catch { } }, 1500); } }
}
module.exports = { Agent };
