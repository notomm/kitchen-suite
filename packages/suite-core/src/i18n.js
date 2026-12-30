// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Languages and Language Packs for the whole suite (docs/LOCALIZATION.md).
//
// English is built into every program (packages/suite-core/i18n/en). Every other language is a Language Pack:
//   kitchen-lang-<locale>.zip
//     manifest.json          { format: "kitchen-lang", locale, name, native, dir, version, draft, credits, completion, files }
//     ui/common.json         strings every program shares (menus, Preferences, bug report, updates …)
//     ui/<app>.json          one program's own strings (whisk, pan, spatula, diffuser, colander, ladle, kitchen-suite-manager)
//     manuals/<app>.html     translated manual chapters, <section data-chapter="id">…</section>; missing ones stay English
// Installed packs live in <appData>/Kitchen/languages/<locale>/, shared by every program and kept across updates.
// The choice is in <appData>/Kitchen/settings.json: { language: "it" } for the suite, { apps: { <id>: { language } } } per program.
// Packs come from the newest GitHub Release that has them; until a release has packs they come from the repository's main branch.
'use strict';
const fs = require('fs');
const path = require('path');
const zip = require('./savefile/zip');

const REPO = 'notomm/kitchen-suite';
const I18N_DIR = path.join(__dirname, '..', 'i18n');
const LOCALES = JSON.parse(fs.readFileSync(path.join(I18N_DIR, 'locales.json'), 'utf8')).locales;
const BUILT_IN = 'en';
const NAMESPACES = ['common', 'whisk', 'pan', 'spatula', 'diffuser', 'colander', 'ladle', 'kitchen-suite-manager'];
const RELEASES = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
const CACHE_MS = 6 * 3600 * 1000;
const TIMEOUT_MS = 8000;
const PACK_FILE = /^(manifest\.json|ui\/[a-z-]+\.json|manuals\/[a-z-]+\.html)$/;

const rawBase = () => (process.env.KITCHEN_LANG_BASE || `https://raw.githubusercontent.com/${REPO}/main`).replace(/\/+$/, '');
const releasesUrl = () => process.env.KITCHEN_LANG_RELEASES || RELEASES;
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, j) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(j, null, 2)); fs.renameSync(f + '.tmp', f); };

/** The known languages (code, English name, native name, direction). */
function locales() { return LOCALES.map((l) => ({ ...l })); }
function localeInfo(code) { return LOCALES.find((l) => l.code === code) || null; }
/** "it-IT" → "it", "zh-Hans-CN" / "zh" → "zh-CN": the closest language we have for a system locale, or null. */
function match(sys) {
  const s = String(sys || '').replace('_', '-'); if (!s) return null;
  const exact = LOCALES.find((l) => l.code.toLowerCase() === s.toLowerCase()); if (exact) return exact.code;
  const base = s.split('-')[0].toLowerCase();
  if (base === 'zh') return /tw|hk|mo|hant/i.test(s) ? null : 'zh-CN';
  if (base === 'pt') return 'pt-BR';   // Brazilian Portuguese is the only Portuguese pack for now
  const b = LOCALES.find((l) => l.code.toLowerCase() === base); return b ? b.code : null;
}

// ---------------------------------------------------------------- the choice (suite-wide or per program)
const settingsFile = (hubDir) => path.join(hubDir, 'settings.json');
const languagesDir = (hubDir) => path.join(hubDir, 'languages');
/** { locale, scope: 'app' | 'suite' | null }. null locale = never chosen (the program shows its first-start picker). */
function chosen({ hubDir, id }) {
  const env = process.env.KITCHEN_LANGUAGE;   // automation (screenshots, tests): a fixed language, no first-start picker
  if (env && localeInfo(env)) return { locale: env, scope: 'env' };
  const s = readJson(settingsFile(hubDir), {});
  const own = s.apps && s.apps[id] && s.apps[id].language;
  if (own && localeInfo(own)) return { locale: own, scope: 'app' };
  if (s.language && localeInfo(s.language)) return { locale: s.language, scope: 'suite' };
  return { locale: null, scope: null };
}
/**
 * Saves a choice. scope 'suite' sets the suite language and (with clearApps, the Manager's "Apply language to entire suite")
 * removes every program's own choice; scope 'app' changes only this program.
 */
function choose({ hubDir, id, locale, scope = 'app', clearApps = false }) {
  if (!localeInfo(locale)) throw new Error(`Unknown language "${locale}".`);
  const f = settingsFile(hubDir), s = readJson(f, {});
  if (scope === 'suite') {
    s.language = locale;
    if (clearApps && s.apps) for (const a of Object.keys(s.apps)) if (s.apps[a]) delete s.apps[a].language;
  } else {
    s.apps = s.apps || {}; s.apps[id] = { ...(s.apps[id] || {}), language: locale };
    if (!s.language) s.language = locale;   // the first program that chooses also sets the default for the rest
  }
  writeJson(f, s);
  return chosen({ hubDir, id });
}

