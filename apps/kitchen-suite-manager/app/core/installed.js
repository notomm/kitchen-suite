// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Which programs are on this computer, where, and in which version. Two sources: what the Manager installed
// (installs.json), and what every program writes about itself when it starts (the hub registry).
'use strict';
const fs = require('fs');
const path = require('path');

/** The version written inside a program's own files, or null (an AppImage cannot be looked into). */
function versionAt(exe, plat = process.platform) {
  if (plat === 'linux') return null;
  const f = plat === 'darwin' ? path.join(exe, 'Contents/Resources/app/package.json') : path.join(path.dirname(exe), 'resources/app/package.json');
  try { return JSON.parse(fs.readFileSync(f, 'utf8')).version || null; } catch { return null; }
}
const same = (a, b, plat) => !!a && !!b && (plat === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/**
 * @param registry the hub entries  @param mine installs.json  @returns { id: {id, version, exe, by, path, dataDir, recent, registry} }
 * The version is the one of the program that would be started. Another copy that ran last (an old one kept somewhere
 * else) must not decide it: it could hide every update.
 */
function find(registry, mine, { plat = process.platform, exists = fs.existsSync, versionOf = versionAt } = {}) {
  const reg = Object.fromEntries(registry.map((e) => [e.id, e])), out = {};
  for (const id of new Set([...Object.keys(reg), ...Object.keys(mine)])) {
    const r = reg[id], m = mine[id], ours = !!(m && m.exe && exists(m.exe));
    // Copies from before the suite had its own numbers (Spatula 1.35) write no channel. They count as higher than 1.0.0 and would never be updated.
    const theirs = !ours && !!(r && r.exe && r.channel && exists(r.exe));
    if (!ours && !theirs) continue;   // removed by hand, or too old to follow
    const exe = ours ? m.exe : r.exe, about = r && same(r.exe, exe, plat) ? r : null;
    const told = !ours || (about && Date.parse(about.updated) > Date.parse(m.installed)) ? about.version : m.version;   // whoever spoke last
    out[id] = { id, version: versionOf(exe, plat) || told, exe, by: ours ? 'manager' : 'self', path: ours ? m.path : r.folder, dataDir: r && r.dataDir, recent: (r && r.recent) || [], registry: r || null };
  }
  return out;
}

module.exports = { find, versionAt };
