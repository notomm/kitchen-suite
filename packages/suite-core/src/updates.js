// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Godot-style update checks for a single program (docs/UPDATE_CONTRACT.md).
// Each program checks GitHub Releases by itself, so it never needs the Kitchen Suite Manager. The check is
// small (one request, cached for 6 hours), runs after the window is up, and gives up silently when offline.
'use strict';
const fs = require('fs');
const path = require('path');

const REPO = 'notomm/kitchen-suite';
const RELEASES = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
const CACHE_MS = 6 * 3600 * 1000;
const TIMEOUT_MS = 5000;
const CHANNELS = ['stable', 'rc', 'beta'];

/** SemVer order: 1.0.0-beta.2 < 1.0.0-rc.1 < 1.0.0 < 1.0.1. Returns <0, 0 or >0. */
function cmp(a, b) {
  const p = (v) => { const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(String(v).trim()); return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } : null; };
  const x = p(a), y = p(b); if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] - y.n[i];
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? -1 : 0) - (y.pre.length ? -1 : 0);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const s = x.pre[i], t = y.pre[i]; if (s === undefined) return -1; if (t === undefined) return 1;
    const ns = /^\d+$/.test(s), nt = /^\d+$/.test(t);
    if (ns && nt && +s !== +t) return +s - +t; if (ns !== nt) return ns ? -1 : 1; if (s !== t) return s < t ? -1 : 1;
  }
  return 0;
}

/** The channel a version or tag belongs to: 'stable', 'rc', 'beta' (alpha/dev count as beta), or null. */
function channelOfVersion(v) {
  const m = /^v?\d+\.\d+\.\d+(?:-([a-z]+))?/i.exec(String(v || '')); if (!m) return null;
  if (!m[1]) return 'stable'; return m[1].toLowerCase() === 'rc' ? 'rc' : 'beta';
}
/** Which releases a channel may offer: beta gets everything, rc gets rc + stable, stable only stable. */
function accepts(channel, tagChannel) {
  return channel === 'beta' ? !!tagChannel : channel === 'rc' ? tagChannel === 'rc' || tagChannel === 'stable' : tagChannel === 'stable';
}

/** windows-x64, macos-arm64, macos-x64, linux-x64 … (same keys as suite-manifest.json). */
function platformKey(plat = process.platform, arch = process.arch) {
  return `${plat === 'win32' ? 'windows' : plat === 'darwin' ? 'macos' : 'linux'}-${arch}`;
}
/** Asset names, in order of preference, for one app and platform (matches tools/release/lib.mjs and package-app.mjs). */
// portable: only the files the Kitchen Suite Manager can install by unpacking (the .zip on Windows and macOS, the AppImage on Linux)
function assetCandidates(name, version, key, { appImage = !!process.env.APPIMAGE, portable = false } = {}) {
  const b = `${String(name).replace(/ /g, '-')}-${version}-${key}`;   // release files have no spaces
  if (portable) return key.startsWith('linux') ? [`${b}.AppImage`] : [`${b}.zip`];
  if (key.startsWith('windows')) return [`${b}-setup.exe`, `${b}.zip`];
  if (key.startsWith('macos')) return [`${b}.dmg`, `${b}.zip`];
  return appImage ? [`${b}.AppImage`, `${b}.deb`, `${b}.tar.gz`] : [`${b}.deb`, `${b}.AppImage`, `${b}.tar.gz`];
}

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, j) => { try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(j, null, 2)); fs.renameSync(f + '.tmp', f); } catch { /* read-only disk: fine */ } };

/**
 * Settings, from three places (later wins): the defaults, the suite settings the Manager writes
 * (<appData>/Kitchen/settings.json: { updates: { check, channel }, apps: { <id>: { channel } } }) and the
 * program's own <Data>/updates.json ({ check, channel, skip: [versions] }).
 */
function settings({ id, version, dataDir, hubDir }) {
  const suite = hubDir ? readJson(path.join(hubDir, 'settings.json'), {}) : {};
  const own = dataDir ? readJson(path.join(dataDir, 'updates.json'), {}) : {};
  const fromVersion = channelOfVersion(version) || 'stable';
  const s = { check: true, channel: fromVersion, skip: [] };
  if (suite.updates) { if (suite.updates.check === false) s.check = false; if (CHANNELS.includes(suite.updates.channel)) s.channel = suite.updates.channel; }
  const sa = suite.apps && suite.apps[id]; if (sa && CHANNELS.includes(sa.channel)) s.channel = sa.channel;
  if (own.check === false) s.check = false; if (CHANNELS.includes(own.channel)) s.channel = own.channel;
  if (Array.isArray(own.skip)) s.skip = own.skip.map(String);
  return s;
}
function setOwn(dataDir, patch) { const f = path.join(dataDir, 'updates.json'); writeJson(f, { ...readJson(f, {}), ...patch }); }
function skip(dataDir, version) { const f = path.join(dataDir, 'updates.json'), j = readJson(f, {}); j.skip = [...new Set([...(j.skip || []), String(version)])]; writeJson(f, j); }

