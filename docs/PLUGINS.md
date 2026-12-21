# Add-ons and plug-ins

Every Kitchen Suite program uses the same two words, with the same meaning, in **Preferences**:

| | **Add-ons** | **Plug-ins** |
|---|---|---|
| What | Features that are **already inside** the program you downloaded | Extensions made separately (by you, by the Kitchen Suite team or by anyone) |
| Where they come from | Nothing to download | A `.zip`, a folder or a `.js` file you install, or the **Official plug-ins** list |
| How you get them | Switch them on in Preferences ▸ Add-ons | Install them in Preferences ▸ Plug-ins, then switch them on |
| Examples | Spatula: Faber, MakeHuman base meshes · Diffuser: PBR Maker (material library) · Pan: ElevenLabs · Whisk: reference images · Colander: AI playtest critique | Pan's Auto-pan and Supersaw examples, Whisk's hello-whisk |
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
  "min_app_version": "1.0.0-beta.1"
}
```

- `apps` lists the programs it works in (a plug-in for another program is refused with a clear message).
- A single `.js` file also works: put the same fields in its first comment, `/* @kitchen-plugin { "name": "…" } */`
  (or the program's own `@whisk-plugin`, `@pan-plugin`, `@spatula-plugin`).
- What `main.js` can do depends on the program: see the **Plug-ins** chapter of its manual and the examples
  (`apps/whisk/plugin-examples`, `apps/pan/examples/plugins`, `apps/spatula/plugin-examples`, `apps/diffuser/examples/plugins`).
  Colander loads `export function activate(api)` and gives it `toast`, `version`, `kitchen` and `onRunEvent`.

Plug-ins run with the same rights as the program. Programs show that warning above the list, every time.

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

Downloads are accepted from GitHub only, and a wrong checksum means nothing is installed. The list is read from the
`main` branch, so a merged entry appears in every program without a new release.

> While the kitchen-suite repository is **private**, the programs can't read the list (GitHub answers "not found") and
> show "The official plug-in list is not published yet." Making the repository public turns it on.
