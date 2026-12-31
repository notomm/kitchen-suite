#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps suite-manifest.json (what the future launcher reads) in step with the code and the releases.
//
//   node tools/release/update-manifest.mjs                                   refresh names/descriptions/platforms only
//   node tools/release/update-manifest.mjs --tag v0.2.0-beta.1               after a pre-release (beta / rc)
//   node tools/release/update-manifest.mjs --tag v0.2.0                      after a stable release
//
// The release workflow runs it and commits the result to main, so you normally never run it by hand.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, appIds, loadApp } from '../packaging/apps.mjs';
import { channelOf, assetNames } from './lib.mjs';

const FILE = path.join(ROOT, 'suite-manifest.json');
const REPO = process.env.GITHUB_REPOSITORY || 'notomm/kitchen-suite';
const PLATFORMS = ['windows-x64', 'macos-arm64', 'linux-x64'];
const ACCENTS = { whisk: '#56a3c1', pan: '#5ebf56', spatula: '#bfa226', diffuser: '#b257bc', colander: '#bc6f57', ladle: '#9474d6', 'kitchen-suite-manager': '#5665bf' };

const args = process.argv.slice(2);
const tag = args.includes('--tag') ? args[args.indexOf('--tag') + 1] : null;
const channel = tag ? channelOf(tag) : null;
if (tag && !channel) { console.error(`"${tag}" is not a release tag (vX.Y.Z, vX.Y.Z-beta.N or vX.Y.Z-rc.N).`); process.exit(2); }

const man = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
const now = new Date().toISOString();
man.$schema = './docs/schemas/suite-manifest.schema.json';
man.format = 'kitchen-suite-manifest';
man.version = 1;
man.suite = { name: 'Kitchen Suite', repository: REPO, version: JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'release', 'version.json'), 'utf8')).version, releases_api: `https://api.github.com/repos/${REPO}/releases`,
  manifest_url: `https://raw.githubusercontent.com/${REPO}/main/suite-manifest.json`,
  plugins_registry: `https://raw.githubusercontent.com/${REPO}/main/plugins-registry.json`,
  latest_stable_version: null, latest_prerelease_version: null, ...(man.suite || {}) };
man.suite.version = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'release', 'version.json'), 'utf8')).version;
man.suite.plugins_registry = `https://raw.githubusercontent.com/${REPO}/main/plugins-registry.json`;
if (channel === 'stable') man.suite.latest_stable_version = tag.slice(1);
if (channel === 'prerelease') man.suite.latest_prerelease_version = tag.slice(1);
man.updated = now;

const old = new Map((man.apps || []).map((a) => [a.id, a]));
man.apps = appIds().map((id) => {
  const app = loadApp(id), prev = old.get(id) || {};
  const e = {
    id, name: app.name, description: app.description, accent: ACCENTS[id] || null,
    latest_stable_version: prev.latest_stable_version ?? null,
    latest_prerelease_version: prev.latest_prerelease_version ?? null,
    ...(app.inDevelopment ? { in_development: true } : {}),   // not in the release matrices yet: listed, never with downloads
    platforms: app.inDevelopment ? [] : PLATFORMS,
    file_types: (app.fileTypes || []).map((t) => '.' + t.ext),
    releases: { stable: prev.releases?.stable ?? null, prerelease: prev.releases?.prerelease ?? null },
  };
  if (app.inDevelopment) return e;
  if (!tag && e.latest_prerelease_version === null && /-/.test(app.version)) e.latest_prerelease_version = app.version;   // first run: the betas already shipped by hand
  if (channel) {
    const rel = { version: app.version, tag, published: now, url: `https://github.com/${REPO}/releases/tag/${tag}`, assets: assetNames(app.name, app.version) };
    e[`latest_${channel}_version`] = app.version; e.releases[channel] = rel;
  }
  return e;
});

fs.writeFileSync(FILE, JSON.stringify(man, null, 2) + '\n');
console.log(`suite-manifest.json updated${tag ? ` for ${tag} (${channel})` : ''}.`);
