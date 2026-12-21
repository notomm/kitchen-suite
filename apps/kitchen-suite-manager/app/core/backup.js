// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Backup / Restore of preferences: one .kitchen-backup file (a zip) with the suite settings, every program's
// settings, saved themes, workspaces and plug-in choices. Never the plug-ins themselves, projects, libraries,
// caches or anything secret (Claude Code tokens in mcp.json, API keys stored by the programs).
'use strict';
const fs = require('fs');
const path = require('path');

const SECRET = /^(mcp\.json|.*token.*|.*secret.*|.*\.key)$/i;
const KEEP = /\.(json|uitheme)$/i;
const SKIP_DIRS = /^(plugins|cache|Cache|logs|recovery|autosave|library|libraries|pylib.*|vst|models|python|tmp|temp)$/i;
const MAX_FILE = 2 * 1024 * 1024;

/** Files to back up: [{ name (inside the zip), file (on disk) }]. dataDirs: { appId: dir }. */
function collect({ hubDir, dataDirs }) {
  const out = [];
  const add = (prefix, dir, depth = 0) => {
    let names = []; try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of names) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 2 && !SKIP_DIRS.test(e.name)) add(`${prefix}/${e.name}`, p, depth + 1); continue; }
      if (!KEEP.test(e.name) || SECRET.test(e.name)) continue;
      try { if (fs.statSync(p).size <= MAX_FILE) out.push({ name: `${prefix}/${e.name}`, file: p }); } catch { /* gone */ }
    }
  };
  for (const n of ['settings.json']) { const f = path.join(hubDir, n); if (fs.existsSync(f)) out.push({ name: `suite/${n}`, file: f }); }
  for (const [id, dir] of Object.entries(dataDirs)) if (dir) add(`apps/${id}`, dir);
  return out;
}

function backup({ hubDir, dataDirs, zip, version }) {
  const files = collect({ hubDir, dataDirs });
  const manifest = { format: 'kitchen-suite-backup', version: 1, made: new Date().toISOString(), by: `Kitchen Suite Manager ${version}`, files: files.map((f) => f.name) };
  return { data: zip.write([{ name: 'backup.json', data: JSON.stringify(manifest, null, 2) }, ...files.map((f) => ({ name: f.name, data: fs.readFileSync(f.file) }))]), count: files.length };
}

/** What a backup holds (shown before restoring). */
function inspect(buf, zip) {
  const files = zip.read(buf); const m = files.get('backup.json');
  if (!m) throw new Error('This is not a Kitchen Suite backup.');
  const manifest = JSON.parse(m.toString('utf8'));
  if (manifest.format !== 'kitchen-suite-backup') throw new Error('This is not a Kitchen Suite backup.');
  return { manifest, files };
}

function restore(buf, { hubDir, dataDirs, zip }) {
  const { files } = inspect(buf, zip); let n = 0;
  for (const [name, data] of files) {
    if (name === 'backup.json' || name.includes('..')) continue;
    let dest = null;
    if (name.startsWith('suite/')) dest = path.join(hubDir, name.slice(6));
    else { const m = /^apps\/([^/]+)\/(.+)$/.exec(name); if (m && dataDirs[m[1]]) dest = path.join(dataDirs[m[1]], m[2]); }
    if (!dest || SECRET.test(path.basename(dest)) || !KEEP.test(dest)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, data); n++;
  }
  return n;
}

module.exports = { collect, backup, inspect, restore };
