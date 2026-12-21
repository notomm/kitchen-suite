// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Target inspection: what kind of build did the user drop, which platform is it for, and can this computer run it natively?
// Pure Node (fs + path), no Electron and no UI, so the runner (Milestone 2) and tests can reuse it.
'use strict';
const fs = require('fs');
const path = require('path');

const HOST = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] || process.platform;
const PLATFORM_NAME = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

// read the first bytes of a file (enough for every magic number we check)
function head(file, n = 4096) {
  const fd = fs.openSync(file, 'r');
  try { const b = Buffer.alloc(n); const got = fs.readSync(fd, b, 0, n, 0); return b.subarray(0, got); } finally { fs.closeSync(fd); }
}
function tail(file, n) {
  const size = fs.statSync(file).size, fd = fs.openSync(file, 'r');
  try { const len = Math.min(n, size), b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, size - len); return b; } finally { fs.closeSync(fd); }
}

// Windows PE: "MZ", then the PE header tells the CPU (x64, x86, ARM64) and whether it is a GUI or console program.
function peInfo(b) {
  if (b.length < 64) return null;
  const pe = b.readUInt32LE(0x3c);
  if (pe + 0x5e > b.length || b.toString('latin1', pe, pe + 4) !== 'PE\0\0') return { arch: 'unknown', subsystem: 'unknown', dll: false };
  const machine = b.readUInt16LE(pe + 4), chars = b.readUInt16LE(pe + 22);
  const arch = { 0x8664: 'x64', 0x14c: 'x86', 0xaa64: 'arm64', 0x1c4: 'arm' }[machine] || 'unknown';
  const sub = b.readUInt16LE(pe + 24 + 68);           // optional header: Subsystem (same offset in PE32 and PE32+)
  return { arch, subsystem: sub === 2 ? 'gui' : sub === 3 ? 'console' : 'other', dll: !!(chars & 0x2000) };
}
function elfInfo(b) {
  const cls = b[4] === 2 ? 64 : 32, le = b[5] === 1, machine = le ? b.readUInt16LE(18) : b.readUInt16BE(18);
  const arch = { 0x3e: 'x64', 0x03: 'x86', 0xb7: 'arm64', 0x28: 'arm' }[machine] || 'unknown';
  const appimage = b[8] === 0x41 && b[9] === 0x49 && (b[10] === 1 || b[10] === 2);   // "AI" + type, AppImage spec
  return { arch: arch === 'x86' && cls === 64 ? 'x64' : arch, appimage };
}
function machoArch(b) {
  const m = b.readUInt32BE(0);
  if (m === 0xcafebabe || m === 0xcafebabf) return 'universal';
  const le = b.readUInt32LE(0) === 0xfeedfacf || b.readUInt32LE(0) === 0xfeedface;
  const cpu = le ? b.readUInt32LE(4) : b.readUInt32BE(4);
  return { 0x01000007: 'x64', 0x0100000c: 'arm64', 7: 'x86' }[cpu] || 'unknown';
}
const isMacho = (b) => b.length >= 8 && [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xcafebabf].includes(b.readUInt32BE(0)) &&
  !(b.readUInt32BE(0) === 0xcafebabe && b.readUInt32BE(4) > 30);   // a Java .class file also starts with CAFEBABE

// an .app bundle: Contents/MacOS/<CFBundleExecutable>
function appBundle(dir) {
  const macos = path.join(dir, 'Contents', 'MacOS');
  let exe = '';
  try { const plist = fs.readFileSync(path.join(dir, 'Contents', 'Info.plist'), 'utf8'); const m = /<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/.exec(plist); if (m) exe = m[1]; } catch { }
  if (!exe) try { exe = fs.readdirSync(macos).find(f => fs.statSync(path.join(macos, f)).isFile()) || ''; } catch { }
  return exe ? path.join(macos, exe) : '';
}

