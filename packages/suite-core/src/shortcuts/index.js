// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Desktop shortcuts and "launcher entries" (Start Menu on Windows, app menu on Linux) for every OS.
// One call works everywhere; the per-OS files next to this one do the actual work.
//
// Options shared by every function:
//   name            "Pan"                     shown under the icon
//   id              "pan"                     used for file names on Linux
//   description     one line                  tooltip / Comment=
//   target          what to start             default: platform.launchTarget()
//   appUserModelId  "io.github.notomm.pan"   Windows taskbar grouping
//   icon            PNG path (Linux)          default: the suite branding icon for `id`
//   shell           Electron's `shell`        required on Windows (it writes .lnk files)
//   desktopDir / launcherDir                  override the folders (Electron's app.getPath('desktop') is passed in by install())
//   platform        process.platform          for tests
// Every function returns { ok, exists?, path?, why? } and never throws for "this OS can't".
'use strict';
const { launchTarget } = require('../platform');
const paths = require('../paths');
const impl = { win32: require('./windows'), darwin: require('./macos'), linux: require('./linux') };

function prep(o = {}) {
  const platform = o.platform || process.platform;
  return {
    ...o, platform,
    target: o.target || launchTarget(undefined, undefined, platform),
    desktopDir: o.desktopDir || paths.desktopDir({ platform }),
    launcherDir: o.launcherDir === undefined ? paths.launcherEntriesDir({ platform }) : o.launcherDir,
  };
}
const pick = (o) => impl[o.platform] || impl.linux;

module.exports = {
  createDesktopShortcut: (o) => { o = prep(o); return pick(o).createDesktop(o); },
  removeDesktopShortcut: (o) => { o = prep(o); return pick(o).removeDesktop(o); },
  hasDesktopShortcut: (o) => { o = prep(o); return pick(o).hasDesktop(o); },
  ensureLauncherEntry: (o) => { o = prep(o); return pick(o).ensureLauncher(o); },
  removeLauncherEntry: (o) => { o = prep(o); return pick(o).removeLauncher(o); },
};
