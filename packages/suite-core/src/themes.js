// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Main-process side of the shared themes (ui/themes.mjs holds the presets and the format).
// The Kitchen Suite Manager writes the suite theme to <appData>/Kitchen/settings.json; each program asks for it
// on start and when its window gets focus, and applies it once per "Apply Theme to the Suite".
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

let mod = null;
const load = () => mod || (mod = import(pathToFileURL(path.join(__dirname, '..', 'ui', 'themes.mjs')).href));

async function presets(appId) { const m = await load(); return m.presetsFor(appId); }
async function suiteTheme({ hubDir, id }) {
  let s = {}; try { s = JSON.parse(fs.readFileSync(path.join(hubDir, 'settings.json'), 'utf8')); } catch { return null; }
  const m = await load(); return m.suiteChoiceFor(id, s.theme);
}
/** Used by the Manager: stores the suite theme (a preset name, or a custom .uitheme). */
function writeSuiteTheme({ hubDir }, theme) {
  const f = path.join(hubDir, 'settings.json'); let s = {}; try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* new */ }
  s.theme = { ...theme, at: Date.now() }; fs.mkdirSync(hubDir, { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(s, null, 2)); fs.renameSync(f + '.tmp', f); return s.theme;
}
module.exports = { load, presets, suiteTheme, writeSuiteTheme };
