#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Downloads the separate programs some apps ship with, for THIS computer's OS and CPU:
//   python   a private Python 3.12 (python-build-standalone) for Pan's sound engine        → resources/python
//   luxcore  a private Python 3.12 + pyluxcore (LuxCoreRender) for Diffuser's renderer       → resources/luxcore
//   ffmpeg   FFmpeg (LGPL build) for Colander's recordings and Diffuser's video export       → resources/ffmpeg
// Results go to dist/components/<os>-<arch>/<name>/ and are reused until deleted.
//
//   node tools/packaging/prepare-components.mjs pan            (only what Pan needs)
//   node tools/packaging/prepare-components.mjs --all
//
// macOS has no official static FFmpeg build we can redistribute, so on macOS Colander and Diffuser use the
// system's ffmpeg (Homebrew: `brew install ffmpeg`) and say so in their messages. Everything else is bundled.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DIST, appIds, loadApp, hostTarget } from './apps.mjs';

const PBS_RELEASE = '20241206', PY_VERSION = '3.12.8';      // same Python the Windows builds already ship
const LUX_VERSION = '2.11.2';
const PBS_TRIPLE = { 'windows-x64': 'x86_64-pc-windows-msvc', 'macos-arm64': 'aarch64-apple-darwin', 'macos-x64': 'x86_64-apple-darwin', 'linux-x64': 'x86_64-unknown-linux-gnu', 'linux-arm64': 'aarch64-unknown-linux-gnu' };
const WHEEL_TAG = { 'windows-x64': 'win_amd64', 'macos-arm64': 'macosx_14_0_arm64', 'linux-x64': 'manylinux_2_28_x86_64' };
const FFMPEG = { 'windows-x64': 'ffmpeg-master-latest-win64-lgpl.zip', 'linux-x64': 'ffmpeg-master-latest-linux64-lgpl.tar.xz', 'linux-arm64': 'ffmpeg-master-latest-linuxarm64-lgpl.tar.xz' };

const host = hostTarget();
const OUT = path.join(DIST, 'components', host.key);
const CACHE = path.join(DIST, 'cache');
fs.mkdirSync(CACHE, { recursive: true });

const sh = (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts }); if (r.status !== 0) throw new Error(`${cmd} failed`); };
async function download(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;
  console.log(`  ↓ ${url}`);
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`Download failed (${r.status}): ${url}`);
  fs.writeFileSync(file + '.part', Buffer.from(await r.arrayBuffer())); fs.renameSync(file + '.part', file);
  return file;
}
// tar on Windows 10+, macOS and Linux reads .tar.gz/.tar.xz; Windows' and macOS' tar (bsdtar) also read .zip.
function extract(archive, dest) {
  fs.mkdirSync(dest, { recursive: true });
  if (/\.(zip|whl)$/i.test(archive) && process.platform === 'linux') sh('unzip', ['-q', '-o', archive, '-d', dest]);
  else sh('tar', ['-xf', archive, '-C', dest]);
}
const sitePackages = (py) => process.platform === 'win32' ? path.join(py, 'Lib', 'site-packages') : path.join(py, 'lib', 'python3.12', 'site-packages');
const stdlib = (py) => process.platform === 'win32' ? path.join(py, 'Lib') : path.join(py, 'lib', 'python3.12');

async function python(dest, { keepPip }) {
  const triple = PBS_TRIPLE[host.key]; if (!triple) throw new Error(`No private Python for ${host.key}.`);
  const name = `cpython-${PY_VERSION}+${PBS_RELEASE}-${triple}-install_only_stripped.tar.gz`;
  const tgz = await download(`https://github.com/astral-sh/python-build-standalone/releases/download/${PBS_RELEASE}/${encodeURIComponent(name)}`, path.join(CACHE, name));
  fs.rmSync(dest, { recursive: true, force: true }); extract(tgz, path.dirname(dest));   // the archive holds a python/ folder
  if (path.basename(dest) !== 'python') fs.renameSync(path.join(path.dirname(dest), 'python'), dest);
  const lib = stdlib(dest);
  for (const d of ['test', 'idlelib', 'tkinter', 'turtledemo', 'lib2to3', ...(keepPip ? [] : ['ensurepip'])]) fs.rmSync(path.join(lib, d), { recursive: true, force: true });
  fs.rmSync(path.join(dest, 'tcl'), { recursive: true, force: true });
  return dest;
}