// ---------------------------------------------------------------- installed packs
function builtInManifest() {
  const m = readJson(path.join(I18N_DIR, 'en', 'manifest.json'), {});
  return { ...m, locale: BUILT_IN, builtIn: true, ...localeInfo(BUILT_IN), native: 'English' };
}
function packDir(hubDir, locale) {
  if (!localeInfo(locale) || locale === BUILT_IN) throw new Error(`Unknown language "${locale}".`);
  return path.join(languagesDir(hubDir), locale);
}
/** English (built in) plus every installed pack, with its size on disk. */
function installed({ hubDir }) {
  const out = [builtInManifest()];
  let names = []; try { names = fs.readdirSync(languagesDir(hubDir)); } catch { /* none yet */ }
  for (const n of names) {
    if (!localeInfo(n) || n === BUILT_IN) continue;
    const dir = path.join(languagesDir(hubDir), n), m = readJson(path.join(dir, 'manifest.json'), null);
    if (!m || m.locale !== n) continue;
    out.push({ ...m, ...localeInfo(n), installed: true, bytes: dirSize(dir) });
  }
  return out;
}
function dirSize(d) { let t = 0; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); t += e.isDirectory() ? dirSize(p) : fs.statSync(p).size; } return t; }
function isInstalled({ hubDir, locale }) { return locale === BUILT_IN || fs.existsSync(path.join(languagesDir(hubDir), locale, 'manifest.json')); }

/**
 * What a page needs: the English strings (fallback for every missing key) and, when the chosen language is installed,
 * its strings, for the namespaces common + <id>. If the chosen pack is missing, English is used and `missing` says so.
 */
function strings({ hubDir, id, locale }) {
  const want = locale || chosen({ hubDir, id }).locale || BUILT_IN;
  const ns = ['common', id];
  const en = Object.fromEntries(ns.map((n) => [n, readJson(path.join(I18N_DIR, BUILT_IN, 'ui', `${n}.json`), {})]));
  const have = isInstalled({ hubDir, locale: want });
  const use = have ? want : BUILT_IN, info = localeInfo(use);
  const tr = use === BUILT_IN ? {} : Object.fromEntries(ns.map((n) => [n, readJson(path.join(languagesDir(hubDir), use, 'ui', `${n}.json`), {})]));
  const m = use === BUILT_IN ? builtInManifest() : readJson(path.join(languagesDir(hubDir), use, 'manifest.json'), {});
  return { locale: use, wanted: want, missing: have ? null : want, dir: info.dir, native: info.native, draft: !!m.draft, credits: m.credits || '', en, tr };
}

/** Translated manual chapters for one program, or '' (the manual stays English). */
function manual({ hubDir, id, locale }) {
  const want = locale || chosen({ hubDir, id }).locale || BUILT_IN;
  if (want === BUILT_IN || !isInstalled({ hubDir, locale: want })) return { locale: BUILT_IN, html: '' };
  const f = path.join(languagesDir(hubDir), want, 'manuals', `${id}.html`);
  return { locale: want, dir: localeInfo(want).dir, html: fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '' };
}

// ---------------------------------------------------------------- available packs (GitHub)
async function timed(fetchImpl, url, opts = {}) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ctl && setTimeout(() => ctl.abort(), opts.timeout || TIMEOUT_MS);
  try { return await fetchImpl(url, { ...opts, signal: ctl && ctl.signal }); } finally { if (t) clearTimeout(t); }
}
/** Only GitHub (or the test server named in KITCHEN_LANG_BASE / KITCHEN_LANG_RELEASES) may serve packs. */
function allowed(url) {
  const u = new URL(url);
  for (const v of [process.env.KITCHEN_LANG_BASE, process.env.KITCHEN_LANG_RELEASES]) if (v && url.startsWith(new URL(v).origin)) return true;
  return u.protocol === 'https:' && /(^|\.)github\.com$|(^|\.)githubusercontent\.com$/.test(u.hostname);
}

/**
 * Every language pack you could install: from the newest release that carries kitchen-lang-<locale>.zip, otherwise from
 * the repository (suite-manifest.json lists them). Offline, the last list is returned with offline: true.
 */
async function available({ hubDir, fetchImpl = globalThis.fetch, force = false, now = Date.now() }) {
  const cacheFile = path.join(languagesDir(hubDir), 'available.json'), cache = readJson(cacheFile, null);
  if (!force && cache && cache.at && now - cache.at < CACHE_MS) return { ok: true, cached: true, packs: cache.packs };
  try {
    const mres = await timed(fetchImpl, `${rawBase()}/suite-manifest.json`, { headers: { 'cache-control': 'no-cache' } });
    if (!mres.ok) throw new Error(`GitHub answered ${mres.status}`);
    const listed = ((await mres.json()).languages || []).filter((l) => localeInfo(l.locale) && l.locale !== BUILT_IN);
    let releases = [];
    try { const r = await timed(fetchImpl, releasesUrl(), { headers: { accept: 'application/vnd.github+json' } }); if (r.ok) releases = await r.json(); } catch { /* the repository still works */ }
    const packs = listed.map((l) => {
      const name = `kitchen-lang-${l.locale}.zip`;
      for (const rel of Array.isArray(releases) ? releases : []) {
        if (!rel || rel.draft) continue;
        const a = (rel.assets || []).find((x) => x.name === name);
        if (a) return { ...l, ...localeInfo(l.locale), source: 'release', release: rel.tag_name, url: a.browser_download_url, size: a.size || l.size || 0 };
      }
      return { ...l, ...localeInfo(l.locale), source: 'repo', url: `${rawBase()}/packages/suite-core/i18n/${l.locale}/manifest.json`, size: l.size || 0 };
    });
    writeJson(cacheFile, { at: now, packs });
    return { ok: true, packs };
  } catch (e) {
    return { ok: false, offline: true, why: e && e.message, packs: cache ? cache.packs : [] };
  }
}

