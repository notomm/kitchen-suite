// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Installs, updates, repairs and removes single programs. The Manager uses the same release files people download
// by hand, so a program installed here is an ordinary program: it runs, updates and uninstalls without the Manager.
//   Windows: the portable .zip, unpacked to <folder>\<Name>\            (tar, built into Windows 10 and 11)
//   macOS:   the .zip with <Name>.app, unpacked to <folder>/            (ditto keeps the bundle intact)
//   Linux:   the .AppImage, copied to <folder>/<Name>.AppImage          (made executable)
// What the Manager installed is recorded in <appData>/Kitchen/installs.json.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const run = (cmd, args, opts = {}) => new Promise((res, rej) => execFile(cmd, args, { windowsHide: true, maxBuffer: 1 << 24, ...opts }, (e, so, se) => (e ? rej(new Error(String(se || e.message).trim().slice(0, 400))) : res(String(so)))));

function defaultFolder(plat = process.platform, env = process.env, home = os.homedir()) {
  if (plat === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', 'Kitchen Suite');
  return path.join(home, 'Applications', plat === 'darwin' ? 'Kitchen Suite' : '');
}
/** Where a program lives once installed by the Manager, and what to start. */
function layout(name, folder, plat = process.platform) {
  if (plat === 'win32') { const dir = path.join(folder, name); return { dir, exe: path.join(dir, `${name}.exe`), remove: dir }; }
  if (plat === 'darwin') { const app = path.join(folder, `${name}.app`); return { dir: app, exe: app, remove: app }; }
  const file = path.join(folder, `${name}.AppImage`); return { dir: folder, exe: file, remove: file };
}

/** Bytes used by a file or folder (symbolic links are not followed). */
async function diskUsage(p) {
  let total = 0; const stack = [p];
  while (stack.length) {
    const cur = stack.pop(); let st; try { st = await fs.promises.lstat(cur); } catch { continue; }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) { let names = []; try { names = await fs.promises.readdir(cur); } catch { /* unreadable */ } for (const n of names) stack.push(path.join(cur, n)); }
    else total += st.size;
  }
  return total;
}

function create({ hubDir, tempDir, download, shell, fileTypes = null, plat = process.platform }) {
  const file = path.join(hubDir, 'installs.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = (j) => { fs.mkdirSync(hubDir, { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(j, null, 2)); fs.renameSync(file + '.tmp', file); };

  /**
   * Installs (or updates / repairs) one program from a release asset.
   * @param app {id,name}  rel {version, asset:{name,url,size}}  folder: where to install  onProgress(0..1, phase)
   */
  async function install(app, rel, folder, onProgress = () => {}) {
    const L = layout(app.name, folder, plat);
    const dl = path.join(tempDir, 'kitchen-suite-manager', rel.asset.name);
    await download(rel.asset, dl, { onProgress: (p) => onProgress(p * 0.85, 'download') });
    onProgress(0.88, 'install'); fs.mkdirSync(folder, { recursive: true });
    if (plat === 'linux') {
      if (!rel.asset.name.endsWith('.AppImage')) throw new Error('The Manager installs the AppImage on Linux; this release has none for this computer.');
      fs.copyFileSync(dl, L.exe + '.new'); fs.chmodSync(L.exe + '.new', 0o755); fs.renameSync(L.exe + '.new', L.exe);
    } else {
      if (!rel.asset.name.endsWith('.zip')) throw new Error('The Manager needs the portable .zip of this release.');
      const stage = path.join(folder, `.${app.id}-installing`); fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
      if (plat === 'darwin') await run('ditto', ['-x', '-k', dl, stage]); else await run('tar', ['-xf', dl, '-C', stage]);
      // the zip holds either the program's files or one folder (<Name>.app on macOS)
      const inner = fs.readdirSync(stage); const src = plat === 'darwin' ? path.join(stage, inner.find((n) => n.endsWith('.app')) || '') : inner.length === 1 && fs.statSync(path.join(stage, inner[0])).isDirectory() ? path.join(stage, inner[0]) : stage;
      if (!fs.existsSync(src) || (plat === 'darwin' && !src.endsWith('.app'))) throw new Error('The download does not contain the program.');
      const old = L.remove + '.old'; fs.rmSync(old, { recursive: true, force: true });
      if (fs.existsSync(L.remove)) { try { fs.renameSync(L.remove, old); } catch { throw new Error(`Close ${app.name} first: its files are in use.`); } }
      fs.renameSync(src, L.remove); fs.rmSync(stage, { recursive: true, force: true }); fs.rmSync(old, { recursive: true, force: true });
      if (plat === 'darwin') await run('xattr', ['-dr', 'com.apple.quarantine', L.remove]).catch(() => {});
    }
    fs.rmSync(dl, { force: true });
    if (fileTypes) await Promise.resolve(fileTypes.ensure(app, L.exe)).catch(() => {});   // projects open with a double-click before the first start
    const j = read(); j[app.id] = { id: app.id, name: app.name, version: rel.version, exe: L.exe, folder, path: L.remove, by: 'manager', asset: rel.asset.name, installed: new Date().toISOString() }; write(j);
    onProgress(1, 'done'); return j[app.id];
  }

  /** Removes a program. What the Manager installed is deleted; otherwise its own uninstaller runs (Windows) or it goes to the Trash. */
  async function uninstall(app, entry) {
    const j = read(), mine = j[app.id];
    if (mine && mine.by === 'manager') { if (fileTypes) await Promise.resolve(fileTypes.forget(app, mine.exe)).catch(() => {}); await shell.trashItem(mine.path).catch(() => fs.rmSync(mine.path, { recursive: true, force: true })); delete j[app.id]; write(j); return { ok: true, how: 'removed' }; }
    if (!entry || !entry.exe) return { ok: false, why: 'The Manager does not know where this program is installed.' };
    if (plat === 'win32') {
      const un = path.join(path.dirname(entry.exe), `Uninstall ${app.name}.exe`);
      if (fs.existsSync(un)) { execFile(un, [], { detached: true }); return { ok: true, how: 'uninstaller' }; }
      return { ok: false, why: `This copy of ${app.name} was unpacked by hand: delete its folder (${path.dirname(entry.exe)}).` };
    }
    if (plat === 'linux' && !entry.exe.endsWith('.AppImage')) return { ok: false, why: `${app.name} was installed as a system package: remove it with your software centre or "sudo apt remove ${app.id}".` };
    await shell.trashItem(entry.exe); return { ok: true, how: 'trash' };
  }

  /** Checks that the program's files are where they should be (Repair reinstalls the same version). */
  function verify(entry) {
    if (!entry || !entry.exe) return { ok: false, problems: ['not installed'] };
    const problems = [];
    if (!fs.existsSync(entry.exe)) problems.push(`missing: ${entry.exe}`);
    else if (plat === 'darwin') { for (const p of ['Contents/Info.plist', 'Contents/Resources/app/package.json']) if (!fs.existsSync(path.join(entry.exe, p))) problems.push(`missing: ${p}`); }
    else if (plat === 'win32') { const d = path.dirname(entry.exe); for (const p of ['resources/app/package.json', 'ffmpeg.dll', 'icudtl.dat']) if (!fs.existsSync(path.join(d, p))) problems.push(`missing: ${p}`); }
    else { try { fs.accessSync(entry.exe, fs.constants.X_OK); } catch { problems.push('the AppImage is not executable'); } }
    return { ok: !problems.length, problems };
  }

  return { read, install, uninstall, verify, layout: (name, folder) => layout(name, folder, plat) };
}

module.exports = { create, defaultFolder, layout, diskUsage, run };
