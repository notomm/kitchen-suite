// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Compatibility layers and virtual machines: what is installed on this computer, and how a build for another platform can run.
// Pure Node (fs, path, child_process). No Electron, no UI.
//   Wine (+ CrossOver)   Windows builds on Linux and macOS          launches directly
//   WSL                  Linux builds on Windows (WSLg shows windows) launches directly
//   VirtualBox           any build inside a guest VM                 launches with VBoxManage guestcontrol (Guest Additions + a user account)
//   Hyper-V, QEMU, UTM, Parallels                                    detected and reported; launching through them is not supported yet
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const HOST = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] || process.platform;
const IS_WIN = process.platform === 'win32';

// PATH lookup that also tries the usual install folders (apps started from Finder or the Start menu get a short PATH)
function which(names, extraDirs = []) {
  const exts = IS_WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').map(e => e.toLowerCase()) : [''];
  const dirs = [...(process.env.PATH || '').split(path.delimiter), ...extraDirs, ...(IS_WIN ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'])].filter(Boolean);
  for (const n of [].concat(names)) {
    if (path.isAbsolute(n)) { if (isExec(n)) return n; continue; }
    for (const d of dirs) for (const e of exts) { const p = path.join(d, n + (n.toLowerCase().endsWith(e) ? '' : e)); if (isExec(p)) return p; }
  }
  return '';
}
function isExec(p) { try { const st = fs.statSync(p); if (!st.isFile()) return false; if (IS_WIN) return true; fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } }
const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };
function run(cmd, args, timeout = 8000) {
  return new Promise((res) => execFile(cmd, args, { timeout, windowsHide: true, encoding: 'buffer', maxBuffer: 4e6 }, (err, out, errOut) => {
    // wsl.exe prints UTF-16; everything else UTF-8
    const dec = (b) => { const s = b.length > 1 && b[1] === 0 ? b.toString('utf16le') : b.toString('utf8'); return s.replace(/\0/g, ''); };
    res({ ok: !err, code: err ? (err.code ?? 1) : 0, out: dec(out || Buffer.alloc(0)), err: dec(errOut || Buffer.alloc(0)) });
  }));
}

const PF = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432].filter(Boolean);
const LAYERS = {
  wine: { name: 'Wine', runs: ['windows'], hosts: ['linux', 'macos'], launch: true,
    find: () => which(['wine', 'wine64'], ['/Applications/Wine Stable.app/Contents/Resources/wine/bin', '/Applications/Wine Staging.app/Contents/Resources/wine/bin', '/Applications/CrossOver.app/Contents/SharedSupport/CrossOver/bin']),
    get: { linux: 'Install Wine with your package manager (for example: sudo apt install wine).', macos: 'Install Wine (brew install --cask wine-stable) or CrossOver.' } },
  wsl: { name: 'WSL', runs: ['linux'], hosts: ['windows'], launch: true,
    find: () => which(['wsl.exe'], [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')]),
    get: { windows: 'Install WSL with a Linux distribution: open PowerShell as administrator and run "wsl --install", then restart. Windows 11 shows Linux windows (WSLg).' } },
  virtualbox: { name: 'VirtualBox', runs: ['windows', 'linux', 'macos'], hosts: ['windows', 'linux', 'macos'], launch: true, vm: true,
    find: () => which(['VBoxManage', 'vboxmanage'], [...PF.map(p => path.join(p, 'Oracle', 'VirtualBox')), '/Applications/VirtualBox.app/Contents/MacOS']),
    get: { any: 'Install VirtualBox (virtualbox.org), create a VM with the build’s system, install the Guest Additions and share the build’s folder. Then choose the VM in Preferences › Virtual machine.' } },
  hyperv: { name: 'Hyper-V', runs: ['windows', 'linux'], hosts: ['windows'], launch: false, vm: true,
    find: () => { const p = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'vmms.exe'); return exists(p) ? p : ''; } },
  qemu: { name: 'QEMU', runs: ['windows', 'linux', 'macos'], hosts: ['windows', 'linux', 'macos'], launch: false, vm: true,
    find: () => which(['qemu-system-x86_64', 'qemu-system-aarch64'], PF.map(p => path.join(p, 'qemu'))) },
  utm: { name: 'UTM', runs: ['windows', 'linux', 'macos'], hosts: ['macos'], launch: false, vm: true,
    find: () => { const p = '/Applications/UTM.app/Contents/MacOS/utmctl'; return exists(p) ? p : ''; } },
  parallels: { name: 'Parallels', runs: ['windows', 'linux', 'macos'], hosts: ['macos'], launch: false, vm: true,
    find: () => which(['prlctl'], ['/usr/local/bin', '/Applications/Parallels Desktop.app/Contents/MacOS']) },
};

/** detect() -> [{id, name, found, path, launch, vm, runs, note}] for this host; WSL also lists its distributions, VirtualBox its VMs */
async function detect() {
  const out = [];
  for (const [id, L] of Object.entries(LAYERS)) {
    if (!L.hosts.includes(HOST)) continue;
    const p = L.find(), item = { id, name: L.name, found: !!p, path: p, launch: L.launch, vm: !!L.vm, runs: L.runs, note: '' };
    if (p && id === 'wsl') {
      const r = await run(p, ['--list', '--quiet']); const distros = r.out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      item.distros = distros; if (!distros.length) { item.found = false; item.note = 'WSL is there but has no Linux distribution yet (run "wsl --install").'; }
    }
    if (p && id === 'virtualbox') { item.vms = await vboxList(p); }
    if (p && !L.launch) item.note = 'Detected. Colander can’t launch builds through it yet: use ' + (HOST === 'windows' ? 'WSL or VirtualBox' : HOST === 'macos' ? 'Wine/CrossOver or VirtualBox' : 'Wine or VirtualBox') + '.';
    out.push(item);
  }
  return out;
}
async function vboxList(exe) {
  const [all, running] = await Promise.all([run(exe, ['list', 'vms']), run(exe, ['list', 'runningvms'])]);
  const names = (s) => [...s.matchAll(/^"(.+)" \{[0-9a-f-]+\}$/gim)].map(m => m[1]);
  const on = new Set(names(running.out));
  return names(all.out).map(n => ({ name: n, running: on.has(n) }));
}

/** plan(target, mode, layers, vm) -> how to run this build: {ok, how:'native'|'wine'|'wsl'|'virtualbox', layer, warning, why, missing[]} */
function plan(t, mode, layers, vm) {
  const L = Object.fromEntries(layers.map(l => [l.id, l]));
  const vmReady = !!(L.virtualbox?.found && vm && vm.kind === 'virtualbox' && vm.name && vm.user);
  const useVm = () => {
    if (t.kind === 'dmg') return { ok: false, why: 'A disk image can’t be opened inside a VM. Drop the .app inside the disk image instead.' };
    const g = guestPath(t.launch || t.path, vm); if (!g) return { ok: false, why: `The build is not inside the shared folder set in Preferences › Virtual machine (${vm.hostRoot || 'not set'}). Move it there or change the folder.` };
    return { ok: true, how: 'virtualbox', layer: L.virtualbox, guestExe: g };
  };
  if (t.native && mode !== 'compat') return { ok: true, how: 'native' };
  if (t.native && mode === 'compat') {
    if (vmReady) return useVm();
    return { ok: false, why: '“Always VM / compatibility layer” needs a virtual machine. Set one up in Preferences › Virtual machine, or set Platform mode back to Auto.', missing: [LAYERS.virtualbox.get.any] };
  }
  if (mode === 'native') return { ok: false, why: `This is a ${t.platformName} build: “Native only” can’t run it on this computer.` };
  // a build for another platform
  if (t.platform === 'windows' && L.wine?.found) return { ok: true, how: 'wine', layer: L.wine };
  if (t.platform === 'linux' && L.wsl?.found) return { ok: true, how: 'wsl', layer: L.wsl };
  if (vmReady) return useVm();
  const missing = [];
  if (t.platform === 'windows' && LAYERS.wine.hosts.includes(HOST)) missing.push(LAYERS.wine.get[HOST]);
  if (t.platform === 'linux' && HOST === 'windows') missing.push(LAYERS.wsl.get.windows);
  if (t.platform === 'macos') missing.push('macOS builds run only on a Mac, or in a macOS virtual machine where Apple’s license allows it.');
  missing.push(L.virtualbox?.found ? 'VirtualBox is installed: choose a VM in Preferences › Virtual machine (Guest Additions, a user account and the shared folder).' : LAYERS.virtualbox.get.any);
  const detectedOnly = layers.filter(l => l.found && !l.launch).map(l => l.name);
  return { ok: false, why: `No way to run a ${t.platformName} build on this ${{ windows: 'Windows', macos: 'macOS', linux: 'Linux' }[HOST]} computer was found.` + (detectedOnly.length ? ` (${detectedOnly.join(', ')} ${detectedOnly.length > 1 ? 'are' : 'is'} installed, but Colander can’t launch through ${detectedOnly.length > 1 ? 'them' : 'it'} yet.)` : ''), missing };
}

// host path -> path inside the guest, through the shared folder mapping (hostRoot is seen in the guest as guestRoot)
function guestPath(p, vm) {
  if (!vm?.hostRoot || !vm?.guestRoot) return '';
  const norm = (s) => path.resolve(s).replace(/[\\/]+$/, '');
  const host = norm(p), root = norm(vm.hostRoot), same = IS_WIN ? host.toLowerCase().startsWith(root.toLowerCase()) : host.startsWith(root);
  if (!same || (host.length > root.length && !/[\\/]/.test(host[root.length]))) return '';
  const rel = host.slice(root.length).split(/[\\/]+/).filter(Boolean);
  const posix = vm.guestRoot.startsWith('/'), sep = posix ? '/' : '\\';
  return vm.guestRoot.replace(/[\\/]+$/, '') + (rel.length ? sep + rel.join(sep) : '');
}
// C:\Games\x -> /mnt/c/Games/x
function wslPath(p) { const m = /^([a-zA-Z]):[\\/](.*)$/.exec(path.resolve(p)); return m ? `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}` : p.replace(/\\/g, '/'); }

module.exports = { detect, plan, which, guestPath, wslPath, vboxList, run, LAYERS, HOST };
