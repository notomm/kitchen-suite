// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// macOS: the desktop "shortcut" is a link to the .app bundle (Finder shows it with the app's icon and opens it).
// There is no Start Menu: Launchpad and Spotlight find any app in /Applications by themselves, and the Dock
// is the user's choice, so ensureLauncher() has nothing to do.
'use strict';
const fs = require('fs');
const path = require('path');

const linkPath = (o) => path.join(o.desktopDir, `${o.name}.app`);
const isBundle = (t) => /\.app$/.test(String(t || ''));

module.exports = {
  createDesktop(o) {
    if (!isBundle(o.target)) return { ok: false, why: 'Desktop shortcuts are made by the installed app (the .app), not the development version.' };
    const l = linkPath(o);
    try {
      let same = false; try { same = fs.readlinkSync(l) === o.target; } catch { /* none */ }
      if (!same) { fs.rmSync(l, { force: true, recursive: false }); fs.mkdirSync(o.desktopDir, { recursive: true }); fs.symlinkSync(o.target, l); }
      return { ok: true, exists: true, path: l };
    } catch (e) { return { ok: false, why: e.message }; }
  },
  removeDesktop(o) {
    const l = linkPath(o);
    try { if (fs.lstatSync(l).isSymbolicLink()) fs.unlinkSync(l); } catch { /* already gone */ }
    return { ok: true, exists: false, path: l };
  },
  hasDesktop(o) { const l = linkPath(o); let e = false; try { e = fs.lstatSync(l).isSymbolicLink(); } catch { /* no */ } return { ok: true, exists: e, path: l }; },
  ensureLauncher: () => ({ ok: true, skipped: true, why: 'macOS lists apps in Launchpad by itself.' }),
  removeLauncher: () => ({ ok: true, skipped: true }),
};
