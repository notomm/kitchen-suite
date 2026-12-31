// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Kitchen Suite Manager: catalog, installer (Linux AppImage path, which runs on every OS) and backups.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const core = require('../../../packages/suite-core');
const catalog = require('../app/core/catalog'), installer = require('../app/core/installer'), backup = require('../app/core/backup');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ksm-'));
const rel = (tag, names) => ({ tag_name: tag, html_url: `https://github.com/notomm/kitchen-suite/releases/tag/${tag}`, assets: names.map((n) => ({ name: n, browser_download_url: `https://github.com/notomm/kitchen-suite/releases/download/${tag}/${n}`, size: 4 })) });

test('catalog: per-channel latest, exact versions for Repair, offline keeps the last list', async () => {
  const releases = [rel('v1.1.0-beta.1', ['Pan-1.1.0-beta.1-linux-x64.AppImage']), rel('v1.0.0', ['Pan-1.0.0-linux-x64.AppImage', 'Kitchen-Suite-Manager-1.0.0-linux-x64.AppImage'])];
  const cacheFile = path.join(tmp(), 'c.json');
  let online = true;
  const c = catalog.create({ cacheFile, updates: core.updates, fetchImpl: async (u) => { if (!online) throw new Error('offline'); return { ok: true, json: async () => (u.includes('releases') ? releases : { apps: [{ id: 'pan', name: 'Pan' }, { id: 'kitchen-suite-manager', name: 'Kitchen Suite Manager' }] }) }; } });
  const cat = await c.load({ force: true });
  assert.deepEqual(cat.apps.map((a) => a.id), ['pan']);                       // the Manager does not list itself
  const pan = cat.apps[0];
  assert.equal(c.latest(cat, pan, 'beta', 'linux-x64').version, '1.1.0-beta.1');
  assert.equal(c.latest(cat, pan, 'stable', 'linux-x64').version, '1.0.0');
  assert.equal(c.latest(cat, pan, 'stable', 'windows-x64'), null);
  assert.equal(c.exact(cat, pan, '1.0.0', 'linux-x64').asset.name, 'Pan-1.0.0-linux-x64.AppImage');
  // Windows and macOS: the Manager unpacks the portable .zip, never the -setup.exe or the .dmg the programs' own updater uses
  const win = await catalog.create({ cacheFile: path.join(tmp(), 'w.json'), updates: core.updates, fetchImpl: async (u) => ({ ok: true, json: async () => (u.includes('releases') ? [rel('v1.2.0', ['Pan-1.2.0-windows-x64-setup.exe', 'Pan-1.2.0-windows-x64.zip', 'Pan-1.2.0-macos-arm64.dmg', 'Pan-1.2.0-macos-arm64.zip'])] : { apps: [{ id: 'pan', name: 'Pan' }] }) }) }).load({ force: true });
  assert.equal(c.latest(win, win.apps[0], 'stable', 'windows-x64').asset.name, 'Pan-1.2.0-windows-x64.zip');
  assert.equal(c.latest(win, win.apps[0], 'stable', 'macos-arm64').asset.name, 'Pan-1.2.0-macos-arm64.zip');
  assert.equal(c.exact(win, win.apps[0], '1.2.0', 'windows-x64').asset.name, 'Pan-1.2.0-windows-x64.zip');
  online = false; const off = await c.load({ force: true });
  assert.equal(off.online, false); assert.equal(off.apps[0].id, 'pan');
});

test('catalog: Recipe shows once its repository is public, and is remembered offline', async () => {
  let answer = 404;
  const c = catalog.create({ cacheFile: path.join(tmp(), 'r.json'), updates: core.updates, fetchImpl: async (u) => {
    if (!u.includes('/recipe/')) return { ok: true, json: async () => (u.includes('releases') ? [] : { apps: [] }) };
    if (answer === 'offline') throw new Error('offline');
    return Array.isArray(answer) ? { ok: true, json: async () => answer } : { ok: false, status: answer };
  } });
  assert.equal((await c.load({ force: true })).recipe, null);
  answer = []; assert.deepEqual((await c.load({ force: true })).recipe, { url: 'https://github.com/notomm/recipe', version: null });
  answer = [{ tag_name: 'v0.7.0', draft: true }, { tag_name: 'v0.6.0' }];
  const out = { url: 'https://github.com/notomm/recipe/releases/tag/v0.6.0', version: '0.6.0' };
  assert.deepEqual((await c.load({ force: true })).recipe, out);
  answer = 'offline'; assert.deepEqual((await c.load({ force: true })).recipe, out);
});

