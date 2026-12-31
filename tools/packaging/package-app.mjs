#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Builds one app (or all) for the OS this runs on, with electron-builder.
//
//   node tools/packaging/package-app.mjs pan            installers/archives for this OS
//   node tools/packaging/package-app.mjs pan --dir      just the unpacked app folder (fast; used by CI on every push)
//   node tools/packaging/package-app.mjs --all
//
// What comes out (dist/<id>/out/):
//   Windows  <App>-<version>-windows-x64.zip           the portable folder (the suite's classic "unzip and run")
//            <App>-<version>-windows-x64-setup.exe     per-user installer (no admin rights)
//   macOS    <App>-<version>-macos-arm64.dmg / .zip    the .app (ad-hoc signed, not notarized: see MAINTAINER_GUIDE)
//   Linux    <App>-<version>-linux-x64.AppImage / .tar.gz / .deb
//
// The layout inside the package is the one every app's main.js already expects:
//   resources/app/          the Electron shell (main.js, preload.js, …) + kitchen-suite-core/ (packages/suite-core)
//   resources/<app>/        the program itself (the page), and resources/python|luxcore|ffmpeg when the app has them
//   resources/docs/         <App> Manual.pdf
// (Not an asar archive: Pan and Diffuser start Python scripts from these folders, which cannot run from inside asar.)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, CORE_DIR, DIST, ELECTRON_VERSION, appIds, loadApp, hostTarget, copy } from './apps.mjs';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const dirOnly = args.includes('--dir');
const ids = args.includes('--all') ? appIds() : args.filter((a) => !a.startsWith('-'));
if (!ids.length) { console.error('Usage: package-app.mjs <app id…> | --all [--dir]'); process.exit(2); }
const host = hostTarget();

function stage(app) {
  const base = path.join(DIST, app.id), st = path.join(base, 'stage');
  fs.rmSync(st, { recursive: true, force: true });
  const shell = path.join(st, 'app'), res = path.join(st, 'resources'), beside = path.join(st, 'beside');
  // 1. the Electron shell → resources/app
  if (app.shellFiles) { fs.mkdirSync(shell, { recursive: true }); for (const f of app.shellFiles) copy(path.join(app.shellDir, f), path.join(shell, f)); }
  else copy(app.shellDir, shell);
  // 2. suite-core → resources/app/kitchen-suite-core (only this app's branding). Not node_modules: electron-builder
  //    only keeps node_modules entries listed as dependencies, and the shells have none on purpose.
  const core = path.join(shell, 'kitchen-suite-core');
  for (const f of ['package.json', 'index.js', 'src', 'ui', 'claude-desktop', 'README.md']) copy(path.join(CORE_DIR, f), path.join(core, f));   // ui = the shared interface kit
  copy(path.join(CORE_DIR, 'branding', app.id), path.join(core, 'branding', app.id));
  // the language list and the built-in English strings (src/i18n.js reads them at start; other languages are downloaded packs)
  copy(path.join(CORE_DIR, 'i18n', 'locales.json'), path.join(core, 'i18n', 'locales.json'));
  copy(path.join(CORE_DIR, 'i18n', 'en'), path.join(core, 'i18n', 'en'));
  // 2b. document icons of the app's file types (packages/suite-core/branding/file-icons): build resources for the
  //     installers (<ext>.ico / <ext>.icns, the names electron-builder looks for), resources/file-icons for the
  //     per-user registration done by the running program (Windows DefaultIcon, Linux icon theme), <ext>.icns in
  //     Contents/Resources on macOS (Info.plist points at it)
  const FI = path.join(CORE_DIR, 'branding', 'file-icons'), build = path.join(st, 'build');
  fs.mkdirSync(build, { recursive: true });
  for (const t of app.fileTypes || []) {
    const ext = t.ext.replace(/^\./, ''), dest = path.join(st, 'resources', 'file-icons'); fs.mkdirSync(dest, { recursive: true });
    for (const f of fs.existsSync(FI) ? fs.readdirSync(FI) : []) if (f.startsWith(ext + '.') || f.startsWith(ext + '-')) {
      fs.copyFileSync(path.join(FI, f), path.join(dest, f));
      if (f === `${ext}.ico` || f === `${ext}.icns`) fs.copyFileSync(path.join(FI, f), path.join(build, f));
      if (f === `${ext}.icns`) fs.copyFileSync(path.join(FI, f), path.join(st, 'resources', f));
    }
  }
  // 3. the program and its data → resources/
  fs.mkdirSync(res, { recursive: true });
  for (const r of app.resources) {
    if (r.glob) { const re = new RegExp('^' + r.glob.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$'); fs.mkdirSync(path.join(res, r.to), { recursive: true });
      for (const f of fs.readdirSync(app.dir)) if (re.test(f)) fs.copyFileSync(path.join(app.dir, f), path.join(res, r.to, f)); }
    else copy(path.join(app.dir, r.from), path.join(res, r.to));
  }
  if (app.manual && fs.existsSync(path.join(app.dir, app.manual))) { fs.mkdirSync(path.join(res, 'docs'), { recursive: true }); fs.copyFileSync(path.join(app.dir, app.manual), path.join(res, 'docs', path.basename(app.manual))); }
  // 4. bundled helper programs, prepared by prepare-components.mjs
  for (const c of app.components || []) {
    const src = path.join(DIST, 'components', host.key, c);
    if (!fs.existsSync(src)) { console.warn(`  ! component "${c}" is not prepared for ${host.key}: run  npm run prepare:components -- ${app.id}  (building without it)`); continue; }
    fs.cpSync(src, res, { recursive: true, verbatimSymlinks: true });
  }
  // 5. read-me, licenses and the manual next to the program (Windows / Linux folder root; inside Contents/ on macOS)
  fs.mkdirSync(beside, { recursive: true });
  // every program is GPL-3.0-or-later: the license text and the trademark note go next to it
  fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(beside, 'LICENSE.txt'));
  fs.copyFileSync(path.join(ROOT, 'docs', 'TRADEMARKS.md'), path.join(beside, 'TRADEMARKS.txt'));
  fs.copyFileSync(path.join(ROOT, 'docs', 'PLUGIN-EXCEPTION.md'), path.join(beside, 'PLUGIN-EXCEPTION.txt'));
  for (const b of app.beside || []) if (fs.existsSync(path.join(app.dir, b.from))) fs.copyFileSync(path.join(app.dir, b.from), path.join(beside, b.to));
  if (app.manual && fs.existsSync(path.join(app.dir, app.manual))) fs.copyFileSync(path.join(app.dir, app.manual), path.join(beside, path.basename(app.manual)));
  return { base, st, shell, res, beside };
}

