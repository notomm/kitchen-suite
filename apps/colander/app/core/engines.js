// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Finds Godot and Unreal editors on this computer, so dropping a project "just works": the usual install places,
// the Epic launcher's list of installed engines, and the version the project asks for (best match first). Pure Node.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { which } = require('./compat');

const IS_WIN = process.platform === 'win32', IS_MAC = process.platform === 'darwin';
const HOME = os.homedir();
const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const verOf = (s) => { const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(s || ''); return m ? m.slice(1).filter(Boolean).join('.') : ''; };
const cmpVer = (a, b) => { const x = (a || '0').split('.').map(Number), y = (b || '0').split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (y[i] || 0) - (x[i] || 0); if (d) return d; } return 0; };

/** what the project itself says: Godot version, main scene; Unreal engine version, C++ code built or not */
function projectInfo(t) {
  if (t.project === 'godot') {
    let txt = ''; try { txt = fs.readFileSync(path.join(t.path, 'project.godot'), 'utf8'); } catch { }
    const feat = /config\/features\s*=\s*PackedStringArray\(([^)]*)\)/.exec(txt), v = feat ? verOf(feat[1]) : (/config_version\s*=\s*5/.test(txt) ? '4' : /config_version\s*=\s*4/.test(txt) ? '3' : '');
    const main = /^\s*run\/main_scene\s*=\s*"([^"]+)"/m.exec(txt);
    return { version: v, mainScene: main ? main[1] : '', imported: fs.existsSync(path.join(t.path, '.godot')) || fs.existsSync(path.join(t.path, '.import')) };
  }
  let j = {}; try { j = JSON.parse(fs.readFileSync(t.path, 'utf8')); } catch { }
  const dir = path.dirname(t.path), cxx = fs.existsSync(path.join(dir, 'Source')) || (j.Modules || []).length > 0;
  return { version: typeof j.EngineAssociation === 'string' && /^\d/.test(j.EngineAssociation) ? j.EngineAssociation : '', cxx, built: !cxx || fs.existsSync(path.join(dir, 'Binaries')) };
}

function godotCandidates() {
  const found = new Set(), add = (p) => { if (p && isFile(p)) found.add(path.resolve(p)); };
  for (const n of ['godot', 'godot4', 'Godot', 'godot3']) add(which([n]));
  if (IS_WIN) {
    const L = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), PF = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
    const dirs = [path.join(HOME, 'Downloads'), path.join(HOME, 'Desktop'), path.join(HOME, 'Documents'), path.join(L, 'Programs'), 'C:\\Godot', 'C:\\Tools', ...PF, path.join(L, 'Microsoft', 'WinGet', 'Links'),
      path.join(HOME, 'scoop', 'apps', 'godot', 'current'), ...PF.map(p => path.join(p, 'Steam', 'steamapps', 'common', 'Godot Engine'))];
    for (const d of dirs) for (const e of ls(d)) {
      const p = path.join(d, e);
      if (/^godot.*\.exe$/i.test(e)) add(p);
      else if (/godot/i.test(e)) for (const f of ls(p)) if (/^godot.*\.exe$/i.test(f)) add(path.join(p, f));   // one level down: an unzipped Godot folder
    }
  } else if (IS_MAC) {
    for (const d of ['/Applications', path.join(HOME, 'Applications'), path.join(HOME, 'Downloads')]) for (const e of ls(d)) if (/^godot.*\.app$/i.test(e)) add(path.join(d, e, 'Contents', 'MacOS', 'Godot'));
  } else {
    for (const d of [path.join(HOME, 'Downloads'), path.join(HOME, 'Applications'), path.join(HOME, '.local', 'bin'), '/opt', path.join(HOME, 'bin')]) for (const e of ls(d)) {
      const p = path.join(d, e);
      if (/^godot.*\.(x86_64|arm64|64)$/i.test(e) || /^godot\d?$/i.test(e)) add(p);
      else if (/godot/i.test(e)) for (const f of ls(p)) if (/^godot.*\.(x86_64|arm64|64)$/i.test(f)) add(path.join(p, f));
    }
    add('/var/lib/flatpak/exports/bin/org.godotengine.Godot'); add(path.join(HOME, '.local/share/flatpak/exports/bin/org.godotengine.Godot'));
  }
  return [...found].map(p => ({ path: p, version: verOf(path.basename(p)) || (/steam/i.test(p) ? '' : ''), console: /_console\.exe$/i.test(p) }));
}

