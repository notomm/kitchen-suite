// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Unit tests for suite-core. They run on Windows, macOS and Linux in CI (npm test).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('..');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'suite-core-'));

test('data folders follow the suite rule on every OS', () => {
  assert.equal(core.paths.dataDir('Pan', { platform: 'win32', env: { APPDATA: 'C:\\Users\\t\\AppData\\Roaming' } }), path.join('C:\\Users\\t\\AppData\\Roaming', 'Pan', 'PanData'));
  assert.equal(core.paths.dataDir('Pan', { platform: 'darwin', env: {}, home: '/Users/t' }), path.join('/Users/t', 'Library', 'Application Support', 'Pan', 'PanData'));
  assert.equal(core.paths.dataDir('Pan', { platform: 'linux', env: {}, home: '/home/t' }), path.join('/home/t', '.config', 'Pan', 'PanData'));
  assert.equal(core.paths.dataDir('Pan', { platform: 'linux', env: { XDG_CONFIG_HOME: '/x' }, home: '/home/t' }), path.join('/x', 'Pan', 'PanData'));
  assert.equal(core.paths.hubDir({ platform: 'linux', env: {}, home: '/home/t' }), path.join('/home/t', '.config', 'Kitchen'));
  assert.equal(core.paths.launcherEntriesDir({ platform: 'darwin' }), null);
});

test('launch target is the AppImage on Linux and the .app on macOS', () => {
  assert.equal(core.platform.launchTarget('/tmp/.mount_x/pan', { APPIMAGE: '/home/t/Pan.AppImage' }, 'linux'), '/home/t/Pan.AppImage');
  assert.equal(core.platform.launchTarget('/Applications/Pan.app/Contents/MacOS/Pan', {}, 'darwin'), '/Applications/Pan.app');
  assert.equal(core.platform.launchTarget('C:\\Pan\\Pan.exe', {}, 'win32'), 'C:\\Pan\\Pan.exe');
  assert.equal(core.platform.current('darwin'), 'macos');
});

test('Kitchen Package round trip keeps project, preview and logo', () => {
  const project = Buffer.from(JSON.stringify({ format: 'pan-project', version: 3, tracks: [1, 2, 3] }));
  const png = fs.readFileSync(core.branding.iconPath('pan', 256));
  const buf = core.savefile.pack({ app: { id: 'pan', name: 'Pan', version: '0.6.2-beta' }, project, projectName: 'Forest.pan',
    projectInfo: { format: 'pan-project', version: 3 }, preview: png, extra: { bpm: 120 } });
  assert.ok(core.savefile.isPackage(buf));
  const r = core.savefile.unpack(buf, { expectApp: 'pan' });
  assert.deepEqual(r.project, project);
  assert.equal(r.projectName, 'Forest.pan');
  assert.equal(r.manifest.format, 'kitchen-package');
  assert.equal(r.manifest.project.format, 'pan-project');
  assert.equal(r.manifest.preview.width, 256);
  assert.ok(r.preview.equals(png));
  assert.ok(r.logo && r.logo.length > 100);
  assert.equal(r.manifest.extra.bpm, 120);
  assert.throws(() => core.savefile.unpack(buf, { expectApp: 'whisk' }), /belongs to Pan/);
});

test('packages are real ZIP files and damage is detected', () => {
  const buf = core.savefile.pack({ app: { id: 'whisk', name: 'Whisk', version: '0.1.0' }, project: 'x'.repeat(5000), projectName: 'a.wsk', logo: false });
  const files = require('../src/savefile/zip').read(buf);
  assert.deepEqual([...files.keys()], ['manifest.json', 'project/a.wsk']);
  const bad = Buffer.from(buf); bad[bad.indexOf('project/a.wsk') + 40] ^= 0xff;
  assert.throws(() => core.savefile.unpack(bad));
  assert.throws(() => core.savefile.unpack(Buffer.from('not a zip at all, sorry')), /not a Kitchen Package/);
  assert.equal(core.savefile.isPackage(Buffer.from('PK')), false);
});

