# Colander - source code

Electron 33.4.11 + plain ES modules, no framework, no bundler, no build step (Kitchen suite guide, section 4).

- `app/` - desktop shell: `main.js` (window, `app://colander/`, IPC, Windows integration, hub registry), `preload.js` (`window.colander`), `core/target.js` (build inspection), `core/store.js` (data folder), `loading.html`, `assets/` (icons).
- `colander/` - the interface: `index.html`, `css/`, `js/` (`app.js` wiring, `options.js` run setup, `panels.js` docks, `theme.js`, `ui.js`, `tour.js`, `icons.js`), `docs/manual.html` + `docs/img/`.
- `tools/` - `build_win.sh` (Windows folder + zip), `winexe.mjs` (icon + version info), `build_icons.py` (logo, PNG, ICO), `build_icons.mjs` (Lucide subset), `make_docs.mjs` (manual + anchor check), `make_pdf.py` (PDF), `docshots.py` + `mock_bridge.js` (manual screenshots), `tests/` (browser and Electron click-throughs).
- `vendor/ffmpeg/` - license and source notes for the bundled FFmpeg (the 81 MB ffmpeg.exe itself is not in the source zip: see tools/build_win.sh for where it comes from).
- `ship/` - README, license and third-party license texts copied next to `Colander.exe`.
- `docs/` - `Colander Manual.pdf` and the updated `Kitchen_Suite_Guide.md`.

Run from source: put the Linux/Windows Electron 33.4.11 next to it, or `npx electron@33.4.11 app` (the page is read from `../colander`).
Build: `cd tools && npm install && cd .. && bash tools/build_win.sh electron-v33.4.11-win32-x64.zip out/`
Checks: `node --check` on every JS file runs in the build script; `node tools/make_docs.mjs` fails on a missing tooltip anchor.