/** Picks the release to offer from a GitHub "list releases" answer. */
function pick(releases, { name, version, channel, key, skipList = [], appImage, portable = false }) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft) continue;
    const v = String(r.tag_name || '').replace(/^v/, ''), ch = channelOfVersion(v);
    if (!accepts(channel, ch) || cmp(v, version) <= 0 || skipList.includes(v)) continue;
    const want = assetCandidates(name, v, key, { appImage, portable });
    const asset = want.map((n) => (r.assets || []).find((a) => a.name === n)).find(Boolean);
    if (!asset) continue;   // this release doesn't contain this program for this computer
    if (!best || cmp(v, best.version) > 0) best = { version: v, channel: ch, tag: r.tag_name, url: r.html_url, published: r.published_at, notes: String(r.body || '').slice(0, 4000), asset: { name: asset.name, url: asset.browser_download_url, size: asset.size } };
  }
  return best;
}

/**
 * Checks once. Never throws and never waits longer than TIMEOUT_MS.
 * → { status: 'available', ...release } | { status: 'none' } | { status: 'offline' | 'disabled' | 'error', why }
 */
async function check({ id, name, version, dataDir, hubDir, fetchImpl = globalThis.fetch, force = false, now = Date.now(), plat, arch, appImage }) {
  try {
    const s = settings({ id, version, dataDir, hubDir });
    if (!s.check && !force) return { status: 'disabled' };
    const key = platformKey(plat, arch), cacheFile = dataDir && path.join(dataDir, 'update-cache.json');
    let cache = cacheFile ? readJson(cacheFile, null) : null, releases = null;
    if (!force && cache && cache.at && now - cache.at < CACHE_MS && Array.isArray(cache.releases)) releases = cache.releases;
    if (!releases) {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const t = ctl && setTimeout(() => ctl.abort(), TIMEOUT_MS);
      let res;
      try { res = await fetchImpl((process.env.KITCHEN_UPDATE_TEST && process.env.KITCHEN_RELEASES_URL) || RELEASES, { headers: { accept: 'application/vnd.github+json', 'user-agent': `${name}/${version}` }, signal: ctl && ctl.signal }); }
      catch (e) { return { status: 'offline', why: e && e.message }; }
      finally { if (t) clearTimeout(t); }
      if (!res || !res.ok) return { status: 'error', why: `GitHub answered ${res && res.status}` };   // 404 while the repository is private
      const list = await res.json();
      releases = (Array.isArray(list) ? list : []).map((r) => ({ tag_name: r.tag_name, draft: r.draft, prerelease: r.prerelease, html_url: r.html_url, published_at: r.published_at, body: String(r.body || '').slice(0, 4000), assets: (r.assets || []).map((a) => ({ name: a.name, browser_download_url: a.browser_download_url, size: a.size })) }));
      if (cacheFile) writeJson(cacheFile, { at: now, releases });
    }
    const best = pick(releases, { name, version, channel: s.channel, key, skipList: s.skip, appImage });
    return best ? { status: 'available', current: version, channel: s.channel, ...best } : { status: 'none', channel: s.channel };
  } catch (e) { return { status: 'error', why: e && e.message }; }
}

/** Downloads a release asset (GitHub only) to `dest`, reporting progress 0…1. */
async function download(asset, dest, { fetchImpl = globalThis.fetch, onProgress } = {}) {
  const u = new URL(asset.url);
  if (u.protocol !== 'https:' || !/(^|\.)github\.com$|(^|\.)githubusercontent\.com$/.test(u.hostname)) throw new Error('Updates are downloaded from GitHub only.');
  const res = await fetchImpl(asset.url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Download failed (${res.status}).`);
  const total = +(res.headers.get('content-length') || asset.size || 0);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(dest + '.part'); let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    got += value.length; out.write(Buffer.from(value)); if (onProgress && total) onProgress(Math.min(1, got / total));
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  if (asset.size && got !== asset.size) { fs.rmSync(dest + '.part', { force: true }); throw new Error('The download was incomplete. Try again.'); }
  fs.renameSync(dest + '.part', dest);
  return dest;
}

module.exports = { REPO, RELEASES, CHANNELS, cmp, channelOfVersion, accepts, platformKey, assetCandidates, settings, setOwn, skip, pick, check, download };
