// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The project file of each program, for Kitchen Suite Manager: it registers them when it installs a program, before the program's
// first start. Each program names the same ones in its own main.js (a test keeps them equal).
'use strict';
module.exports = {
  whisk: [{ ext: '.wsk', progId: 'Whisk.Kit', description: 'Whisk kit' }],
  pan: [{ ext: '.pan', progId: 'Pan.Project', description: 'Pan project' }],
  spatula: [{ ext: '.spat', progId: 'Spatula.Project', description: 'Spatula project' }],
  diffuser: [{ ext: '.dfsr', progId: 'Diffuser.Project', description: 'Diffuser project' }],
  ladle: [{ ext: '.ladl', progId: 'Ladle.Project', description: 'Ladle project' }],
};
