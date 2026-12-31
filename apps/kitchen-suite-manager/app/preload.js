// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The bridge between the Manager's window and the desktop app (window.manager), plus the shared window.kitchen.
const { contextBridge, ipcRenderer } = require('electron');
const k = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch) => (fn) => { const h = (_e, ...a) => fn(...a); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };
contextBridge.exposeInMainWorld('manager', {
  state: k('mgr:state'), settings: k('mgr:settings'), chooseFolder: k('mgr:chooseFolder'), setChannel: k('mgr:setChannel'), setSuiteChecks: k('mgr:setSuiteChecks'),
  diskUsage: k('mgr:diskUsage'), install: k('mgr:install'), uninstall: k('mgr:uninstall'), verify: k('mgr:verify'), launch: k('mgr:launch'), showFolder: k('mgr:showFolder'),
  openRelease: k('mgr:openRelease'), openExternal: k('mgr:openExternal'), showFile: k('mgr:showFile'), recent: k('mgr:recent'),
  plugins: { list: k('mgr:plugins:list'), setEnabled: k('mgr:plugins:setEnabled'), remove: k('mgr:plugins:remove'), openFolder: k('mgr:plugins:openFolder'),
    installFile: k('mgr:plugins:installFile'), official: k('mgr:plugins:official'), installOfficial: k('mgr:plugins:installOfficial') },
  themes: { presets: k('mgr:themes:presets'), apply: k('mgr:themes:apply'), export: k('mgr:themes:export'), import: k('mgr:themes:import') },
  backup: k('mgr:backup'), restorePick: k('mgr:restorePick'), restore: k('mgr:restore'),
  onProgress: on('mgr:progress'), onStateChanged: on('mgr:state-changed'),
});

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
