// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Linux file-manager thumbnails (freedesktop "thumbnailer" spec): writes the preview.png / preview.jpg stored inside
// a Kitchen Package (.wsk, .pan, .spat, .dfsr saved with a preview) to the PNG file the file manager asks for.
// Run by the desktop, without a window, as:
//   env ELECTRON_RUN_AS_NODE=1 <program> <this file> <input> <output.png> <size>
// Exits with an error (and the file manager shows the document icon) when the file has no preview.
'use strict';
const fs = require('fs');
const savefile = require('./savefile');

function thumbnail(input, output) {
  const r = savefile.unpack(fs.readFileSync(input));
  if (!r.preview) throw new Error('no preview in this file');
  fs.writeFileSync(output, r.preview);   // file managers accept JPEG data under any name and scale it themselves
  return output;
}
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  try { thumbnail(input, output); process.exit(0); } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = { thumbnail };