const components = {
  async python() {
    const dir = path.join(OUT, 'python');
    if (fs.existsSync(path.join(dir, 'python'))) return console.log('  python: ready');
    console.log('· python (Pan engine)');
    await python(path.join(dir, 'python'), { keepPip: true });   // Pan installs optional libraries (pedalboard) on request
  },
  async luxcore() {
    const dir = path.join(OUT, 'luxcore');
    if (fs.existsSync(path.join(dir, 'luxcore', 'README.txt'))) return console.log('  luxcore: ready');
    console.log('· luxcore (Diffuser renderer)');
    const tag = WHEEL_TAG[host.key];
    const lux = path.join(dir, 'luxcore'); fs.rmSync(lux, { recursive: true, force: true }); fs.mkdirSync(lux, { recursive: true });
    if (!tag) { fs.writeFileSync(path.join(lux, 'README.txt'), `LuxCoreRender is not available for ${host.key}; Diffuser's other render engines still work.\n`); return; }
    const py = await python(path.join(lux, 'python'), { keepPip: false });
    const wheels = path.join(CACHE, `pyluxcore-${host.key}`); fs.mkdirSync(wheels, { recursive: true });
    const pip = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-m', 'pip', 'download', `pyluxcore==${LUX_VERSION}`, '--no-deps', '--only-binary=:all:',
      '--platform', tag, '--python-version', '3.12', '-d', wheels], { stdio: 'inherit' });
    const whl = fs.readdirSync(wheels).find((f) => f.endsWith('.whl'));
    if (pip.status !== 0 || !whl) { fs.writeFileSync(path.join(lux, 'README.txt'), 'pyluxcore could not be downloaded for this build; LuxCoreRender is unavailable.\n'); return; }
    extract(path.join(wheels, whl), sitePackages(py));
    fs.rmSync(path.join(sitePackages(py), 'pyluxcoretest'), { recursive: true, force: true });
    const lic = path.join(lux, 'licenses'); fs.mkdirSync(lic, { recursive: true });
    for (const f of ['LICENSE.txt', 'LICENSE']) if (fs.existsSync(path.join(py, f))) fs.copyFileSync(path.join(py, f), path.join(lic, 'Python LICENSE.txt'));
    const di = fs.readdirSync(sitePackages(py)).find((d) => /^pyluxcore-.*\.dist-info$/.test(d));
    if (di && fs.existsSync(path.join(sitePackages(py), di, 'licenses'))) fs.cpSync(path.join(sitePackages(py), di, 'licenses'), lic, { recursive: true });
    fs.writeFileSync(path.join(lux, 'README.txt'), `LuxCoreRender ${LUX_VERSION} (pyluxcore, Apache-2.0, https://luxcorerender.org) on CPython ${PY_VERSION} (python-build-standalone).\n`);
  },
  async ffmpeg() {
    const dir = path.join(OUT, 'ffmpeg');
    if (fs.existsSync(path.join(dir, 'ffmpeg', 'README.txt'))) return console.log('  ffmpeg: ready');
    console.log('· ffmpeg');
    const ff = path.join(dir, 'ffmpeg'); fs.rmSync(ff, { recursive: true, force: true }); fs.mkdirSync(ff, { recursive: true });
    const name = FFMPEG[host.key];
    if (!name) { fs.writeFileSync(path.join(ff, 'README.txt'), 'No FFmpeg is bundled on this system. Install it yourself (macOS: `brew install ffmpeg`); the program finds it on the PATH.\n'); return; }
    const arc = await download(`https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/${name}`, path.join(CACHE, name));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-')); extract(arc, tmp);
    const top = path.join(tmp, fs.readdirSync(tmp)[0]);
    const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    fs.copyFileSync(path.join(top, 'bin', exe), path.join(ff, exe)); if (process.platform !== 'win32') fs.chmodSync(path.join(ff, exe), 0o755);
    if (fs.existsSync(path.join(top, 'LICENSE.txt'))) fs.copyFileSync(path.join(top, 'LICENSE.txt'), path.join(ff, 'LICENSE.txt'));
    fs.writeFileSync(path.join(ff, 'README.txt'), [
      `FFmpeg (${host.key}, LGPL build by BtbN/FFmpeg-Builds), licensed under the GNU LGPL v3 (LICENSE.txt).`,
      'Kitchen Suite programs run it as a separate program (recordings, Ogg Theora and HAP video export).',
      'Corresponding source: https://git.ffmpeg.org/ffmpeg.git and the build scripts: https://github.com/BtbN/FFmpeg-Builds',
      'You can replace it with your own build of FFmpeg.', ''].join('\n'));
    fs.rmSync(tmp, { recursive: true, force: true });
  },
};

const args = process.argv.slice(2);
const ids = args.includes('--all') ? appIds() : args.filter((a) => !a.startsWith('-'));
if (!ids.length) { console.error('Usage: prepare-components.mjs <app id…> | --all'); process.exit(2); }
const needed = new Set(ids.flatMap((id) => loadApp(id).components || []));
console.log(`Components for ${host.key}: ${[...needed].join(', ') || 'none'}`);
for (const c of needed) await components[c]();
