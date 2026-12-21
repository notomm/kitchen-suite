// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The input fuzzer: plays the seeded action stream (gen.js) into the game's window at the chosen rate.
// Safe zone: positions are always inside the window's client area (minus the edge margin), and nothing is sent while
// another window is in front - Colander first brings the game back to the front. Every key and button it holds is released on stop.
'use strict';
const { EventEmitter } = require('events');
const { generatorFrom, keyList } = require('./gen');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// "Protection": key chords that change the computer instead of the game. Checked on every key press against everything
// already held (a held Shift + a tapped Alt is Alt+Shift too). Modifier + modifier switches the keyboard layout on Windows
// (Alt+Shift, Ctrl+Shift) or does system things (Ctrl+Alt), so only one modifier is ever down at a time.
const MODIFIERS = new Set(['Shift', 'Ctrl', 'Alt']);
const BLOCKED = new Set(['Alt+F4', 'Alt+Tab', 'Alt+Esc', 'Ctrl+Esc', 'Alt+Space', 'Ctrl+W', 'Ctrl+Q',
  // file shortcuts: save, save as, open, new, print, export, close-all in most apps (a test must never touch the user's files)
  'Ctrl+S', 'Ctrl+O', 'Ctrl+N', 'Ctrl+P', 'Ctrl+E', 'Ctrl+F4', 'Shift+F12', 'Ctrl+F12']);

