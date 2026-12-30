// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Language Packs: checks the translation files, writes each language's manifest.json (completion, files, size),
// lists the languages in suite-manifest.json and, with --pack, builds dist/languages/kitchen-lang-<locale>.zip.
//   node tools/i18n/build.mjs            update manifests + suite-manifest.json
//   node tools/i18n/build.mjs --check    fail if anything is wrong or out of date (CI)
//   node tools/i18n/build.mjs --pack     also build the zips (the release workflow attaches them)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'packages', 'suite-core', 'i18n');
const zip = require(path.join(ROOT, 'packages', 'suite-core', 'src', 'savefile', 'zip.js'));
const { locales, builtIn } = JSON.parse(fs.readFileSync(path.join(DIR, 'locales.json'), 'utf8'));
const NS = ['common', 'whisk', 'pan', 'spatula', 'diffuser', 'colander', 'ladle', 'kitchen-suite-manager'];
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'release', 'version.json'), 'utf8')).version;
const CHECK = process.argv.includes('--check'), PACK = process.argv.includes('--pack');
const errors = [];
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const tags = (s) => [...String(s).matchAll(/<\/?([a-z]+)/gi)].map((m) => m[1].toLowerCase()).sort().join(',');
// the English manual chapters a pack can translate, per program (ids of <h2 id> or <section id>)
const MANUALS = { whisk: 'apps/whisk/app/docs/index.html', pan: 'apps/pan/static/docs.html', spatula: 'apps/spatula/spatula/docs.html',
  diffuser: 'apps/diffuser/diffuser/docs/manual.html', colander: 'apps/colander/colander/docs/manual.html', ladle: 'apps/ladle/ladle/docs/manual.html', 'kitchen-suite-manager': 'apps/kitchen-suite-manager/app/docs/index.html' };
