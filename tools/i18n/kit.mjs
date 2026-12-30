// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Translation kits: everything one language still needs, cut into pieces small enough to paste into any chat AI
// (Gemini, ChatGPT, Claude…) or to hand to a person, and the way back in. See docs/LOCALIZATION.md › Translation kits.
//
//   node tools/i18n/kit.mjs export <locale> [--all] [--size 120]   → translation-kits/<locale>/ (gitignored)
//        ui/<program>-NN.json        English texts still missing in <locale>, { "key": "English" }, about --size texts each
//        manuals/<program>--<id>.html  English manual chapters still missing in <locale>, one file per chapter
//        PROMPT.md                   the instructions to paste into the AI first (with a glossary of words already chosen)
//        START-HERE.md               the steps, for the person
//        done/                       put the translated files here, with the same names
//   node tools/i18n/kit.mjs import <folder or .zip> [--locale it] [--dry]
//        checks every translated file (keys, {placeholders}, HTML tags, pictures) and merges the good ones into
//        packages/suite-core/i18n/<locale>/, then updates the manifests (tools/i18n/build.mjs). Nothing is lost: a file
//        or a text with a problem is skipped and listed, the rest goes in.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'packages', 'suite-core', 'i18n');
const zip = require(path.join(ROOT, 'packages', 'suite-core', 'src', 'savefile', 'zip.js'));
const { locales } = JSON.parse(fs.readFileSync(path.join(DIR, 'locales.json'), 'utf8'));
const NS = ['common', 'whisk', 'pan', 'spatula', 'diffuser', 'colander', 'ladle', 'kitchen-suite-manager'];
const MANUALS = { whisk: 'apps/whisk/app/docs/index.html', pan: 'apps/pan/static/docs.html', spatula: 'apps/spatula/spatula/docs.html',
  diffuser: 'apps/diffuser/diffuser/docs/manual.html', colander: 'apps/colander/colander/docs/manual.html', ladle: 'apps/ladle/ladle/docs/manual.html', 'kitchen-suite-manager': 'apps/kitchen-suite-manager/app/docs/index.html' };
const NAMES = { common: 'all programs', whisk: 'Whisk', pan: 'Pan', spatula: 'Spatula', diffuser: 'Diffuser', colander: 'Colander', ladle: 'Ladle', 'kitchen-suite-manager': 'Kitchen Suite Manager' };
const argv = process.argv.slice(2), opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const tags = (s) => [...String(s).matchAll(/<\/?([a-z][a-z0-9]*)/gi)].map((m) => m[1].toLowerCase()).sort().join(',');
const pics = (s) => [...String(s).matchAll(/\bsrc="([^"]+)"/g)].map((m) => m[1]).sort().join(',');
const words = (s) => String(s).replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;

// ---------------------------------------------------------------- the English manual chapters
/** [{ id, html }] in manual order: an <h2 id> and what follows it up to the next <h2>, or a whole <section id> (Colander). */
function englishChapters(app) {
  const s = fs.readFileSync(path.join(ROOT, MANUALS[app]), 'utf8'), out = [];
  const heads = [...s.matchAll(/<(h2|section) id="([^"]+)"[^>]*>/g)];
  heads.forEach((m, i) => {
    let html;
    if (m[1] === 'section') {   // up to its own </section>
      let depth = 0, end = m.index; const re = /<\/?section\b[^>]*>/g; re.lastIndex = m.index;
      for (let t; (t = re.exec(s));) { depth += t[0][1] === '/' ? -1 : 1; if (!depth) { end = t.index; break; } }
      html = s.slice(m.index + m[0].length, end);
    } else {
      const next = heads[i + 1] ? heads[i + 1].index : s.length;
      const stop = [next, ...['</main>', '</article>', '</body>'].map((x) => s.indexOf(x, m.index)).filter((x) => x > 0)];
      html = s.slice(m.index, Math.min(...stop));
      html = balance(html);
    }
    out.push({ id: m[2], html: html.trim(), section: m[1] === 'section' });
  });
  return out;
}
/** Drops closing tags at the end that close something opened before the chapter (the page's wrappers). */
function balance(html) {
  const open = [];
  return html.replace(/<(\/?)([a-z][a-z0-9]*)\b[^>]*?(\/?)>/gi, (t, close, name, self) => {
    name = name.toLowerCase();
    if (self || /^(br|img|hr|input|meta|link|source|wbr)$/.test(name)) return t;
    if (!close) { open.push(name); return t; }
    const i = open.lastIndexOf(name); if (i < 0) return '';
    open.length = i; return t;
  });
}
function translatedChapters(loc, app) {
  const f = path.join(DIR, loc, 'manuals', `${app}.html`); if (!fs.existsSync(f)) return new Map();
  const s = fs.readFileSync(f, 'utf8'), m = new Map();
  for (const x of s.matchAll(/<section data-chapter="([^"]+)">\n?([\s\S]*?)\n?<\/section>\n?(?=<section data-chapter=|$)/g)) m.set(x[1], x[2]);
  return m;
}

