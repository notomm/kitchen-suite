// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The desktop bridge (window.spatula, from preload.js). When Spatula's page runs in a normal browser (development, manual
// screenshots) NATIVE is null and settings live in localStorage, files are downloaded instead of written.
export const NATIVE = window.spatula || null;
export const SET = {};
const LS = 'spatula-settings';
export async function loadSettings() {
  let o = {}; try { o = NATIVE ? await NATIVE.getSettings() : JSON.parse(localStorage.getItem(LS) || '{}'); } catch { o = {}; }
  for (const k of Object.keys(SET)) delete SET[k]; Object.assign(SET, o || {}); return SET;
}
const listeners = new Set();
export const onSetting = (f) => { listeners.add(f); return () => listeners.delete(f); };
export async function setSetting(k, v) {
  SET[k] = v; listeners.forEach(f => { try { f(k, v); } catch { } });
  try { if (NATIVE) await NATIVE.setSettings({ [k]: v }); else localStorage.setItem(LS, JSON.stringify(SET)); } catch { }
}
export async function info() {
  if (NATIVE) return NATIVE.info();
  return { version: '1.0.0-beta.12', platform: 'browser', packaged: false, exe: '', data: '(browser storage)', firstRun: !localStorage.getItem('spatula-first'), mcp: null };
}
