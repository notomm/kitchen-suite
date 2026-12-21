// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - plugin loader. A plugin is a folder in WhiskData/plugins/<id>/ with plugin.json + an ES module (main.js)
// that exports activate(whisk). See the manual, chapter "Plugins", for the API.
export const PLUGINS = { list: [], menu: [], panels: [] };
export async function loadPlugins(makeApi, toast) {
  const W = window.whisk; if (!W || !W.pluginsList) return; let list = [];
  try { list = await W.pluginsList(); } catch (e) { console.error(e); } PLUGINS.list = list;
  for (const p of list) { if (!p.enabled) { p.status = 'disabled'; continue; }
    try { const mod = await import(`/plugins/${encodeURIComponent(p.id)}/${p.main}?v=${p.mtime || 0}`); const fn = mod.activate || mod.default;
      if (typeof fn !== 'function') throw new Error('main file has no activate(whisk) export'); await fn(makeApi(p)); p.status = 'active'; }
    catch (e) { console.error('plugin', p.id, e); p.status = 'error: ' + e.message; toast && toast('Plugin "' + p.name + '" could not start: ' + e.message, 'warn'); } }
}
