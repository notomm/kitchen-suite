// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// suite-core: the one place where suite-wide behaviour lives.
// Every app's Electron main process loads this (through its own small app/suite.js loader),
// so a change here reaches Whisk, Pan, Spatula, Diffuser and Colander at once.
'use strict';
module.exports = {
  platform: require('./src/platform'),
  paths: require('./src/paths'),
  shortcuts: require('./src/shortcuts'),
  fileAssociations: require('./src/fileassoc'),
  hub: require('./src/hub'),
  blender: require('./src/blender'),
  savefile: require('./src/savefile'),
  branding: require('./src/branding'),
  plugins: require('./src/plugins'),
  updates: require('./src/updates'),
  themes: require('./src/themes'),
  i18n: require('./src/i18n'),
  zip: require('./src/savefile/zip'),
  exportjob: require('./src/exportjob'),
  // install() needs Electron; it is loaded lazily so plain Node tools (tests, the future launcher) can use the rest.
  install: (...a) => require('./src/electron').install(...a),
};
