#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// One version for the whole suite, kept in version.json and copied everywhere it is shown.
//
//   npm run bump -- 1.0.0-beta.2     set a new version everywhere (apps, manuals, read-mes, manifest)
//   npm run bump -- --check          CI: fail if any file disagrees with version.json
//   npm run bump                     re-apply version.json (after editing it by hand)
//
// Then commit, and tag the commit with "v" + the version (v1.0.0-beta.2): the release workflow refuses a tag
// that doesn't match version.json, so the tag, the apps and suite-manifest.json can never drift apart.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../packaging/apps.mjs';

const SEMVER = /^\d+\.\d+\.\d+(-(alpha|beta|rc)\.\d+)?$/;
// a version as it may appear in old text: 0.6.2-beta, 0.13 beta, 1.35 BETA, 1.0.0-beta.1, 0.1.0-beta.1 …
const TOKEN = String.raw`\d+\.\d+(?:\.\d+)?(?:-(?:alpha|beta|rc)(?:\.\d+)?|[ ](?:beta|BETA)(?:[ ]\d+)?)?`;

/** JSON files whose top-level "version" is the suite version. */
const JSON_FILES = ['package.json', 'packages/suite-core/package.json', 'apps/whisk/app/package.json', 'apps/pan/desktop/package.json',
  'apps/spatula/app/package.json', 'apps/diffuser/app/package.json', 'apps/diffuser/package.json', 'apps/colander/app/package.json',
  'apps/ladle/app/package.json', 'apps/kitchen-suite-manager/app/package.json'];

