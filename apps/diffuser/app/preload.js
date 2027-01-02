// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The one bridge object the page gets: window.diffuser (guide §4). Only the calls
// the page needs, nothing else from Node.
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch) => (fn) => ipcRenderer.on(ch, (_e, d) => fn(d));
const pkgVersion = (() => { try { return process.argv.find((a) => a.startsWith('--diffuser-version='))?.split('=')[1]; } catch { return null; } })();

contextBridge.exposeInMainWorld('diffuser', {
  version: pkgVersion || '1.0.0-beta.13',
  platform: process.platform,
  openDialog: inv('open-dialog'), saveDialog: inv('save-dialog'), folderDialog: inv('folder-dialog'),
  readFile: inv('read-file'), exists: inv('exists'), writeFile: inv('write-file'),
  readData: inv('read-data'), writeData: inv('write-data'), readDataBin: inv('read-data-bin'), writeDataBin: inv('write-data-bin'), removeData: inv('remove-data'),
  dataDir: inv('data-dir'), showInFolder: inv('show-in-folder'), openPath: inv('open-path'), openExternal: inv('open-external'), openDataFolder: inv('open-data-folder'), openManualPdf: inv('open-manual-pdf'),
  desktopShortcut: inv('desktop-shortcut'), hasDesktopShortcut: inv('has-desktop-shortcut'), fileAssociation: inv('file-association'),
  luxInfo: inv('lux-info'), luxRender: inv('lux-render'), luxStop: inv('lux-stop'), luxEnd: inv('lux-end'), onLuxProgress: on('lux-progress'),
  ffInfo: inv('ff-info'), ffStart: inv('ff-start'), ffFrame: inv('ff-frame'), ffFinish: inv('ff-finish'), ffAbort: inv('ff-abort'),
  gsFetch: inv('gs-fetch'),
  findBlender: inv('find-blender'), setBlender: inv('set-blender'), blenderConvert: inv('blender-convert'), blenderRun: inv('blender-run'), blenderCheck: inv('blender-check'), blenderStop: inv('blender-stop'), onBlenderProgress: on('blender-progress'), mkdir: inv('mkdir'),
  startupFiles: inv('startup-files'), closeNow: inv('close-now'), setTitle: inv('set-title'), toggleDevTools: inv('toggle-devtools'),
  onCloseRequest: on('close-request'), onOpenPaths: on('open-paths'),
  mcpInfo: inv('mcp-info'), mcpEnable: inv('mcp-enable'), mcpTools: (t) => ipcRenderer.send('mcp-tools', t),
  onMcpCall: on('mcp-call'), mcpReply: (id, result) => ipcRenderer.send('mcp-reply', { id, result }),
  matList: inv('mat-list'), matRead: inv('mat-read'), matWrite: inv('mat-write'), matDelete: inv('mat-delete'), matFolder: inv('mat-folder'),
  listPlugins: inv('list-plugins'), installPlugin: inv('install-plugin'), openPluginsFolder: inv('open-plugins-folder'),
  pathForFile: (f) => { try { return webUtils.getPathForFile(f); } catch { return ''; } },
});

// window.kitchen: the suite-wide calls from packages/suite-core, the same in every program.
// --- kitchen bridge: begin ---
{ const { contextBridge: cb, ipcRenderer: ir } = require('electron'); const k = (ch) => (...a) => ir.invoke(ch, ...a);
  cb.exposeInMainWorld('kitchen', { info: k('kitchen:info'), desktopShortcut: k('kitchen:desktopShortcut'), associateFiles: k('kitchen:associateFiles'),
    findBlender: k('kitchen:findBlender'), packProject: k('kitchen:package:pack'), unpackProject: k('kitchen:package:unpack'), packageInfo: k('kitchen:package:info'),
    openIssue: k('kitchen:openIssue'), openRepo: k('kitchen:openRepo'), claudeDesktop: k('kitchen:claude:desktop'),
    plugins: { install: k('kitchen:plugins:install'), remove: k('kitchen:plugins:remove'), openFolder: k('kitchen:plugins:openFolder'), list: k('kitchen:plugins:list'),
      setEnabled: k('kitchen:plugins:setEnabled'), official: k('kitchen:plugins:official'), installOfficial: k('kitchen:plugins:installOfficial') },
    updates: { check: k('kitchen:updates:check'), settings: k('kitchen:updates:settings'), skip: k('kitchen:updates:skip'), install: k('kitchen:updates:install'), open: k('kitchen:updates:open'),
      onProgress: (fn) => { const h = (_e, p) => fn(p); ir.on('kitchen:updates:progress', h); return () => ir.removeListener('kitchen:updates:progress', h); } },
    themes: { presets: k('kitchen:themes:presets'), suite: k('kitchen:themes:suite') }, hub: { recent: k('kitchen:hub:recent') },
    job: { get: () => ir.invoke('kitchen:job:get').catch(() => null), write: k('kitchen:job:write'), read: k('kitchen:job:read'), progress: k('kitchen:job:progress'), done: k('kitchen:job:done'), fail: k('kitchen:job:fail') },
    i18n: { strings: k('kitchen:i18n:strings'), manual: k('kitchen:i18n:manual'), state: k('kitchen:i18n:state'), available: k('kitchen:i18n:available'), install: k('kitchen:i18n:install'),
      installFile: k('kitchen:i18n:installFile'), uninstall: k('kitchen:i18n:uninstall'), choose: k('kitchen:i18n:choose'), restart: k('kitchen:i18n:restart'),
      onProgress: (fn) => { const h = (_e, p) => fn(p); ir.on('kitchen:i18n:progress', h); return () => ir.removeListener('kitchen:i18n:progress', h); } } }); }
// --- kitchen bridge: end ---
