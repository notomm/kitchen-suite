// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// macOS: input through the JXA agent (mac-agent.js, run by osascript). Needs the Accessibility permission for Colander.
'use strict';
const path = require('path');
const { Agent } = require('./agent');
const { MAC } = require('../keys');

class MacInput {
  constructor() { this.name = 'macOS input agent'; this.agent = new Agent('/usr/bin/osascript', ['-l', 'JavaScript', path.join(__dirname, 'mac-agent.js')], 'macOS input helper'); this.pid = 0; }
  static check() { return { ok: true }; }
  async start() {
    const r = await this.agent.start(20000); if (!r.ok) return r;
    if (this.agent.info.trusted === false) { this.close(); return { ok: false, why: 'macOS blocks the random input until you allow it: System Settings › Privacy & Security › Accessibility › turn on Colander, then start the run again.' }; }
    return r;
  }
  async window(pids) { const w = await this.agent.call('window', { pids }); if (w) this.pid = w.pid; return w; }
  front(w) { return this.agent.call('front', { pid: w.pid }).then(r => r === true); }
  focus(w) { return this.agent.call('focus', { pid: w.pid }); }
  move(x, y) { return this.agent.call('move', { x, y }); }
  button(b, down, clicks) { return this.agent.call('button', { b, down, clicks }); }
  wheel(dy) { return this.agent.call('wheel', { dy }); }
  key(name, down) { const code = MAC[name]; return code != null ? this.agent.call('key', { code, down }) : Promise.resolve(); }
  releaseNow(keys, buttons) { for (const k of keys) this.key(k, false); for (const b of buttons) this.button(b, false); }
  close() { this.agent.close(); }
}
module.exports = { MacInput };