// ---------------------------------------------------------------- export
function exportKit(loc) {
  const L = locales.find((l) => l.code === loc);
  if (!L || loc === 'en') die(`"${loc}" is not a language in packages/suite-core/i18n/locales.json. Add it there first (docs/LOCALIZATION.md).`);
  const size = Math.max(20, +opt('--size', 120)), all = argv.includes('--all');
  const out = path.join(ROOT, 'translation-kits', loc);
  fs.rmSync(out, { recursive: true, force: true });
  for (const d of ['ui', 'manuals', 'done']) fs.mkdirSync(path.join(out, d), { recursive: true });
  let nUi = 0, nWords = 0, nFiles = 0, nCh = 0, chWords = 0;
  const glossary = {};
  for (const ns of NS) {
    const en = readJson(path.join(DIR, 'en', 'ui', `${ns}.json`));
    const f = path.join(DIR, loc, 'ui', `${ns}.json`), tr = fs.existsSync(f) ? readJson(f) : {};
    for (const [k, v] of Object.entries(en)) if (tr[k] && words(v) <= 3 && !/\{/.test(v) && Object.keys(glossary).length < 400 && /^(menu|prefs|nav|tab|ws|bar|common|shared|start)\b/.test(k.split('.')[0])) glossary[v] = tr[k];
    const todo = Object.entries(en).filter(([k]) => all || !tr[k]);
    for (let i = 0, part = 1; i < todo.length; i += size, part++) {
      const name = `${ns}-${String(part).padStart(2, '0')}.json`;
      fs.writeFileSync(path.join(out, 'ui', name), JSON.stringify(Object.fromEntries(todo.slice(i, i + size)), null, 2) + '\n');
      nFiles++;
    }
    nUi += todo.length; nWords += todo.reduce((t, [, v]) => t + words(v), 0);
  }
  for (const app of Object.keys(MANUALS)) {
    const have = translatedChapters(loc, app);
    for (const c of englishChapters(app)) {
      if (!all && have.has(c.id)) continue;
      fs.writeFileSync(path.join(out, 'manuals', `${app}--${c.id}.html`), c.html + '\n'); nCh++; chWords += words(c.html);
    }
  }
  const lang = `${L.name} (${L.native}, locale code ${L.code}${L.dir === 'rtl' ? ', written right to left' : ''})`;
  fs.writeFileSync(path.join(out, 'PROMPT.md'), prompt(lang, glossary));
  fs.writeFileSync(path.join(out, 'START-HERE.md'), startHere(L, { nUi, nWords, nFiles, nCh, chWords }));
  fs.writeFileSync(path.join(out, 'kit.json'), JSON.stringify({ format: 'kitchen-translation-kit', locale: loc, made: new Date().toISOString().slice(0, 10) }, null, 2) + '\n');
  console.log(`translation-kits/${loc}/: ${nUi} texts (${nWords} words) in ${nFiles} files, ${nCh} manual chapters (${chWords} words). Read START-HERE.md.`);
}

function prompt(lang, glossary) {
  return `# Translating Kitchen Suite into ${lang}

You are translating the interface and the manuals of **Kitchen Suite**, a set of free, open-source desktop programs for making
games: Whisk (3D modular kits), Pan (sound), Spatula (rigging and animation), Diffuser (real-time VFX), Colander (automatic
game testing) and the Kitchen Suite Manager. The readers are game artists and beginners. I will send you one file at a time.
Translate it and send back **the whole file, in the same format, in one code block**, and nothing else.

## Interface files (.json)

The file is \`{ "key": "English text" }\`. Translate only the texts on the right.

- Keep every key exactly as it is, in the same order. Do not add, merge, drop or rename keys.
- Keep every \`{placeholder}\` exactly (\`{name}\`, \`{n}\`, \`{v1}\`, \`{v2}\`…): something is put in its place when the program runs.
  You may move it inside the sentence. \`{v1}\` is often a number or a name: "Baked {v1} lights" → a sentence with {v1} in it.
- Keep HTML tags (\`<b>\`, \`<br>\`, \`<code>\`, \`<kbd>\`…) around the matching words, and keep their number.
- Keep keyboard shortcuts as they are: Ctrl+S, Shift+A, F1, Alt+wheel. Keep "▾", "…", "›", "·", "＋" and arrows.
- Do not translate product and engine names or file formats: Kitchen Suite, Whisk, Pan, Spatula, Diffuser, Colander, Ladle,
  Godot, Unreal, Blender, Houdini, Mixamo, MediaPipe, ElevenLabs, OpenRouter, Claude, Claude Code, .wsk, .glb, .gdshader…
  Keep Godot and Unreal class names as they are (GPUParticles3D, AnimationPlayer, Niagara, CameraAttributesPractical).
- Use the words that the ${lang.split(' (')[0]} versions of Blender and Godot use for 3D, animation and audio terms, when they translate them.
  Common terms that both programs leave in English (shader, rig, mesh, keyframe…) can stay in English.
- Keep it short: buttons and labels have little room. **A one-word English label gets a one-word translation** whenever
  the language allows it: "Textured" → one word for "texture", "Rendered" → "Render", "Material" (the material preview) →
  "Materiale" in Italian. A two- or three-word label stays as short as you can make it. Never turn a label into a sentence.
- Keep the English word when that is what people who speak the language actually use in 3D, animation, audio and game
  software, instead of inventing a translation: Wireframe, X-ray, Shader, Mesh, Rig, Keyframe, Gizmo, Viewport, Mixer,
  Preset, Plug-in, Layout, Shading, Rendering, Bake, Path tracing, MIDI, BPM, LOD, UV, HDRI, Normal map… If in doubt, use the
  word Blender or Godot uses in their own version of the language.
- **Never translate the names of the programs and of the suite**: Kitchen Suite, Kitchen Suite Manager, Whisk, Pan, Spatula,
  Diffuser, Colander. They are names, even where they are also ordinary English words (a whisk, a pan, a spatula, a colander).
  The names of workspaces, panels and menus are ordinary words and are translated.
- Address the reader the way good software in this language does (for example informal "tu" in Italian, "du" in German,
  formal in Japanese and Korean).
- Some texts are pieces of a longer sentence or the end of a word (they start with lowercase letters or have odd endings like
  "track{v2}"). Translate them as well as you can so they read naturally when joined.
- Send valid JSON: double quotes, \\" for a quote inside a text, no comments, no trailing commas.

## Manual chapters (.html)

The file is one chapter of a program's manual, in HTML.

- Translate the text. Keep every tag, attribute, \`id\`, \`href\`, \`src\` and class exactly as it is.
- Do not translate what is inside \`<code>\`, \`<kbd>\` or \`<pre>\`.
- Keep the chapter number in the heading (\`<span class="n">3.</span>\`) and keep the same number of paragraphs, lists and pictures.
- Translate the \`alt\` texts of pictures and the \`<figcaption>\`s.

## Words already chosen

Use these translations so the programs stay consistent:

\`\`\`json
${JSON.stringify(glossary, null, 1)}
\`\`\`

Reply "Ready" now. Then I will send the first file.
`;
}

function startHere(L, n) {
  const minutes = Math.round((n.nFiles + n.nCh) * 1.5);
  return `# Translation kit: ${L.name} (${L.native})

${n.nUi} interface texts (${n.nWords} words) in ${n.nFiles} files, and ${n.nCh} manual chapters (${n.chWords} words).

## 1. Translate with a chat AI (Gemini, ChatGPT, Claude…)

1. Open a new chat. Paste the whole of **PROMPT.md** and send it. Wait for "Ready".
2. Open a file from **ui/** (start with \`common-01.json\`), copy all of it, paste it, send.
3. Copy the AI's answer (only the code block) into a new file **with the same name** in **done/**: \`done/common-01.json\`.
   Same for the manuals: \`manuals/pan--mixer.html\` → \`done/pan--mixer.html\`.
4. Repeat for every file. A long chat starts to forget the rules: open a new chat (and paste PROMPT.md again) every 15–20 files.
   Expect roughly ${minutes} minutes of copy and paste for everything. You can stop at any time and import what is done.

Tips: if the answer is cut off, write "continue" and join the two parts, or send the file again in two halves. The manual chapters
read best when a person who speaks the language checks them; the interface texts can be checked in the programs.

## 2. Bring the translations into Kitchen Suite

Either run this in the repository folder (Node.js 22):

    node tools/i18n/kit.mjs import translation-kits/${L.code}

or, if you work with Claude on this repository, leave the folder where it is (or zip it) and ask: "import the translation kit
in translation-kits/${L.code}". The import checks every file (keys, {placeholders}, HTML tags, pictures), merges the good ones into
packages/suite-core/i18n/${L.code}/ and lists anything it had to skip, so you can send that file to the AI again.

Then check it in a program (Preferences › Language, or start it with KITCHEN_LANGUAGE=${L.code}), commit and push.
`;
}

// ---------------------------------------------------------------- import
function unfence(s) {
  s = s.replace(/^\uFEFF/, '').trim();
  const m = /^```[\w-]*\s*\n([\s\S]*?)\n```\s*$/.exec(s); return m ? m[1] : s;
}
function looseJson(s) {
  s = unfence(s);
  try { return JSON.parse(s); } catch {}
  return JSON.parse(s.replace(/,\s*$/, '').replace(/,\s*([}\]])/g, '$1').replace(/[“”](?=\s*:)|(?<=[{,]\s*)[“”]/g, '"'));   // trailing commas, curly quotes around keys
}
function importKit(src) {
  if (!src) die('usage: kit.mjs import <folder or .zip> [--locale <code>] [--dry]');
  const files = new Map();   // name → text
  let loc = opt('--locale');
  if (/\.zip$/i.test(src)) {
    for (const [name, data] of zip.read(fs.readFileSync(src))) {
      if (/(^|\/)kit\.json$/.test(name) && !loc) loc = JSON.parse(data.toString('utf8')).locale;
      if (/(^|\/)(ui|manuals)\//.test(name) && !/(^|\/)done\//.test(name)) continue;   // the English originals
      if (/\.(json|html?)$/i.test(name) && !/kit\.json$/.test(name)) files.set(path.basename(name), data.toString('utf8'));
    }
  } else {
    if (!fs.existsSync(src)) die(`${src} does not exist`);
    if (!loc && fs.existsSync(path.join(src, 'kit.json'))) loc = readJson(path.join(src, 'kit.json')).locale;
    const d = fs.existsSync(path.join(src, 'done')) ? path.join(src, 'done') : src;
    for (const f of fs.readdirSync(d)) if (/\.(json|html?)$/i.test(f) && f !== 'kit.json') files.set(f, fs.readFileSync(path.join(d, f), 'utf8'));
  }
  if (!loc || !locales.find((l) => l.code === loc) || loc === 'en') die(`Which language is this? Add --locale <code> (one of ${locales.map((l) => l.code).filter((c) => c !== 'en').join(', ')}).`);
  if (!files.size) die('No translated files found (they go in the kit\'s done/ folder, with the same names as the English ones).');
  const dry = argv.includes('--dry'), problems = [];
  let texts = 0, chapters = 0;
  const ui = {}, man = {};
  for (const [name, body] of [...files].sort()) {
    let m;
    if ((m = /^(.+)-\d+\.json$/i.exec(name)) && NS.includes(m[1])) {
      const ns = m[1], en = readJson(path.join(DIR, 'en', 'ui', `${ns}.json`));
      let tr; try { tr = looseJson(body); } catch (e) { problems.push(`${name}: not valid JSON (${e.message}). Ask the AI for valid JSON and save it again.`); continue; }
      for (const [k, v] of Object.entries(tr)) {
        if (!(k in en)) { problems.push(`${name}: "${k}" is not a key any more (renamed or removed): skipped`); continue; }
        if (typeof v !== 'string' || !v.trim()) { problems.push(`${name}: "${k}" is empty: skipped`); continue; }
        if (vars(v) !== vars(en[k])) { problems.push(`${name}: "${k}" lost or changed a {placeholder} (English: ${JSON.stringify(en[k])}): skipped`); continue; }
        if (tags(v) !== tags(en[k])) { problems.push(`${name}: "${k}" has different HTML tags from English: skipped`); continue; }
        (ui[ns] ||= {})[k] = v.replace(/\r\n/g, '\n'); texts++;
      }
      const lost = Object.keys(readJsonSafe(path.join(ROOT, 'translation-kits', loc, 'ui', name)) || {}).filter((k) => !(k in tr));
      if (lost.length) problems.push(`${name}: ${lost.length} text(s) missing from the answer (the AI stopped early?): ${lost.slice(0, 3).join(', ')}${lost.length > 3 ? '…' : ''}`);
    } else if ((m = /^(.+)--(.+)\.html?$/i.exec(name)) && MANUALS[m[1]]) {
      const [, app, id] = m, ch = englishChapters(app).find((c) => c.id === id);
      if (!ch) { problems.push(`${name}: ${NAMES[app]}'s manual has no chapter "${id}" any more: skipped`); continue; }
      let html = unfence(body).replace(/^\s*<section data-chapter="[^"]*">\s*|\s*<\/section>\s*$/g, '').replace(/\r\n/g, '\n').trim();
      if (pics(html) !== pics(ch.html)) { problems.push(`${name}: the pictures (src="…") differ from English: skipped`); continue; }
      const a = tags(html), b = tags(ch.html);
      if (a !== b) { const d = diffCount(a, b); if (d > 4) { problems.push(`${name}: ${d} HTML tags differ from English: skipped (send it again and ask to keep every tag)`); continue; } problems.push(`${name}: ${d} HTML tag(s) differ from English: imported anyway, have a look`); }
      if (ch.section || html.includes(`id="${id}"`)) { (man[app] ||= {})[id] = html; chapters++; }
      else problems.push(`${name}: the heading lost its id="${id}": skipped`);
    } else problems.push(`${name}: not a kit file name (it should be like whisk-03.json or pan--mixer.html): skipped`);
  }
  if (!dry) {
    for (const [ns, add] of Object.entries(ui)) {
      const en = readJson(path.join(DIR, 'en', 'ui', `${ns}.json`)), f = path.join(DIR, loc, 'ui', `${ns}.json`);
      const cur = fs.existsSync(f) ? readJson(f) : {}; Object.assign(cur, add);
      const ordered = Object.fromEntries(Object.keys(en).filter((k) => k in cur).map((k) => [k, cur[k]]));
      fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(ordered, null, 2) + '\n');
    }
    for (const [app, add] of Object.entries(man)) {
      const f = path.join(DIR, loc, 'manuals', `${app}.html`), cur = translatedChapters(loc, app);
      for (const [id, html] of Object.entries(add)) cur.set(id, html);
      const head = fs.existsSync(f) ? (/^<!--[\s\S]*?-->\n/.exec(fs.readFileSync(f, 'utf8')) || [''])[0] : `<!-- Kitchen Suite manual chapters (${loc}). Corrections by native speakers are welcome. -->\n`;
      const order = englishChapters(app).map((c) => c.id).filter((id) => cur.has(id));
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, head + order.map((id) => `<section data-chapter="${id}">\n${cur.get(id)}\n</section>\n`).join('\n'));
    }
  }
  console.log(`${dry ? '(dry run) would import' : 'imported'} ${texts} texts and ${chapters} manual chapters into packages/suite-core/i18n/${loc}/`);
  if (problems.length) console.log(`\n${problems.length} thing(s) to look at:\n` + problems.map((p) => '  - ' + p).join('\n'));
  if (!dry) { try { execFileSync(process.execPath, [path.join(ROOT, 'tools', 'i18n', 'build.mjs')], { stdio: 'inherit' }); } catch { process.exitCode = 1; } }
}
const readJsonSafe = (f) => { try { return readJson(f); } catch { return null; } };
function diffCount(a, b) { const c = new Map(); for (const t of a.split(',')) c.set(t, (c.get(t) || 0) + 1); for (const t of b.split(',')) c.set(t, (c.get(t) || 0) - 1); return [...c.values()].reduce((s, v) => s + Math.abs(v), 0); }
function die(msg) { console.error(msg); process.exit(2); }

const [cmd, arg] = argv;
if (cmd === 'export') exportKit(arg);
else if (cmd === 'import') importKit(arg);
else die('usage:\n  node tools/i18n/kit.mjs export <locale> [--all] [--size 120]\n  node tools/i18n/kit.mjs import <folder or .zip> [--locale <code>] [--dry]');