/** inspect(file) -> { ok, path, name, kind, kindLabel, platform, platformName, arch, size, launch, native, host, hostName, notes[] } or { ok:false, why } */
function inspect(p) {
  const out = { ok: true, path: p, name: path.basename(p), host: HOST, hostName: PLATFORM_NAME[HOST] || HOST, notes: [] };
  let st; try { st = fs.statSync(p); } catch { return { ok: false, why: `“${path.basename(p)}” could not be found. Was it moved or deleted?` }; }
  const ext = path.extname(p).toLowerCase();
  // an unpackaged engine project (opt-in, run with the user's own editor binary): the folder, project.godot or the .uproject itself
  const proj = projectOf(p, st);
  if (proj) return finish(Object.assign(out, proj));
  if (st.isDirectory()) {
    if (ext === '.app') {
      const exe = appBundle(p);
      Object.assign(out, { kind: 'app', kindLabel: 'macOS app bundle', platform: 'macos', size: dirSize(p), launch: exe, arch: exe ? safe(() => machoArch(head(exe, 64)), 'unknown') : 'unknown' });
      if (!exe) out.notes.push('The bundle has no program inside Contents/MacOS.');
      return finish(out);
    }
    return { ok: false, folder: true, why: 'That is a folder.' };
  }
  out.size = st.size;
  if (st.size < 4) return { ok: false, why: `“${out.name}” is empty or too small to be a program.` };
  const b = head(p);
  if (b[0] === 0x4d && b[1] === 0x5a) {                                // MZ
    const pe = peInfo(b) || {};
    if (pe.dll || ext === '.dll') return { ok: false, why: `“${out.name}” is a library (DLL), not a program. Drop the game's .exe instead.` };
    Object.assign(out, { kind: 'exe', kindLabel: pe.subsystem === 'console' ? 'Windows console program' : 'Windows program', platform: 'windows', arch: pe.arch, launch: p });
  } else if (b[0] === 0x7f && b.toString('latin1', 1, 4) === 'ELF') {
    const e = elfInfo(b);
    Object.assign(out, { kind: e.appimage || ext === '.appimage' ? 'appimage' : 'elf', kindLabel: e.appimage || ext === '.appimage' ? 'Linux AppImage' : 'Linux program', platform: 'linux', arch: e.arch, launch: p });
  } else if (isMacho(b)) {
    Object.assign(out, { kind: 'macho', kindLabel: 'macOS program', platform: 'macos', arch: machoArch(b), launch: p });
  } else if (ext === '.dmg' || isDmg(p)) {
    Object.assign(out, { kind: 'dmg', kindLabel: 'macOS disk image', platform: 'macos', arch: 'unknown', launch: '' });
    out.notes.push('A disk image is opened first; the .app inside it is the program that runs.');
  } else if (b[0] === 0x23 && b[1] === 0x21) {                       // "#!" shell script
    Object.assign(out, { kind: 'script', kindLabel: 'Shell script', platform: HOST === 'windows' ? 'linux' : HOST, arch: 'any', launch: p });
  } else if (['.bat', '.cmd'].includes(ext)) {
    Object.assign(out, { kind: 'script', kindLabel: 'Windows batch file', platform: 'windows', arch: 'any', launch: p });
  } else {
    return { ok: false, why: `“${out.name}” is not a program Colander can run. Drop an .exe (Windows), an .app or .dmg (macOS), or a Linux program / AppImage.` };
  }
  return finish(out);
}
function finish(out) {
  out.platformName = PLATFORM_NAME[out.platform] || out.platform;
  out.engine = engineOf(out);
  out.appLike = out.engine ? '' : appLike(out);
  out.native = out.platform === out.host;
  // Apple Silicon and Windows on ARM run x64 builds through their own translation layers; that still counts as native here
  if (out.native && out.kind === 'dmg') out.notes.push('Colander mounts the image and runs the app inside it.');
  return out;
}
// Godot: a folder with project.godot; Unreal: a folder with one .uproject, or the .uproject file
function projectOf(p, st) {
  let dir = st.isDirectory() ? p : path.dirname(p), file = '';
  if (!st.isDirectory()) { if (/^project\.godot$/i.test(path.basename(p))) file = p; else if (/\.uproject$/i.test(p)) file = p; else return null; }
  if (!file && fs.existsSync(path.join(dir, 'project.godot'))) file = path.join(dir, 'project.godot');
  if (!file) { const u = safe(() => fs.readdirSync(dir).filter(f => /\.uproject$/i.test(f)), []); if (u.length === 1) file = path.join(dir, u[0]); }
  if (!file) return null;
  if (/project\.godot$/i.test(file)) {
    const m = /^\s*config\/name\s*=\s*"([^"]*)"/m.exec(safe(() => fs.readFileSync(file, 'utf8'), ''));
    return { project: 'godot', kind: 'godot-project', kindLabel: 'Godot project', engine: 'godot', path: dir, name: (m && m[1]) || path.basename(dir), platform: HOST, arch: 'any', size: 0, launch: '' };
  }
  return { project: 'unreal', kind: 'unreal-project', kindLabel: 'Unreal project', engine: 'unreal', path: file, name: path.basename(file, path.extname(file)), platform: HOST, arch: 'any', size: 0, launch: '' };
}

