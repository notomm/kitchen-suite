// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Shared helpers for the packaging, CI and release scripts: where things are and what each app is.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const APPS_DIR = path.join(ROOT, 'apps');
export const CORE_DIR = path.join(ROOT, 'packages', 'suite-core');
export const DIST = path.join(ROOT, 'dist');
export const ELECTRON_VERSION = '33.4.11';   // the suite rule: the same Electron in every program (guide §4)

/** Every app id that has an apps/<id>/kitchen.app.json, in a stable order. */
export function appIds() {
  return fs.readdirSync(APPS_DIR).filter((d) => fs.existsSync(path.join(APPS_DIR, d, 'kitchen.app.json'))).sort();
}

/** The app's packaging descriptor plus its version (read from the Electron shell's package.json). */
export function loadApp(id) {
  const dir = path.join(APPS_DIR, id);
  const desc = JSON.parse(fs.readFileSync(path.join(dir, 'kitchen.app.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, desc.shell, 'package.json'), 'utf8'));
  return { ...desc, dir, shellDir: path.join(dir, desc.shell), version: pkg.version, pkg };
}

/** 'windows' | 'macos' | 'linux' and the CPU, as used in release asset names. */
export function hostTarget() {
  const os = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] || 'linux';
  return { os, arch: process.arch, key: `${os}-${process.arch}` };
}

/** cp -r that skips caches and installed dependencies. */
export function copy(src, dst, { skip = /(^|[\\/])(node_modules|__pycache__|\.DS_Store|dist|cache)([\\/]|$)/ } = {}) {
  fs.cpSync(src, dst, { recursive: true, filter: (s) => !skip.test(path.relative(src, s)) });
}

export function run(cmd, args, opts = {}) {
  // Windows needs a shell for npm/npx (.cmd files); Node 24 deprecates passing args with shell: true (DEP0190), so quote them into one line
  const win = process.platform === 'win32', q = (a) => (/[\s"&|<>^]/.test(a) ? `"${String(a).replace(/"/g, '""')}"` : a);
  const r = win ? spawnSync([cmd, ...args].map(q).join(' '), { stdio: 'inherit', shell: true, ...opts }) : spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status})`);
}
