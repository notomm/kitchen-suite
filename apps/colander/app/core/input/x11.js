// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Linux (X11, and XWayland windows): input through xdotool's XTEST events, the game's window found by its process id.
// One xdotool call per action (commands chained), queued so actions never overtake each other.
'use strict';
const { execFile, execFileSync } = require('child_process');
const { which } = require('../compat');
const { X11 } = require('../keys');

class X11Input {
  constructor() { this.bin = which(['xdotool']); this.q = Promise.resolve(); this.name = 'xdotool (X11)'; }
  static check() {
    if (!process.env.DISPLAY) return { ok: false, why: process.env.WAYLAND_DISPLAY ? 'This is a Wayland session without X11: random input needs an X11 session (or a game running under XWayland) and xdotool.' : 'No X11 display was found, so random input can’t be sent.' };
    if (!which(['xdotool'])) return { ok: false, why: 'Random input on Linux needs xdotool. Install it with your package manager (for example: sudo apt install xdotool).' };
    return { ok: true };
  }
  async start() { return { ok: true }; }
  x(args) { return new Promise((res) => execFile(this.bin, args, { timeout: 4000 }, (e, out) => res(e ? null : out))); }
  // serialised: input must arrive in order
  run(args) { const p = this.q.then(() => this.x(args)); this.q = p.catch(() => { }); return p; }

  /** window(pids) -> {id, x, y, w, h, fg, hung:false} for the game's biggest visible window, or null */
  async window(pids) {
    let best = null;
    for (const pid of pids) {
      const out = await this.x(['search', '--onlyvisible', '--pid', String(pid)]); if (!out) continue;
      for (const id of out.split(/\s+/).filter(Boolean)) {
        const g = await this.x(['getwindowgeometry', '--shell', id]); if (!g) continue;
        const v = Object.fromEntries(g.split('\n').filter(Boolean).map(l => l.split('=')));
        const w = { id, x: +v.X, y: +v.Y, w: +v.WIDTH, h: +v.HEIGHT };
        if (w.w > 1 && w.h > 1 && (!best || w.w * w.h > best.w * best.h)) best = w;
      }
    }
    if (!best) return null;
    const act = (await this.x(['getactivewindow']) || await this.x(['getwindowfocus']) || '').trim();
    best.fg = act === best.id; best.hung = false; this.cur = best;
    return best;
  }
  /** front(w): is this window in front right now? (checked before every action) */
  async front(w) { const a = (await this.run(['getactivewindow']) || await this.run(['getwindowfocus']) || '').trim(); return a === w.id; }
  place(w, d) { return this.run(['windowmove', w.id, String(Math.round(d.x + Math.max(0, (d.w - w.w) / 2))), String(Math.round(d.y + Math.max(0, (d.h - w.h) / 2)))]); }
  focus(w) { return this.run(['windowactivate', w.id]).then(r => r === null ? this.run(['windowfocus', w.id]) : r); }
  // relative to the window itself: getwindowgeometry can be off by the window manager's frame, --window is exact
  move(x, y) { const w = this.cur; return w ? this.run(['mousemove', '--window', w.id, String(Math.round(x - w.x)), String(Math.round(y - w.y))]) : this.run(['mousemove', String(Math.round(x)), String(Math.round(y))]); }
  button(b, down) { return this.run([down ? 'mousedown' : 'mouseup', b === 'right' ? '3' : '1']); }
  wheel(dy) { return this.run(['click', dy < 0 ? '4' : '5']); }
  key(name, down) { const k = X11[name]; return k ? this.run([down ? 'keydown' : 'keyup', k]) : Promise.resolve(); }
  // last resort when Colander is closing: release synchronously
  releaseNow(keys, buttons) {
    const args = [...keys.flatMap(k => X11[k] ? ['keyup', X11[k]] : []), ...buttons.flatMap(b => ['mouseup', b === 'right' ? '3' : '1'])];
    if (args.length) try { execFileSync(this.bin, args, { timeout: 2000 }); } catch { }
  }
  close() { }
}
module.exports = { X11Input };
