// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Declared in Info.plist (CFBundleDocumentTypes) when the .app is built; LaunchServices picks it up when the
// app is first opened. Nothing to change at run time, so we report success and say why.
module.exports = {
  associate: async () => ({ ok: true, managedByBundle: true, why: 'On macOS the app declares its file types itself. Use Finder ▸ Get Info ▸ Open with to change the default app.' }),
};
