// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The hub registry (guide §10): every program writes <appData>/Kitchen/apps/<id>.json on start,
// so the future launcher ("the Kitchen") can find, start and update it without guessing.
// The entry format is the one Diffuser, Spatula and Colander already write on Windows; this module
// adds the right values for macOS and Linux (the .app bundle, the AppImage) and a `platform` field.
'use strict';
const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const platform = require('./platform');

function registryDir(opts = {}) { return path.join(paths.hubDir(opts), 'apps'); }

/** Build a complete entry from the few things only the app knows. */
function makeEntry(e, { execPath = process.execPath, env = process.env, plat = process.platform } = {}) {
  const target = platform.launchTarget(execPath, env, plat);
  const folder = path.dirname(target);
  return {
    id: e.id, name: e.name, version: e.version, accent: e.accent || null,
    platform: platform.current(plat), arch: process.arch,
    exe: target, folder,
    icon: plat === 'win32' ? `${target},0` : (e.icon || null),
    dataDir: e.dataDir || null,
    fileTypes: e.fileTypes || [], projectExt: e.projectExt === undefined ? null : e.projectExt,
    recent: e.recent || [], mcp: e.mcp === undefined ? null : e.mcp,
    manual: e.manual || null,
    channel: /-(beta|rc|alpha)/.test(String(e.version)) ? 'beta' : 'stable',
    ...e.extra,
    updated: new Date().toISOString(),
  };
}

/** Writes the entry atomically (temp file + rename) so the hub never reads half a file. */
function writeEntry(e, opts = {}) {
  const dir = registryDir(opts); fs.mkdirSync(dir, { recursive: true });
  const entry = e.updated && e.exe ? e : makeEntry(e, opts);
  const file = path.join(dir, `${entry.id}.json`), tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(entry, null, 2)); fs.renameSync(tmp, file);
  return file;
}

/** Every registered program (used by the launcher and by tests). */
function readAll(opts = {}) {
  const dir = registryDir(opts); let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return []; }
  return names.map((n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch { return null; } }).filter(Boolean);
}

module.exports = { registryDir, makeEntry, writeEntry, readAll };
