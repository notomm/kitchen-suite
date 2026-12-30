# File types and document icons

| Extension | Program | What it is | MIME type | macOS UTI |
|---|---|---|---|---|
| `.wsk` | Whisk | a kit (project) | `application/x-kitchen-wsk` | `io.github.notomm.whisk.wsk` |
| `.pan` | Pan | a project | `application/x-kitchen-pan` | `io.github.notomm.pan.pan` |
| `.spat` | Spatula | a project | `application/x-kitchen-spat` | `io.github.notomm.spatula.spat` |
| `.dfsr` | Diffuser | a project | `application/x-kitchen-dfsr` | `io.github.notomm.diffuser.dfsr` |
| `.ladl` | Ladle | a project | `application/x-kitchen-ladl` | `io.github.notomm.ladle.ladl` |
| `.recp` | Recipe | a script | `application/x-kitchen-recp` | `io.github.notomm.recipe.recp` |
| `.uitheme` | every program, the Manager | a theme | `application/x-kitchen-uitheme` | `io.github.notomm.kitchen.uitheme` |

Projects saved as **Kitchen Packages** (`packages/suite-core/src/savefile`) are zip files with `manifest.json`, the project and an
optional `preview.png`/`.jpg`; older plain project files keep working.

## Document icons

`packages/suite-core/branding/file-icons/` holds one icon per type: the same page with a folded corner, in the program's dark colour,
its logo in its accent colour and the extension on an accent band (like `.psd` / `.ai` files). Each comes as `<ext>.svg` (master),
`<ext>-16…512.png` (Linux), `<ext>.ico` (Windows) and `<ext>.icns` (macOS). After changing a logo, run
`python3 packages/suite-core/branding/make-file-icons.py`.

## How each system learns them

| | When the program is installed | When the program runs (per user, "Open … with" in the first-run window and Preferences) |
|---|---|---|
| **Windows** | the NSIS installer registers each extension's ProgID, its document icon (`<ext>.ico`) and the open command | `HKCU\Software\Classes\<ext>` → ProgID, `DefaultIcon` = `resources\file-icons\<ext>.ico`, `shell\open\command` (portable .zip) |
| **macOS** | `Info.plist`: `CFBundleDocumentTypes` (with `LSItemContentTypes`, `CFBundleTypeIconFile` = `<ext>.icns`) and `UTExportedTypeDeclarations` for the project type (`UTImportedTypeDeclarations` for `.uitheme`, which only the Manager exports) | nothing needed: Finder reads the bundle |
| **Linux** | the .deb installs the MIME XML and the `.desktop` entry with `MimeType=` | `~/.local/share/mime/packages/kitchen-<app>.xml` (with `<icon>`), icons in `~/.local/share/icons/hicolor/<size>/mimetypes/application-x-kitchen-<ext>.png`, `MimeType=` in the menu entry, `xdg-mime default` |

Code: `tools/packaging/package-app.mjs` (installers) and `packages/suite-core/src/fileassoc/` (run time).

**Repair.** The portable .zip has no installer, so two more places look after the types. Kitchen Suite Manager registers a program's project
file when it installs the program, and removes it when it uninstalls it. Every packaged program checks its types a few seconds after it
starts, and registers those that nothing opens or whose program is gone (`ensure`). It never takes a type from another program that is
still there, and it stays off after **Remove** in Preferences (`<appData>/Kitchen/filetypes-off.json`). An AppImage does the same on Linux.

## Thumbnails of the preview inside a project

- **Linux (done):** each program installs `~/.local/share/thumbnailers/kitchen-<app>.thumbnailer`, which runs
  `env ELECTRON_RUN_AS_NODE=1 <program> …/suite-core/src/thumbnail.js %i %o %s`: Nautilus, Nemo, Caja, Thunar (with tumbler) and
  Dolphin (with kio-extras' thumbnailer support) show the project's own preview. Not for AppImages (their files are gone when the
  program closes): there the document icon is shown.
- **macOS Quick Look and Finder thumbnails (Phase 3):** a Quick Look Preview Extension and a Thumbnail Extension (`.appex`, Swift,
  `QLThumbnailProvider`) inside each `.app`, reading `preview.png` from the package. Needs Xcode in the macOS build job and signing.
- **Windows Explorer thumbnails (Phase 3):** an `IThumbnailProvider` COM DLL (C++, x64) registered under
  `HKCU\Software\Classes\<ProgID>\ShellEx\{e357fccd-a995-4576-b01f-234630154e96}`, reading `preview.png` from the package. Needs an
  MSVC build step and the installer to register/unregister the DLL.
