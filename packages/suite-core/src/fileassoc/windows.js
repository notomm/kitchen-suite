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
      out.push(['add', `${C}\\${t.ext}\\OpenWithProgids`, '/v', t.progId, '/t', 'REG_NONE', '/f']);
    } else {
      out.push(['delete', `${C}\\${t.ext}\\OpenWithProgids`, '/v', t.progId, '/f']);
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

const value = (out) => { const m = /REG_(?:EXPAND_)?SZ[ \t]+(.*)/.exec(out || ''); return m ? m[1].trim() : ''; };
const exeOf = (command) => { const m = /^"([^"]+)"|^(\S+)/.exec(command || ''); return m ? m[1] || m[2] : ''; };
const same = (a, b) => path.win32.normalize(a || '').toLowerCase() === path.win32.normalize(b || '').toLowerCase();

/** What Windows opens a type with now: { progId, exe, icon } (empty strings when nothing is registered). */
async function current(t) {
  const q = (k) => reg(['query', k, '/ve']).then(value, () => '');
  const progId = await q(`HKCR\\${t.ext}`); if (!progId) return { progId: '', exe: '', icon: '' };
  return { progId, exe: exeOf(await q(`HKCR\\${progId}\\shell\\open\\command`)), icon: await q(`HKCR\\${progId}\\DefaultIcon`) };
}
/** Should this program register the type? Yes when nothing opens it, when what opened it is gone, or when the icon is an old one.
 *  Never when another program that is still there opens it. */
function needsRepair(o, t, now, exists = fs.existsSync) {
  if (!now.exe || !exists(now.exe)) return true;
  return now.progId === t.progId && same(now.exe, o.target) && now.icon !== iconFor(o, t);
}
/** Registers only what is missing or broken. */
async function ensure(o) {
  const fix = []; for (const t of o.fileTypes) if (needsRepair(o, t, await current(t))) fix.push(t);
  if (fix.length) await associate({ ...o, on: true, fileTypes: fix });
  return { ok: true, repaired: fix.map((t) => t.ext) };
}
/** Before a program is deleted: removes only the types that open with this very copy. */
async function forget(o) {
  const mine = []; for (const t of o.fileTypes) { const now = await current(t); if (now.progId === t.progId && same(now.exe, o.target)) mine.push(t); }
  if (mine.length) await associate({ ...o, on: false, fileTypes: mine });
  return { ok: true, removed: mine.map((t) => t.ext) };
}

module.exports = { associate, commands, iconFor, current, needsRepair, ensure, forget };
