// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Claude Desktop extension (../claude-desktop): packs it into one .mcpb file, which Claude Desktop installs when it is opened.
'use strict';
const fs = require('fs');
const path = require('path');
const zip = require('./savefile/zip');

const DIR = path.join(__dirname, '..', 'claude-desktop'), FILES = ['manifest.json', 'icon.png', 'server/index.js'];
/** Writes Kitchen-Suite.mcpb into a folder and returns its path. */
function pack(folder) {
  fs.mkdirSync(folder, { recursive: true });
  const out = path.join(folder, 'Kitchen-Suite.mcpb'); fs.writeFileSync(out, zip.write(FILES.map((name) => ({ name, data: fs.readFileSync(path.join(DIR, name)) })))); return out;
}
module.exports = { pack, DIR, FILES };
