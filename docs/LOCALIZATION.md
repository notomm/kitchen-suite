# Localization and Language Packs

How Kitchen Suite shows its interface and manuals in other languages. For translators the short version is in
[CONTRIBUTING.md › How to Translate Kitchen Suite](../CONTRIBUTING.md#how-to-translate-kitchen-suite); this page is for people
working on the code.

## The pieces

| Where | What |
|---|---|
| `packages/suite-core/i18n/locales.json` | The known languages: code, English name, native name, `dir` (`ltr` / `rtl`). Order = order in pickers. |
| `packages/suite-core/i18n/en/` | English, built into every program. The reference for every other language. |
| `packages/suite-core/i18n/<locale>/` | One Language Pack's source: `ui/*.json`, `manuals/*.html`, `manifest.json`. |
| `packages/suite-core/src/i18n.js` | Main process: the choice, installed packs, downloads, install / uninstall, strings and manual chapters. |
| `packages/suite-core/src/electron.js` | `api.t(key)` for menus and dialogs, and the `kitchen:i18n:*` IPC calls. |
| `packages/suite-core/ui/i18n.js` | Page side: `t()`, `tx()`, `lang()`, `localize()`, `watchI18n()`; sets `<html lang dir>`. |
| `packages/suite-core/ui/i18n-en.js` | English `common.json` as a module (generated), so `t()` works before anything is loaded. |
| `packages/suite-core/ui/kitchen-ui.js` | The first-start picker, *Preferences ▸ Language*, `switchLanguage()`, the restart prompt. |
| `packages/suite-core/ui/kitchen-docs.js` | Swaps translated chapters into the manuals. |
| `tools/i18n/build.mjs` | Validates every pack, writes the manifests and `suite-manifest.json` › `languages`, builds the zips. |
| `tools/i18n/harvest.mjs` | Collects a program's English strings into `en/ui/<app>.json` (`--deep`: every panel too). |
| `tools/i18n/kit.mjs` | Translation kits: exports what a language still needs in AI-sized pieces, imports the translations back. |

## Strings

`ui/common.json` holds what every program shares (the top bar, Preferences, dialogs, updates, bug reports, languages…).
`ui/<app>.json` holds one program's own strings. Keys are short and grouped (`menu.save_as`, `prefs.autosave`, `tip.…`).
Placeholders use `{name}` and must appear in every translation; HTML tags must stay the same. Both are checked by
`build.mjs`, which also rejects keys that don't exist in English.

In a page:

```js
import * as K from '/kitchen-ui/kitchen-ui.js';
K.t('prefs.done');                       // a common key
K.t('pan:menu.export_sound');            // a program key
K.t('lang.current', { app: 'Pan', language: 'Italiano' });
K.tx('Export sound… (WAV / MP3)');       // reverse lookup by the English text (also matches templates)
```

Most of each program's interface was written before translation existed, so programs don't call `t()` everywhere.
`K.init({ i18nRoots: [...] })` passes selectors to `watchI18n()`, which translates text nodes and the `title`, `data-tip`,
`placeholder` and `aria-label` attributes inside those roots as they appear, by looking the English text up. Since 1.0.0-beta.1
the whole page is watched too (`body`, unless a program passes `i18nDeep: false`): every panel text that
`harvest.mjs --deep` found in the code is a `ui.*` key of the program's English file, and `${…}` parts of those texts became
`{v1}`, `{v2}`… so "Baked 3 lights" is matched by "Baked {v1} lights". An icon character or a `▾` around known words is kept
around the translation. Lookups are cached, so watching the page costs nothing measurable (checked at 60 fps in every program).

It never touches `input`, `textarea`, `canvas`, `svg`, `code`, `pre`, `kbd`, editable content, anything inside
`[data-no-i18n]` or `[data-user]`, or the name cells of lists (`.name`, `.kit-name`…): user data and names stay as they are.
A name the user typed that is exactly an interface word (a material called "Water") can still show translated in a list that
isn't marked: mark such places with `data-user`. Translation only changes what the page shows, never the project.
**New code should use `t()` with a key**, and put user-made names inside an element with `data-user`.

After changing a program's interface, run `node tools/i18n/harvest.mjs <app> --deep --write` to add the new texts (old keys
keep their names).

In the main process, `api.t(key, vars)` does the same for native menus and dialogs.

## Choosing a language

`<appData>/Kitchen/settings.json` keeps the choice:

```json
{ "language": "it", "apps": { "pan": { "language": "de" } } }
```

`language` is the suite's language; `apps.<id>.language` is one program's own choice and wins over it. The Manager's
**Apply language to entire suite** sets `language` and removes every program's own choice. A program that has never had a
language chosen shows the first-start picker (native names, no flags). A restart applies a new language everywhere; the
program asks first (`askRestart`) and the restart goes through `app.relaunch()`.

For screenshots and tests, the environment variable `KITCHEN_LANGUAGE=<code>` fixes the language for that run and skips the
first-start picker; nothing is saved.

If the chosen pack is missing (deleted, or the download failed offline) the program runs in English and Preferences ▸ Language
says so.