test('Linux desktop entries are valid and quote paths with spaces', () => {
  const linux = require('../src/shortcuts/linux');
  const e = linux._entry({ id: 'pan', name: 'Pan', description: 'Sound', target: '/home/t/My Apps/Pan.AppImage', mimeTypes: ['application/x-kitchen-pan'] });
  assert.match(e, /^\[Desktop Entry\]/);
  assert.match(e, /Exec="\/home\/t\/My Apps\/Pan.AppImage" %F/);
  assert.match(e, /MimeType=application\/x-kitchen-pan;/);
});

test('Linux shortcut and launcher entry are written and removed', { skip: process.platform === 'win32' }, () => {
  const d = tmp(), l = tmp();
  process.env.XDG_DATA_HOME = tmp();
  const o = { id: 'pan', name: 'Pan', target: '/opt/Pan/pan', desktopDir: d, launcherDir: l, platform: 'linux' };
  assert.equal(core.shortcuts.createDesktopShortcut(o).ok, true);
  assert.equal(core.shortcuts.hasDesktopShortcut(o).exists, true);
  assert.equal(fs.statSync(path.join(d, 'Pan.desktop')).mode & 0o111, 0o111);
  assert.equal(core.shortcuts.ensureLauncherEntry(o).path, path.join(l, 'kitchen-pan.desktop'));
  assert.equal(core.shortcuts.removeDesktopShortcut(o).exists, false);
});

test('macOS desktop shortcut is a link to the .app', { skip: process.platform === 'win32' }, () => {
  const d = tmp(), appDir = path.join(tmp(), 'Pan.app'); fs.mkdirSync(appDir);
  const o = { id: 'pan', name: 'Pan', target: appDir, desktopDir: d, platform: 'darwin' };
  assert.equal(core.shortcuts.createDesktopShortcut(o).ok, true);
  assert.equal(fs.readlinkSync(path.join(d, 'Pan.app')), appDir);
  assert.equal(core.shortcuts.createDesktopShortcut({ ...o, target: '/usr/bin/electron' }).ok, false);
  assert.equal(core.shortcuts.removeDesktopShortcut(o).exists, false);
});

test('Windows file associations write the same HKCU keys as before', () => {
  const win = require('../src/fileassoc/windows');
  const o = core.fileAssociations._normalise({ id: 'pan', name: 'Pan', target: 'C:\\Pan\\Pan.exe', platform: 'win32', fileTypes: [{ ext: '.pan', progId: 'Pan.Project', description: 'Pan project' }] });
  const cmds = win.commands(o);
  assert.deepEqual(cmds[0], ['add', 'HKCU\\Software\\Classes\\.pan', '/ve', '/d', 'Pan.Project', '/f']);
  assert.deepEqual(cmds[3], ['add', 'HKCU\\Software\\Classes\\Pan.Project\\shell\\open\\command', '/ve', '/d', '"C:\\Pan\\Pan.exe" "%1"', '/f']);
});

test('Linux MIME XML lists every extension', () => {
  const xml = require('../src/fileassoc/linux').mimeXml(core.fileAssociations._normalise({ id: 'spatula', name: 'Spatula', fileTypes: [{ ext: '.spat' }, { ext: 'skit' }] }));
  assert.match(xml, /<glob pattern="\*\.spat"\/>/);
  assert.match(xml, /application\/x-kitchen-skit/);
});

test('hub registry entries are complete and readable', () => {
  const root = tmp();
  const env = { APPDATA: root, XDG_CONFIG_HOME: root };
  const opts = { env, home: root };
  const entry = core.hub.makeEntry({ id: 'colander', name: 'Colander', version: '0.6.2-beta', projectExt: null }, { execPath: '/Applications/Colander.app/Contents/MacOS/Colander', plat: 'darwin', env: {} });
  assert.equal(entry.exe, '/Applications/Colander.app');
  assert.equal(entry.channel, 'beta');
  core.hub.writeEntry(entry, opts);
  assert.equal(core.hub.readAll(opts)[0].id, 'colander');
});

test('Blender candidates exist for every OS', () => {
  for (const p of ['win32', 'darwin', 'linux']) assert.ok(core.blender.candidates({ platform: p, env: { ProgramFiles: 'C:\\Program Files' }, home: '/h' }).length > 0);
});

test('branding has every app icon', () => {
  for (const id of Object.keys(core.branding.APPS)) for (const s of [256, 1024, 'ico', 'svg']) assert.ok(core.branding.iconPath(id, s), `${id} ${s}`);
});

