// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const i18n = require('../src/i18n');
const zip = require('../src/savefile/zip');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kitchen-i18n-'));
const pack = (locale, common = { 'prefs.done': 'Fatto' }) => ({
  'manifest.json': JSON.stringify({ format: 'kitchen-lang', locale, version: '1.0.0', draft: true, files: ['ui/common.json', 'manuals/whisk.html'], completion: { overall: 50 } }),
  'ui/common.json': JSON.stringify(common), 'manuals/whisk.html': '<section data-chapter="start"><h2>1. Per iniziare</h2><p>Ciao</p></section>' });
const res = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (h) => (h === 'content-length' ? String(Buffer.byteLength(body)) : null) },
  json: async () => JSON.parse(String(body)), body: { getReader: () => { let done = false; return { read: async () => (done ? { done: true } : (done = true, { done: false, value: Buffer.from(body) })) }; } } });
const fakeGitHub = ({ withRelease }) => async (url) => {
  if (url.endsWith('/suite-manifest.json')) return res(JSON.stringify({ languages: [{ locale: 'it', native: 'Italiano', version: '1.0.0', completion: { overall: 50 }, size: 100 }] }));
  if (url.startsWith('https://api.github.com/')) return res(JSON.stringify(withRelease ? [{ tag_name: 'v1.0.0', assets: [{ name: 'kitchen-lang-it.zip', size: 1, browser_download_url: 'https://github.com/x/kitchen-lang-it.zip' }] }] : []));
  if (url === 'https://github.com/x/kitchen-lang-it.zip') return res(zip.write(Object.entries(pack('it')).map(([name, data]) => ({ name, data }))));
  const m = /i18n\/it\/(.+)$/.exec(url); if (m) return res(pack('it')[m[1]]);
  return res('', 404);
};

test('i18n: system locale matching and the built-in language', () => {
  assert.equal(i18n.match('it-IT'), 'it'); assert.equal(i18n.match('zh-Hans-CN'), 'zh-CN'); assert.equal(i18n.match('zh-TW'), null);
  assert.equal(i18n.match('ar-EG'), 'ar'); assert.equal(i18n.match('pt-BR'), 'pt-BR'); assert.equal(i18n.match('pt-PT'), 'pt-BR'); assert.equal(i18n.match('nl-NL'), null);
  assert.equal(i18n.localeInfo('ar').dir, 'rtl');
  const hub = tmp();
  assert.deepEqual(i18n.chosen({ hubDir: hub, id: 'pan' }), { locale: null, scope: null });   // first start: nothing chosen
  const s = i18n.strings({ hubDir: hub, id: 'pan' });
  assert.equal(s.locale, 'en'); assert.equal(s.en.common['prefs.done'], 'Done'); assert.deepEqual(s.tr, {});
});

test('i18n: choices per program and for the whole suite', () => {
  const hub = tmp();
  i18n.choose({ hubDir: hub, id: 'pan', locale: 'it' });
  assert.deepEqual(i18n.chosen({ hubDir: hub, id: 'pan' }), { locale: 'it', scope: 'app' });
  assert.deepEqual(i18n.chosen({ hubDir: hub, id: 'whisk' }), { locale: 'it', scope: 'suite' });   // the first choice becomes the default
  i18n.choose({ hubDir: hub, id: 'whisk', locale: 'de' });
  i18n.choose({ hubDir: hub, id: 'kitchen-suite-manager', locale: 'fr', scope: 'suite', clearApps: true });   // "Apply language to entire suite"
  assert.equal(i18n.chosen({ hubDir: hub, id: 'pan' }).locale, 'fr'); assert.equal(i18n.chosen({ hubDir: hub, id: 'whisk' }).locale, 'fr');
  assert.throws(() => i18n.choose({ hubDir: hub, id: 'pan', locale: 'xx' }));
  // the other suite settings (updates, theme) are kept
  const f = path.join(hub, 'settings.json'); const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.updates = { channel: 'beta' }; fs.writeFileSync(f, JSON.stringify(j));
  i18n.choose({ hubDir: hub, id: 'pan', locale: 'it' }); assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).updates.channel, 'beta');
});

test('i18n: a chosen pack that is not installed falls back to English and says so', () => {
  const hub = tmp(); i18n.choose({ hubDir: hub, id: 'pan', locale: 'ja' });
  const s = i18n.strings({ hubDir: hub, id: 'pan' });
  assert.equal(s.locale, 'en'); assert.equal(s.missing, 'ja');
});

test('i18n: install from the repository (no release yet), use, manual chapters, uninstall rules', async () => {
  const hub = tmp(), fetchImpl = fakeGitHub({ withRelease: false });
  const av = await i18n.available({ hubDir: hub, fetchImpl });
  assert.equal(av.ok, true); assert.equal(av.packs[0].source, 'repo'); assert.equal(av.packs[0].native, 'Italiano');
  const r = await i18n.install({ hubDir: hub, locale: 'it', fetchImpl }); assert.equal(r.ok, true);
  assert.ok(i18n.installed({ hubDir: hub }).some((p) => p.locale === 'it'));
  i18n.choose({ hubDir: hub, id: 'whisk', locale: 'it' });
  const s = i18n.strings({ hubDir: hub, id: 'whisk' }); assert.equal(s.locale, 'it'); assert.equal(s.tr.common['prefs.done'], 'Fatto'); assert.equal(s.draft, true);
  assert.match(i18n.manual({ hubDir: hub, id: 'whisk' }).html, /Per iniziare/);
  assert.equal(i18n.uninstall({ hubDir: hub, locale: 'it', inUse: i18n.inUse({ hubDir: hub }) }).ok, false);   // in use
  assert.equal(i18n.uninstall({ hubDir: hub, locale: 'en' }).ok, false);   // built in
  i18n.choose({ hubDir: hub, id: 'whisk', locale: 'en', scope: 'suite', clearApps: true });
  assert.equal(i18n.uninstall({ hubDir: hub, locale: 'it', inUse: i18n.inUse({ hubDir: hub }) }).ok, true);
  assert.ok(!i18n.isInstalled({ hubDir: hub, locale: 'it' }));
});

test('i18n: install the release zip when a release has it; offline keeps the last list; bad packs are refused', async () => {
  const hub = tmp(), fetchImpl = fakeGitHub({ withRelease: true });
  const av = await i18n.available({ hubDir: hub, fetchImpl }); assert.equal(av.packs[0].source, 'release');
  assert.equal((await i18n.install({ hubDir: hub, locale: 'it', fetchImpl })).ok, true);
  const off = await i18n.available({ hubDir: hub, force: true, fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(off.offline, true); assert.equal(off.packs.length, 1);
  // a pack with an unexpected file, or for another language, is refused
  const bad = path.join(hub, 'bad.zip');
  fs.writeFileSync(bad, zip.write([{ name: 'manifest.json', data: JSON.stringify({ format: 'kitchen-lang', locale: 'de' }) }, { name: 'run.exe', data: 'x' }]));
  assert.throws(() => i18n.installFile({ hubDir: hub, file: bad }), /unexpected file/);
  await assert.rejects(i18n.install({ hubDir: hub, locale: 'de', pack: { source: 'repo', url: 'https://evil.example/manifest.json' }, fetchImpl }), /GitHub only/);
});
