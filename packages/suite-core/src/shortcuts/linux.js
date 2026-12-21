// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Linux: freedesktop.org ".desktop" files.
//   launcher entry  ~/.local/share/applications/kitchen-<id>.desktop   (the app menu / activities search)
//   desktop icon    ~/Desktop/<Name>.desktop                            (made executable and, on GNOME, "trusted")
// The icon is copied into the user's icon theme so menus can find it by name.
// A .deb install already ships its own entry in /usr/share/applications; ours is per user and harmless next to it.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const branding = require('../branding');

const fileId = (o) => `kitchen-${o.id || String(o.name).toLowerCase()}`;
// Desktop Entry spec: quote an argument that has spaces or reserved characters, escaping " ` $ and \.
const q = (s) => (/[\s"'\\`$<>~|&;*?#()]/.test(s) ? `"${String(s).replace(/(["`$\\])/g, '\\$1')}"` : s);

function installIcon(o) {
  const src = o.icon || branding.iconPath(o.id, 256);
  if (!src || !fs.existsSync(src)) return null;
  const dir = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'icons', 'hicolor', '256x256', 'apps');
  try { fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(src, path.join(dir, fileId(o) + '.png')); return fileId(o); } catch { return src; }
}

function entry(o) {
  const icon = installIcon(o);
  const lines = [
    '[Desktop Entry]', 'Type=Application', `Name=${o.name}`, `Comment=${o.description || o.name}`,
    `Exec=${[o.target, ...(o.args || [])].map(q).join(' ')} %F`, `TryExec=${o.target}`,
    ...(icon ? [`Icon=${icon}`] : []), 'Terminal=false', `Categories=${(o.categories || ['Graphics', 'Development']).join(';')};`,
    `StartupWMClass=${o.wmClass || o.name}`, ...(o.mimeTypes && o.mimeTypes.length ? [`MimeType=${o.mimeTypes.join(';')};`] : []),
    `X-Kitchen-App=${o.id || ''}`, '',
  ];
  return lines.join('\n');
}

function write(file, o, { trusted }) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, entry(o), { mode: 0o755 });
    fs.chmodSync(file, 0o755);
    // GNOME only runs desktop-icon launchers marked trusted; other desktops ignore this. Best effort, silent.
    if (trusted) execFile('gio', ['set', file, 'metadata::trusted', 'true'], () => {});
    else execFile('update-desktop-database', [path.dirname(file)], () => {});
    return { ok: true, exists: true, path: file };
  } catch (e) { return { ok: false, why: e.message }; }
}
const rm = (file) => { try { fs.rmSync(file, { force: true }); return { ok: true, exists: false, path: file }; } catch (e) { return { ok: false, why: e.message }; } };
const deskFile = (o) => path.join(o.desktopDir, `${o.name}.desktop`);
const menuFile = (o) => path.join(o.launcherDir, `${fileId(o)}.desktop`);

module.exports = {
  createDesktop: (o) => write(deskFile(o), o, { trusted: true }),
  removeDesktop: (o) => rm(deskFile(o)),
  hasDesktop: (o) => ({ ok: true, exists: fs.existsSync(deskFile(o)), path: deskFile(o) }),
  ensureLauncher: (o) => write(menuFile(o), o, { trusted: false }),
  removeLauncher: (o) => rm(menuFile(o)),
  _entry: entry, _fileId: fileId,
};
