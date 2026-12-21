# suite-core

Shared code for every Kitchen Suite program. If a behaviour should be the same in Whisk, Pan, Spatula,
Diffuser and Colander, it lives here, and each app calls it.

| Module | What it does | Windows | macOS | Linux |
|---|---|---|---|---|
| `paths` | Data, config, cache, logs, hub and desktop folders | `%APPDATA%\<App>\<App>Data` | `~/Library/Application Support/<App>/<App>Data` | `~/.config/<App>/<App>Data` |
| `shortcuts` | Desktop shortcut + launcher entry | `.lnk` on the Desktop and in the Start Menu | link to the `.app` on the Desktop | `.desktop` files on the Desktop and in `~/.local/share/applications` |
| `fileAssociations` | "Open .pan files with Pan" (per user) | `HKCU\Software\Classes` | declared in the app bundle at build time | shared-mime-info + `xdg-mime` |
| `hub` | `<appData>/Kitchen/apps/<id>.json` for the future launcher | ✓ | ✓ | ✓ |
| `blender` | Finds the user's Blender | Program Files, Steam, Store | `/Applications`, Steam | `/usr/bin`, snap, flatpak, Steam, `/opt` |
| `savefile` | **Kitchen Package** save container (see below) | ✓ | ✓ | ✓ |
| `branding` | Logos and accents (`branding/<id>/icon.svg`, `.ico`, `-256.png`, `-1024.png`) | ✓ | ✓ | ✓ |
| `install()` | Wires all of the above into an app's Electron main process + `window.kitchen` | ✓ | ✓ | ✓ |

## How an app uses it

Each app has a three-line loader, `app/suite.js` (`desktop/suite.js` in Pan), that finds this package
both in development (the monorepo) and in a packaged build (copied to `resources/app/node_modules`):

```js
const kitchen = require('./suite').install({
  electron: require('electron'), id: 'pan', name: 'Pan', version: VERSION,
  fileTypes: [{ ext: '.pan', progId: 'Pan.Project', description: 'Pan project' }],
  onOpenFiles: (files) => openTheseFiles(files),
});
kitchen.ensureLauncherEntry();          // Start Menu / Linux app menu
kitchen.desktopShortcut(true);          // create a desktop shortcut
kitchen.associateFiles(true);           // register file types
kitchen.writeHubRegistry({ recent });   // tell the hub about this app
```

## Kitchen Package (`.kpkg`)

A ZIP file (so anyone can rename it to `.zip` and rescue the contents):

```
manifest.json      {"format":"kitchen-package","version":1,"app":{"id","name","version"},"title",
                    "created","modified","project":{"path","format","version"},"preview":{...}|null,"logo":{...}|null,"extra":{}}
project/<file>     the program's own project file, byte for byte (.pan, .wsk, .spat, .dfsr …)
preview.png        optional snapshot of the work
logo.png           the app's logo (added automatically from branding/)
```

Readers refuse files that are not packages, packages from a newer format version, and (optionally) packages
from another app, with a friendly sentence, as the suite guide requires. Every file inside is checksum-checked.

## Tests

`npm test` (runs on Windows, macOS and Linux in CI).
