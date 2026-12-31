#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Prints the release notes for a tag (Markdown): what this release is, the app versions inside it,
// which file to download on each OS, and the matching CHANGELOG.md section.
//   node tools/release/release-notes.mjs v0.2.0-beta.1
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, appIds, loadApp } from '../packaging/apps.mjs';
import { channelOf, assetNames } from './lib.mjs';

const tag = process.argv[2];
if (!tag || !channelOf(tag)) { console.error('Usage: release-notes.mjs <vX.Y.Z | vX.Y.Z-beta.N | vX.Y.Z-rc.N>'); process.exit(2); }
const version = tag.slice(1), kind = /-rc\./.test(tag) ? 'rc' : /-beta\./.test(tag) ? 'beta' : 'stable';
const blurb = {
  beta: '🧪 **Beta** — new features are frozen for this cycle; please test and report bugs. Not for important work yet.',
  rc: '🔍 **Release candidate** — only regression fixes from here. If nothing serious is found, this becomes the stable release.',
  stable: '✅ **Stable release** — recommended for everyone.',
}[kind];

// The CHANGELOG section for this version, or "Unreleased" for pre-releases.
function section(name) {
  const md = fs.existsSync(path.join(ROOT, 'docs/CHANGELOG.md')) ? fs.readFileSync(path.join(ROOT, 'docs/CHANGELOG.md'), 'utf8') : '';
  const re = new RegExp(`^## \\[${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\][^\\n]*\\n([\\s\\S]*?)(?=^## \\[|(?![\\s\\S]))`, 'm');
  const m = re.exec(md); return m ? m[1].trim() : '';
}
const changes = section(version) || section(version.replace(/-.*/, '')) || section('Unreleased');

const rows = appIds().map((id) => { const a = loadApp(id), n = assetNames(a.name, a.version);
  return `| **${a.name}** ${a.version} | \`${n['windows-x64'].installer}\` or \`${n['windows-x64'].portable}\` | \`${n['macos-arm64'].installer}\` | \`${n['linux-x64'].portable}\` / \`.deb\` / \`.tar.gz\` |`; });

console.log(`${blurb}

## Downloads

| Program | Windows (x64) | macOS (Apple Silicon) | Linux (x64) |
|---|---|---|---|
${rows.join('\n')}

- **Windows:** the \`-setup.exe\` installs for you only (no admin rights). The \`.zip\` is the classic folder: unzip and run. SmartScreen may warn ("More info → Run anyway") because the programs are not code-signed yet.
- **macOS:** open the \`.dmg\` and drag the app to Applications. The first time, right-click the app → **Open** (it is not notarized by Apple yet).
- **Linux:** make the \`.AppImage\` executable (\`chmod +x\`) and run it, or install the \`.deb\` on Debian/Ubuntu.
- \`SHA256SUMS.txt\` lets you check that a download is complete.

## What changed

${changes || '_See the commit list below._'}
`);
