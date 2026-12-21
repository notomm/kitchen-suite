// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The virtual gamepad: Windows -> ViGEmBus through the C# agent (ColPad), Linux -> /dev/uinput through uinput-pad.py,
// macOS -> not possible without a third-party driver. open() always resolves {ok, why}: a missing driver is a message, never a crash.
'use strict';
const path = require('path');
const { Agent } = require('./agent');
const { which } = require('../compat');

// XUSB button bits (the XInput layout every engine understands)
const BIT = { Up: 0x1, Down: 0x2, Left: 0x4, Right: 0x8, Start: 0x10, Back: 0x20, LS: 0x40, RS: 0x80, LB: 0x100, RB: 0x200, A: 0x1000, B: 0x2000, X: 0x4000, Y: 0x8000 };

class PadOut {
  constructor(input) { this.input = input; this.agent = null; this.ok = false; }
  async open() {
    if (process.platform === 'win32') {
      if (!this.input?.agent) return { ok: false, why: 'The Windows input helper is not running.' };
      const r = await this.input.agent.call('padopen');
      this.ok = r === 'ok';
      return this.ok ? { ok: true } : { ok: false, why: `${r || 'The virtual gamepad could not start.'} Install ViGEmBus (github.com/nefarius/ViGEmBus/releases), restart, and run again.` };
    }
    if (process.platform === 'linux') {
      const py = which(['python3']); if (!py) return { ok: false, why: 'The Linux virtual gamepad needs python3.' };
      this.agent = new Agent(py, [path.join(__dirname, 'uinput-pad.py')], 'Linux gamepad helper');
      const r = await this.agent.start(10000); if (!r.ok) return r;
      const status = this.agent.info.status;
      if (status !== 'ok') { this.close(); return { ok: false, why: status || 'The virtual gamepad could not start.' }; }
      this.ok = true; return { ok: true };
    }
    return { ok: false, why: 'macOS has no built-in way to make a virtual gamepad, so gamepad input is skipped there.' };
  }
  /** set(state): {buttons Set, lt, rt (0..1), lx, ly, rx, ry (-1..1)} -> one full report */
  set(s) {
    if (!this.ok) return Promise.resolve();
    let b = 0; for (const k of s.buttons) b |= BIT[k] || 0;
    const ax = (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767))), tr = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
    const r = { b, lt: tr(s.lt), rt: tr(s.rt), lx: ax(s.lx), ly: ax(s.ly), rx: ax(s.rx), ry: ax(s.ry) };
    return (this.agent || this.input.agent).call('pad', r);
  }
  async close() {
    if (process.platform === 'win32') { if (this.ok) await this.input.agent.call('padclose'); }
    else if (this.agent) { await this.set({ buttons: new Set(), lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 }); this.agent.close(); this.agent = null; }
    this.ok = false;
  }
}
module.exports = { PadOut, BIT };
