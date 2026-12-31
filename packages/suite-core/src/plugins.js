// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Plug-ins: third-party extensions that are NOT bundled with a program (suite rule: "Plugins (external)").
// Built-in, switch-on features are "Add-ons" and never live here.
//
// One installer for every program. It accepts
//   - a Kitchen plug-in package: a .zip with plugin.json at its root (or inside one top folder, like GitHub's zips),
//   - a plug-in folder with plugin.json,
//   - a single .js / .mjs file whose first comment holds  @<app>-plugin {json}  or  @kitchen-plugin {json},
// and writes it in the layout the program's own loader already reads:
//   layout 'folder'  <Data>/plugins/<id>/plugin.json + files          (Whisk, Spatula, Diffuser, Colander)
//   layout 'flat'    <Data>/plugins/<id>.js with an @<app>-plugin header (Pan)
//
// plugin.json:  { "id", "name", "version", "description", "author", "main": "main.js",
//                 "apps": ["spatula"], "repository": "owner/repo", "min_app_version": "1.0.0-beta.1" }
//
// "Official plugins" come from the suite's registry (plugins-registry.json in the kitchen-suite repository):
// each entry points at a release asset (a Kitchen plug-in .zip) in the plug-in's own GitHub repository.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zip = require('./savefile/zip');

const REGISTRY_URL = 'https://raw.githubusercontent.com/notomm/kitchen-suite/main/plugins-registry.json';
const ALLOWED_DOWNLOAD = /^https:\/\/(github\.com|objects\.githubusercontent\.com|raw\.githubusercontent\.com|codeload\.github\.com)\//;

const cleanId = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

function headerMeta(code, app) {
  const m = new RegExp(`@(?:${app}|kitchen)-plugin\\s*(\\{[\\s\\S]*?\\})`).exec(code.slice(0, 4000));
  if (!m) return {};
  try { return JSON.parse(m[1]); } catch { return {}; }
}

function validate(meta, app) {
  if (!meta || typeof meta !== 'object') throw new Error('This plug-in has no readable plugin.json.');
  if (meta.apps && Array.isArray(meta.apps) && !meta.apps.includes(app)) throw new Error(`This plug-in is for ${meta.apps.join(', ')}, not ${app}.`);
  const id = cleanId(meta.id || meta.name);
  if (!id) throw new Error('The plug-in needs an "id" or a "name" in plugin.json.');
  return { ...meta, id, name: meta.name || id, version: meta.version || '1.0.0', main: meta.main || 'main.js' };
}

/** Reads any accepted source into { meta, files: Map<relPath, Buffer> }. */
function readSource(src, app) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    const pj = path.join(src, 'plugin.json');
    if (!fs.existsSync(pj)) throw new Error('That folder has no plugin.json.');
    const files = new Map();
    const walk = (d, rel = '') => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(p, r); else files.set(r, fs.readFileSync(p));
    } };
    walk(src);
    return { meta: JSON.parse(files.get('plugin.json').toString('utf8')), files };
  }
  if (/\.zip$/i.test(src)) return readZip(fs.readFileSync(src));
  if (/\.m?js$/i.test(src)) {
    const code = fs.readFileSync(src);
    const meta = { id: path.basename(src).replace(/\.m?js$/i, ''), main: 'main.js', ...headerMeta(code.toString('utf8'), app) };
    return { meta, files: new Map([['main.js', code]]) };
  }
  throw new Error('Choose a plug-in .zip, a .js file or a folder with plugin.json.');
}

function readZip(buf) {
  const all = zip.read(buf);
  let names = [...all.keys()].filter((n) => !n.endsWith('/'));
  let prefix = '';
  if (!all.has('plugin.json')) {   // GitHub release / archive zips put everything in one top folder
    const top = names.find((n) => /^[^/]+\/plugin\.json$/.test(n));
    if (!top) throw new Error('This .zip has no plugin.json.');
    prefix = top.slice(0, top.indexOf('/') + 1);
  }
  const files = new Map();
  for (const n of names) if (n.startsWith(prefix)) files.set(n.slice(prefix.length), all.get(n));
  return { meta: JSON.parse(files.get('plugin.json').toString('utf8')), files };
}

/** Writes a read source into the program's plug-in folder. Returns the installed plug-in's metadata. */
function installSource({ dir, layout = 'folder', app }, source) {
  const meta = validate(source.meta, app);
  fs.mkdirSync(dir, { recursive: true });
  if (layout === 'flat') {
    const main = source.files.get(meta.main) || source.files.get('main.js');
    if (!main) throw new Error(`The plug-in's main file (${meta.main}) is missing.`);
    let code = main.toString('utf8');
    if (!new RegExp(`@${app}-plugin`).test(code.slice(0, 4000))) {
      const head = { name: meta.name, version: meta.version, description: meta.description || '', author: meta.author || '' };
      code = `/* @${app}-plugin ${JSON.stringify(head)} */\n` + code;
    }
    fs.writeFileSync(path.join(dir, `${meta.id}.js`), code);
    return meta;
  }
  const target = path.join(dir, meta.id), tmp = target + '.installing';
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const [rel, data] of source.files) {
    const out = path.normalize(path.join(tmp, rel));
    if (!out.startsWith(tmp + path.sep)) throw new Error('The plug-in contains an unsafe file name.');
    fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, data);
  }
  fs.writeFileSync(path.join(tmp, 'plugin.json'), JSON.stringify({ ...source.meta, id: meta.id, name: meta.name, version: meta.version, main: meta.main }, null, 2));
  fs.rmSync(target, { recursive: true, force: true }); fs.renameSync(tmp, target);
  return meta;
}

