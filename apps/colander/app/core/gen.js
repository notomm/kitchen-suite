// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The monkey: a deterministic stream of input actions from a seed. No AI, no learning - just a seeded random number generator.
// The same seed + the same options always give the same actions in the same order, so a crash can be replayed,
// and a run can continue from action N by regenerating and skipping the first N.
// Positions are fractions (0..1) of the game window's client area; the fuzzer turns them into pixels.
'use strict';

// mulberry32: tiny, fast, good enough for test input (not for cryptography)
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// key names Colander uses everywhere (backends map them to Windows virtual keys, X11 keysyms, macOS key codes)
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), DIGITS = '0123456789'.split('');
const KEYSETS = {
  game: ['W', 'A', 'S', 'D', 'Q', 'E', 'R', 'F', 'Space', 'Enter', 'Shift', 'Ctrl', 'Tab', 'Up', 'Down', 'Left', 'Right', '1', '2', '3', '4'],
  all: [...LETTERS, ...DIGITS, 'Up', 'Down', 'Left', 'Right', 'Space', 'Enter', 'Shift', 'Ctrl', 'Alt', 'Tab', 'Backspace', ...Array.from({ length: 12 }, (_, i) => 'F' + (i + 1))],
};
const KNOWN = new Set([...KEYSETS.all, 'Esc', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown', 'Minus', 'Equals', 'Comma', 'Period', 'Slash', 'Semicolon', 'Quote', 'LeftBracket', 'RightBracket', 'Backslash', 'Backquote']);
const ALIAS = { ESCAPE: 'Esc', RETURN: 'Enter', CONTROL: 'Ctrl', CTRL: 'Ctrl', ARROWUP: 'Up', ARROWDOWN: 'Down', ARROWLEFT: 'Left', ARROWRIGHT: 'Right', SPACEBAR: 'Space', DEL: 'Delete', INS: 'Insert', PGUP: 'PageUp', PGDN: 'PageDown', BACK: 'Backspace' };
// keys and combinations a monkey must never press with "Protection" on (they close the game, switch windows or open system menus)
const SYSTEM = new Set(['Win', 'Meta', 'Super', 'Cmd']);
const FORBIDDEN_COMBOS = [['Alt', 'F4'], ['Alt', 'Tab'], ['Alt', 'Esc'], ['Ctrl', 'Esc'], ['Alt', 'Space'], ['Ctrl', 'W'], ['Ctrl', 'Q']];

/** normaliseKey('escape') -> 'Esc'; '' when unknown */
function normaliseKey(k) {
  const s = String(k).trim(); if (!s) return '';
  const up = s.toUpperCase(); if (ALIAS[up]) return ALIAS[up];
  if (/^[A-Z0-9]$/i.test(s)) return up;
  if (/^F([1-9]|1[0-2])$/i.test(s)) return up;
  const hit = [...KNOWN].find(x => x.toUpperCase() === up); return hit || '';
}
/** keyList(opts.fuzz) -> {keys[], unknown[]} after Esc / protection rules */
function keyList(f) {
  let keys, unknown = [];
  if (f.keys === 'custom') { keys = []; for (const k of String(f.customKeys || '').split(/[\s,]+/).filter(Boolean)) { const n = normaliseKey(k); if (n) keys.push(n); else unknown.push(k); } }
  else keys = [...(KEYSETS[f.keys] || KEYSETS.game)];
  if (f.allowEsc && !keys.includes('Esc') && f.keys !== 'custom') keys.push('Esc');
  if (!f.allowEsc) keys = keys.filter(k => k !== 'Esc');
  if (f.blockSystemKeys) keys = keys.filter(k => !SYSTEM.has(k));
  return { keys: [...new Set(keys)], unknown };
}
const MODS = ['Shift', 'Ctrl', 'Alt'];
// Xbox 360-style pad: the Guide button is never pressed (it opens the system overlay)
const PAD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LS', 'RS', 'Back', 'Start'], DPAD = ['Up', 'Down', 'Left', 'Right'];
const forbidden = (mod, key, f) => f.blockSystemKeys && FORBIDDEN_COMBOS.some(([a, b]) => a === mod && b === key);

/**
 * generator(seed, fuzz) -> next(): {i, device:'mouse'|'key', kind, ...}
 *   mouse: move {x,y} · click {button, x,y, double} · drag {x,y,x2,y2} · wheel {x,y,dy}
 *   key:   tap {key, ms} · hold {key, ms} · combo {mod, key, ms}
 *   pad:   button {button, ms} · dpad {dir, ms} · stick {stick:'L'|'R', x, y (-1..1), ms} · trigger {trigger:'LT'|'RT', v (0..1), ms}
 * The gamepad joins the stream only when it is ticked, so keyboard/mouse seeds from earlier versions replay unchanged.
 */
function generator(seed, f) {
  const r = rng(seed), { keys } = keyList(f);
  const devices = [f.mouse && 'mouse', f.keyboard && keys.length && 'key', f.gamepad && 'pad'].filter(Boolean);
  let i = 0;
  return function next() {
    const n = i++, roll = r();       // always draw the same number of values per action, so the stream stays aligned
    const v = [r(), r(), r(), r(), r(), r()];
    if (!devices.length) return { i: n, device: 'none', kind: 'wait' };
    const device = devices[Math.floor(roll * devices.length)];
    if (device === 'mouse') {
      const p = { x: +v[1].toFixed(4), y: +v[2].toFixed(4) };
      if (v[0] < 0.35) return { i: n, device, kind: 'move', ...p };
      if (v[0] < 0.70) return { i: n, device, kind: 'click', button: 'left', double: false, ...p };
      if (v[0] < 0.78) return { i: n, device, kind: 'click', button: 'right', double: false, ...p };
      if (v[0] < 0.85) return { i: n, device, kind: 'click', button: 'left', double: true, ...p };
      if (v[0] < 0.95) return { i: n, device, kind: 'drag', ...p, x2: +v[3].toFixed(4), y2: +v[4].toFixed(4) };
      return { i: n, device, kind: 'wheel', ...p, dy: v[5] < 0.5 ? -1 : 1 };
    }
    if (device === 'pad') {
      const ms = 60 + Math.round(v[2] * 600), sv = (x) => +((x * 2 - 1).toFixed(3));
      if (v[0] < 0.40) return { i: n, device, kind: 'button', button: PAD_BUTTONS[Math.floor(v[1] * PAD_BUTTONS.length)], ms };
      if (v[0] < 0.55) return { i: n, device, kind: 'dpad', dir: DPAD[Math.floor(v[1] * DPAD.length)], ms };
      if (v[0] < 0.90) return { i: n, device, kind: 'stick', stick: v[3] < 0.6 ? 'L' : 'R', x: sv(v[4]), y: sv(v[5]), ms: 200 + Math.round(v[2] * 1300) };
      return { i: n, device, kind: 'trigger', trigger: v[3] < 0.5 ? 'LT' : 'RT', v: +(0.3 + v[4] * 0.7).toFixed(3), ms };
    }
    const key = keys[Math.floor(v[1] * keys.length)];
    if (v[0] < 0.70) return { i: n, device, kind: 'tap', key, ms: 30 + Math.round(v[2] * 170) };
    if (v[0] < 0.90) return { i: n, device, kind: 'hold', key, ms: 300 + Math.round(v[2] * 1200) };
    const mod = MODS[Math.floor(v[3] * MODS.length)];
    if (mod === key || forbidden(mod, key, f) || MODS.includes(key)) return { i: n, device, kind: 'tap', key, ms: 30 + Math.round(v[2] * 170) };
    return { i: n, device, kind: 'combo', mod, key, ms: 60 + Math.round(v[2] * 200) };
  };
}
/** a generator already moved past the first `skip` actions (to continue a run where it stopped) */
function generatorFrom(seed, f, skip) { const next = generator(seed, f); for (let k = 0; k < skip; k++) next(); return next; }

module.exports = { rng, generator, generatorFrom, keyList, normaliseKey, KEYSETS, FORBIDDEN_COMBOS, PAD_BUTTONS };
