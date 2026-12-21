// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The game's process tree and its CPU time, without native code: /proc on Linux, ps on macOS.
// (Windows asks the input agent, which reads them with Win32 calls.) Used by the freeze watchdog and to find the game's window.
'use strict';
const fs = require('fs');
const { execFile } = require('child_process');

function linuxTable() {
  const out = [];
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const st = fs.readFileSync(`/proc/${d}/stat`, 'utf8'), r = st.slice(st.lastIndexOf(')') + 2).split(' ');
      // fields after the name: state ppid ... utime(14) stime(15) -> indexes 0,1 ... 11,12
      out.push({ pid: +d, ppid: +r[1], state: r[0], cpu: (+r[11] + +r[12]) * 10 });     // clock ticks (100 Hz) -> ms
    } catch { }
  }
  return out;
}
function macTable() {
  return new Promise((res) => execFile('ps', ['-A', '-o', 'pid=,ppid=,state=,rss=,time='], { maxBuffer: 8e6 }, (e, out) => {
    if (e) return res([]);
    res(out.split('\n').map(l => l.trim().split(/\s+/)).filter(a => a.length >= 5).map(([pid, ppid, state, rss, time]) => {
      const p = time.split(/[:.]/).map(Number);     // [[d-]hh:]mm:ss.cc
      const ms = p.length === 4 ? ((p[0] * 60 + p[1]) * 60 + p[2]) * 1000 + p[3] * 10 : p.length === 3 ? (p[0] * 60 + p[1]) * 1000 + p[2] * 10 : 0;
      return { pid: +pid, ppid: +ppid, state, cpu: ms, mem: +rss * 1024 };
    }));
  }));
}
/** snapshot(root) -> {pids[], cpu (ms, the whole tree), mem (bytes resident), states{pid: state}} */
async function snapshot(root) {
  const table = process.platform === 'linux' ? linuxTable() : process.platform === 'darwin' ? await macTable() : [];
  const kids = new Map(); for (const p of table) { if (!kids.has(p.ppid)) kids.set(p.ppid, []); kids.get(p.ppid).push(p); }
  const by = new Map(table.map(p => [p.pid, p])), pids = [], states = {};
  let cpu = 0; const stack = by.has(root) ? [by.get(root)] : [];
  let mem = 0;
  while (stack.length) { const p = stack.pop(); pids.push(p.pid); states[p.pid] = p.state; cpu += p.cpu; mem += p.mem || 0; for (const k of kids.get(p.pid) || []) stack.push(k); }
  // Linux: resident memory from /proc/<pid>/statm, only for the game's own processes
  if (process.platform === 'linux') for (const pid of pids) { try { mem += +fs.readFileSync(`/proc/${pid}/statm`, 'utf8').split(' ')[1] * 4096; } catch { } }
  return { pids, cpu, mem, states };
}
module.exports = { snapshot };