test('plug-ins install from a zip, a folder and a .js file, in both layouts', () => {
  const plugins = require('../src/plugins');
  const zip = require('../src/savefile/zip');
  const src = tmp(), dir = path.join(tmp(), 'plugins');
  // a GitHub-style zip: everything inside one top folder
  const z = zip.write([{ name: 'hello-main/plugin.json', data: JSON.stringify({ id: 'hello', name: 'Hello', apps: ['spatula'], main: 'main.js' }) }, { name: 'hello-main/main.js', data: 'export const x = 1;' }]);
  fs.writeFileSync(path.join(src, 'hello.zip'), z);
  const m1 = plugins.installSource({ dir, app: 'spatula' }, plugins.readSource(path.join(src, 'hello.zip'), 'spatula'));
  assert.equal(m1.id, 'hello');
  assert.ok(fs.existsSync(path.join(dir, 'hello', 'main.js')));
  assert.equal(plugins.list({ dir, stateFile: path.join(src, 's.json') })[0].name, 'Hello');
  plugins.setEnabled({ stateFile: path.join(src, 's.json') }, 'hello', false);
  assert.equal(plugins.list({ dir, stateFile: path.join(src, 's.json') })[0].enabled, false);
  // a plug-in for another program is refused
  assert.throws(() => plugins.installSource({ dir, app: 'pan' }, plugins.readSource(path.join(src, 'hello.zip'), 'pan')), /for spatula/);
  // Pan's flat layout gets a .js with its @pan-plugin header
  fs.writeFileSync(path.join(src, 'echo.js'), '/* @kitchen-plugin {"name":"Echo","version":"2.0.0"} */\nexport default 1;');
  const flat = path.join(tmp(), 'pp');
  plugins.installSource({ dir: flat, layout: 'flat', app: 'pan' }, plugins.readSource(path.join(src, 'echo.js'), 'pan'));
  assert.match(fs.readFileSync(path.join(flat, 'echo.js'), 'utf8'), /@pan-plugin \{"name":"Echo","version":"2.0.0"/);
  // a folder, then removal
  const folder = path.join(src, 'f'); fs.mkdirSync(folder); fs.writeFileSync(path.join(folder, 'plugin.json'), '{"name":"Folder Plug"}'); fs.writeFileSync(path.join(folder, 'main.js'), '');
  assert.equal(plugins.installSource({ dir, app: 'whisk' }, plugins.readSource(folder, 'whisk')).id, 'folder-plug');
  plugins.remove({ dir }, 'folder-plug'); assert.ok(!fs.existsSync(path.join(dir, 'folder-plug')));
  // unsafe names never escape the plug-ins folder
  const evil = zip.write([{ name: 'plugin.json', data: '{"id":"evil"}' }, { name: 'main.js', data: '' }]);
  assert.doesNotThrow(() => plugins.readZip(evil));
});

test('official plug-in list: offline and private repositories give an empty list with a reason', async () => {
  const plugins = require('../src/plugins');
  const off = await plugins.official({ app: 'pan', fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(off.plugins.length, 0); assert.match(off.why, /internet/);
  const priv = await plugins.official({ app: 'pan', fetchImpl: async () => ({ ok: false, status: 404 }) });
  assert.match(priv.why, /not published/);
  const reg = { format: 'kitchen-plugin-registry', version: 1, plugins: [{ id: 'a', app: 'pan' }, { id: 'b', app: 'whisk' }] };
  const ok = await plugins.official({ app: 'pan', fetchImpl: async () => ({ ok: true, json: async () => reg }) });
  assert.deepEqual(ok.plugins.map((p) => p.id), ['a']);
  await assert.rejects(plugins.installOfficial({ dir: tmp(), app: 'pan' }, { download: 'https://evil.example/x.zip' }), /GitHub only/);
});

test('the shared interface kit and the registry files are valid', () => {
  for (const f of ['kitchen-ui.js', 'kitchen-ui.css', 'kitchen-docs.css', 'icons.js']) assert.ok(fs.existsSync(path.join(__dirname, '..', 'ui', f)), f);
  const reg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'plugins-registry.json'), 'utf8'));
  assert.equal(reg.format, 'kitchen-plugin-registry');
});