function remove({ dir, layout = 'folder' }, id) {
  const safe = cleanId(id); if (!safe) return false;
  fs.rmSync(path.join(dir, layout === 'flat' ? safe + '.js' : safe), { recursive: true, force: true });
  return true;
}

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch { return {}; } };
/** The first bytes only: a flat plug-in can hold 20 MB of sounds. */
function headOf(file) { let fd; try { fd = fs.openSync(file, 'r'); const b = Buffer.alloc(8192); return b.toString('utf8', 0, fs.readSync(fd, b, 0, b.length, 0)); } catch { return ''; } finally { if (fd !== undefined) fs.closeSync(fd); } }

/**
 * Generic list + on/off state (<Data>/plugins.json, {id: true|false}) for programs without their own (Colander).
 * enabledList {file, key}: the program keeps a list of the plug-ins that are on instead (Pan: plugins_enabled in its settings.json).
 */
function list({ dir, layout = 'folder', stateFile, enabledList, app }) {
  const state = enabledList ? {} : readJson(stateFile), on = enabledList && (readJson(enabledList.file)[enabledList.key] || []);
  let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.filter((e) => (layout === 'flat' ? e.isFile() && /\.js$/.test(e.name) : e.isDirectory() && !e.name.endsWith('.installing'))).map((e) => {
    const id = e.name.replace(/\.js$/, '');
    let meta = {}; if (layout === 'flat') meta = headerMeta(headOf(path.join(dir, e.name)), app); else try { meta = JSON.parse(fs.readFileSync(path.join(dir, e.name, 'plugin.json'), 'utf8')); } catch { meta = { error: 'plugin.json is missing or broken' }; }
    return { id, name: meta.name || id, version: meta.version || '', description: meta.description || '', author: meta.author || '', main: meta.main || 'main.js', error: meta.error || null, enabled: on ? on.includes(id) : state[id] !== false };
  });
}
function setEnabled({ stateFile, enabledList }, id, on) {
  if (enabledList) { const s = readJson(enabledList.file), l = new Set(s[enabledList.key] || []); on ? l.add(cleanId(id)) : l.delete(cleanId(id)); fs.mkdirSync(path.dirname(enabledList.file), { recursive: true }); fs.writeFileSync(enabledList.file, JSON.stringify({ ...s, [enabledList.key]: [...l] }, null, 1)); return true; }
  let state = {}; try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { /* new */ }
  state[cleanId(id)] = !!on; fs.writeFileSync(stateFile, JSON.stringify(state, null, 1)); return true;
}

/** The official registry, filtered to one program. Never throws: no network or a private repository = empty list + why. */
async function official({ app, fetchImpl = globalThis.fetch, url = REGISTRY_URL }) {
  try {
    const r = await fetchImpl(url, { cache: 'no-store' });
    if (!r.ok) return { ok: false, plugins: [], why: r.status === 404 ? 'The official plug-in list is not published yet.' : `GitHub answered ${r.status}.` };
    const reg = await r.json();
    if (reg.format !== 'kitchen-plugin-registry') return { ok: false, plugins: [], why: 'The official plug-in list has an unknown format.' };
    return { ok: true, plugins: (reg.plugins || []).filter((p) => !app || p.app === app || (Array.isArray(p.apps) && p.apps.includes(app))) };   // no app: every program's (the Manager)
  } catch (e) { return { ok: false, plugins: [], why: 'No internet connection (official plug-ins need one; installed plug-ins work offline).' }; }
}

/** Downloads an official plug-in's .zip from GitHub, checks it, and installs it. */
async function installOfficial(opts, entry, fetchImpl = globalThis.fetch) {
  if (!entry || !ALLOWED_DOWNLOAD.test(entry.download || '')) throw new Error('Official plug-ins are downloaded from GitHub only.');
  const r = await fetchImpl(entry.download, { redirect: 'follow' });
  if (!r.ok) throw new Error(`The download failed (${r.status}).`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (entry.sha256 && crypto.createHash('sha256').update(buf).digest('hex') !== String(entry.sha256).toLowerCase()) throw new Error('The download does not match its checksum; nothing was installed.');
  const src = readZip(buf);
  src.meta = { ...src.meta, id: src.meta.id || entry.id, repository: src.meta.repository || entry.repository };
  return installSource(opts, src);
}

module.exports = { REGISTRY_URL, readSource, readZip, installSource, remove, list, setEnabled, official, installOfficial, cleanId, headerMeta, tmpdir: os.tmpdir };