class Fuzzer extends EventEmitter {
  /** o: {backend, watchdog, fuzz (opts.fuzz), seed (uint32), skip (actions already played), pad (PadOut, open, or null)} */
  constructor(o) {
    super(); this.o = o; this.f = o.fuzz; this.next = o.sweep ? this.sweepFrom(o.skip || 0) : generatorFrom(o.seed, o.fuzz, o.skip || 0);
    this.count = o.skip || 0; this.held = new Map(); this.timers = new Set(); this.busy = false; this.on_ = false;
    this.lastFocus = 0; this.focusFails = 0; this.waiting = ''; this.stats = { move: 0, click: 0, drag: 0, wheel: 0, tap: 0, hold: 0, combo: 0, skipped: 0 };
    this.pad = o.pad && o.pad.ok ? o.pad : null; this.padState = idlePad();
  }
  info(text, type = 'info') { this.emit('event', { type, text }); }
  start() {
    const { unknown } = keyList(this.f);
    if (unknown.length) this.info(`Unknown keys in the custom list were left out: ${unknown.join(', ')}`, 'warn');
    // gamepad actions stay in the stream either way (so the numbers match on a computer that has the driver); without a pad they are skipped
    if (this.f.gamepad && !this.pad) this.info('Gamepad actions are skipped in this run (no virtual gamepad, see above): keyboard and mouse input are sent.', 'warn');
    this.on_ = true; this.t0 = Date.now();
    this.watchPerson();
    this.timer = setInterval(() => this.step().catch((e) => this.info('Input: ' + e.message, 'warn')), Math.max(16, Math.round(1000 / this.f.rate)));
    this.progressT = setInterval(() => this.emit('progress', { actions: this.count, stats: this.stats }), 1000);
  }
  // Input / Bounds Check: the same fixed list every time (no randomness): every key once, a 5×5 grid of clicks, right and
  // double clicks, wheel, a drag across, the four corners of the safe zone, every gamepad button. Then 'done'.
  sweepFrom(skip) {
    const f = this.f, L = [];
    if (f.keyboard) for (const k of keyList(f).keys) L.push({ device: 'key', kind: 'tap', key: k, ms: 80 });
    if (f.mouse) {
      for (const y of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) L.push({ device: 'mouse', kind: 'click', button: 'left', x, y });
      L.push({ device: 'mouse', kind: 'click', button: 'right', x: 0.5, y: 0.5 }, { device: 'mouse', kind: 'click', button: 'left', double: true, x: 0.5, y: 0.5 },
        { device: 'mouse', kind: 'wheel', dy: 3, x: 0.5, y: 0.5 }, { device: 'mouse', kind: 'wheel', dy: -3, x: 0.5, y: 0.5 },
        { device: 'mouse', kind: 'drag', x: 0.2, y: 0.2, x2: 0.8, y2: 0.8 });
      for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) L.push({ device: 'mouse', kind: 'move', x, y });
    }
    if (f.gamepad) for (const b of ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LS', 'RS', 'Back', 'Start']) L.push({ device: 'pad', kind: 'button', button: b, ms: 120 });
    L.forEach((a, i) => { a.i = i + 1; });
    this.sweep = { total: L.length, sent: Math.min(skip, L.length), moved: 0, resized: 0, gone: 0, offscreen: 0, outside: 0 };
    let i = skip;
    return () => { const a = L[i++]; if (!a) return null; this.sweep.sent = i; return a; };
  }
  /** pause(on): no input at all (held keys and buttons are released); the action stream stays where it is, so the seed is kept */
  async pause(on) {
    this.userPaused = !!on;
    if (on) { await this.releaseAll(); this.emit('progress', { actions: this.count, stats: this.stats }); }
  }
  later(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); if (this.on_) fn(); }, ms); this.timers.add(t); }

  // is it safe to send input now? (the game window exists and, with the safe zone, is in front)
  // The person at the computer always wins: a real key, click or mouse move stops the run (or pauses it until they are idle).
  // Only Windows can tell real input from Colander's own (it marks program-made input); elsewhere the stop hotkey does this job.
  async watchPerson() {
    const b = this.o.backend, mode = this.f.onUser || 'stop';
    if (mode === 'ignore' || !b.watchUser) return;
    await b.watchUser();
    this.personT = setInterval(async () => {
      if (!this.on_ || this.userPaused) return;
      const idle = await b.userIdle(); if (idle == null || idle < 0) return;
      if (idle < 700 && Date.now() - this.t0 > 2500) {
        if (mode === 'stop') { clearInterval(this.personT); this.emit('person'); return; }
        if (!this.paused) { this.paused = true; await this.releaseAll(); this.info('You are using the computer: random input paused. It continues 10 s after you stop.'); }
      } else if (this.paused && idle > 10000) { this.paused = false; this.info('You stopped using the computer: random input continues.'); }
    }, 250);
  }

  async ready() {
    const w = this.o.watchdog.win, b = this.o.backend;
    if (this.paused || this.userPaused) return null;                       // never take the focus back from the person
    if (!w || w.min) { if (this.sweep && this.rect0 && !this.goneCounted) { this.goneCounted = true; this.sweep.gone++; } this.wait('Waiting for the game’s window: no input until it appears.'); return null; }
    if (!this.f.safeZone) return w;
    // a dialog of the program (Save, Open, a message) is in front: no input into it, and on Windows it is closed like Cancel
    if (b.frontState) {
      const st = await b.frontState(w);
      if (st === 'dialog') {
        if (this.held.size) await this.releaseAll();
        if (!this.dialogSince) { this.dialogSince = Date.now(); this.info('A window of the program (for example Save or Open) came to the front: input paused.', 'warn'); }
        else if (Date.now() - this.dialogSince > 1500) { if (await b.closeDialog(w)) this.info('Closed it without choosing anything (like pressing Cancel).'); this.dialogSince = 0; this.stats.dialogs = (this.stats.dialogs || 0) + 1; }
        this.stats.skipped++; return null;
      }
      this.dialogSince = 0;
      if (st === 'main') { if (this.waiting) { this.info('The game’s window is in front: input continues.'); this.waiting = ''; } this.focusFails = 0; return w; }
    }
    // checked right before every action: the once-a-second window poll is too old to trust
    else if (await b.front(w)) { if (this.waiting) { this.info('The game’s window is in front: input continues.'); this.waiting = ''; } this.focusFails = 0; return w; }
    // focus moved away: let go of everything first, so no key stays pressed in the game
    if (this.held.size) await this.releaseAll();
    const now = Date.now();
    if (now - this.lastFocus > 1000) {
      this.lastFocus = now; await b.focus(w);
      if (await b.front(w)) { this.focusFails = 0; return w; }
      if (++this.focusFails === 3) this.wait('Another window is in front of the game and Colander can’t bring the game back: input is paused until the game is in front again (safe zone).');
    }
    this.stats.skipped++; return null;
  }
  async releaseAll() {
    for (const t of this.timers) clearTimeout(t); this.timers.clear();
    if (this.pad) { this.padState = idlePad(); await this.pad.set(this.padState); }
    const all = [...this.held.entries()]; this.held.clear();
    for (const [k, v] of all) { if (k[0] === 'k') await this.o.backend.key(v, false); else await this.o.backend.button(v, false); }
  }
  wait(msg) { if (this.waiting !== msg) { this.waiting = msg; this.info(msg, 'warn'); } }

  // pixel position inside the client area, away from the edges
  px(w, fx, fy) {
    const m = this.f.safeZone ? Math.min(this.f.margin, Math.floor(w.w / 4), Math.floor(w.h / 4)) : 0;
    return [w.x + m + fx * Math.max(1, w.w - 2 * m - 1), w.y + m + fy * Math.max(1, w.h - 2 * m - 1)];
  }

  async step() {
    if (!this.on_ || this.busy) return;               // a click or drag is still going: the stream waits, so it stays in order
    this.busy = true;
    try {
      const w = await this.ready(); if (!w || !this.on_) return;
      if (this.sweep) this.bounds(w);
      const a = this.next(); if (!a) { if (!this.doneSent) { this.doneSent = true; this.emit('done'); } return; }
      this.count++;
      const b = this.o.backend;
      if (a.device === 'mouse') {
        const [x, y] = this.px(w, a.x, a.y);
        if (a.kind === 'move') { await b.move(x, y); }
        else if (a.kind === 'click') {
          await b.move(x, y);
          for (let n = 1; n <= (a.double ? 2 : 1); n++) { await this.btn(a.button, true, n); await sleep(30); await this.btn(a.button, false, n); if (a.double && n === 1) await sleep(60); }
        } else if (a.kind === 'drag') {
          const [x2, y2] = this.px(w, a.x2, a.y2);
          await b.move(x, y); await this.btn('left', true);
          for (let s = 1; s <= 4; s++) { await sleep(40); if (!this.on_) break; await b.move(x + (x2 - x) * s / 4, y + (y2 - y) * s / 4); }
          await this.btn('left', false);
        } else if (a.kind === 'wheel') { await b.move(x, y); await b.wheel(a.dy); }
      } else if (a.device === 'pad') {
        if (!this.pad) { this.stats.padSkipped = (this.stats.padSkipped || 0) + 1; return; }
        const p = this.padState, k = a.kind;
        if (k === 'button' || k === 'dpad') { const name = a.button || a.dir; p.buttons.add(name); await this.pad.set(p); this.later(a.ms, () => { p.buttons.delete(name); return this.pad && this.pad.set(p); }); }
        else if (k === 'stick') { p[a.stick === 'L' ? 'lx' : 'rx'] = a.x; p[a.stick === 'L' ? 'ly' : 'ry'] = a.y; await this.pad.set(p); this.later(a.ms, () => { p[a.stick === 'L' ? 'lx' : 'rx'] = 0; p[a.stick === 'L' ? 'ly' : 'ry'] = 0; return this.pad && this.pad.set(p); }); }
        else if (k === 'trigger') { p[a.trigger === 'LT' ? 'lt' : 'rt'] = a.v; await this.pad.set(p); this.later(a.ms, () => { p[a.trigger === 'LT' ? 'lt' : 'rt'] = 0; return this.pad && this.pad.set(p); }); }
      } else if (a.device === 'key') {
        if (a.kind === 'combo') {
          if (await this.keyDown(a.mod)) { const ok = await this.keyDown(a.key); this.later(ok ? a.ms : 0, async () => { if (ok) await this.keyUp(a.key); await this.keyUp(a.mod); }); }
        }
        else if (!this.held.has('k:' + a.key) && await this.keyDown(a.key)) this.later(a.ms, () => this.keyUp(a.key));
      }
      this.stats[a.kind] = (this.stats[a.kind] || 0) + 1;
      this.emit('action', a);
    } finally { this.busy = false; }
  }
  // the sweep's bounds check: did the window move, change size, leave the screen? are the positions inside it?
  bounds(w) {
    const s = this.sweep, r0 = this.rect0 || (this.rect0 = { ...w }), last = this.lastRect || r0;
    if (w.x !== last.x || w.y !== last.y) s.moved++;
    if (w.w !== last.w || w.h !== last.h) s.resized++;
    this.lastRect = { ...w };
    const ds = this.o.displays || [];
    if (ds.length && !ds.some(d => w.x >= d.x - 8 && w.y >= d.y - 8 && w.x + w.w <= d.x + d.w + 8 && w.y + w.h <= d.y + d.h + 8)) s.offscreen++;
    for (const [fx, fy] of [[0, 0], [1, 1]]) { const [x, y] = this.px(w, fx, fy); if (x < w.x || y < w.y || x > w.x + w.w || y > w.y + w.h) s.outside++; }
  }
  btn(b, down, clicks) { if (down) this.held.set('b:' + b, b); else this.held.delete('b:' + b); return this.o.backend.button(b, down, clicks); }
  // false = refused by Protection (nothing is sent)
  allowed(k) {
    if (!this.f.blockSystemKeys) return true;
    const mods = [...this.held.values()].filter(v => MODIFIERS.has(v));
    if (MODIFIERS.has(k)) return mods.length === 0 || mods.includes(k);
    return !mods.some(m => BLOCKED.has(m + '+' + k));
  }
  async keyDown(k) {
    if (!this.allowed(k)) { this.stats.blocked = (this.stats.blocked || 0) + 1; return false; }
    this.held.set('k:' + k, k); await this.o.backend.key(k, true); return true;
  }
  keyUp(k) { if (!this.held.delete('k:' + k)) return Promise.resolve(); return this.o.backend.key(k, false); }

  /** stop(): no more input, and every held key and button is released (in order, waited for) */
  async stop() {
    if (!this.on_) return; this.on_ = false;
    clearInterval(this.timer); clearInterval(this.progressT); clearInterval(this.personT); for (const t of this.timers) clearTimeout(t); this.timers.clear();
    const keys = [...this.held.entries()].filter(([k]) => k[0] === 'k').map(([, v]) => v), buttons = [...this.held.entries()].filter(([k]) => k[0] === 'b').map(([, v]) => v);
    this.held.clear();
    if (this.pad) { this.padState = idlePad(); await this.pad.set(this.padState); }
    for (const k of keys) await this.o.backend.key(k, false);
    for (const b of buttons) await this.o.backend.button(b, false);
    if (keys.length || buttons.length) this.info(`Released ${[...keys, ...buttons.map(b => b + ' mouse button')].join(', ')}.`);
    this.emit('progress', { actions: this.count, stats: this.stats });
  }
  /** releaseNow(): Colander is closing - no waiting */
  releaseNow() {
    this.on_ = false; clearInterval(this.timer); clearInterval(this.progressT); clearInterval(this.personT); for (const t of this.timers) clearTimeout(t);
    const keys = [...this.held.entries()].filter(([k]) => k[0] === 'k').map(([, v]) => v), buttons = [...this.held.entries()].filter(([k]) => k[0] === 'b').map(([, v]) => v);
    this.held.clear(); this.o.backend.releaseNow(keys, buttons);
    if (this.pad) this.pad.set(idlePad());
  }
}
function idlePad() { return { buttons: new Set(), lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 }; }
module.exports = { Fuzzer };
