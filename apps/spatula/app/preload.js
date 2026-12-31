// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The bridge between Spatula's window and the desktop app (window.spatula). Only these calls exist.
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch) => (cb) => ipcRenderer.on(ch, (e, ...a) => cb(...a));
contextBridge.exposeInMainWorld('spatula', {
  dialog: call('dialog'), readFile: call('readFile'), statFile: call('statFile'), writeFile: call('writeFile'), saveText: call('saveText'), listDir: call('listDir'),
  setTitle: call('setTitle'), showItem: call('showItem'), openPath: call('openPath'), openExternal: call('openExternal'), openDataDir: call('openDataDir'), openManual: call('openManual'),
  info: call('info'), startupFiles: call('startupFiles'), getSettings: call('getSettings'), setSettings: call('setSettings'),
  recoveryWrite: call('recoveryWrite'), recoveryInfo: call('recoveryInfo'), recoveryRead: call('recoveryRead'), recoveryClear: call('recoveryClear'),
  desktopShortcut: call('desktopShortcut'), registerFiles: call('registerFiles'), firstRunDone: call('firstRunDone'),
  modelStatus: call('modelStatus'), modelInstall: call('modelInstall'), modelCancel: call('modelCancel'), modelInstallFile: call('modelInstallFile'), modelRemove: call('modelRemove'), onModelProgress: on('model-progress'),
  faceModelStatus: call('faceModelStatus'), faceModelInstall: call('faceModelInstall'), faceModelInstallFile: call('faceModelInstallFile'), faceModelRemove: call('faceModelRemove'), godotRoot: call('godotRoot'), godotFind: call('godotFind'), lipModelStatus: call('lipModelStatus'), lipModelInstall: call('lipModelInstall'), lipModelInstallFile: call('lipModelInstallFile'), lipModelRemove: call('lipModelRemove'),
  packDownload: call('packDownload'), packCancel: call('packCancel'), packList: call('packList'), packRemove: call('packRemove'), packDir: call('packDir'), libRemove: call('libRemove'), starterPacks: call('starterPacks'), onPackProgress: on('pack-progress'),
  blenderInfo: call('blenderInfo'), blenderPick: call('blenderPick'), blenderConvert: call('blenderConvert'),
  pluginsList: call('pluginsList'), pluginInstall: call('pluginInstall'), pluginRemove: call('pluginRemove'),
  mcpTools: call('mcpTools'), mcpReply: call('mcpReply'), mcpSet: call('mcpSet'), mcpNewToken: call('mcpNewToken'), onMcpCall: on('mcp-call'),
  closeNow: call('closeNow'), onCloseRequest: on('close-request'), onOpenPaths: on('open-paths'),
  pathForFile: (f) => { try { return webUtils.getPathForFile(f); } catch (e) { return ''; } },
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