// ---------------------------------------------------------------- install / uninstall
function checkFiles(files, locale) {
  const m = JSON.parse(files.get('manifest.json') || 'null');
  if (!m || m.format !== 'kitchen-lang' || m.locale !== locale) throw new Error('This is not a Kitchen Suite Language Pack for this language.');
  for (const [name, data] of files) {
    if (!PACK_FILE.test(name)) throw new Error(`The pack contains an unexpected file (${name}).`);
    if (name.endsWith('.json')) { const j = JSON.parse(data.toString('utf8')); if (name.startsWith('ui/') && Object.values(j).some((v) => typeof v !== 'string')) throw new Error(`${name} is not a list of strings.`); }
  }
  return m;
}
function writePack(hubDir, locale, files) {
  const dir = packDir(hubDir, locale), tmp = dir + '.new', old = dir + '.old';
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const [name, data] of files) { const p = path.join(tmp, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); }
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(dir)) fs.renameSync(dir, old);
  fs.renameSync(tmp, dir); fs.rmSync(old, { recursive: true, force: true });
}
async function getBytes(fetchImpl, url, onProgress, base = 0, share = 1) {
  if (!allowed(url)) throw new Error('Language packs are downloaded from GitHub only.');
  const res = await timed(fetchImpl, url, { redirect: 'follow', timeout: 60000 });
  if (!res.ok) throw new Error(`Download failed (${res.status}).`);
  const total = +(res.headers.get('content-length') || 0), parts = []; let got = 0;
  const reader = res.body.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(Buffer.from(value)); got += value.length; if (onProgress && total) onProgress(base + share * Math.min(1, got / total)); }
  return Buffer.concat(parts);
}
/** Downloads and installs one pack (from a release zip, or file by file from the repository). */
async function install({ hubDir, locale, pack, fetchImpl = globalThis.fetch, onProgress }) {
  if (!localeInfo(locale) || locale === BUILT_IN) throw new Error('English is built in.');
  const p = pack || ((await available({ hubDir, fetchImpl })).packs || []).find((x) => x.locale === locale);
  if (!p) throw new Error('This language pack is not available yet.');
  let files;
  if (p.source === 'release') {
    files = zip.read(await getBytes(fetchImpl, p.url, onProgress));
  } else {
    const m = JSON.parse((await getBytes(fetchImpl, p.url)).toString('utf8'));
    const list = (m.files || []).filter((f) => PACK_FILE.test(f) && f !== 'manifest.json');
    files = new Map([['manifest.json', Buffer.from(JSON.stringify(m, null, 2))]]);
    const base = p.url.replace(/manifest\.json$/, '');
    for (let i = 0; i < list.length; i++) files.set(list[i], await getBytes(fetchImpl, base + list[i], onProgress, i / list.length, 1 / list.length));
  }
  const m = checkFiles(files, locale);
  writePack(hubDir, locale, files);
  if (onProgress) onProgress(1);
  return { ok: true, locale, version: m.version, bytes: dirSize(packDir(hubDir, locale)) };
}
/** Installs a pack from a .zip / .klang file on disk (Preferences ▸ Language ▸ Install from file…). */
function installFile({ hubDir, file }) {
  const files = zip.read(fs.readFileSync(file));
  const m = JSON.parse(files.get('manifest.json') || 'null'); if (!m || !localeInfo(m.locale)) throw new Error('This is not a Kitchen Suite Language Pack.');
  checkFiles(files, m.locale); writePack(hubDir, m.locale, files);
  return { ok: true, locale: m.locale, version: m.version };
}
/** English and the language in use can't be removed. */
function uninstall({ hubDir, locale, inUse = [] }) {
  if (locale === BUILT_IN) return { ok: false, why: 'English is built in and always stays.' };
  if (inUse.includes(locale)) return { ok: false, why: 'This language is in use. Switch to another one first.' };
  fs.rmSync(packDir(hubDir, locale), { recursive: true, force: true });
  return { ok: true };
}
/** Languages some program (or the suite) is set to: these packs are kept. */
function inUse({ hubDir }) {
  const s = readJson(settingsFile(hubDir), {}), out = new Set();
  if (s.language) out.add(s.language);
  for (const a of Object.values(s.apps || {})) if (a && a.language) out.add(a.language);
  return [...out];
}

module.exports = { REPO, I18N_DIR, BUILT_IN, NAMESPACES, locales, localeInfo, match, chosen, choose, installed, isInstalled, strings, manual,
  available, install, installFile, uninstall, inUse, languagesDir, PACK_FILE };
