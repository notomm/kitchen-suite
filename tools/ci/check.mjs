#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The suite's "before delivering" checks (guide §9), runnable on any OS and in CI:
//   1. `node --check` every JavaScript file of every app (vendored libraries excluded)
//   2. compile every Python file (py_compile)
//   3. each app's manual anchor check (every tooltip's data-doc has a section, no broken links)
//   4. every kitchen.app.json and suite-manifest.json is valid, and every app says the version in version.json
//
//   node tools/ci/check.mjs              all apps
//   node tools/ci/check.mjs --app pan    one app
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, APPS_DIR, appIds, loadApp } from '../packaging/apps.mjs';

const i = process.argv.indexOf('--app');
const ids = i > 0 ? [process.argv[i + 1]] : appIds();
const PY = process.platform === 'win32' ? 'python' : 'python3';
// The manual checks each app already had (see each app's tools/ folder).
const DOC_CHECKS = { pan: ['tools/docs_check.py'], diffuser: ['tools/check_docs.py'], spatula: ['tools/make_docs.py', '--check'], ladle: ['tools/docs_check.py'] };
const SKIP_DIR = /(^|[\\/])(node_modules|vendor|__pycache__|dist|cache|\.git)([\\/]|$)/;

let failed = 0;
const fail = (msg) => { failed++; console.error('  ✗ ' + msg); };
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (SKIP_DIR.test(path.relative(ROOT, p))) continue;
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

for (const id of ids) {
  const app = loadApp(id);
  console.log(`\n=== ${app.name} ${app.version}`);
  const files = walk(app.dir);
  const js = files.filter((f) => /\.(m?js|cjs)$/.test(f));
  for (const f of js) { const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' }); if (r.status !== 0) fail(`${path.relative(ROOT, f)}\n${r.stderr}`); }
  console.log(`  node --check: ${js.length} files`);
  const py = files.filter((f) => f.endsWith('.py'));
  if (py.length) {
    // compiled files go to a temporary folder, so the source tree stays clean
    const code = 'import sys, os, py_compile, tempfile\nd = tempfile.mkdtemp()\nfor i, f in enumerate(sys.argv[1:]): py_compile.compile(f, cfile=os.path.join(d, "%d.pyc" % i), doraise=True)\n';
    const r = spawnSync(PY, ['-c', code, ...py], { encoding: 'utf8' });
    if (r.status !== 0) fail(`py_compile\n${r.stderr}`); else console.log(`  py_compile: ${py.length} files`);
  }
  if (DOC_CHECKS[id]) {
    const r = spawnSync(PY, DOC_CHECKS[id], { cwd: app.dir, encoding: 'utf8' });
    if (r.status !== 0) fail(`manual check\n${r.stdout}${r.stderr}`); else console.log(`  manual: ${r.stdout.trim().split('\n').pop()}`);
  }
  for (const k of ['id', 'name', 'shell', 'resources', 'fileTypes']) if (app[k] === undefined) fail(`kitchen.app.json has no "${k}"`);
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(app.version)) fail(`version "${app.version}" is not semantic (x.y.z or x.y.z-beta)`);
  if (!fs.existsSync(path.join(app.shellDir, 'suite.js'))) fail('the shell has no suite.js loader (suite-core)');
  // the window.kitchen bridge must be the reference copy (packages/suite-core/preload-bridge.js)
  { const ref = fs.readFileSync(path.join(ROOT, 'packages/suite-core/preload-bridge.js'), 'utf8'), pre = fs.readFileSync(path.join(app.shellDir, 'preload.js'), 'utf8');
    const block = (t) => { const i = t.indexOf('// --- kitchen bridge: begin ---'), j = t.indexOf('// --- kitchen bridge: end ---'); return i < 0 || j < 0 ? null : t.slice(i, j); };
    if (block(pre) !== block(ref)) fail('preload.js: the window.kitchen bridge differs from packages/suite-core/preload-bridge.js (copy it again)'); }
  // every page loads the shared interface kit, every manual the shared manual fixes
  { const pages = files.filter((f) => /index\.html$/.test(f) && !/docs[\\/]/.test(f) && fs.readFileSync(f, 'utf8').includes('<body'));
    const manuals = files.filter((f) => /(docs[\\/](index|manual)\.html|docs\.html)$/.test(f));
    if (!pages.some((f) => fs.readFileSync(f, 'utf8').includes('/kitchen-ui/kitchen-ui.css'))) fail('the page does not load /kitchen-ui/kitchen-ui.css');
    for (const f of manuals) if (!fs.readFileSync(f, 'utf8').includes('/kitchen-ui/kitchen-docs.css')) fail(`${path.relative(ROOT, f)} does not load /kitchen-ui/kitchen-docs.css`); }
  if (app.manual && !fs.existsSync(path.join(app.dir, app.manual))) fail(`manual not found: ${app.manual}`);
}

// the shared interface kit itself
for (const f of fs.readdirSync(path.join(ROOT, 'packages/suite-core/ui')).filter((f) => f.endsWith('.js'))) {
  const r = spawnSync(process.execPath, ['--check', path.join(ROOT, 'packages/suite-core/ui', f)], { encoding: 'utf8' }); if (r.status !== 0) fail(`suite-core/ui/${f}\n${r.stderr}`);
}

// the launcher manifest must list every app with its current version
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'suite-manifest.json'), 'utf8'));
for (const id of appIds()) {
  const e = (man.apps || []).find((a) => a.id === id);
  if (!e) { fail(`suite-manifest.json has no entry for ${id}`); continue; }
  const v = loadApp(id).version, ch = /-/.test(v) ? 'latest_prerelease_version' : 'latest_stable_version';
  if (e[ch] !== v && !loadApp(id).inDevelopment) console.warn(`  ! suite-manifest.json: ${id} ${ch} is ${e[ch]}, the code says ${v} (updated automatically at the next release)`);
}

// one version everywhere (version.json → apps, manuals, read-mes)
{ const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/release/bump.mjs'), '--check'], { encoding: 'utf8' });
  if (r.status !== 0) fail(r.stderr || r.stdout); else console.log('\n' + r.stdout.trim()); }

// translations: same placeholders and tags as English, no unknown keys, manifests and i18n-en.js up to date
{ const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/i18n/build.mjs'), '--check'], { encoding: 'utf8' });
  if (r.status !== 0) fail(r.stderr || r.stdout); else console.log(r.stdout.trim()); }

console.log(failed ? `\n${failed} problem(s) found.` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
