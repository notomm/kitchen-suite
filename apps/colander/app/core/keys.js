// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Colander key names -> Windows virtual-key codes, X11 keysyms (xdotool) and macOS key codes.
'use strict';
const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const WIN = { Space: 0x20, Enter: 0x0D, Shift: 0xA0, Ctrl: 0xA2, Alt: 0xA4, Tab: 0x09, Up: 0x26, Down: 0x28, Left: 0x25, Right: 0x27, Esc: 0x1B, Backspace: 0x08,
  Delete: 0x2E, Insert: 0x2D, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22, Minus: 0xBD, Equals: 0xBB, Comma: 0xBC, Period: 0xBE, Slash: 0xBF,
  Semicolon: 0xBA, Quote: 0xDE, LeftBracket: 0xDB, RightBracket: 0xDD, Backslash: 0xDC, Backquote: 0xC0 };
for (const c of L) WIN[c] = c.charCodeAt(0); for (let d = 0; d < 10; d++) WIN[String(d)] = 0x30 + d; for (let f = 1; f <= 12; f++) WIN['F' + f] = 0x6F + f;
// keys whose scan code needs the "extended" flag on Windows (otherwise arrows arrive as numpad keys)
const WIN_EXT = new Set(['Up', 'Down', 'Left', 'Right', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown']);
const X11 = { Space: 'space', Enter: 'Return', Shift: 'Shift_L', Ctrl: 'Control_L', Alt: 'Alt_L', Tab: 'Tab', Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right', Esc: 'Escape',
  Backspace: 'BackSpace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'Prior', PageDown: 'Next', Minus: 'minus', Equals: 'equal', Comma: 'comma',
  Period: 'period', Slash: 'slash', Semicolon: 'semicolon', Quote: 'apostrophe', LeftBracket: 'bracketleft', RightBracket: 'bracketright', Backslash: 'backslash', Backquote: 'grave' };
for (const c of L) X11[c] = c.toLowerCase(); for (let d = 0; d < 10; d++) X11[String(d)] = String(d); for (let f = 1; f <= 12; f++) X11['F' + f] = 'F' + f;
const MAC = { A: 0, S: 1, D: 2, F: 3, H: 4, G: 5, Z: 6, X: 7, C: 8, V: 9, B: 11, Q: 12, W: 13, E: 14, R: 15, Y: 16, T: 17, '1': 18, '2': 19, '3': 20, '4': 21, '6': 22, '5': 23,
  Equals: 24, '9': 25, '7': 26, Minus: 27, '8': 28, '0': 29, RightBracket: 30, O: 31, U: 32, LeftBracket: 33, I: 34, P: 35, Enter: 36, L: 37, J: 38, Quote: 39, K: 40,
  Semicolon: 41, Backslash: 42, Comma: 43, Slash: 44, N: 45, M: 46, Period: 47, Tab: 48, Space: 49, Backquote: 50, Backspace: 51, Esc: 53, Shift: 56, Alt: 58, Ctrl: 59,
  F1: 122, F2: 120, F3: 99, F4: 118, F5: 96, F6: 97, F7: 98, F8: 100, F9: 101, F10: 109, F11: 103, F12: 111, Left: 123, Right: 124, Down: 125, Up: 126,
  Home: 115, End: 119, PageUp: 116, PageDown: 121, Delete: 117, Insert: 114 };
module.exports = { WIN, WIN_EXT, X11, MAC };
