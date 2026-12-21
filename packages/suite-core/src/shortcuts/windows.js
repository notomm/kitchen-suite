// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Windows: real .lnk files written by Electron's shell.writeShortcutLink (no installer, no admin rights).
// The Start Menu .lnk is why Windows search shows "Pan" and not "Pan.exe"; it is refreshed on every start
// so it always follows the exe that ran last. Never tell users to copy the .exe: it needs its folder.
'use strict';
const fs = require('fs');
const path = require('path');

const lnkPath = (dir, o) => path.join(dir, `${o.name}.lnk`);

function writeLnk(lnk, o) {
  if (!o.shell || typeof o.shell.writeShortcutLink !== 'function') return { ok: false, why: 'Shortcuts need Electron on Windows.' };
  let cur = null; try { cur = o.shell.readShortcutLink(lnk); } catch { /* none yet */ }
  if (cur && cur.target === o.target && (!o.appUserModelId || cur.appUserModelId === o.appUserModelId)) return { ok: true, exists: true, path: lnk };
  fs.mkdirSync(path.dirname(lnk), { recursive: true });
  const done = o.shell.writeShortcutLink(lnk, cur ? 'replace' : 'create', {
    target: o.target, cwd: path.dirname(o.target), description: o.description || o.name, icon: o.target, iconIndex: 0,
    ...(o.appUserModelId ? { appUserModelId: o.appUserModelId } : {}),
  });
  return done ? { ok: true, exists: true, path: lnk } : { ok: false, why: 'Windows did not write the shortcut.' };
}
function remove(lnk) { try { fs.rmSync(lnk, { force: true }); return { ok: true, exists: false, path: lnk }; } catch (e) { return { ok: false, why: e.message }; } }

module.exports = {
  createDesktop: (o) => writeLnk(lnkPath(o.desktopDir, o), o),
  removeDesktop: (o) => remove(lnkPath(o.desktopDir, o)),
  hasDesktop: (o) => ({ ok: true, exists: fs.existsSync(lnkPath(o.desktopDir, o)), path: lnkPath(o.desktopDir, o) }),
  ensureLauncher: (o) => writeLnk(lnkPath(o.launcherDir, o), o),
  removeLauncher: (o) => remove(lnkPath(o.launcherDir, o)),
};
