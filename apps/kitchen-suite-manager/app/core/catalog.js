// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// What can be installed: suite-manifest.json (names, descriptions, accents) + GitHub Releases (versions and files
// per channel and computer). Cached on disk, so the Manager shows the last known list offline.
'use strict';
const fs = require('fs');
const path = require('path');

const REPO = 'notomm/kitchen-suite';
const MANIFEST = `https://raw.githubusercontent.com/${REPO}/main/suite-manifest.json`;
const RELEASES = `https://api.github.com/repos/${REPO}/releases?per_page=50`;
// Recipe is a language with its own repository, not a program the Manager installs: it only shows where to get it.
const RECIPE_REPO = 'notomm/recipe';
const RECIPE = `https://api.github.com/repos/${RECIPE_REPO}/releases?per_page=10`;
const TTL = 30 * 60 * 1000;

// Built-in list, used before the first successful download (and offline on a fresh computer).
const BUILTIN = [
  { id: 'whisk', name: 'Whisk', description: 'Low-poly pixel-art 3D modular kits for Godot, Unreal and Blender', accent: '#56a3c1', fileTypes: ['.wsk'] },
  { id: 'pan', name: 'Pan', description: 'Sound effects, voices, creature cries, music (MIDI) and mixing', accent: '#5ebf56', fileTypes: ['.pan'] },
  { id: 'spatula', name: 'Spatula', description: '2D and 3D rigging and animation, motion capture from video', accent: '#bfa226', fileTypes: ['.spat'] },
  { id: 'diffuser', name: 'Diffuser', description: 'Real-time VFX: particles, liquids, gas, path tracing, renders', accent: '#b257bc', fileTypes: ['.dfsr'] },
  { id: 'colander', name: 'Colander', description: 'Zero-AI monkey testing of compiled game and app builds', accent: '#bc6f57', fileTypes: [] },
  { id: 'ladle', name: 'Ladle', description: 'UI, HUD and motion design for games', accent: '#9474d6', fileTypes: ['.ladl'] },
];

function create({ cacheFile, fetchImpl, updates }) {
  const read = () => { try { return JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { return null; } };
  const write = (j) => { try { fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify(j)); } catch { /* fine */ } };
  async function get(url, ms = 8000) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try { const r = await fetchImpl(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Kitchen-Suite-Manager' }, signal: ctl.signal }); if (!r.ok) throw Object.assign(new Error(`GitHub answered ${r.status}`), { status: r.status }); return await r.json(); }
    finally { clearTimeout(t); }
  }

  /** Recipe's newest release → { url, version }, version null while nothing is released, or null while its repository is not public (then the card stays hidden). Without an answer: what was known. */
  async function recipe(before) {
    try {
      const list = (await get((process.env.KITCHEN_UPDATE_TEST && process.env.KITCHEN_RECIPE_URL) || RECIPE)).filter((r) => !r.draft), r = list[0];
      return { url: `https://github.com/${RECIPE_REPO}${r ? `/releases/tag/${encodeURIComponent(r.tag_name)}` : ''}`, version: r ? String(r.tag_name).replace(/^v/, '') : null };
    } catch (e) { return e.status === 404 ? null : before || null; }
  }

  /** → { at, online, why?, recipe, apps: [{ id, name, description, accent, versions: { stable, rc, beta } }] } */
  async function load({ force = false } = {}) {
    const cached = read();
    if (!force && cached && Date.now() - cached.at < TTL) return { ...cached, fromCache: true };
    let manifest = null, releases = null, why = null;
    try { [manifest, releases] = await Promise.all([get(MANIFEST).catch(() => null), get((process.env.KITCHEN_UPDATE_TEST && process.env.KITCHEN_RELEASES_URL) || RELEASES)]); }
    catch (e) { why = e.status === 404 ? 'The Kitchen Suite repository is not public yet, so no downloads are listed.' : 'Offline: showing the last list the Manager saw.'; }
    if (!releases) return cached ? { ...cached, online: false, why } : { at: 0, online: false, why, apps: BUILTIN.map((a) => ({ ...a, versions: {} })), releases: [] };
    const base = (manifest && Array.isArray(manifest.apps) ? manifest.apps : BUILTIN).filter((a) => a.id !== 'kitchen-suite-manager').map((a) => ({ ...(BUILTIN.find((b) => b.id === a.id) || {}), id: a.id, name: a.name, description: a.description, accent: a.accent, fileTypes: a.file_types || a.fileTypes || [], inDevelopment: !!a.in_development }));
    const slim = releases.filter((r) => !r.draft).map((r) => ({ tag_name: r.tag_name, html_url: r.html_url, published_at: r.published_at, body: String(r.body || '').slice(0, 3000),
      assets: (r.assets || []).map((x) => ({ name: x.name, browser_download_url: x.browser_download_url, size: x.size })) }));
    const out = { at: Date.now(), online: true, apps: base, releases: slim, recipe: await recipe(cached && cached.recipe) };
    write(out); return out;
  }

  /** The newest release of one program for a channel and computer → { version, tag, url, asset } or null. */
  function latest(cat, app, channel, key) {
    return updates.pick(cat.releases || [], { name: app.name, version: '0.0.0-0', channel, key, appImage: key.startsWith('linux'), portable: true }) || null;   // the Manager unpacks: never the installer
  }
  /** A specific version (for Repair). */
  function exact(cat, app, version, key) {
    const r = (cat.releases || []).find((x) => String(x.tag_name).replace(/^v/, '') === version); if (!r) return null;
    const want = updates.assetCandidates(app.name, version, key, { appImage: key.startsWith('linux'), portable: true });
    const a = want.map((n) => r.assets.find((x) => x.name === n)).find(Boolean);
    return a ? { version, tag: r.tag_name, url: r.html_url, asset: { name: a.name, url: a.browser_download_url, size: a.size } } : null;
  }
  return { load, latest, exact, BUILTIN };
}
module.exports = { create, BUILTIN, REPO };
