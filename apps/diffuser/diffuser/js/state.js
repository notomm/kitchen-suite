// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Shared state and a tiny event bus. Modules talk through events so the timeline,
// the viewport, the panels and the file code never import each other's internals.
import { bridge } from './bridge.js';
import { debounce } from './ui.js';

export const APP = { name: 'Diffuser', id: 'diffuser', version: '1.0.0-beta.12', short: '1.0.0-beta.12', accent: '#b257bc', ext: '.dfsr' };

const handlers = {};
export const bus = {
  on(ev, fn) { (handlers[ev] ||= []).push(fn); return () => { handlers[ev] = handlers[ev].filter((f) => f !== fn); }; },
  emit(ev, data) { (handlers[ev] || []).slice().forEach((f) => { try { f(data); } catch (e) { console.error(ev, e); } }); },
};

// Editor state that is NOT part of the document (not saved, not undone).
export const S = {
  sel: [],            // selected node ids (last = active)
  time: 0,            // playhead, seconds
  playing: 0,         // 0 stopped, 1 forward, -1 backward
  anim: null,         // id of the animation shown in the timeline
  keySel: [],         // selected keys: [{track, index}]
  trackSel: null,     // selected track id
  workspace: 'layout',
};

// Settings: SET in memory, setSetting() persists (debounced) to DiffuserData\settings.json.
export const DEFAULT_SETTINGS = {
  showStart: true, reopenLayout: true, autosaveSec: 30, advanced: false,
  navStyle: 'whisk', startView: 'persp', grid: true, msaa: true,
  theme: null, myThemes: [], workspaces: null, activeWorkspace: 'layout', recent: [],
  blenderPath: '', tourDone: false, plugins: {}, timelineNames: 250, autoKey: false, keyAnimated: true,
  snapAnim: true, animStep: 0.1, showFps: false, quickDir: '', nodeStyle: 'diffuser', defaultTarget: 'godot',
};
export const SET = { ...DEFAULT_SETTINGS };
const persist = debounce(() => bridge.writeJSON('settings.json', SET), 400);
export async function loadSettings() {
  const s = await bridge.readJSON('settings.json', {});
  Object.assign(SET, DEFAULT_SETTINGS, s || {});
}
export function setSetting(k, v) { SET[k] = v; persist(); bus.emit('settings', k); }
export function flushSettings() { return bridge.writeJSON('settings.json', SET); }