test('installer: AppImage install, verify, uninstall (what the Manager installed only)', async () => {
  const hubDir = tmp(), folder = tmp(), trashed = [];
  const i = installer.create({ hubDir, tempDir: tmp(), plat: 'linux', shell: { trashItem: async (p) => { trashed.push(p); fs.rmSync(p, { force: true }); } },
    download: async (a, dest, o) => { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, '#!/bin/sh\n'); o.onProgress(1); return dest; } });
  const progress = [];
  const e = await i.install({ id: 'pan', name: 'Pan' }, { version: '1.0.0', asset: { name: 'Pan-1.0.0-linux-x64.AppImage', url: 'https://github.com/x', size: 10 } }, folder, (p, ph) => progress.push(ph));
  assert.equal(e.exe, path.join(folder, 'Pan.AppImage')); if (process.platform !== 'win32') assert.ok(fs.statSync(e.exe).mode & 0o100); // Windows has no exec bit
  assert.ok(progress.includes('download') && progress.at(-1) === 'done');
  assert.equal(i.read().pan.version, '1.0.0');
  assert.ok(i.verify(e).ok);
  await assert.rejects(i.install({ id: 'pan', name: 'Pan' }, { version: '1', asset: { name: 'Pan-1-linux-x64.deb', url: 'https://github.com/x' } }, folder), /AppImage/);
  assert.deepEqual(await i.uninstall({ id: 'pan', name: 'Pan' }), { ok: true, how: 'removed' });
  assert.deepEqual(trashed, [e.exe]); assert.equal(i.read().pan, undefined);
  // a .deb installed by hand is not removed by the Manager
  const r = await i.uninstall({ id: 'spatula', name: 'Spatula' }, { exe: '/opt/Spatula/spatula' });
  assert.equal(r.ok, false); assert.match(r.why, /software centre/);
  assert.equal(installer.layout('Pan', 'C:\\K', 'win32').exe.endsWith('Pan.exe'), true);
  assert.ok((await installer.diskUsage(folder)) >= 0);
});

test('backup: settings and themes in, secrets and plug-ins out, restore puts them back', () => {
  const hubDir = tmp(), pan = tmp(), whisk = tmp();
  fs.writeFileSync(path.join(hubDir, 'settings.json'), '{"theme":{"name":"Pan Light"}}');
  fs.writeFileSync(path.join(pan, 'settings.json'), '{"a":1}'); fs.writeFileSync(path.join(pan, 'mcp.json'), '{"token":"secret"}');
  fs.mkdirSync(path.join(pan, 'plugins')); fs.writeFileSync(path.join(pan, 'plugins', 'x.json'), '{}');
  fs.mkdirSync(path.join(whisk, 'themes')); fs.writeFileSync(path.join(whisk, 'themes', 'mine.uitheme'), '{}');
  const b = backup.backup({ hubDir, dataDirs: { pan, whisk }, zip: core.zip, version: 'test' });
  const names = [...backup.inspect(b.data, core.zip).files.keys()];
  assert.ok(names.includes('suite/settings.json') && names.includes('apps/pan/settings.json') && names.includes('apps/whisk/themes/mine.uitheme'));
  assert.ok(!names.some((n) => /mcp\.json|plugins\//.test(n)));
  fs.rmSync(path.join(pan, 'settings.json'));
  assert.equal(backup.restore(b.data, { hubDir, dataDirs: { pan, whisk }, zip: core.zip }), 3);
  assert.equal(fs.readFileSync(path.join(pan, 'settings.json'), 'utf8'), '{"a":1}');
  assert.throws(() => backup.inspect(core.zip.write([{ name: 'x.txt', data: 'x' }]), core.zip), /not a Kitchen Suite backup/);
});

test('catalog: a program in development is marked, so the Manager can hide it until it is out', async () => {
  const c = catalog.create({ cacheFile: path.join(tmp(), 'd.json'), updates: core.updates, fetchImpl: async (u) => ({ ok: true, json: async () => (u.includes('releases') ? [] : { apps: [{ id: 'ladle', name: 'Ladle', in_development: true }, { id: 'pan', name: 'Pan' }] }) }) });
  const cat = await c.load({ force: true }), of = (id) => cat.apps.find((a) => a.id === id); assert.equal(of('ladle').inDevelopment, true); assert.equal(of('pan').inDevelopment, false);
});

test('installed: another copy that ran last does not decide the version', () => {
  const { find } = require('../app/core/installed'), W = 'C:\\Kitchen Suite\\Spatula\\Spatula.exe', OLD = 'C:\\Desktop\\Spatula 1.35 beta\\Spatula.exe';
  const m = { spatula: { id: 'spatula', version: '1.0.0-beta.8', exe: W, path: 'C:\\Kitchen Suite\\Spatula', installed: '2026-12-30T13:00:00Z' } };
  const old = { id: 'spatula', version: '1.35.0-beta', exe: OLD, updated: '2026-12-31T00:00:00Z' }, o = { plat: 'win32', exists: () => true, versionOf: () => null };
  assert.equal(find([old], m, o).spatula.version, '1.0.0-beta.8');
  assert.equal(find([old], m, o).spatula.exe, W);
  assert.equal(find([{ ...old, channel: 'beta' }], m, o).spatula.version, '1.0.0-beta.8');
  assert.deepEqual(find([old], {}, o), {}, 'a copy from before the suite is not followed, so Install is offered');
  // the installed program updated itself: it spoke last, in the same place
  const self = { id: 'spatula', version: '1.0.0-beta.9', channel: 'beta', exe: W.toLowerCase(), updated: '2026-12-31T00:00:00Z' };
  assert.equal(find([self], m, o).spatula.version, '1.0.0-beta.9');
  assert.equal(find([{ ...self, version: '1.0.0-beta.7', updated: '2026-12-29T00:00:00Z' }], m, o).spatula.version, '1.0.0-beta.8');
  // the program's own files have the last word
  assert.equal(find([old], m, { ...o, versionOf: () => '1.0.0-beta.9' }).spatula.version, '1.0.0-beta.9');
  const by = find([{ ...self, folder: 'x' }], {}, o).spatula; assert.equal(by.by, 'self'); assert.equal(by.version, '1.0.0-beta.9');
});