const mimeOf = (ext) => `application/x-kitchen-${ext.replace(/^\./, '').toLowerCase()}`;
/** Info.plist entries for Finder: CFBundleDocumentTypes (open with this app, document icon) and the UTIs. */
function macDocumentTypes(app) {
  const types = app.fileTypes || []; if (!types.length) return {};
  const uti = (ext) => ext === 'uitheme' ? 'io.github.notomm.kitchen.uitheme' : `io.github.notomm.${app.id}.${ext}`;
  const decl = (t) => ({ UTTypeIdentifier: uti(t.ext), UTTypeDescription: t.name, UTTypeConformsTo: ['public.data', 'public.content'],
    UTTypeIconFile: `${t.ext}.icns`, UTTypeTagSpecification: { 'public.filename-extension': [t.ext], 'public.mime-type': mimeOf(t.ext) } });
  return {
    CFBundleDocumentTypes: types.map((t) => ({ CFBundleTypeName: t.name, CFBundleTypeRole: t.role || 'Editor', LSHandlerRank: t.ext === 'uitheme' ? 'Alternate' : 'Owner',
      LSItemContentTypes: [uti(t.ext)], CFBundleTypeExtensions: [t.ext], CFBundleTypeIconFile: `${t.ext}.icns` })),
    // a program owns (exports) its project type; the theme type is shared: the Manager exports it, the programs import it
    UTExportedTypeDeclarations: types.filter((t) => t.ext !== 'uitheme' || app.id === 'kitchen-suite-manager').map(decl),
    UTImportedTypeDeclarations: types.filter((t) => t.ext === 'uitheme' && app.id !== 'kitchen-suite-manager').map(decl),
  };
}

