// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('whisk', {
  userDir: call('userDir'), list: call('list'), readJSON: call('readJSON'), writeJSON: call('writeJSON'), remove: call('remove'),
  saveFile: call('saveFile'), pickFolder: call('pickFolder'), writeAbs: call('writeAbs'), openFile: call('openFile'), openFiles: call('openFiles'), openUserDir: call('openUserDir'),
  mcpInfo: call('mcpInfo'), mcpSet: call('mcpSet'), writeFileAbs: call('writeFileAbs'), readFileAbs: call('readFileAbs'),
  loadPath: call('loadPath'), savePath: call('savePath'), showItem: call('showItem'), startupFiles: call('startupFiles'), setTitle: call('setTitle'),
  blenderInfo: call('blenderInfo'), blenderPick: call('blenderPick'), blenderExport: call('blenderExport'), blenderImport: call('blenderImport'),
  pathForFile: (f) => { try { return webUtils.getPathForFile(f); } catch (e) { return ''; } }, onOpenPaths: (cb) => ipcRenderer.on('open-paths', (e, p) => cb(p)),
  pluginsList: call('pluginsList'), pluginInstall: call('pluginInstall'), pluginRemove: call('pluginRemove'), pluginEnable: call('pluginEnable'), pluginsFolder: call('pluginsFolder'), openManual: call('openManual'),
  desktopShortcut: call('desktopShortcut'), registerFileTypes: call('registerFileTypes'), firstRunDone: call('firstRunDone'), info: call('info'), openDataDir: call('openDataDir'),
  closeNow: call('closeNow'), netGet: call('netGet'), openUrl: call('openUrl'), onCloseRequest: (cb) => ipcRenderer.on('close-request', () => cb()),
  setZoom: (f) => webFrame.setZoomFactor(Math.max(0.6, Math.min(2, +f || 1))),
  onMcpCall: (cb) => ipcRenderer.on('mcp-call', (e, m) => cb(m)), mcpResult: (r) => ipcRenderer.send('mcp-result', r),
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
