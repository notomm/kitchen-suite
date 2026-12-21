// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Standard per-user folders on Windows, macOS and Linux.
// The suite rule (guide §4 "Data and settings"): every program keeps its settings, libraries,
// plug-ins and recovery copies in   <user app-data>/<App>/<App>Data
//   Windows  %APPDATA%\Pan\PanData                      (unchanged from the Windows-only builds)
//   macOS    ~/Library/Application Support/Pan/PanData
//   Linux    $XDG_CONFIG_HOME/Pan/PanData  (usually ~/.config/Pan/PanData)
// Inside Electron we ask Electron (it knows about redirected folders such as OneDrive);
// outside Electron (tests, CI, the future launcher) we work it out the same way.
'use strict';
const os = require('os');
const path = require('path');

function appDataRoot({ electronApp, env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (electronApp) return electronApp.getPath('appData');
  if (platform === 'win32') return env.APPDATA || path.join(home, 'AppData', 'Roaming');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  return env.XDG_CONFIG_HOME || path.join(home, '.config');
}

/** <appData>/<App>/<App>Data: settings, libraries, plug-ins, recovery copies, mcp.json. */
function dataDir(appName, opts = {}) { return path.join(appDataRoot(opts), appName, appName + 'Data'); }

/** Settings live in the data folder in this suite, so the config folder is the same place. */
function configDir(appName, opts = {}) { return dataDir(appName, opts); }

/** Throw-away files (thumbnails, downloads in progress). Safe to delete at any time. */
function cacheDir(appName, { env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), appName, 'Cache');
  if (platform === 'darwin') return path.join(home, 'Library', 'Caches', appName);
  return path.join(env.XDG_CACHE_HOME || path.join(home, '.cache'), appName.toLowerCase());
}

/** Log files. */
function logsDir(appName, { env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (platform === 'darwin') return path.join(home, 'Library', 'Logs', appName);
  if (platform === 'win32') return path.join(dataDir(appName, { env, platform, home }), 'logs');
  return path.join(env.XDG_STATE_HOME || path.join(home, '.local', 'state'), appName.toLowerCase(), 'logs');
}

/** The hub ("the Kitchen") folder: <appData>/Kitchen. Programs register themselves in Kitchen/apps/<id>.json. */
function hubDir(opts = {}) { return path.join(appDataRoot(opts), 'Kitchen'); }

/** The user's Desktop folder (Electron's answer is preferred: it follows OneDrive / XDG redirects). */
function desktopDir({ electronApp, env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (electronApp) return electronApp.getPath('desktop');
  if (platform === 'linux' && env.XDG_DESKTOP_DIR) return env.XDG_DESKTOP_DIR;
  return path.join(home, 'Desktop');
}

/** Where per-user launcher entries go: the Start Menu on Windows, ~/.local/share/applications on Linux. macOS has none (Launchpad lists /Applications). */
function launcherEntriesDir({ electronApp, env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (platform === 'win32') return path.join(appDataRoot({ electronApp, env, platform, home }), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  if (platform === 'linux') return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'applications');
  return null;
}

/** All of the above at once, for showing in Preferences or handing to the page. */
function all(appName, opts = {}) {
  return { appData: appDataRoot(opts), data: dataDir(appName, opts), config: configDir(appName, opts), cache: cacheDir(appName, opts),
    logs: logsDir(appName, opts), hub: hubDir(opts), desktop: desktopDir(opts), launcherEntries: launcherEntriesDir(opts) };
}

module.exports = { appDataRoot, dataDir, configDir, cacheDir, logsDir, hubDir, desktopDir, launcherEntriesDir, all };