function config(app, s) {
  const icons = path.join(CORE_DIR, 'branding', app.id);
  // release file names have no spaces (GitHub turns them into dots): "Kitchen-Suite-Manager-1.0.0-…"
  const file = app.name.replace(/ /g, '-');
  const art = (os) => `${file}-\${version}-${os}-\${arch}.\${ext}`;
  return {
    appId: `io.github.notomm.${app.id}`,
    productName: app.name,
    executableName: app.name,
    copyright: `© ${new Date().getFullYear()} Tommaso Monaco · GPL-3.0-or-later`,
    electronVersion: ELECTRON_VERSION,
    asar: false,
    npmRebuild: false,
    // the Linux .deb (and the AppImage's desktop entry) need a home page and a maintainer
    extraMetadata: { homepage: 'https://github.com/notomm/kitchen-suite', author: { name: 'The Kitchen Suite contributors', email: 'notomm@users.noreply.github.com' } },
    directories: { app: s.shell, output: path.join(s.base, 'out'), buildResources: path.join(s.st, 'build') },
    files: ['**/*'],
    // License, readme and manual sit beside the executable on Windows and Linux. On macOS loose files in
    // Spatula.app/Contents/ break code signing ("code object is not signed at all"), so there they go in Resources.
    extraResources: [{ from: s.res, to: '.', filter: ['**/*'] }, ...(host.os === 'macos' ? [{ from: s.beside, to: '.', filter: ['**/*'] }] : [])],
    extraFiles: host.os === 'macos' ? [] : [{ from: s.beside, to: '.', filter: ['**/*'] }],
    // Windows (NSIS ProgIDs + DefaultIcon) and Linux (.desktop MimeType= + MIME XML in the .deb). On macOS the
    // document types come from macDocumentTypes() below, which also declares the UTIs Finder needs.
    fileAssociations: host.os === 'macos' ? [] : (app.fileTypes || []).map((t) => ({ ext: t.ext, name: t.name, role: t.role || 'Editor', description: t.name, mimeType: mimeOf(t.ext) })),
    publish: null,
    win: {
      target: dirOnly ? ['dir'] : [{ target: 'zip', arch: ['x64'] }, { target: 'nsis', arch: ['x64'] }],
      icon: path.join(icons, 'icon.ico'), artifactName: art('windows'),
    },
    nsis: { oneClick: true, perMachine: false, allowElevation: false, artifactName: `${file}-\${version}-windows-\${arch}-setup.\${ext}`,
      shortcutName: app.name, createDesktopShortcut: false, createStartMenuShortcut: true, deleteAppDataOnUninstall: false },
    mac: {
      target: dirOnly ? ['dir'] : [{ target: 'dmg', arch: [process.arch === 'x64' ? 'x64' : 'arm64'] }, { target: 'zip', arch: [process.arch === 'x64' ? 'x64' : 'arm64'] }],
      icon: path.join(icons, 'icon-1024.png'), category: 'public.app-category.developer-tools',
      identity: '-', hardenedRuntime: false, gatekeeperAssess: false, artifactName: art('macos'),
      extendInfo: { ...macDocumentTypes(app), NSMicrophoneUsageDescription: `${app.name} can record from your microphone when you ask it to.`, NSCameraUsageDescription: `${app.name} can use your camera when you ask it to (for example motion capture).` },
    },
    dmg: { artifactName: art('macos') },
    linux: {
      target: dirOnly ? ['dir'] : ['AppImage', 'tar.gz', 'deb'],
      icon: path.join(icons, 'icon-1024.png'), category: app.linuxCategory || 'Development', executableName: app.id,
      maintainer: 'Kitchen Suite contributors <notomm@users.noreply.github.com>', synopsis: app.description, description: app.description,
      // a fixed "x64": electron-builder would call it amd64 in the .deb and x86_64 in the AppImage, which the update check
      // and the download page don't expect (tools/release/lib.mjs)
      artifactName: `${file}-\${version}-linux-x64.\${ext}`, desktop: { entry: { StartupWMClass: app.name } },
    },
  };
}

const builder = require('electron-builder');
for (const id of ids) {
  const app = loadApp(id);
  console.log(`\n=== ${app.name} ${app.version} → ${host.key}${dirOnly ? ' (folder only)' : ''}`);
  const s = stage(app);
  const P = builder.Platform[{ windows: 'WINDOWS', macos: 'MAC', linux: 'LINUX' }[host.os]];
  await builder.build({ targets: P.createTarget(), config: config(app, s), projectDir: s.shell, publish: 'never' });
  const out = path.join(s.base, 'out');
  console.log('built:', fs.readdirSync(out).filter((f) => !/\.(yml|yaml|blockmap)$/.test(f) || f === 'latest.yml').join(', '));
}
