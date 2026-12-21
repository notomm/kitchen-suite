// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The freeze watchdog: once a second it looks at the game's process tree and window and decides whether the game is frozen.
//   1. Windows says the window is "Not responding" (IsHungAppWindow) for longer than the freeze timeout          -> freeze
//   2. The game used no CPU and printed nothing for longer than the timeout (a deadlock: everything is waiting)   -> freeze
//   3. The game's window went away but its processes keep running for longer than the timeout                    -> freeze
//   4. Windows Error Reporting shows "... has stopped working" for the game                                       -> crash
// It also keeps the latest window position for the fuzzer. Events: 'window' (w|null), 'freeze' {why}, 'crash' {why}.
'use strict';
const { EventEmitter } = require('events');
const { snapshot } = require('./procs');

class Watchdog extends EventEmitter {
  /** opts: {root (pid), timeoutMs, backend (input backend or null), lastOutput: () => ms timestamp} */
  constructor(o) { super(); this.o = o; this.win = null; this.pids = [o.root]; this.timer = null; this.busy = false; this.since = {}; this.cpuAt = null; this.cpuSince = Date.now(); this.hadWindow = false; this.tick = 0; }
  start() { this.timer = setInterval(() => this.poll().catch(() => { }), 1000); this.poll().catch(() => { }); }
  stop() { clearInterval(this.timer); this.timer = null; }
  async poll() {
    if (this.busy || !this.timer) return; this.busy = true;
    try {
      const b = this.o.backend, now = Date.now(), T = this.o.timeoutMs; this.tick++;
      // processes and CPU time
      let pids, cpu, mem = null;
      if (b && b.tree) { pids = await b.tree(this.o.root) || [this.o.root]; cpu = await b.cpu(pids); mem = await b.mem(pids); }
      else { const s = await snapshot(this.o.root); pids = s.pids.length ? s.pids : [this.o.root]; cpu = s.pids.length ? s.cpu : null; mem = s.pids.length ? s.mem : null;
        // a process stopped by a signal (T) or stuck in the kernel (D) counts as not responding
        if (Object.values(s.states).some(x => x === 'T')) this.mark('stopped', now); else delete this.since.stopped; }
      this.pids = pids;
      this.emit('sample', { cpu, mem, procs: pids.length, at: now });
      // the window
      const w = b ? await b.window(pids) : null;
      if (!!w !== !!this.win) this.emit('window', w);
      // the window moved or changed size (windowed <-> fullscreen, a new resolution): the recording follows it
      else if (w && this.win && (Math.abs(w.x - this.win.x) > 4 || Math.abs(w.y - this.win.y) > 4 || Math.abs(w.w - this.win.w) > 4 || Math.abs(w.h - this.win.h) > 4)) this.emit('moved', w);
      this.win = w; if (w) this.hadWindow = true;
      if (!this.timer) return;
      // rule 1: "Not responding"
      if (w && w.hung) this.mark('hung', now); else delete this.since.hung;
      if (this.over('hung', now, T)) return this.fire('freeze', `the window stopped responding for ${Math.round((now - this.since.hung) / 1000)} s (Windows shows “Not responding”)`);
      if (this.over('stopped', now, T)) return this.fire('freeze', 'the game’s process is stopped (suspended)');
      // rule 4: Windows Error Reporting dialog (checked every 3 s, or at once when the window hangs)
      if (b && b.crashDialog && (this.tick % 3 === 0 || (w && w.hung)) && await b.crashDialog(this.o.root)) return this.fire('crash', 'Windows Error Reporting shows “… has stopped working” for the game');
      // rule 2: no CPU and no output
      if (cpu != null) {
        if (this.cpuAt == null || cpu > this.cpuAt + 2) { this.cpuAt = cpu; this.cpuSince = now; }
        const quiet = now - Math.max(this.cpuSince, this.o.lastOutput() || 0);
        if (quiet > T) return this.fire('freeze', `no CPU activity and no output for ${Math.round(quiet / 1000)} s (the game seems deadlocked)`);
      }
      // rule 3: the window went away, the processes stayed
      if (this.hadWindow && !w) this.mark('gone', now); else delete this.since.gone;
      if (this.over('gone', now, Math.max(T, 10000))) return this.fire('freeze', `the game’s window disappeared ${Math.round((now - this.since.gone) / 1000)} s ago but the game is still running`);
    } finally { this.busy = false; }
  }
  mark(k, now) { if (!this.since[k]) this.since[k] = now; }
  over(k, now, T) { return this.since[k] && now - this.since[k] >= T; }
  fire(type, why) { this.stop(); this.emit(type, { why }); }
}
module.exports = { Watchdog };