function unrealCandidates() {
  const found = new Map(), add = (root, version) => {
    const exe = IS_WIN ? ['UnrealEditor.exe', 'UE4Editor.exe'].map(e => path.join(root, 'Engine', 'Binaries', 'Win64', e)).find(isFile)
      : IS_MAC ? ['UnrealEditor', 'UE4Editor'].map(e => path.join(root, 'Engine', 'Binaries', 'Mac', e + '.app', 'Contents', 'MacOS', e)).find(isFile)
        : ['UnrealEditor', 'UE4Editor'].map(e => path.join(root, 'Engine', 'Binaries', 'Linux', e)).find(isFile);
    if (exe) found.set(exe, { path: exe, version: version || verOf(path.basename(root)) });
  };
  // 1. the Epic Games launcher keeps a list of every engine it installed (on any drive)
  for (const i of launcherList()) if (/^UE_/.test(i.AppName || '')) add(i.InstallLocation, verOf(i.AppName));
  // 2. the registry entries the launcher writes for each engine version (what UnrealVersionSelector reads), and source builds
  if (IS_WIN) for (const r of registryEngines()) add(r.dir, r.version);
  // 3. the usual folders, on every drive
  const roots = IS_WIN ? [...new Set([process.env.ProgramFiles, process.env['ProgramW6432'], ...drives().flatMap(d => [path.join(d, 'Program Files'), d])].filter(Boolean))].map(p => path.join(p, 'Epic Games'))
    : IS_MAC ? ['/Users/Shared/Epic Games', path.join(HOME, 'Epic Games')] : [HOME, path.join(HOME, 'Epic Games'), '/opt'];
  for (const r of roots) for (const e of ls(r)) if (/^(UE_|UnrealEngine)/i.test(e)) add(path.join(r, e));
  return [...found.values()];
}

