// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

/** resources\file-icons\<ext>.ico next to the program, if it was packaged with one; otherwise the program icon. */
function iconFor(o, t) {
  const dir = o.fileIconsDir || (process.resourcesPath && path.join(process.resourcesPath, 'file-icons'));
  const f = dir && path.join(dir, `${t.ext.replace(/^\./, '')}.ico`);
  return f && fs.existsSync(f) ? `"${f}"` : `"${o.target}",0`;
}

const reg = (args) => new Promise((res, rej) => execFile('reg', args, { windowsHide: true }, (e, so, se) => (e ? rej(new Error(String(se || e.message).trim())) : res(String(so)))));
const C = 'HKCU\\Software\\Classes';

/** The exact `reg` calls, exported so tests can check them on any OS. */
function commands(o) {
  const exe = o.target, out = [];
  for (const t of o.fileTypes) {
    if (o.on) {
      out.push(['add', `${C}\\${t.ext}`, '/ve', '/d', t.progId, '/f']);
      out.push(['add', `${C}\\${t.progId}`, '/ve', '/d', t.description, '/f']);
      out.push(['add', `${C}\\${t.progId}\\DefaultIcon`, '/ve', '/d', iconFor(o, t), '/f']);
      out.push(['add', `${C}\\${t.progId}\\shell\\open\\command`, '/ve', '/d', `"${exe}" "%1"`, '/f']);
    } else {
      out.push(['delete', `${C}\\${t.progId}`, '/f']);
    }
  }
  return out;
}

async function associate(o) {
  for (const args of commands(o)) {
    if (args[0] === 'delete') await reg(args).catch(() => {});
    else await reg(args);
  }
  if (!o.on) {   // only remove the extension key if it still points at us
    for (const t of o.fileTypes) {
      const cur = await reg(['query', `${C}\\${t.ext}`, '/ve']).catch(() => '');
      if (cur.includes(t.progId)) await reg(['delete', `${C}\\${t.ext}`, '/f']).catch(() => {});
    }
  }
  execFile('ie4uinit.exe', ['-show'], { windowsHide: true }, () => {});   // refresh Explorer icons
  return { ok: true };
}

module.exports = { associate, commands, iconFor };