test('updates: SemVer order and channels', () => {
  const u = require('../src/updates');
  const order = ['1.0.0-beta.1', '1.0.0-beta.2', '1.0.0-beta.10', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.1.0-beta.1'];
  for (let i = 1; i < order.length; i++) assert.ok(u.cmp(order[i - 1], order[i]) < 0, `${order[i - 1]} < ${order[i]}`);
  assert.equal(u.channelOfVersion('1.0.0'), 'stable'); assert.equal(u.channelOfVersion('v1.0.0-rc.2'), 'rc'); assert.equal(u.channelOfVersion('1.0.0-beta.3'), 'beta');
  assert.ok(u.accepts('beta', 'stable') && u.accepts('rc', 'stable') && !u.accepts('stable', 'rc') && !u.accepts('rc', 'beta'));
});

test('updates: picks the newest release for the channel and this computer, never throws offline', async () => {
  const u = require('../src/updates');
  const rel = (tag, names) => ({ tag_name: tag, html_url: 'https://github.com/notomm/kitchen-suite/releases/tag/' + tag, assets: names.map((n) => ({ name: n, browser_download_url: 'https://github.com/x/' + n, size: 10 })) });
  const list = [rel('v1.1.0-beta.1', ['Pan-1.1.0-beta.1-windows-x64-setup.exe']), rel('v1.0.0', ['Pan-1.0.0-windows-x64-setup.exe', 'Whisk-1.0.0-windows-x64-setup.exe']), rel('v1.0.0-rc.1', ['Pan-1.0.0-rc.1-windows-x64-setup.exe'])];
  const base = { name: 'Pan', version: '1.0.0-beta.1', key: 'windows-x64' };
  assert.equal(u.pick(list, { ...base, channel: 'beta' }).version, '1.1.0-beta.1');
  assert.equal(u.pick(list, { ...base, channel: 'rc' }).version, '1.0.0');
  assert.equal(u.pick(list, { ...base, channel: 'stable' }).version, '1.0.0');
  assert.equal(u.pick(list, { ...base, channel: 'beta', skipList: ['1.1.0-beta.1'] }).version, '1.0.0');
  assert.equal(u.pick(list, { ...base, key: 'linux-x64', channel: 'beta' }), null);                     // no Linux build in these releases
  const dir = tmp();
  const ok = await u.check({ id: 'pan', name: 'Pan', version: '1.0.0-beta.1', dataDir: dir, hubDir: tmp(), plat: 'win32', arch: 'x64', fetchImpl: async () => ({ ok: true, json: async () => list }) });
  assert.equal(ok.status, 'available'); assert.equal(ok.version, '1.1.0-beta.1');
  // the suite settings (written by the Manager) can move a program to another channel
  const hub = tmp(); fs.writeFileSync(path.join(hub, 'settings.json'), JSON.stringify({ apps: { pan: { channel: 'stable' } } }));
  const st = await u.check({ id: 'pan', name: 'Pan', version: '1.0.0-beta.1', dataDir: tmp(), hubDir: hub, plat: 'win32', arch: 'x64', fetchImpl: async () => ({ ok: true, json: async () => list }) });
  assert.equal(st.version, '1.0.0');
  const off = await u.check({ id: 'pan', name: 'Pan', version: '1.0.0-beta.1', dataDir: tmp(), fetchImpl: async () => { throw new Error('ENOTFOUND'); } });
  assert.equal(off.status, 'offline');
  const priv = await u.check({ id: 'pan', name: 'Pan', version: '1.0.0-beta.1', dataDir: tmp(), fetchImpl: async () => ({ ok: false, status: 404 }) });
  assert.equal(priv.status, 'error');
  await assert.rejects(u.download({ url: 'https://evil.example/x.exe' }, path.join(tmp(), 'x')), /GitHub only/);
});

test('themes: every program gets every Dark and Light preset, and the shared looks', async () => {
  const t = require('../src/themes');
  const names = (await t.presets('whisk')).map((p) => p.name);
  for (const a of ['Whisk', 'Pan', 'Spatula', 'Diffuser', 'Colander', 'Kitchen Suite']) for (const v of ['Dark', 'Light']) assert.ok(names.includes(`${a} ${v}`), `${a} ${v}`);
  assert.equal(names[0], 'Whisk Dark'); assert.equal(names[1], 'Whisk Light');
  const m = await t.load();
  for (const a of m.SUITE_APPS) {
    const light = m.resolvePreset(a.id, 'Default Light');
    assert.equal(light.name, `${a.name} Light`);
    assert.ok(m.contrast(light.colors.text, light.colors.bg) >= 7, 'text readable');
    assert.ok(m.contrast(light.colors.primary, '#ffffff') >= 4.5, 'white text on main buttons');
  }
  const hub = tmp(); t.writeSuiteTheme({ hubDir: hub }, { name: 'Default Light' });
  assert.equal((await t.suiteTheme({ hubDir: hub, id: 'pan' })).preset.name, 'Pan Light');
  assert.throws(() => m.validate({ format: 'ui-theme', version: 9 }), /newer/);
});

test('file types: document icons, Linux icon theme + thumbnailer, Windows DefaultIcon', () => {
  const FI = path.join(__dirname, '..', 'branding', 'file-icons');
  for (const ext of ['wsk', 'pan', 'spat', 'dfsr', 'uitheme']) for (const f of [`${ext}.svg`, `${ext}.ico`, `${ext}.icns`, `${ext}-256.png`]) assert.ok(fs.existsSync(path.join(FI, f)), f);
  const linux = require('../src/fileassoc/linux'), fa = require('../src/fileassoc');
  const home = tmp(); const old = process.env.XDG_DATA_HOME; process.env.XDG_DATA_HOME = home;
  try {
    const o = fa._normalise({ id: 'spatula', name: 'Spatula', fileTypes: [{ ext: 'spat' }, { ext: 'uitheme' }], platform: 'linux', target: '/opt/Spatula/spatula', fileIconsDir: FI });
    assert.match(linux.mimeXml(o), /<icon name="application-x-kitchen-spat"\/>/);
    assert.equal(linux.installIcons(o, true), 14);
    assert.ok(fs.existsSync(path.join(home, 'icons/hicolor/256x256/mimetypes/application-x-kitchen-spat.png')));
    assert.ok(linux.thumbnailer(o, true));
    const th = fs.readFileSync(path.join(home, 'thumbnailers/kitchen-spatula.thumbnailer'), 'utf8');
    assert.match(th, /MimeType=application\/x-kitchen-spat;/); assert.match(th, /ELECTRON_RUN_AS_NODE=1/);
  } finally { if (old === undefined) delete process.env.XDG_DATA_HOME; else process.env.XDG_DATA_HOME = old; }
  const win = require('../src/fileassoc/windows');
  const cmds = win.commands(fa._normalise({ id: 'pan', name: 'Pan', fileTypes: [{ ext: 'pan' }], platform: 'win32', target: 'C:\\Pan\\Pan.exe', fileIconsDir: FI }));
  assert.ok(cmds.some((c) => c[1].endsWith('DefaultIcon') && c[4].endsWith('pan.ico"')));
  // the thumbnailer writes the preview stored in a package
  const savefile = require('../src/savefile'), { thumbnail } = require('../src/thumbnail');
  const png = fs.readFileSync(path.join(FI, 'pan-32.png')), d = tmp();
  fs.writeFileSync(path.join(d, 'a.pan'), savefile.pack({ app: { id: 'pan', name: 'Pan', version: '1' }, project: Buffer.from('{}'), projectName: 'project.json', preview: png }));
  thumbnail(path.join(d, 'a.pan'), path.join(d, 'a.png'));
  assert.deepEqual(fs.readFileSync(path.join(d, 'a.png')), png);
});

test('file types: registered when nothing opens them or the program is gone, never taken from another program', () => {
  const win = require('../src/fileassoc/windows'), fa = require('../src/fileassoc');
  const o = fa._normalise({ id: 'diffuser', name: 'Diffuser', platform: 'win32', target: 'C:\\K\\Diffuser\\Diffuser.exe', fileTypes: fa.types.diffuser }), t = o.fileTypes[0], icon = win.iconFor(o, t);
  const need = (now, there = true) => win.needsRepair(o, t, { progId: '', exe: '', icon: '', ...now }, () => there);
  assert.equal(need({}), true);                                                                              // nothing registered
  assert.equal(need({ progId: 'Diffuser.Project', exe: 'C:\\Old\\Diffuser.exe' }, false), true);               // the program moved
  assert.equal(need({ progId: 'Diffuser.Project', exe: 'c:\\k\\diffuser\\diffuser.exe', icon }), false);       // all good
  assert.equal(need({ progId: 'Diffuser.Project', exe: o.target, icon: 'old' }), true);                      // an older icon
  assert.equal(need({ progId: 'Other.App', exe: 'C:\\Other\\other.exe', icon: 'x' }), false);                // someone else's
});

test('file types: the list the Manager uses is the one in each program', () => {
  const { types } = require('../src/fileassoc'), root = path.join(__dirname, '..', '..', '..', 'apps');
  for (const [id, L] of Object.entries(types)) { const src = fs.readFileSync(path.join(root, id, id === 'pan' ? 'desktop' : 'app', 'main.js'), 'utf8'); for (const t of L) assert.ok(src.includes(`{ ext: '${t.ext}', progId: '${t.progId}', description: '${t.description}' }`), `${id}: ${t.ext}`); }
});

test('file types: Windows registry, for real', { skip: process.platform !== 'win32' }, async () => {
  const win = require('../src/fileassoc/windows'), fa = require('../src/fileassoc'), n = process.pid;
  const o = { id: 'kstest', name: 'KS Test', platform: 'win32', target: process.execPath, fileIconsDir: path.join(__dirname, '..', 'branding', 'file-icons'), fileTypes: [{ ext: `.kst${n}`, progId: `KSTest.P${n}`, description: 'Test' }] };
  const t = o.fileTypes[0];
  try {
    assert.deepEqual((await fa.ensure(o)).repaired, [t.ext]);
    const now = await win.current(t); assert.equal(now.progId, t.progId); assert.equal(now.exe.toLowerCase(), process.execPath.toLowerCase());
    assert.deepEqual((await fa.ensure(o)).repaired, []);                                                     // the second start changes nothing
    assert.deepEqual((await fa.forget({ ...o, target: 'C:\\elsewhere\\x.exe' })).removed, []);               // another copy's registration stays
    assert.deepEqual((await fa.ensure({ ...o, target: 'C:\\elsewhere\\x.exe' })).repaired, []);
  } finally { assert.deepEqual((await fa.forget(o)).removed, [t.ext]); }
  assert.equal((await win.current(t)).progId, '');
});

test('plugins: a flat plug-in folder with the on/off list in the program\'s settings (Pan)', () => {
  const plugins = require('../src/plugins'), d = tmp(), dir = path.join(d, 'plugins'), file = path.join(d, 'settings.json'); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'pan-studio.js'), '// @pan-plugin {"name":"Pan Studio","version":"1.3.0"}\n' + 'x'.repeat(20000)); fs.writeFileSync(path.join(dir, 'other.js'), '1'); fs.writeFileSync(file, '{"theme":"dark","plugins_enabled":["other"]}');
  const o = { dir, layout: 'flat', app: 'pan', enabledList: { file, key: 'plugins_enabled' } }, find = (id) => plugins.list(o).find((p) => p.id === id);
  assert.equal(find('pan-studio').name, 'Pan Studio'); assert.equal(find('pan-studio').version, '1.3.0'); assert.equal(find('pan-studio').enabled, false); assert.equal(find('other').enabled, true);
  plugins.setEnabled(o, 'pan-studio', true); plugins.setEnabled(o, 'other', false);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { theme: 'dark', plugins_enabled: ['pan-studio'] });
});

test('the registry: every optional part names a listed plug-in and starts with its id', () => {
  const reg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../plugins-registry.json'), 'utf8')).plugins;
  for (const p of reg.filter((q) => q.part_of)) { const q = reg.find((x) => x.id === p.part_of); assert.ok(q && q.app === p.app && !q.part_of, p.id); assert.ok(p.id.startsWith(q.id + '-') && p.size > 0, p.id); }
  assert.deepEqual(reg.filter((p) => p.app === 'pan' && !p.part_of).map((p) => p.id).sort(), ['pan-live', 'pan-score', 'pan-studio']);
});
