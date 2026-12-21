# Changelog

All notable changes to Kitchen Suite are written here, newest first.
Write your changes under **Unreleased** as you work (see CONTRIBUTING.md). When a stable version is
released, the release workflow renames "Unreleased" to that version automatically.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the suite uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **Kitchen Suite Manager** (`apps/kitchen-suite-manager`): install, update, open, verify, repair and uninstall each program; Stable / Release candidate / Beta channels for the suite or per program; plug-ins of every program and the official list; one theme for the whole suite (*Apply Theme to the Suite*, *Default Dark* / *Default Light*); recent projects with previews; backup / restore of preferences; tray, start at login, background update checks, works offline. Optional: every program still installs and updates on its own.
- **Update check in every program** (Godot style): "Update to version X available. Would you like to install it right now?" with Install now · Later · Skip this version. Silent offline.
- **Light themes**: every program now has a Light theme next to its Dark one, and every program's Dark and Light themes are available in every program (and in the Manager).
- **Document icons** for `.wsk`, `.pan`, `.spat`, `.dfsr` and `.uitheme` on Windows, macOS (with UTIs) and Linux (MIME icons), and Linux file-manager thumbnails of the preview saved in a project.
- `TRADEMARKS.md`, `PLUGIN-EXCEPTION.md`, `docs/LICENSING.md` (licence audit), `docs/FILE_TYPES.md`, `docs/BRANDING.md`.
- One monorepo for the whole suite: `apps/whisk`, `apps/pan`, `apps/spatula`, `apps/diffuser`, `apps/colander`.
- `packages/suite-core`: shared, cross-platform code for data folders, desktop shortcuts, Start Menu / Linux menu entries,
  file associations, the Kitchen hub registry, Blender lookup, the macOS menu bar, suite branding and the **Kitchen Package** save container.
- `window.kitchen` in every app (info, desktop shortcut, file associations, Kitchen Packages).
- macOS (`.dmg`, `.zip`) and Linux (`.AppImage`, `.deb`, `.tar.gz`) builds of every app, plus a per-user Windows installer next to the classic portable `.zip`.
- Whisk and Pan now write the Kitchen hub registry entry, like Spatula, Diffuser and Colander.
- `suite-manifest.json` and the update-check contract for the future launcher (`docs/UPDATE_CONTRACT.md`).
- GitHub Actions: CI on Windows, macOS and Linux; tag-driven beta / rc / stable releases.
- Community files: CONTRIBUTING, Code of Conduct, issue and pull-request templates, MAINTAINER_GUIDE.
- **Report a bug** button in every program (top right, next to Claude Code and Help): opens a pre-filled issue on GitHub with the program, its version and your system. Bug reports can be claimed by people who want to fix them (CONTRIBUTING › Claiming a bug).
- **Add-ons** and **Plug-ins** tabs in every program's Preferences, the same everywhere. Plug-ins install from a `.zip`, a folder or a `.js`; an **Official plug-ins** list reads `plugins-registry.json` ([docs/PLUGINS.md](docs/PLUGINS.md)).
- `packages/suite-core/ui`: the shared interface kit (top-right buttons, dialogs, Preferences, Bug Report, theme panel, manual window and manual styles).
- One version for the suite in `version.json`, `npm run bump -- <version>` to change it everywhere, and a CI check.
- `npm run docs:pdf` prints every manual; `tools/docs/run-shots.py` retakes screenshots with the suite's Electron.

### Changed
- **Licence: Kitchen Suite is now free software under the GNU GPL v3.0 or later** (with a plug-in exception). Diffuser was MIT; Whisk, Pan, Spatula and Colander had no open licence. Source files carry SPDX headers.
- The README is a new showcase page.
- Spatula's icon backdrop is now wine red (`#2a0e12`), also on `.spat` document icons.
- The Claude Code connection is now off by default in every program (Whisk, Spatula and Diffuser used to start it on). The robot
  button stays, and turning it on is one click.
- README: the programs' screenshots line up side by side, each *manual* link opens that program's PDF, and a new
  *How Kitchen Suite is made* section.
- Kitchen Suite Manager has a PDF manual too (`npm run docs:pdf` prints all six), readable on GitHub.
- The programs' system IDs (Windows, macOS, Linux and the file types) are now `io.github.notomm.<program>`.
- Release file names never contain spaces (`Kitchen-Suite-Manager-…`).
- Windows-only code (shortcuts, registry, Start Menu, Blender search) now goes through suite-core; Windows behaviour is unchanged.
- Manuals live in `apps/<app>/docs/`.
- Every program is now **1.0.0-beta.1** (Whisk was 0.1, Pan 0.6.2, Spatula 1.35, Diffuser 0.13, Colander 0.6.2).
- The Claude Code, Report a bug and Help buttons look the same and sit in the same place in every program.
- Preferences, dialogs, Customize Theme and the manual window share one look; Colander's theme panel now matches the others.
- Spatula: Faber and the MakeHuman base meshes moved to Preferences ▸ Add-ons. Whisk: Reference images moved to Add-ons. Colander: the AI playtest critique is an add-on.
- The "Windows" tab in Spatula's and Diffuser's Preferences (and Pan's row) is now "This computer".
- Manuals: new Report a bug chapter, fresh screenshots, PDFs printed again.

### Fixed
- macOS: Cmd+C / Cmd+V / Cmd+Q work (a minimal menu bar), and files opened from Finder reach the running app.
- Linux: Blender is also found in snap, Flatpak, Steam and `/opt` installs.
- Manuals: long lines and wide tables no longer push Whisk's and Pan's manual sideways (cut-off text).
- Pan's manual cover showed an old version number.
