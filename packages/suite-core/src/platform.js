// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Which operating system we are on, in the suite's own words, plus small helpers that differ per OS.
'use strict';
const fs = require('fs');
const path = require('path');

const OS = { win32: 'windows', darwin: 'macos', linux: 'linux' };

/** 'windows' | 'macos' | 'linux' (anything else is treated like linux). */
function current(p = process.platform) { return OS[p] || 'linux'; }

/** Finds a program on the PATH, like the `which` command. Returns the full path or null. */
function which(name, env = process.env, p = process.platform) {
  const dirs = String(env.PATH || env.Path || '').split(p === 'win32' ? ';' : ':').filter(Boolean);
  const exts = p === 'win32' ? String(env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const d of dirs) for (const e of exts) {
    const f = path.join(d, name + (p === 'win32' && !path.extname(name) ? e.toLowerCase() : ''));
    try { if (fs.statSync(f).isFile()) return f; } catch { /* not here */ }
  }
  return null;
}

/**
 * The thing a shortcut, the hub or a file association should start.
 * - Windows / plain Linux folder: the program file itself.
 * - Linux AppImage: the .AppImage file (process.execPath points inside a temporary mount).
 * - macOS: the .app bundle (Finder opens bundles, not the binary inside).
 */
function launchTarget(execPath = process.execPath, env = process.env, p = process.platform) {
  if (p === 'linux' && env.APPIMAGE) return env.APPIMAGE;
  if (p === 'darwin') { const m = /^(.*?\.app)(\/|$)/.exec(execPath); if (m) return m[1]; }
  return execPath;
}

/** The folder that holds the program (what the user would call "where it is installed"). */
function installFolder(execPath = process.execPath, env = process.env, p = process.platform) {
  return path.dirname(launchTarget(execPath, env, p));
}

module.exports = { current, which, launchTarget, installFolder };