## Language Packs

```
kitchen-lang-<locale>.zip
  manifest.json        { format: "kitchen-lang", formatVersion: 1, locale, name, native, dir, version, draft, credits,
                         reviewers, completion: { overall, ui: {…}, manuals: {…} }, files, size }
  ui/common.json
  ui/<app>.json
  manuals/<app>.html   <section data-chapter="id">…</section>
```

Installed packs live in `<appData>/Kitchen/languages/<locale>/`, shared by every program and kept across updates. Only the
file names above are accepted from a zip; anything else is ignored.

**Where packs come from.** The newest GitHub Release that has `kitchen-lang-<locale>.zip` assets. Until a release has them,
the files are read from the repository's `main` branch (`packages/suite-core/i18n/<locale>/`, listed by its `manifest.json`).
Only GitHub hosts are used. For tests, `KITCHEN_LANG_BASE` replaces the raw-files address and `KITCHEN_LANG_RELEASES` the
releases API address (for example `python3 -m http.server` in the repository and
`KITCHEN_LANG_BASE=http://127.0.0.1:8000 KITCHEN_LANG_RELEASES=http://127.0.0.1:8000/none.json`).

**Releases.** The release workflow runs `node tools/i18n/build.mjs --pack` and attaches `dist/languages/kitchen-lang-*.zip` to
the GitHub Release. `suite-manifest.json` › `languages` lists every pack with its completion, so the Manager can show them
before downloading anything.

## Manuals

Manuals stay English HTML in each program. A pack's `manuals/<app>.html` holds translated chapters, each in
`<section data-chapter="id">`, where `id` is the English chapter's `<h2 id>` (or `<section id>` in Colander). `kitchen-docs.js`
asks the program for the chapters of the current language and replaces each English chapter with the same id, then updates the
table of contents. Chapters a pack doesn't have stay in English. Opened from disk, on GitHub or while printing the PDFs, the
manuals are English.

## Right-to-left

Arabic is `dir: "rtl"`. The page gets `<html dir="rtl" lang="ar">` and the `k-rtl` class; `kitchen-ui.css` mirrors the shared
interface (menus, dialogs, Preferences, the top bar). Canvases, viewports, timelines, code and number fields stay left-to-right.
Programs with their own layouts should prefer logical CSS properties (`margin-inline-start`, `inset-inline-end`, `text-align:
start`) in new code.

## Checks

```bash
node tools/i18n/build.mjs            # validate, update manifests, suite-manifest.json and i18n-en.js
node tools/i18n/build.mjs --check    # validate only (CI, part of npm test)
node tools/i18n/build.mjs --pack     # also build dist/languages/kitchen-lang-<locale>.zip
node tools/i18n/harvest.mjs pan      # list Pan's English strings (--write to update en/ui/pan.json)
node tools/i18n/harvest.mjs pan --deep --write   # also every panel text, as ui.* keys
node tools/i18n/kit.mjs export it    # a translation kit with everything Italian still needs
node tools/i18n/kit.mjs import translation-kits/it   # check and merge the translated files
```

## Translation kits (translating with Gemini, ChatGPT or another chat AI)

A kit is a folder, `translation-kits/<locale>/` (gitignored), made by `node tools/i18n/kit.mjs export <locale>`:

| | |
|---|---|
| `START-HERE.md` | The steps, for the person doing it. |
| `PROMPT.md` | The rules to paste into the AI first: keep keys, `{placeholders}`, HTML tags, shortcuts and product names; Blender and Godot terminology; short labels. It ends with a glossary of the words the language already uses, so new texts match. |
| `ui/<program>-NN.json` | The interface texts still missing, `{ "key": "English" }`, about 120 per file (`--size` changes it). |
| `manuals/<program>--<chapter>.html` | The manual chapters still missing, one per file. |
| `done/` | Where the translated files go, with the same names. |

The person pastes `PROMPT.md`, then one file at a time, and saves each answer under the same name in `done/`. They can stop
whenever they like. `node tools/i18n/kit.mjs import translation-kits/<locale>` (or the same folder zipped) reads `done/`,
accepts code fences and trailing commas, and checks every text: the key still exists, the placeholders and HTML tags match
English, a manual chapter keeps its pictures and its heading `id`. Good texts are merged into `packages/suite-core/i18n/<locale>/`
in the English order, chapters replace the same chapter, and `build.mjs` updates the manifests. Anything skipped is listed with
the reason, so that one file can be sent to the AI again. `--dry` shows what would happen; `--all` exports every text, to
review a whole language.

## What is translated today

Every shared string, the whole Manager, and each program's menus, Preferences, dialogs, start window, tooltips of the main
bar and update and bug prompts, in every language. The panel texts (`ui.*`, about 5,100 texts and 36,000 words across the five
programs) and most manual chapters are in the English files and waiting for translators: each language is at about 21% until
they are done, and shows English for the rest. A translation kit is the quickest way to fill a language in. Every language except English is an AI-made first draft
(`"draft": true`) until native speakers review it.
