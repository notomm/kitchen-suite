// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Windows: input, window lookup, "Not responding" and CPU time through the PowerShell + C# agent (win-agent.ps1 / .cs).
'use strict';
const path = require('path');
const fs = require('fs');
const { Agent } = require('./agent');
const { WIN, WIN_EXT } = require('../keys');
const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

class WinInput {
  constructor() { this.name = 'Windows input agent'; this.agent = new Agent(PS, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'win-agent.ps1')], 'Windows input helper'); }
  static check() { return fs.existsSync(PS) ? { ok: true } : { ok: false, why: 'Windows PowerShell was not found, so random input can’t be sent.' }; }
  start() { return this.agent.start(40000); }
  tree(root) { return this.agent.call('tree', { root }); }
  cpu(pids) { return this.agent.call('cpu', { pids }).then(r => r == null ? null : +r); }
  mem(pids) { return this.agent.call('mem', { pids }).then(r => r == null ? null : +r); }
  crashDialog(pid) { return this.agent.call('wer', { pid }); }
  window(pids) { return this.agent.call('window', { pids }); }
  front(w) { return this.frontState(w).then(r => r === 'main'); }
  frontState(w) { return this.agent.call('front', { win: w.id }).then(r => ['other', 'main', 'dialog'][+r] || 'other'); }
  closeDialog(w) { return this.agent.call('closedialog', { win: w.id }); }
  place(w, d) { return this.agent.call('place', { win: w.id, x: d.x, y: d.y, w: d.w, h: d.h }); }
  layout() { return this.agent.call('layout'); }
  setLayout(hkl) { return this.agent.call('setlayout', { hkl }); }
  // the person's own keyboard and mouse (Windows marks program-made input, so Colander can tell them apart)
  watchUser() { return this.agent.call('userwatch'); }
  userIdle() { return this.agent.call('useridle').then(r => r == null ? null : +r); }
  focus(w) { return this.agent.call('focus', { win: w.id }); }
  move(x, y) { return this.agent.call('move', { x: Math.round(x), y: Math.round(y) }); }
  button(b, down) { return this.agent.call('button', { b, down }); }
  wheel(dy) { return this.agent.call('wheel', { dy }); }
  key(name, down) { const vk = WIN[name]; return vk ? this.agent.call('key', { vk, ext: WIN_EXT.has(name), down }) : Promise.resolve(); }
  releaseNow(keys, buttons) { for (const k of keys) this.key(k, false); for (const b of buttons) this.button(b, false); }
  close() { this.agent.close(); }
}
module.exports = { WinInput };
