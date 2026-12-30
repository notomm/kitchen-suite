// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// "Open .pan files with Pan": per-user file associations, no admin rights, on every OS.
//
//   associate({ id, name, fileTypes, on = true, target, shell, platform })  → Promise<{ ok, why?, managedByBundle? }>
//   fileTypes: [{ ext: '.pan', progId: 'Pan.Project', description: 'Pan project', mime?: 'application/x-kitchen-pan' }]
//
// Windows: HKCU\Software\Classes keys (same keys the Windows-only builds wrote, so nothing changes for existing users).
// Linux:   a shared-mime-info XML in ~/.local/share/mime + MimeType= in the app's .desktop entry + xdg-mime default.
// macOS:   associations are declared in the app bundle's Info.plist at build time (see tools/packaging), so there
//          is nothing to do at run time; Finder hands files to the app through Electron's 'open-file' event.
'use strict';
const { launchTarget } = require('../platform');
const impl = { win32: require('./windows'), darwin: require('./macos'), linux: require('./linux') };

const mimeOf = (t) => t.mime || `application/x-kitchen-${String(t.ext).replace(/^\./, '').toLowerCase()}`;

function normalise(o = {}) {
  const platform = o.platform || process.platform;
  const fileTypes = (o.fileTypes || []).map((t) => ({
    ext: t.ext.startsWith('.') ? t.ext : '.' + t.ext,
    progId: t.progId || `${o.name}.${t.ext.replace(/^\./, '')}`,
    description: t.description || `${o.name} file`,
    mime: mimeOf(t),
  }));
  return { ...o, platform, fileTypes, on: o.on !== false, target: o.target || launchTarget(undefined, undefined, platform) };
}

async function associate(o) {
  o = normalise(o);
  if (!o.fileTypes.length) return { ok: true, why: 'No file types to register.' };
  try { return await (impl[o.platform] || impl.linux).associate(o); } catch (e) { return { ok: false, why: e.message }; }
}

/** 'ensure': register what is missing or broken, at every start. 'forget': before the program is removed. Nothing to do on macOS. */
const step = (name) => async (o) => {
  o = normalise(o); const f = impl[o.platform] && impl[o.platform][name];
  if (!f || !o.fileTypes.length) return { ok: true };
  try { return await f(o); } catch (e) { return { ok: false, why: e.message }; }
};

module.exports = { associate, ensure: step('ensure'), forget: step('forget'), types: require('./types'), mimeOf, _normalise: normalise };
