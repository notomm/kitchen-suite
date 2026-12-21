# Porting notes: Windows → Windows + macOS + Linux

All five programs are **Electron 33.4.11** apps whose interface is plain ES modules (no bundler). Electron already runs
the interface the same way on every OS, so porting meant moving the Windows-only parts of each `main.js` behind
`packages/suite-core` and building real packages for macOS and Linux.

## Stack per app

| App | Version | Shell (Electron main) | Interface | Engine / helpers | Bundled with the app | Uses Blender |
|---|---|---|---|---|---|---|
| Whisk | 1.0.0-beta.1 | `apps/whisk/app` | same folder (three.js) | stdio MCP shim (`mcp/whisk-mcp.js`) | — | optional (`tools/whisk_blender.py`) |
| Pan | 1.0.0-beta.1 | `apps/pan/desktop` | `apps/pan/static` | **Python 3.12 engine** (`pan.py`, stdlib only) on 127.0.0.1:8765 | private Python (python-build-standalone) | — |
| Spatula | 1.0.0-beta.1 | `apps/spatula/app` | `apps/spatula/spatula` (three.js, MediaPipe wasm, pdf.js) | — | starter packs | optional (`app/blender/spatula_blender.py`) |
| Diffuser | 1.0.0-beta.1 | `apps/diffuser/app` | `apps/diffuser/diffuser` (three.js, path tracer) | LuxCoreRender via private Python + `pyluxcore`; FFmpeg | Python + pyluxcore 2.11.2, FFmpeg (Win/Linux) | optional |
| Colander | 1.0.0-beta.1 | `apps/colander/app` | `apps/colander/colander` | input agents (`core/input`: Win32, macOS, X11), FFmpeg | FFmpeg (Win/Linux) | — |
| Kitchen Suite Manager | 1.0.0-beta.1 | `apps/kitchen-suite-manager/app` | same folder (`index.html`, `js/manager.js`) | `app/core`: catalog (GitHub Releases), installer (tar / ditto / AppImage), backup | — | no |

## What was Windows-only, and where it went

| Behaviour | Before | Now (suite-core) | Windows | macOS | Linux |
|---|---|---|---|---|---|
| Start Menu entry | `shell.writeShortcutLink` in each app | `kitchen.ensureLauncherEntry()` | unchanged `.lnk` | not needed (Launchpad) | `~/.local/share/applications/kitchen-<id>.desktop` |
| Desktop shortcut | Windows only | `kitchen.desktopShortcut(make)` | unchanged `.lnk` | link to the `.app` | `~/Desktop/<App>.desktop` (trusted on GNOME) |
| File associations | `reg add HKCU\…` | `kitchen.associateFiles()` | same keys (Whisk keeps its own special `.uitheme` rule) | `CFBundleDocumentTypes` at build time | shared-mime-info + `xdg-mime default` |
| Opening files from the file manager | `argv` | `argv` + `open-file` event | unchanged | **new**: Finder → `onOpenFiles` | unchanged |
| Hub registry `Kitchen/apps/<id>.json` | Diffuser, Spatula, Colander (Windows paths) | `kitchen.writeHubRegistry()` | same file | `.app` path, `~/Library/Application Support/Kitchen` | AppImage path, `~/.config/Kitchen` |
| Blender search | per app, Windows-first | `kitchen.findBlender()` | same places | `/Applications`, `~/Applications`, Steam | `/usr/bin`, snap, Flatpak, Steam, `/opt`, PATH |
| Menu bar | `Menu.setApplicationMenu(null)` | `+ kitchen.applyPlatformMenu()` | unchanged (none) | **new**: App / Edit / Window so Cmd+C, Cmd+V, Cmd+Q work | unchanged (none) |
| FFmpeg | bundled `ffmpeg.exe` | bundled on Windows and Linux; PATH fallback | unchanged | Homebrew `ffmpeg` on the PATH | bundled |
| Private Python | `resources/python/python.exe` | same layout on every OS (`python/bin/python3`) | unchanged | python-build-standalone arm64 | python-build-standalone x64 |
| Data folder | `%APPDATA%\<App>\<App>Data` | `paths.dataDir()` | unchanged | `~/Library/Application Support/<App>/<App>Data` | `~/.config/<App>/<App>Data` |
| Packaging | hand-made zip (`tools/build_win.sh`, `winexe.mjs`) | `tools/packaging/package-app.mjs` (electron-builder) | portable `.zip` + per-user `-setup.exe` | `.dmg` + `.zip` (arm64) | `.AppImage`, `.deb`, `.tar.gz` |

The old `tools/build_win.sh` scripts are kept in each app: they still work and are the reference for the Windows folder layout.

## Checked so far

- Every app packaged with `package-app.mjs --dir` on Linux and started under a virtual display: all five stay open with no
  errors, write their hub registry entry and data folder in `~/.config`, Pan's bundled Python engine answers on port 8765,
  Diffuser's bundled `pyluxcore` imports, and Spatula's self-test reports `ok` with `window.kitchen` working (Kitchen Package round trip included).
- `suite-core` unit tests pass (Linux here; CI runs them on all three OSes).
- Windows and macOS builds run for the first time in GitHub Actions.

## Known limits (honest list)

- **Not yet tested by hand on a real Mac or Linux desktop.** Please run each app once and report what looks wrong.
- **Keyboard shortcuts in the interface still say and use Ctrl** in places. On macOS some will need Cmd; that is interface
  work for the follow-up (the styling/consistency pass).
- Some interface text still says "Explorer" or "Windows" (e.g. Spatula's welcome dialog).
- **macOS builds are ad-hoc signed, not notarized**: first launch needs right-click → Open. Notarization needs a paid Apple Developer account.
- **Windows builds are not code-signed** (as before): SmartScreen warns.
- macOS builds are Apple Silicon only (GitHub's `macos-latest` runners); Intel Macs would need an extra runner.
- Colander's input automation on Linux uses X11 tools; on Wayland desktops some input features may not work.
- Pan's VST3 hosting relies on `pedalboard`, which has fewer plug-in formats on Linux.
