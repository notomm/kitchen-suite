// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Finding the user's Blender (Whisk, Spatula and Diffuser use it for .blend/.fbx/.dae conversions).
// Same search order as the Windows-only builds, plus the usual macOS and Linux places.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { which } = require('./platform');

const verKey = (p) => { const m = /(\d+)\.(\d+)/.exec(p); return m ? (+m[1]) * 1000 + (+m[2]) : 0; };
const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };

function candidates({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  const c = [];
  if (platform === 'win32') {
    for (const pf of [env.ProgramFiles, env['ProgramFiles(x86)'], 'C:\\Program Files'].filter(Boolean)) {
      const bf = path.join(pf, 'Blender Foundation');
      for (const d of ls(bf).sort((a, b) => verKey(b) - verKey(a))) c.push(path.join(bf, d, 'blender.exe'));
      c.push(path.join(pf, 'Steam', 'steamapps', 'common', 'Blender', 'blender.exe'));
    }
    if (env.LOCALAPPDATA) { const wa = path.join(env.LOCALAPPDATA, 'Microsoft', 'WindowsApps'); for (const d of ls(wa)) if (/blender/i.test(d)) c.push(path.join(wa, d)); }
  } else if (platform === 'darwin') {
    c.push('/Applications/Blender.app/Contents/MacOS/Blender', path.join(home, 'Applications', 'Blender.app', 'Contents', 'MacOS', 'Blender'));
    c.push(path.join(home, 'Library', 'Application Support', 'Steam', 'steamapps', 'common', 'Blender', 'Blender.app', 'Contents', 'MacOS', 'Blender'));
  } else {
    c.push('/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender', '/var/lib/flatpak/exports/bin/org.blender.Blender',
      path.join(home, '.local', 'share', 'flatpak', 'exports', 'bin', 'org.blender.Blender'),
      path.join(home, '.steam', 'steam', 'steamapps', 'common', 'Blender', 'blender'));
    for (const d of ls('/opt').filter((n) => /blender/i.test(n)).sort((a, b) => verKey(b) - verKey(a))) c.push(path.join('/opt', d, 'blender'));
  }
  const onPath = which(platform === 'win32' ? 'blender.exe' : 'blender', env, platform);
  if (onPath) c.push(onPath);
  return [...new Set(c)];
}

/** The first Blender that exists, or null. `remembered` (a path the user picked before) wins if it still exists. */
function find({ remembered, ...o } = {}) {
  if (remembered && fs.existsSync(remembered)) return remembered;
  return candidates(o).find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

/** File-picker filter for "Where is Blender?" */
function pickerFilters(platform = process.platform) {
  return platform === 'win32' ? [{ name: 'Blender', extensions: ['exe'] }] : [];
}

module.exports = { candidates, find, pickerFilters, verKey };
