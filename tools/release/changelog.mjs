#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Rolls CHANGELOG.md over after a stable release: the "Unreleased" section becomes "[X.Y.Z] - date"
// and a fresh, empty "Unreleased" section is added on top.
//   node tools/release/changelog.mjs --release 1.2.0
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../packaging/apps.mjs';

const v = process.argv[process.argv.indexOf('--release') + 1];
if (!/^\d+\.\d+\.\d+$/.test(v || '')) { console.error('Usage: changelog.mjs --release X.Y.Z'); process.exit(2); }
const file = path.join(ROOT, 'docs/CHANGELOG.md');
let md = fs.readFileSync(file, 'utf8');
if (md.includes(`## [${v}]`)) { console.log(`CHANGELOG.md already has ${v}.`); process.exit(0); }
const today = new Date().toISOString().slice(0, 10);
const empty = '## [Unreleased]\n\n### Added\n\n### Changed\n\n### Fixed\n\n';
md = md.replace(/^## \[Unreleased\][^\n]*\n/m, `${empty}## [${v}] - ${today}\n`);
// drop empty headings in the released section
md = md.replace(new RegExp(`(## \\[${v.replace(/\./g, '\\.')}\\][^\\n]*\\n)([\\s\\S]*?)(?=\\n## \\[|$)`), (all, head, body) => head + body.replace(/### \w+\n+(?=###|$)/g, ''));
fs.writeFileSync(file, md);
console.log(`CHANGELOG.md: Unreleased → ${v} (${today}).`);