const chapters = Object.fromEntries(Object.entries(MANUALS).map(([a, f]) => {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  return [a, [...s.matchAll(/<(?:h2|section) id="([^"]+)"/g)].map((m) => m[1])];
}));

const en = Object.fromEntries(NS.map((n) => { const f = path.join(DIR, builtIn, 'ui', `${n}.json`); return [n, fs.existsSync(f) ? readJson(f) : {}]; }));
for (const [n, o] of Object.entries(en)) for (const [k, v] of Object.entries(o)) if (typeof v !== 'string' || !v.trim()) errors.push(`en/${n}.json: "${k}" is empty`);

// counted with \n line endings, so a Windows checkout (\r\n) gives the same number as macOS and Linux
function sizeOf(files) { return files.reduce((t, f) => t + Buffer.byteLength(fs.readFileSync(path.join(DIR, f.loc, f.rel), 'utf8').replace(/\r\n/g, '\n')), 0); }
const languages = [];
const builtInManifest = { format: 'kitchen-lang', locale: builtIn, version: VERSION, draft: false, credits: 'The original text.', builtIn: true,
  completion: { overall: 100, ui: Object.fromEntries(NS.map((n) => [n, 100])) } };
const outBuilt = path.join(DIR, builtIn, 'manifest.json');
if (CHECK) { if (!fs.existsSync(outBuilt) || JSON.stringify(readJson(outBuilt)) !== JSON.stringify(builtInManifest)) errors.push('en/manifest.json is out of date: run node tools/i18n/build.mjs'); }
else fs.writeFileSync(outBuilt, JSON.stringify(builtInManifest, null, 2) + '\n');

for (const L of locales) {
  if (L.code === builtIn) continue;
  const base = path.join(DIR, L.code); if (!fs.existsSync(path.join(base, 'ui'))) continue;
  const files = [], ui = {}; let have = 0, total = 0;
  for (const n of NS) {
    const f = path.join(base, 'ui', `${n}.json`); const keys = Object.keys(en[n]); total += keys.length;
    if (!fs.existsSync(f)) { ui[n] = 0; continue; }
    let tr; try { tr = readJson(f); } catch (e) { errors.push(`${L.code}/ui/${n}.json: ${e.message}`); continue; }
    let h = 0;
    for (const [k, v] of Object.entries(tr)) {
      if (!(k in en[n])) { errors.push(`${L.code}/ui/${n}.json: "${k}" is not an English key (renamed or removed?)`); continue; }
      if (typeof v !== 'string' || !v.trim()) { errors.push(`${L.code}/ui/${n}.json: "${k}" is empty`); continue; }
      if (vars(v) !== vars(en[n][k])) errors.push(`${L.code}/ui/${n}.json: "${k}" must keep the placeholders {${vars(en[n][k]) || ''}}`);
      if (tags(v) !== tags(en[n][k])) errors.push(`${L.code}/ui/${n}.json: "${k}" must keep the same HTML tags as English`);
      h++;
    }
    ui[n] = keys.length ? Math.round((h / keys.length) * 100) : 100; have += h; files.push({ loc: L.code, rel: `ui/${n}.json` });
  }
  const manuals = {};
  for (const a of Object.keys(MANUALS)) {
    const f = path.join(base, 'manuals', `${a}.html`); if (!fs.existsSync(f)) { manuals[a] = 0; continue; }
    const ids = [...fs.readFileSync(f, 'utf8').matchAll(/<section data-chapter="([^"]+)"/g)].map((m) => m[1]);
    for (const id of ids) if (!chapters[a].includes(id)) errors.push(`${L.code}/manuals/${a}.html: chapter "${id}" is not in the English manual`);
    manuals[a] = Math.round((ids.length / Math.max(1, chapters[a].length)) * 100); files.push({ loc: L.code, rel: `manuals/${a}.html` });
  }
  const prev = fs.existsSync(path.join(base, 'manifest.json')) ? readJson(path.join(base, 'manifest.json')) : {};
  const m = { format: 'kitchen-lang', formatVersion: 1, locale: L.code, name: L.name, native: L.native, dir: L.dir, version: VERSION,
    draft: prev.draft !== false, credits: prev.credits || 'Translated with AI help. It still needs review by a native speaker: corrections are very welcome.',
    reviewers: prev.reviewers || [], completion: { overall: Math.round((have / Math.max(1, total)) * 100), ui, manuals },
    files: files.map((f) => f.rel), size: sizeOf(files) };
  const out = path.join(base, 'manifest.json');
  if (CHECK) { if (!fs.existsSync(out) || JSON.stringify(readJson(out)) !== JSON.stringify(m, null, 2) && JSON.stringify(readJson(out)) !== JSON.stringify(m)) errors.push(`${L.code}/manifest.json is out of date: run node tools/i18n/build.mjs`); }
  else fs.writeFileSync(out, JSON.stringify(m, null, 2) + '\n');
  languages.push({ locale: L.code, name: L.name, native: L.native, dir: L.dir, version: VERSION, draft: m.draft, completion: { overall: m.completion.overall }, size: m.size });
  if (PACK) {
    const dest = path.join(ROOT, 'dist', 'languages'); fs.mkdirSync(dest, { recursive: true });
    const entries = [{ name: 'manifest.json', data: JSON.stringify(m, null, 2) }, ...files.map((f) => ({ name: f.rel, data: fs.readFileSync(path.join(DIR, f.loc, f.rel)) }))];
    fs.writeFileSync(path.join(dest, `kitchen-lang-${L.code}.zip`), zip.write(entries));
    console.log(`pack: dist/languages/kitchen-lang-${L.code}.zip`);
  }
}

// the shared English strings, built into the interface kit so t() has English before the strings arrive from the program
const enJs = `// Generated by tools/i18n/build.mjs from packages/suite-core/i18n/en/ui/common.json: do not edit by hand.\nexport default ${JSON.stringify(en.common)};\n`;
const enJsFile = path.join(ROOT, 'packages', 'suite-core', 'ui', 'i18n-en.js');
if (CHECK) { if (!fs.existsSync(enJsFile) || fs.readFileSync(enJsFile, 'utf8') !== enJs) errors.push('packages/suite-core/ui/i18n-en.js is out of date: run node tools/i18n/build.mjs'); }
else fs.writeFileSync(enJsFile, enJs);

// suite-manifest.json lists the languages (the programs read it to show what can be downloaded)
const smf = path.join(ROOT, 'suite-manifest.json'), sm = readJson(smf);
if (CHECK) { if (JSON.stringify(sm.languages || []) !== JSON.stringify(languages)) errors.push('suite-manifest.json "languages" is out of date: run node tools/i18n/build.mjs'); }
else { sm.languages = languages; fs.writeFileSync(smf, JSON.stringify(sm, null, 2) + '\n'); }

if (errors.length) { console.error(errors.map((e) => '✗ ' + e).join('\n')); process.exit(1); }
console.log(`languages: ${languages.map((l) => `${l.locale} ${l.completion.overall}%`).join(', ') || 'none yet'}${CHECK ? ' (all up to date)' : ''}`);
