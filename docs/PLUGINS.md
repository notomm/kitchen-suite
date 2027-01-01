# Add-ons and plug-ins

Every Kitchen Suite program uses the same two words, with the same meaning, in **Preferences**:

| | **Add-ons** | **Plug-ins** |
|---|---|---|
| What | Features that are **already inside** the program you downloaded | Extensions made separately (by you, by the Kitchen Suite team or by anyone) |
| Where they come from | Nothing to download | A `.zip`, a folder or a `.js` file you install, or the **Official plug-ins** list |
| How you get them | Switch them on in Preferences ▸ Add-ons | Install them in Preferences ▸ Plug-ins, then switch them on |
| Examples | Spatula: Faber, MakeHuman base meshes · Diffuser: PBR Maker (material library) · Pan: ElevenLabs · Whisk: reference images, Retro low-poly kit, High-poly modular kit · Colander: AI playtest critique | Pan's Auto-pan and Supersaw examples, Whisk's hello-whisk |
| Code lives in | the program (`apps/<program>/…`) | its own repository |

The Add-ons and Plug-ins sections look and work the same in every program: they are drawn by the shared interface kit
(`packages/suite-core/ui/kitchen-ui.js`, `addonsPane()` and `pluginsPane()`), and plug-ins are installed by
`packages/suite-core/src/plugins.js`.

## Making a plug-in

A plug-in is a folder (or a `.zip` of it) with a `plugin.json` and a JavaScript module:

```
my-plugin/
  plugin.json
  main.js
```

```json
{
  "id": "my-plugin",
  "name": "My plug-in",
  "version": "1.0.0",
  "description": "One sentence about what it adds.",
  "author": "Your name",
  "main": "main.js",
  "apps": ["spatula"],
  "repository": "your-github-name/kitchen-plugin-my-plugin",
  "min_app_version": "1.0.0-beta.1",
  "languages": ["en", "it"]
}
```

- `apps` lists the programs it works in (a plug-in for another program is refused with a clear message).
- A single `.js` file also works: put the same fields in its first comment, `/* @kitchen-plugin { "name": "…" } */`
  (or the program's own `@whisk-plugin`, `@pan-plugin`, `@spatula-plugin`).
- What `main.js` can do depends on the program: see the **Plug-ins** chapter of its manual and the examples
  (`apps/whisk/plugin-examples`, `apps/pan/examples/plugins`, `apps/spatula/plugin-examples`, `apps/diffuser/examples/plugins`).
  Colander loads `export function activate(api)` and gives it `toast`, `version`, `kitchen` and `onRunEvent`.
  Ladle (1.0.0-beta.11 or newer) loads `export function activate(ladle)`, which can add a workspace (`addWorkspace`), panels
  (`addPanel`) and File menu commands (`addMenuItem`). What it keeps with `ladle.data()` is saved in the `.ladl` and follows undo.
  The whole list is in `apps/ladle/ladle/js/plugins.js`.

Plug-ins run with the same rights as the program. Programs show that warning above the list, every time.

### Where a plug-in's code goes

- **While you make it**: anywhere on your computer *outside* this repository (for example `C:\dev\kitchen-plugins\my-plugin`).
  Install it with Preferences ▸ Plug-ins ▸ *Install plug-in folder…*, change the files, then reload the program.
- **When it's ready**: its own GitHub repository, named `kitchen-plugin-<name>` (see *Publishing an official plug-in* below).
  The plug-in is not committed to `kitchen-suite`; only its entry in `plugins-registry.json` is.
- **Examples that ship with a program** are the exception: they live in `apps/<program>/plugin-examples/` (Pan and Diffuser:
  `apps/<program>/examples/plugins/`) and are committed here.

Plug-ins don't have to keep the Godot and Unreal exports working the way the main programs do: a plug-in that only helps
inside the editor (a VJ workspace for Diffuser, say) is fine. If a plug-in *does* add something to a project that is exported,
say in its description what the exports do with it.

## Localizing a plug-in

A plug-in brings its own words. Every program gives plug-ins `window.kitchenI18n.strings()`, which picks the program's current
language, then its base language (`pt` for `pt-BR`), then English:

```js
const T = window.kitchenI18n.strings({
  en: { add: 'Add a ring of sparks', count: 'This scene has {n} node(s).' },
  it: { add: 'Aggiungi un anello di scintille', count: 'Questa scena ha {n} nodi.' },
  // de, es, fr, pt-BR, zh-CN, ja, ko, ar, tr… (the codes in packages/suite-core/i18n/locales.json)
});
diffuser.addMenuItem(T('add'), …);
el.innerHTML = `<p>${T('count', { n })}</p>`;
```

- Keep English complete: it is the fallback for every missing word. `T.locale` and `T.dir` (`rtl` for Arabic) tell you the
  language the program shows.
- For many words, keep each language in its own file next to `main.js` (`i18n/it.json`…) and bundle them into `main.js` when you
  make the release zip, or `import` them as JSON modules where the program allows it: plug-ins are loaded from different kinds
  of address in each program, so a `fetch` of a file next to `main.js` is not guaranteed to work.
- List the languages in `plugin.json`, so people know before they install: `"languages": ["en", "it"]`.
- To translate a plug-in with an AI, paste the `en` table into the chat with the rules of a translation kit's `PROMPT.md`
  (keep the keys and `{placeholders}`), and paste the answer back as a new language.
- The plug-in's words are not part of the Language Packs: they travel with the plug-in. See the example
  `apps/diffuser/examples/plugins/hello-diffuser/main.js`.

## Publishing an official plug-in

Official plug-ins live in **their own GitHub repositories** and are listed in this repository's
[`plugins-registry.json`](../plugins-registry.json). Every program reads that list (Preferences ▸ Plug-ins ▸ Official
plug-ins ▸ Refresh) and installs straight from GitHub.

1. Put the plug-in in its own public repository (for example `notomm/kitchen-plugin-hello`).
2. Make a GitHub Release whose asset is the plug-in zipped with `plugin.json` at its root: `my-plugin.zip`.
3. Compute its checksum: `sha256sum my-plugin.zip` (Windows: `certutil -hashfile my-plugin.zip SHA256`).
4. Open a pull request here that adds an entry to `plugins-registry.json`:

```json
{
  "id": "my-plugin",
  "app": "spatula",
  "name": "My plug-in",
  "description": "One sentence about what it adds.",
  "author": "Your name",
  "version": "1.0.0",
  "repository": "your-github-name/kitchen-plugin-my-plugin",
  "download": "https://github.com/your-github-name/kitchen-plugin-my-plugin/releases/download/v1.0.0/my-plugin.zip",
  "sha256": "the checksum from step 3",
  "min_app_version": "1.0.0-beta.1"
}
```

**Optional parts** (sound packs, an AI feature): make each one a plug-in of its own, with an id that starts with the
main plug-in's id and a dash (`my-plugin-strings`), and add `"part_of": "my-plugin"` and `"size"` (the zip's bytes) to its
entry; `"ai": true` marks an AI feature. The list then shows only `my-plugin`, and *Choose what to add…* opens a window
to tick the parts.

Downloads are accepted from GitHub only, and a wrong checksum means nothing is installed. The list is read from the
`main` branch, so a merged entry appears in every program without a new release.