// Which engine made it, from the files next to the program: used for tips about getting the game's log on stdout
function engineOf(t) {
  if (t.project) return t.project;
  if (!t.launch && t.kind !== 'dmg') return '';
  const dir = t.kind === 'app' ? path.join(t.path, 'Contents') : path.dirname(t.path), base = path.basename(t.path).replace(/\.[^.]+$/, '');
  const has = (...p) => p.some(x => { try { return fs.existsSync(path.join(dir, x)); } catch { return false; } });
  if (has('UnityPlayer.dll', 'UnityPlayer.so', base + '_Data', 'Frameworks/UnityPlayer.dylib', 'Resources/Data/Managed')) return 'unity';
  if (has(base + '.pck', base + '.console.exe', 'Resources/' + base + '.pck') || /\.console\.exe$/i.test(t.path)) return 'godot';
  if (has('Engine/Binaries', '../Engine/Binaries') || /-(Shipping|Development|DebugGame)(\.exe)?$/i.test(path.basename(t.path))) return 'unreal';
  return '';
}
// Programs that work with the user's files (editors, creative tools, Electron apps like the Kitchen tools): random input can
// open, change or save files there, so Colander asks before the first run. Games and engines' exports are not flagged.
const KNOWN_APPS = /^(blender|krita|gimp.*|inkscape|photoshop|illustrator|afterfx|premiere.*|resolve|code|notepad.*|winword|excel|powerpnt|onenote|obs64|obs|audacity|reaper|fl64|ableton.*|unity|unity hub|godot.*|unrealeditor|ue4editor|whisk|pan|spatula|colander|chrome|firefox|msedge|explorer|cmd|powershell|pwsh|libreoffice.*|soffice|aseprite|tiled|ldtk|fmod.*|wwise.*)$/i;
function appLike(t) {
  const base = path.basename(t.launch || t.path).replace(/\.(exe|app|appimage|x86_64)$/i, '');
  if (KNOWN_APPS.test(base)) return 'known';
  const dir = t.kind === 'app' ? path.join(t.path, 'Contents', 'Resources') : path.join(path.dirname(t.launch || t.path), 'resources');
  if (safe(() => fs.existsSync(path.join(dir, 'app.asar')) || fs.existsSync(path.join(dir, 'app', 'package.json')), false)) return 'electron';
  return '';
}
function isDmg(p) { try { return tail(p, 512).toString('latin1', 0, 4) === 'koly'; } catch { return false; } }
function safe(f, fb) { try { return f(); } catch { return fb; } }
function dirSize(dir, budget = { n: 4000 }) {
  let total = 0;
  for (const e of safe(() => fs.readdirSync(dir, { withFileTypes: true }), [])) {
    if (--budget.n < 0) break;
    const q = path.join(dir, e.name);
    if (e.isDirectory()) total += dirSize(q, budget); else if (e.isFile()) total += safe(() => fs.statSync(q).size, 0);
  }
  return total;
}

/** candidates(folder) -> programs at the top of a dropped build folder (Godot / Unity / Unreal exports), best first */
function candidates(dir) {
  const skip = /^(unins|crashpad|crashreport|unitycrashhandler|vc_redist|dxsetup|ue4prereq|uninstall|createdump|notification_helper)/i;
  const list = [];
  for (const e of safe(() => fs.readdirSync(dir, { withFileTypes: true }), [])) {
    if (e.name.startsWith('.')) continue;
    const q = path.join(dir, e.name);
    if (e.isDirectory() && /\.app$/i.test(e.name)) { list.push(q); continue; }
    if (!e.isFile() || skip.test(e.name) || /\.(dll|so|dylib|pck|pak|dat|json|txt|md|png|jpg|ico|cfg|ini|log|xml|html?|pdb)$/i.test(e.name)) continue;
    const r = safe(() => inspect(q), null);
    if (r && r.ok && r.kind !== 'script') list.push(q);
  }
  // the program for this computer first, then by size (the game is usually the biggest executable)
  return list.map(q => ({ q, r: inspect(q) })).sort((a, b) => (b.r.native - a.r.native) || (b.r.size - a.r.size)).map(x => x.q);
}

module.exports = { inspect, candidates, HOST, PLATFORM_NAME };