// LauncherInstalled.dat: JSON, sometimes with a byte-order mark or saved as UTF-16 (JSON.parse would fail on both)
function readText(f) {
  const b = fs.readFileSync(f);
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le').replace(/^\uFEFF/, '');
  return b.toString('utf8').replace(/^\uFEFF/, '');
}
function launcherList() {
  const dat = IS_WIN ? path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat') : IS_MAC ? path.join(HOME, 'Library', 'Application Support', 'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat') : '';
  try { return JSON.parse(readText(dat)).InstallationList || []; } catch { return []; }
}
const drives = () => IS_WIN ? 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(l => l + ':\\').filter(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }) : [];
/** registry: HKLM\SOFTWARE\EpicGames\Unreal Engine\<version> InstalledDirectory (launcher installs), HKCU\Software\Epic Games\Unreal Engine\Builds (source builds) */
function registryEngines() {
  const out = [], q = (key) => { try { return require('child_process').execFileSync('reg', ['query', key, '/s'], { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
  return parseRegistry(q('HKLM\\SOFTWARE\\EpicGames\\Unreal Engine'), q('HKCU\\Software\\Epic Games\\Unreal Engine\\Builds'));
}
function parseRegistry(lm, cu) {
  const out = []; let key = '';
  for (const line of String(lm || '').split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) { key = line.trim(); continue; }
    const m = /^\s+InstalledDirectory\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/i.exec(line);
    if (m) out.push({ dir: m[1], version: verOf(key.split('\\').pop()) });
  }
  for (const line of String(cu || '').split(/\r?\n/)) { const m = /^\s+(\S+)\s+REG_SZ\s+(.+?)\s*$/i.exec(line); if (m) out.push({ dir: m[2], version: '' }); }
  return out;
}
/** editorFrom(p): what the user picked or dropped -> the editor program. Takes the program itself, a shortcut (.lnk, resolved by
 *  main), an Epic launcher shortcut (.url with com.epicgames.launcher://apps/UE_5.4), the UE_5.x folder or anything inside it. */
function editorFrom(kind, p) {
  if (!p) return '';
  if (/\.url$/i.test(p)) {
    let url = ''; try { url = (/^URL=(.+)$/mi.exec(readText(p)) || [])[1] || ''; } catch { }
    const ue = /apps\/(UE_[\d.]+)/i.exec(url);
    if (ue) { const v = verOf(ue[1]), c = unrealCandidates().find(c => c.version && c.version.startsWith(v)); return c ? c.path : ''; }
    if (/^file:/i.test(url)) p = decodeURIComponent(url.replace(/^file:\/+/i, IS_WIN ? '' : '/'));
  }
  if (kind === 'godot') return isFile(p) ? p : '';
  // Unreal: walk up from whatever was picked until the folder that has Engine\Binaries\…\UnrealEditor
  let d = p;
  try { if (fs.statSync(p).isFile()) { if (/^(UnrealEditor|UE4Editor)(\.exe)?$/i.test(path.basename(p))) return p; d = path.dirname(p); } } catch { return ''; }
  const bin = IS_WIN ? ['Win64', ['UnrealEditor.exe', 'UE4Editor.exe']] : IS_MAC ? ['Mac', []] : ['Linux', ['UnrealEditor', 'UE4Editor']];
  for (let i = 0; i < 8 && d; i++) {
    for (const e of bin[1]) { const x = path.join(d, 'Engine', 'Binaries', bin[0], e); if (isFile(x)) return x; }
    if (IS_MAC) for (const e of ['UnrealEditor', 'UE4Editor']) { const x = path.join(d, 'Engine', 'Binaries', 'Mac', e + '.app', 'Contents', 'MacOS', e); if (isFile(x)) return x; }
    const up = path.dirname(d); if (up === d) break; d = up;
  }
  return '';
}
/** searchDisks(kind, onFound, signal): looks through every drive (5 folders deep) for editors not found the usual ways. Slow (seconds). */
async function searchDisks(kind, onFound, deadline = Date.now() + 60000) {
  const SKIP = /^(\$Recycle\.Bin|System Volume Information|Windows|ProgramData\\Microsoft|node_modules|\.git|\.cache|AppData|Library|proc|sys|dev|snap|Recovery|PerfLogs|WinSxS)$/i;
  const roots = IS_WIN ? drives() : IS_MAC ? ['/Applications', HOME, '/Users/Shared'] : [HOME, '/opt', '/usr/local', '/mnt', '/media'];
  const found = new Map(), queue = roots.map(r => [r, 0]);
  let seen = 0;
  while (queue.length && Date.now() < deadline && seen < 300000) {
    const [dir, depth] = queue.shift(); seen++;
    let items; try { items = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const it of items) {
      const full = path.join(dir, it.name);
      if (kind === 'unreal' && it.isDirectory() && (it.name === 'Engine' || /^(UE_|UnrealEngine)/i.test(it.name))) { const e = editorFrom('unreal', full); if (e && !found.has(e)) { found.set(e, 1); onFound({ path: e, version: verOf(path.basename(path.dirname(path.dirname(path.dirname(path.dirname(e)))))) }); } }
      if (kind === 'godot' && it.isFile() && /^godot[^/\\]*(\.exe|\.x86_64|\.64)?$/i.test(it.name) && !/\.(pck|zip|txt)$/i.test(it.name)) { if (!found.has(full)) { found.set(full, 1); onFound({ path: full, version: verOf(it.name) }); } }
      if (it.isDirectory() && depth < 5 && !SKIP.test(it.name) && !it.name.startsWith('.')) queue.push([full, depth + 1]);
    }
  }
  return [...found.keys()];
}
/** find(kind, wanted version) -> candidates, best first: same version as the project, Godot's console build on Windows, then the newest */
function find(kind, want) {
  const list = kind === 'godot' ? godotCandidates() : unrealCandidates();
  const match = (c) => want && c.version && (c.version === want || c.version.startsWith(want + '.') || want.startsWith(c.version + '.')) ? 1 : 0;
  const major = (c) => want && c.version && c.version.split('.')[0] === want.split('.')[0] ? 1 : 0;
  return list.sort((a, b) => (match(b) - match(a)) || (major(b) - major(a)) || ((b.console ? 1 : 0) - (a.console ? 1 : 0)) || cmpVer(a.version, b.version))
    .map(c => ({ ...c, matches: !!match(c), label: `${kind === 'godot' ? 'Godot' : 'Unreal Engine'} ${c.version || '(version unknown)'}${c.console ? ' (console)' : ''}` }));
}
/** versionOf(kind, exe): the engine's real version. Godot: `--version` (fast, no window); Unreal: Engine/Build/Build.version. */
const verCache = new Map();
function versionOf(kind, exe) {
  if (!exe || !isFile(exe)) return Promise.resolve({ ok: false, missing: true, version: '' });
  let key = ''; try { const st = fs.statSync(exe); key = `${kind}|${exe}|${st.size}|${st.mtimeMs}`; } catch { }
  if (verCache.has(key)) return Promise.resolve(verCache.get(key));
  return versionOf_(kind, exe).then((r) => { verCache.set(key, r); return r; });
}
function versionOf_(kind, exe) {
  return new Promise((res) => {
    if (kind === 'unreal') {
      let dir = path.dirname(exe);
      for (let i = 0; i < 6 && path.basename(dir) !== 'Engine'; i++) dir = path.dirname(dir);
      try { const j = JSON.parse(fs.readFileSync(path.join(dir, 'Build', 'Build.version'), 'utf8')); return res({ ok: true, version: `${j.MajorVersion}.${j.MinorVersion}.${j.PatchVersion || 0}` }); } catch { }
      return res({ ok: true, version: verOf(exe.replace(/[\\/]Engine[\\/].*$/, '')) });
    }
    require('child_process').execFile(exe, ['--version'], { timeout: 5000, windowsHide: true, killSignal: 'SIGKILL' }, (e, out) => {
      const v = verOf(String(out || '').split('\n').find(l => /^\d+\.\d+/.test(l.trim())) || '');
      res({ ok: true, version: v || verOf(path.basename(exe)) });
    });
  });
}
/**
 * compare(kind, project, engine) -> {level: 'ok'|'warn'|'block'|'unknown', text}
 * block: the project is newer than the engine (it can't open it), or another major version (Godot 4 would convert a Godot 3 project);
 * warn: same major, older project (the editor may upgrade its files) or a different minor.
 */
function compare(kind, project, engine) {
  const name = kind === 'godot' ? 'Godot' : 'Unreal Engine';
  if (!project || !engine) return { level: 'unknown', text: !project ? `The project doesn’t say which ${name} version it needs.` : `The version of this ${name} is unknown.` };
  const p = project.split('.').map(Number), e = engine.split('.').map(Number);
  if (p[0] !== e[0]) return { level: 'block', text: `The project is made with ${name} ${project} but this ${name} is ${engine}: another major version. ${p[0] > e[0] ? 'It can’t open the project.' : `It would try to convert the project to ${name} ${e[0]} and change its files.`} Choose a ${name} ${p[0]}.x.` };
  if ((p[1] || 0) > (e[1] || 0)) return { level: 'block', text: `The project is made with ${name} ${project}, which is newer than this ${name} ${engine}: it can’t open the project safely. Choose ${name} ${p[0]}.${p[1]} or newer.` };
  if ((p[1] || 0) < (e[1] || 0)) return { level: 'warn', text: `The project is made with ${name} ${project} and this ${name} is ${engine}. A newer editor can update the project’s files when it opens it: keep a backup (or use version control), or choose ${name} ${p[0]}.${p[1]}.` };
  return { level: 'ok', text: `Same version as the project (${name} ${engine}).` };
}
module.exports = { find, projectInfo, versionOf, compare, cmpVer, editorFrom, searchDisks, parseRegistry, launcherList, readText };
