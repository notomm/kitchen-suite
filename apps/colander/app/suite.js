// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Loads suite-core (packages/suite-core): the copy bundled inside a packaged build (resources/app/kitchen-suite-core),
// or the monorepo copy in development.
'use strict';
const fs = require('fs'), path = require('path');
const where = [path.join(__dirname, 'kitchen-suite-core'), path.join(__dirname, '..', '..', '..', 'packages', 'suite-core')];
module.exports = require(where.find((p) => fs.existsSync(path.join(p, 'package.json'))) || '@kitchen-suite/suite-core');
