// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// A stand-in for the desktop bridge (window.colander), used only by tools/docshots.py to take Windows-looking screenshots.
(() => {
  const first = location.search.includes('first');
  let settings = {}, lastRun = null;
  const kinds = { exe: ['exe', 'Windows program', 'windows', 'x64'], dmg: ['dmg', 'macOS disk image', 'macos', 'unknown'], appimage: ['appimage', 'Linux AppImage', 'linux', 'x64'] };
  const AI = { hasKey: true, model: 'google/gemini-2.5-flash', provider: 'openrouter', ready: true, mcp: { enabled: false } };
  window.colander = {
    boot: async () => ({ settings, lastRun, ai: AI, info: { name: 'Colander', version: '1.0.0-beta.11', host: 'windows', hostName: 'Windows', documents: 'C:\\Users\\Alex\\Documents', data: 'C:\\Users\\Alex\\AppData\\Roaming\\Colander\\ColanderData', firstRun: first, screens: [{ i: 0, w: 2560, h: 1440, primary: true }, { i: 1, w: 1920, h: 1080, primary: false }] } }),
    setSettings: async (p) => { Object.assign(settings, p); return true; }, setLastRun: async (r) => { lastRun = r; return true; },
    inspect: async (p) => {
      if (/project\.godot$|Bazaar$/.test(p)) return { ok: true, project: 'godot', kind: 'godot-project', kindLabel: 'Godot project', engine: 'godot', path: 'C:\\Projects\\NeonBazaar', name: 'Neon Bazaar', platform: 'windows', platformName: 'Windows', arch: 'any', size: 0, native: true, host: 'windows', hostName: 'Windows', notes: [], projectInfo: { version: '4.2', mainScene: 'res://main.tscn' } };
      const ext = p.split('.').pop().toLowerCase(), k = kinds[ext]; const name = p.split('\\').pop();
      return k ? { ok: true, path: p, name, kind: k[0], kindLabel: k[1], platform: k[2], platformName: { windows: 'Windows', macos: 'macOS', linux: 'Linux' }[k[2]], arch: k[3], size: 412e6, host: 'windows', hostName: 'Windows', native: k[2] === 'windows', notes: [], appLike: /blender/i.test(name) ? 'known' : '' } : { ok: false, why: 'not a program' }; },
    dialog: async () => null, saveText: async () => null, readText: async () => null, setTitle: async () => { }, showItem: async () => { }, openPath: async () => '', openExternal: async () => { },
    openDataDir: async () => { }, openManual: async () => '', info: async () => ({}), startupFiles: async () => [], desktopShortcut: async () => ({ ok: true, exists: false }),
    registerThemeFiles: async () => ({ ok: true }), firstRunDone: async () => true, setRunActive: async () => true, closeNow: async () => { },
    onCloseRequest: () => { }, onOpenPaths: () => { }, pathForFile: () => '',
    compatDetect: async () => [{ id: 'wsl', name: 'WSL', found: true, path: 'C:\\Windows\\System32\\wsl.exe', launch: true, distros: ['Ubuntu'] },
      { id: 'virtualbox', name: 'VirtualBox', found: true, path: 'C:\\Program Files\\Oracle\\VirtualBox\\VBoxManage.exe', launch: true, vm: true, vms: [{ name: 'Win11 test', running: false }, { name: 'macOS Sonoma', running: false }] },
      { id: 'hyperv', name: 'Hyper-V', found: false, path: '', launch: false }, { id: 'qemu', name: 'QEMU', found: false, path: '', launch: false }],
    setVmSecret: async () => ({ ok: true }),
    aiStatus: async () => AI, runPause: async () => true, scanEngines: async () => ({ godot: { list: [], favourite: '', favouriteOk: false }, unreal: { list: [], favourite: '', favouriteOk: false } }),
    bundleList: async () => [['crash', 'Monkey test', 'NeonBazaar 2026-12-19 14.02.11 - crash', 97000, 61e6, true], ['issues', 'Asset / Log Audit', 'NeonBazaar 2026-12-19 13.58.40 - audit - issues', 60000, 9.2e6, false], ['pass', 'Input / Bounds Check', 'NeonBazaar 2026-12-19 13.57.02 - sweep - pass', 41000, 7.9e6, false], ['pass', 'Smoke / Launch', 'NeonBazaar 2026-12-19 13.56.30 - smoke - pass', 20000, 3.1e6, false]]
      .map(([result, check, run, durationMs, size, critique]) => ({ result, check, run, durationMs, size, critique, dir: 'C:\\Users\\Alex\\Documents\\Colander Runs\\' + run, files: { video: 'video.mp4', log: 'run.log' } })),
    readCritique: async () => window.MOCK_CRITIQUE || null,
    findEngines: async () => [{ path: 'C:\\Users\\Alex\\Downloads\\Godot_v4.2.2-stable_win64_console.exe', label: 'Godot 4.2.2 (console)', matches: true }, { path: 'C:\\Users\\Alex\\Downloads\\Godot_v4.3-stable_win64.exe', label: 'Godot 4.3', matches: false }],
    padStatus: async () => ({ ok: false, text: 'ViGEmBus is not installed. Install it from github.com/nefarius/ViGEmBus/releases to send gamepad input.' }), setPreview: async () => true,
    // a pretend run: a few lines of game output, a crash when the script says so (window.MOCK_CRASH)
    run: {
      _cb: null, _t: [],
      onEvent(cb) { this._cb = cb; },
      async start(cfg) {
        if (/\.dmg$/i.test(cfg.path)) return { ok: false, why: 'No way to run a macOS build on this Windows computer was found.', missing: ['macOS builds run only on a Mac, or in a macOS virtual machine where Apple’s license allows it.', 'VirtualBox is installed: choose a VM in Preferences › Virtual machine (Guest Additions, a user account and the shared folder).'], layers: [{ name: 'WSL', found: true }, { name: 'VirtualBox', found: true }] };
        const cb = (e) => this._cb && this._cb(e), t0 = Date.now() - (window.MOCK_AGE || 0);
        cb({ type: 'state', state: 'starting' }); cb({ type: 'info', text: `Launching: "${cfg.path}" ${cfg.args.join(' ')}  (in ${cfg.path.replace(/\\[^\\]+$/, '')})` });
        setTimeout(() => { cb({ type: 'state', state: 'running', startedAt: t0 }); cb({ type: 'info', text: 'Started (process 18244).' });
          ['Mono path[0] = C:/Games/Neon Bazaar/NeonBazaar_Data/Managed', 'Initialize engine version: 6000.0.23f1', 'Direct3D: Version: Direct3D 11.0 [level 11.1]', 'Loading scene: Bazaar_Main', 'Player spawned at (12.0, 0.0, -4.5)'].forEach(l => cb({ type: 'out', text: l }));
          cb({ type: 'err', text: 'The referenced script (NPCDialog) on this Behaviour is missing!' });
          cb({ type: 'info', text: 'Random input: 10 actions/s, with Windows input agent.' }); cb({ type: 'info', text: 'Game window found: 1280×720 at 320,180.' });
          cb({ type: 'telemetry', cpu: 22.5, mem: 1290 });
          if (window.MOCK_FRAME) cb({ type: 'frame', jpg: window.MOCK_FRAME }); cb({ type: 'info', text: 'Recording the game window (1280×720) at 30 fps.' });
          cb({ type: 'progress', actions: 812, stats: { move: 190, click: 260, drag: 41, wheel: 22, tap: 210, hold: 63, combo: 26, skipped: 4 } });
          if (window.MOCK_CRASH) setTimeout(() => { cb({ type: 'err', text: 'NullReferenceException: Object reference not set to an instance of an object' }); cb({ type: 'err', text: '  at InventoryUI.OnDrop (UnityEngine.EventSystems.PointerEventData data)' }); cb({ type: 'end', reason: 'exited', code: -1073741819, signal: null, exit: 'code 0xC0000005: access violation (the game read or wrote memory it doesn’t own)', ranMs: 97000, failed: '', problem: '', actions: 968, result: 'crash' });
            setTimeout(() => cb({ type: 'bundle', dir: 'C:\\Users\\Alex\\Documents\\Colander Runs\\NeonBazaar 2026-12-19 14.02.11 - crash', files: { log: 'run.log', video: 'video.mp4', inputs: 'inputs.csv', telemetry: 'telemetry.csv', screenshot: 'screenshot.png', summary: 'summary.json', text: 'summary.txt' }, telemetry: { cpuAvg: 18.4, cpuPeak: 41.2, memPeak: 1384 } }), 100); }, 200);
        }, 100);
        return { ok: true, how: 'native', layer: null, native: true, engine: 'unity' };
      },
      async stop() { this._cb && this._cb({ type: 'end', reason: 'user', code: 0, signal: null, exit: 'code 0', ranMs: 5000 }); return true; },
    },
  };
})();
