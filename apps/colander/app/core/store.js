// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Colander's data folder: settings, the last-run recovery state, the first-run flag and the Kitchen hub registry entry.
// Pure Node; main.js passes the folders in. Writes go through a temp file + rename so a crash never leaves half a JSON file.
'use strict';
const fs = require('fs');
const path = require('path');

function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  for (let i = 0; i < 5; i++) {           // antivirus tools sometimes lock a file for a moment: retry the rename
    try { fs.renameSync(tmp, file); return true; } catch (e) { if (i === 4) { try { fs.copyFileSync(tmp, file); fs.unlinkSync(tmp); return true; } catch { return false; } } }
  }
  return false;
}

function createStore(dataDir) {
  const F = {
    settings: path.join(dataDir, 'settings.json'),
    lastRun: path.join(dataDir, 'lastrun.json'),
    desktop: path.join(dataDir, 'desktop.json'),
  };
  let settings = readJson(F.settings, {}), saveT = null;
  const flush = () => { clearTimeout(saveT); saveT = null; writeJson(F.settings, settings); };
  return {
    dir: dataDir, files: F,
    getSettings: () => settings,
    // several keys at once; written 300 ms later so sliders don't hammer the disk
    setSettings(patch) { Object.assign(settings, patch); for (const [k, v] of Object.entries(patch)) if (v === undefined || v === null) delete settings[k]; clearTimeout(saveT); saveT = setTimeout(flush, 300); return true; },
    flush,
    // the last interrupted / stopped run (not a project file: one record, replaced by every run)
    getLastRun: () => { const r = readJson(F.lastRun, null); return r && r.format === 'colander-lastrun' ? r : null; },
    setLastRun(r) {
      if (!r) { try { fs.unlinkSync(F.lastRun); } catch { } return true; }
      return writeJson(F.lastRun, { format: 'colander-lastrun', version: 1, app: 'Colander', saved: new Date().toISOString(), ...r });
    },
    firstRun: () => !readJson(F.desktop, {}).asked,
    setDesktop(patch) { return writeJson(F.desktop, { ...readJson(F.desktop, {}), ...patch, asked: true }); },
  };
}

// %APPDATA%\Kitchen\apps\colander.json - read by the future hub app ("the Kitchen") to launch, update and list programs
function writeRegistry(appData, entry) {
  return writeJson(path.join(appData, 'Kitchen', 'apps', 'colander.json'), { ...entry, updated: new Date().toISOString() });
}

module.exports = { createStore, writeRegistry, readJson, writeJson };