/** Text files: each anchor is a regular expression with {V} where the version sits. Upper = write it in capitals. */
const TEXT = [
  // Kitchen Suite Manager
  ['apps/kitchen-suite-manager/README.md', [{ re: '^KITCHEN SUITE MANAGER {V} - ', upper: true }]],
  ['apps/kitchen-suite-manager/app/docs/index.html', ['Version {V} · installs']],
  // Whisk
  ['apps/whisk/app/js/app.js', ["const APP_VERSION = '{V}'", "const VERSION_LABEL = '{V}'", "'Whisk {V} — '"]],
  ['apps/whisk/app/docs/index.html', ['Whisk {V} · ©', 'User manual · version {V}</p>', '\\(for example “Whisk {V}”\\)']],
  ['apps/whisk/README.md', [{ re: '^WHISK {V} - ', upper: true }]],
  ['apps/whisk/mcp/whisk-mcp.js', ["name: 'whisk', version: '{V}'"]],
  // Pan
  ['apps/pan/pan.py', ['VERSION = "{V}"']],
  ['apps/pan/static/docs.html', ['manual · version {V}</small>', 'User manual · version {V}</p>', '<b>Pan {V} \\(Windows\\)\\.zip</b>']],
  ['apps/pan/desktop/ship/LEGGIMI - README.txt', [{ re: '^PAN {V} ', upper: true }]],
  ['apps/pan/README.md', ['\\*\\*`Pan {V} \\(Windows\\)\\.zip`\\*\\*']],
  // Spatula
  ['apps/spatula/spatula/js/bridge.js', ["version: '{V}'"]],
  ['apps/spatula/tools/make_docs.py', ["VERSION = '{V}'"]],
  ['apps/spatula/spatula/docs.html', ['This is version {V}:', 'User manual · version {V}']],
  ['apps/spatula/LEGGIMI - README.txt', [{ re: '^SPATULA {V} ', upper: true }]],
  // Diffuser
  ['apps/diffuser/app/preload.js', ["pkgVersion \\|\\| '{V}'"]],
  ['apps/diffuser/diffuser/js/bridge.js', ["N\\.version : '{V}'"]],
  ['apps/diffuser/diffuser/js/state.js', ["version: '{V}'", "short: '{V}'"]],
  ['apps/diffuser/tools/make_docs.py', ["^VERSION = '{V}'", 'Unzip <i>Diffuser {V} \\(Windows\\)\\.zip</i>']],
  ['apps/diffuser/tools/build_win.sh', ['VER_SHORT="{V}"', 'VERSION="{V}"']],
  ['apps/diffuser/diffuser/docs/manual.html', ['Manual · {V}</span>', 'Version {V} · Kitchen Suite', 'Unzip <i>Diffuser {V} \\(Windows\\)\\.zip</i>', 'User manual · version {V}']],
  ['apps/diffuser/LEGGIMI - README.txt', [{ re: '^DIFFUSER {V}$', upper: true }]],
  ['apps/diffuser/README.md', ['`dist/Diffuser {V} \\(Windows\\)\\.zip`, `dist/Diffuser {V} - source code\\.zip`']],
  ['apps/diffuser/app/loading.html', ['Diffuser</b>{V} · loading']],
  // Ladle
  ['apps/ladle/ladle/docs/manual.html', ['User manual · version {V}</p>', '<p>Ladle {V} · ©']],
  ['apps/ladle/ship/README.txt', [{ re: '^LADLE {V}  -', upper: true }]],
  // Colander
  ['apps/colander/colander/js/app.js', ["^const VERSION = '{V}'"]],
  ['apps/colander/colander/index.html', ['title="Colander {V}:']],
  ['apps/colander/tools/make_docs.mjs', ["^const VERSION = '{V}'"]],
  ['apps/colander/colander/docs/manual.html', ['User manual · version {V}</p>', '<p>Colander {V} · ©']],
  ['apps/colander/tools/mock_bridge.js', ["name: 'Colander', version: '{V}'"]],
  ['apps/colander/ship/README.txt', [{ re: '^COLANDER {V}  -', upper: true }]],
];

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(ROOT, f), s);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function apply(version, check) {
  const problems = [];
  for (const f of JSON_FILES) {
    const s = read(f), j = JSON.parse(s);
    if (j.version !== version) { if (check) problems.push(`${f}: ${j.version}`); else write(f, s.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`)); }
  }
  for (const [f, anchors] of TEXT) {
    let s = read(f);
    for (const a of anchors) {
      const { re, upper } = typeof a === 'string' ? { re: a } : a;
      const [pre, post] = re.split('{V}');
      const rx = new RegExp(`(${pre})(${TOKEN})(${(post || '').split('{V}').join(TOKEN)})`, 'gmi');
      const want = version;   // upper is kept for readability of the anchor list only
      let hits = 0;
      s = s.replace(rx, (all, p1, v, p3) => { hits++; if (v !== want) { if (check) problems.push(`${f}: "${all.trim().slice(0, 60)}"`); return p1 + want + p3.replace(new RegExp(TOKEN, 'g'), want); } return all; });
      if (!hits) problems.push(`${f}: anchor not found: ${re}`);
    }
    if (!check) write(f, s);
  }
  return problems;
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const vfile = path.join(ROOT, 'tools', 'release', 'version.json');
const vj = JSON.parse(fs.readFileSync(vfile, 'utf8'));
const next = args.find((a) => !a.startsWith('-'));
if (next) {
  const v = next.replace(/^v/, '');
  if (!SEMVER.test(v)) { console.error(`"${next}" is not a suite version. Use X.Y.Z, X.Y.Z-beta.N or X.Y.Z-rc.N (for example 1.0.0-beta.2).`); process.exit(2); }
  vj.version = v; fs.writeFileSync(vfile, JSON.stringify(vj, null, 2) + '\n');
}
const version = vj.version;
const problems = apply(version, check);
if (check) {
  if (problems.length) { console.error(`These files don't say ${version} (run "npm run bump" to fix):\n  ` + problems.join('\n  ')); process.exit(1); }
  console.log(`Every app says ${version}.`);
} else {
  const missing = problems.filter((p) => p.includes('anchor not found'));
  if (missing.length) { console.error('Some places could not be updated:\n  ' + missing.join('\n  ')); process.exit(1); }
  const { spawnSync } = await import('node:child_process');
  spawnSync(process.execPath, [path.join(ROOT, 'tools/release/update-manifest.mjs')], { stdio: 'inherit' });
  // the Language Packs carry the suite version in their manifest.json (and suite-manifest.json lists them)
  spawnSync(process.execPath, [path.join(ROOT, 'tools/i18n/build.mjs')], { stdio: 'inherit' });
  console.log(`\nVersion ${version} is set everywhere.\nNext: commit, then tag the commit v${version} and push (MAINTAINER_GUIDE.md › Making releases).`);
}
