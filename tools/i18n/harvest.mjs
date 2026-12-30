// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Finds the user-facing English strings of one program's menus, dialogs, start window and tooltips, for
// packages/suite-core/i18n/en/ui/<app>.json. Two sources, merged:
//   - the code: menu items (['Label', handler, 'Shortcut'…]), ask('Title', [{ label }]) dialogs, toasts and confirm boxes
//   - a JSON file of texts collected from the running program (tools/i18n/collect.py), passed with --live <file>
// It never removes a key: keys already in the English file keep their names, new texts get a key made from the text.
//   node tools/i18n/harvest.mjs <app> [--live texts.json] [--write]
// With --deep it also takes the texts of every panel, tooltip and status message written into the page code (between
// tags, in title= data-tip= placeholder= aria-label=, in toasts and in label:/tip:/desc: fields), as "ui.*" keys.
// ${…} parts become {v1}, {v2}…: the page matches them back at run time, so "Baked ${n} lights" ← "Baked 3 lights".
//   node tools/i18n/harvest.mjs <app> --deep [--write]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = { 'kitchen-suite-manager': ['apps/kitchen-suite-manager/app/js', 'apps/kitchen-suite-manager/app/index.html'], whisk: ['apps/whisk/app/js', 'apps/whisk/app/index.html'], pan: ['apps/pan/static/js', 'apps/pan/static/index.html'],
  spatula: ['apps/spatula/spatula/js', 'apps/spatula/spatula/index.html'], diffuser: ['apps/diffuser/diffuser/js', 'apps/diffuser/diffuser/index.html'],
  colander: ['apps/colander/colander/js', 'apps/colander/colander/index.html'],
  ladle: ['apps/ladle/ladle/js', 'apps/ladle/ladle/index.html'] };
const app = process.argv[2];
if (!SRC[app]) { console.error('usage: harvest.mjs <whisk|pan|spatula|diffuser|colander|ladle|kitchen-suite-manager> [--live file] [--deep] [--write]'); process.exit(2); }
const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const files = [];
for (const s of SRC[app]) { const p = path.join(ROOT, s); if (fs.statSync(p).isDirectory()) { for (const f of fs.readdirSync(p, { recursive: true })) if (/\.js$/.test(f) && !/vendor|icons\.js|mcp-tools|three|(^|[\/\\])lib[\/\\]/.test(f)) files.push(path.join(p, f)); } else files.push(p); }

