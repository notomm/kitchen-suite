// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const shortcuts = require('../shortcuts');

const run = (cmd, args) => new Promise((res) => execFile(cmd, args, (e) => res(!e)));
const share = () => process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const iconName = (t) => t.mime.replace('/', '-');   // application/x-kitchen-wsk → application-x-kitchen-wsk (icon theme name)
function mimeXml(o) {
  const types = o.fileTypes.map((t) => `  <mime-type type="${xmlEsc(t.mime)}">\n    <comment>${xmlEsc(t.description)}</comment>\n    <icon name="${xmlEsc(iconName(t))}"/>\n    <glob pattern="*${xmlEsc(t.ext)}"/>\n  </mime-type>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">\n${types.join('\n')}\n</mime-info>\n`;
}

/** Copies resources/file-icons/<ext>-<size>.png into ~/.local/share/icons/hicolor/<size>/mimetypes/. */
function installIcons(o, on) {
  const src = o.fileIconsDir || (process.resourcesPath && path.join(process.resourcesPath, 'file-icons'));
  const theme = path.join(share(), 'icons', 'hicolor'); let n = 0;
  for (const t of o.fileTypes) for (const size of [16, 32, 48, 64, 128, 256, 512]) {
    const from = src && path.join(src, `${t.ext.replace(/^\./, '')}-${size}.png`), to = path.join(theme, `${size}x${size}`, 'mimetypes', `${iconName(t)}.png`);
    if (!on) { fs.rmSync(to, { force: true }); continue; }
    if (from && fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); n++; }
  }
  return n;
}
/** ~/.local/share/thumbnailers/kitchen-<id>.thumbnailer: previews of saved packages in the file manager.
 *  Not for AppImages (their files vanish when the program closes): there the document icon is shown. */
function thumbnailer(o, on) {
  const f = path.join(share(), 'thumbnailers', `kitchen-${o.id}.thumbnailer`);
  const script = o.thumbnailScript || path.join(__dirname, '..', 'thumbnail.js');
  if (!on || process.env.APPIMAGE || !fs.existsSync(script)) { fs.rmSync(f, { force: true }); return false; }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `[Thumbnailer Entry]\nTryExec=${o.target}\nExec=env ELECTRON_RUN_AS_NODE=1 "${o.target}" "${script}" %i %o %s\nMimeType=${o.fileTypes.filter((t) => t.ext !== '.uitheme').map((t) => t.mime).join(';')};\n`);
  return true;
}

async function associate(o) {
  const id = `kitchen-${o.id}`;
  const mimeDir = path.join(share(), 'mime'), pkg = path.join(mimeDir, 'packages', `${id}.xml`);
  installIcons(o, o.on); thumbnailer(o, o.on);
  run('gtk-update-icon-cache', ['-f', '-t', path.join(share(), 'icons', 'hicolor')]);
  if (!o.on) {
    fs.rmSync(pkg, { force: true });
    await run('update-mime-database', [mimeDir]);
    shortcuts.ensureLauncherEntry({ ...o, mimeTypes: [] });
    return { ok: true };
  }
  fs.mkdirSync(path.dirname(pkg), { recursive: true });
  fs.writeFileSync(pkg, mimeXml(o));
  await run('update-mime-database', [mimeDir]);                     // teaches the desktop the new extensions
  const mimes = o.fileTypes.map((t) => t.mime);
  const r = shortcuts.ensureLauncherEntry({ ...o, mimeTypes: mimes });   // MimeType= in our menu entry
  if (!r.ok) return r;
  await run('update-desktop-database', [path.dirname(r.path)]);
  await run('xdg-mime', ['default', `${id}.desktop`, ...mimes]);    // make us the default (per user)
  return { ok: true };
}

/** An AppImage has no installer that teaches the desktop its files: do it at the first start. The .deb does it by itself. */
async function ensure(o) {
  if (!process.env.APPIMAGE || fs.existsSync(path.join(share(), 'mime', 'packages', `kitchen-${o.id}.xml`))) return { ok: true, repaired: [] };
  const r = await associate({ ...o, on: true }); return { ...r, repaired: o.fileTypes.map((t) => t.ext) };
}

module.exports = { associate, ensure, mimeXml, installIcons, thumbnailer, iconName };
