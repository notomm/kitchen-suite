// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Central suite branding: one folder per program with icon.svg (the master), icon.ico (Windows),
// icon-1024.png (macOS / Linux packaging) and icon-256.png (Linux menus, Kitchen Packages).
// The packaging script and the Kitchen Package writer read icons from here, so a new logo is changed once.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'branding');

const APPS = {
  whisk:    { name: 'Whisk',    accent: '#56a3c1' },
  pan:      { name: 'Pan',      accent: '#5ebf56' },
  spatula:  { name: 'Spatula',  accent: '#bfa226' },
  diffuser: { name: 'Diffuser', accent: '#b257bc' },
  colander: { name: 'Colander', accent: '#bc6f57' },
  ladle:    { name: 'Ladle',    accent: '#9474d6' },
  'kitchen-suite-manager': { name: 'Kitchen Suite Manager', accent: '#5665bf' },
};
const SUITE = { name: 'Kitchen Suite', author: 'The Kitchen Suite contributors', appIdPrefix: 'io.github.notomm.' };

function dir(id) { return path.join(ROOT, id); }
/** Path to an app icon: size 256 or 1024 (PNG), 'ico' or 'svg'. Returns null when missing. */
function iconPath(id, size = 256) {
  if (!id) return null;
  const f = size === 'ico' ? 'icon.ico' : size === 'svg' ? 'icon.svg' : `icon-${size >= 512 ? 1024 : 256}.png`;
  const p = path.join(dir(id), f);
  return fs.existsSync(p) ? p : null;
}
function accent(id) { return (APPS[id] || {}).accent || null; }
function appUserModelId(id) { return SUITE.appIdPrefix + id; }

module.exports = { ROOT, APPS, SUITE, dir, iconPath, accent, appUserModelId };