const found = new Map();   // text → where (surface)
// not words to translate: versions, paths, bare shortcuts, numbers with units only, product names
const NOT = /\d+\.\d+\.\d+-|[\/\\](home|tmp|Users|Engine)[\/\\]|127\.0\.0\.1|^(Ctrl|Alt|Shift|Cmd|Numpad|F\d+)\b[\w+ ]*$|^In \d|^(Godot \d|Unreal Engine \d|Blender|Mixamo|MediaPipe[\w ()]*|GitHub|Claude Code|Godot_v[\w….]*)$/;
const ok = (s) => s && !NOT.test(s) && !/^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+$|^[A-Z]+[0-9]+D?$/.test(s) && s.length >= 2 && s.length <= 220 && /[A-Za-z]{2}/.test(s) && /^[A-Z0-9“"(✕▸⋯…+]/.test(s) && !/[#{}=<>$\\]|^\w+\.\w+$|\.(js|png|svg|json)$|^[A-Z_]+$|https?:/.test(s);
const add = (s, where) => { s = s.replace(/\s+/g, ' ').trim(); if (ok(s) && !found.has(s)) found.set(s, where); };
const STR = String.raw`(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")`;
const unq = (m, i) => (m[i] ?? m[i + 1] ?? '').replace(/\\'/g, "'").replace(/\\"/g, '"');
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  // menu items: ['Label', handler …]  (a string, then a function, an arrow or a name)
  for (const m of s.matchAll(new RegExp(String.raw`\[\s*${STR}\s*,\s*(?:\(|async\b|function\b|[A-Za-z_$][\w$.]*\s*[,\]])`, 'g'))) add(unq(m, 1), 'menu');
  // submenu headings { sub: 'New project', … }
  for (const m of s.matchAll(new RegExp(String.raw`\bsub:\s*${STR}`, 'g'))) add(unq(m, 1), 'menu');
  // ask('Title', [{ label: 'Field' … }], 'OK')
  for (const m of s.matchAll(new RegExp(String.raw`\bask\(\s*${STR}`, 'g'))) {
    add(unq(m, 1), 'dialog');
    // the fields of this dialog: label: '…' up to the end of its field list
    const end = s.indexOf('])', m.index); const part = end > 0 ? s.slice(m.index, Math.min(end, m.index + 3000)) : '';
    for (const f of part.matchAll(new RegExp(String.raw`\blabel:\s*${STR}`, 'g'))) add(unq(f, 1), 'dialog');
  }
  for (const m of s.matchAll(new RegExp(String.raw`\b(?:confirmBox|confirmDlg|confirm)\(\s*${STR}(?:\s*,\s*${STR})?(?:\s*,\s*${STR})?`, 'g'))) { add(unq(m, 1), 'dialog'); add(unq(m, 3), 'dialog'); add(unq(m, 5), 'dialog'); }
  // fixed toasts: toast('Saved') — only with --toasts (a later round; toasts are not part of the first one)
  if (process.argv.includes('--toasts')) for (const m of s.matchAll(new RegExp(String.raw`\btoast\(\s*${STR}\s*[,)]`, 'g'))) add(unq(m, 1), 'toast');
}
// --deep: every other text of the page code (see the top of this file)
const deep = new Map();   // text (with {v1}…) → true
if (process.argv.includes('--deep')) {
  const CODE = /[;{}]|=>|\bfunction\b|\bconst\b|\breturn\b|\$\(|\.js\b|^\.|^#|\dpx\b|rgba?\(|var\(--|Math\.| = |&&|\|\||\? .* : |\bnull\b|\bundefined\b|\.length\b|\(\)|\?\?|\.replace\(|\bString\(|%[sdf]\b|─→|^[:,.;)\]]/;
  const good = (s) => {
    s = s.replace(/\\(['"`])/g, '$1').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^[^\p{L}\p{N}“"({]+/u, '').replace(/\s*▾$/, '');   // ✨ Variants…  ＋ New piece  Window ▾ (the page matches the words)
    if (s.length < 2 || s.length > 600 || !/[A-Za-z]{3}/.test(s)) return null;
    if (/^[\w$.-]+$/.test(s) && !/^[A-Z][a-z]+$/.test(s)) return null;          // identifiers, file names
    if (/^(Kitchen Suite( Manager)?|Whisk|Pan|Spatula|Diffuser|Colander|Ladle|Godot( 4)?|Unreal( Engine)?( 5)?|Blender|Houdini|Mixamo|MediaPipe|ElevenLabs|OpenRouter|Claude( Code| Desktop)?|GitHub|Niagara|Cycles|LuxCoreRender)$/.test(s)) return null;   // names stay as they are
    if (CODE.test(s.replace(/\{v\d+\}/g, ''))) return null;
    if (!/^[A-Z0-9“"(✕▸⋯…+•·↑↓←→⟳{]/.test(s)) return null;                     // fragments of a longer sentence
    if (/^\{v\d+\}/.test(s) && s.replace(/\{v\d+\}/g, '').trim().length < 4) return null;
    if (/&[a-z]+;|<|>|https?:\/\//.test(s)) return null;
    return s;
  };
  // an icon in front of (or after) the words is its own element on the page, not part of the text: leave it out
  const ICON = /icon|\bico?\b|svg|\bI\.\w|\bIC\.|glyph|\bsym\(|^\$\{\s*[\w.]+\(\s*['"][a-z0-9-]+['"]/i;
  const tmpl = (t) => {
    const ex = /\$\{(?:[^{}]|\{[^{}]*\})*\}/g;
    t = t.replace(/^\s*(\$\{(?:[^{}]|\{[^{}]*\})*\})\s*/, (m, e) => (ICON.test(e) ? '' : m)).replace(/\s*(\$\{(?:[^{}]|\{[^{}]*\})*\})\s*$/, (m, e) => (ICON.test(e) ? '' : m));
    let i = 0; return t.replace(ex, () => `{v${++i}}`);
  };
  const put = (raw, lower) => { const g = good(tmpl(lower ? raw.replace(/^[a-z]/, (c) => c.toUpperCase()) : raw)); if (g && !found.has(g)) deep.set(lower && /^[a-z]/.test(raw.trim()) ? g.replace(/^[A-Z]/, (c) => c.toLowerCase()) : g, true); };
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(/>([^<>`]{2,600})</g)) put(m[1]);
    for (const m of s.matchAll(/\b(?:title|data-tip|placeholder|aria-label)="([^"]{3,600})"/g)) put(m[1], true);
    // lists of names shown as buttons or choices: ['Box', 'Cylinder', 'Stairs', …]
    for (const m of s.matchAll(/\[\s*'[A-Z][\w ()\/-]{1,30}'(?:\s*,\s*'[A-Z][\w ()\/-]{1,30}'){2,}\s*\]/g)) for (const x of m[0].matchAll(/'([^']+)'/g)) if (!/^[A-Z][a-z]+[A-Z]|^[A-Z0-9_]+$/.test(x[1])) put(x[1]);
    for (const m of s.matchAll(/\b(?:toast|setStatus|status|notify|flash)\(\s*(?:'((?:[^'\\]|\\.){3,600})'|`((?:[^`\\]|\\.){3,600})`)/g)) put(m[1] ?? m[2]);
    for (const m of s.matchAll(/\.(?:textContent|innerText|title|placeholder|tip)\s*=\s*(?:'((?:[^'\\]|\\.){3,600})'|`((?:[^`\\]|\\.){3,600})`)/g)) put(m[1] ?? m[2]);
    // any other sentence in quotes: three words or more, starting with a capital (not in console output)
    for (const line of s.split('\n')) {
      if (/console\.\w+\(|^\s*(\/\/|\*)|\bimport\b|require\(/.test(line)) continue;
      for (const m of line.matchAll(/'((?:[^'\\]|\\.){8,600})'|"((?:[^"\\]|\\.){8,600})"|`((?:[^`\\]|\\.){8,600})`/g)) {
        const v = m[1] ?? m[2] ?? m[3];
        const w = v.replace(/^\s*\$\{(?:[^{}]|\{[^{}]*\})*\}\s*/, '').replace(/^[^\p{L}\p{N}“"($]+/u, '');
        if (/^[A-Z“(]/.test(w) && /^\S+ \S+ \S+/.test(w.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, 'x')) && !/</.test(v)) put(v);
      }
    }
    // short labels picked by a condition: x ? 'Local' : 'Global'
    for (const m of s.matchAll(/\?\s*'([A-Z][^'\\]{1,80})'\s*:\s*'([A-Z][^'\\]{1,80})'/g)) { put(m[1]); put(m[2]); }
    for (const m of s.matchAll(/\b(?:label|title|tip|desc|hint|help|text|info|empty|note):\s*(?:'((?:[^'\\]|\\.){3,600})'|`((?:[^`\\]|\\.){3,600})`)/g)) { const v = m[1] ?? m[2]; if (/ /.test(v)) put(v); }
  }
}
// texts seen in the running program (start window, menus, Preferences, tooltips of the top bar)
const live = arg('--live');
if (live) for (const [s, where] of Object.entries(JSON.parse(fs.readFileSync(live, 'utf8')))) add(s, where);

// shared strings live in common.json: don't repeat them per program
const enDir = path.join(ROOT, 'packages', 'suite-core', 'i18n', 'en', 'ui');
const common = JSON.parse(fs.readFileSync(path.join(enDir, 'common.json'), 'utf8'));
const inCommon = new Set(Object.values(common).map((v) => v.replace(/\s+/g, ' ').trim()));
const outFile = path.join(enDir, `${app}.json`);
const out = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : {};
const have = new Set(Object.values(out));
const slug = (s) => s.toLowerCase().replace(/[“”"'’]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').split('_').slice(0, 6).join('_') || 'text';
let added = 0;
for (const [s, where] of found) {
  if (inCommon.has(s) || have.has(s)) continue;
  let k = `${where}.${slug(s)}`, n = 2; while (k in out) k = `${where}.${slug(s)}_${n++}`;
  out[k] = s; have.add(s); added++;
}
for (const s of deep.keys()) {
  if (inCommon.has(s) || have.has(s)) continue;
  let k = `ui.${slug(s.replace(/\{v\d+\}/g, ' '))}`, n = 2; while (k in out) k = `ui.${slug(s.replace(/\{v\d+\}/g, ' '))}_${n++}`;
  out[k] = s; have.add(s); added++;
}
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
if (process.argv.includes('--write')) fs.writeFileSync(outFile, JSON.stringify(sorted, null, 2) + '\n');
const by = {}; for (const k of Object.keys(sorted)) { const w = k.split('.')[0]; by[w] = (by[w] || 0) + 1; }
console.log(`${app}: ${Object.keys(sorted).length} strings (${added} new) ${JSON.stringify(by)}${process.argv.includes('--write') ? ' → ' + path.relative(ROOT, outFile) : ''}`);
