// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The process launcher: starts a build natively or through Wine / WSL / a VirtualBox guest, streams its stdout and stderr
// line by line, ends it after the run's duration, and stops it cleanly (then forcefully) on Stop or quit.
// Pure Node; it reports everything as events: {type:'state'|'out'|'err'|'info'|'warn'|'end', ...}. No Electron, no UI.
'use strict';
const { spawn, execFile, execFileSync } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { wslPath, vboxList, run: exec } = require('./compat');
const target = require('./target');
const { Watchdog } = require('./watchdog');
const { Fuzzer } = require('./fuzzer');
const { Recorder } = require('./recorder');
const { Bundle } = require('./bundle');
const { PadOut } = require('./input/pad');
const checks = require('./checks');
const ERROR_LINE = /(exception\b|\bfatal\b|assert(ion)? failed|\bpanic(ked)?\b|segmentation fault|stack ?trace|\bunhandled\b|\bcrash(ed)?\b|\berror\s*:)/i;

// the input backend for this computer (Windows: PowerShell + C# agent, macOS: JXA agent, Linux: xdotool)
function backendClass() {
  if (IS_WIN) return require('./input/win').WinInput;
  if (process.platform === 'darwin') return require('./input/mac').MacInput;
  return require('./input/x11').X11Input;
}

const IS_WIN = process.platform === 'win32';
const GRACE_MS = 3000;            // time a game gets to close by itself before it is ended forcefully
const MAX_LINE = 4000;

// Windows NTSTATUS crash codes and POSIX signals, in plain words (the Events panel and, later, the crash detector use them)
const NTSTATUS = { 0xC0000005: 'access violation (the game read or wrote memory it doesn’t own)', 0xC00000FD: 'stack overflow (usually endless recursion)',
  0xC0000409: 'fail-fast / stack buffer overrun', 0x80000003: 'breakpoint (a debug assert was hit)', 0xC0000374: 'heap corruption', 0xC000001D: 'illegal instruction (CPU feature missing?)',
  0xC0000135: 'a DLL is missing', 0xC0000142: 'a DLL failed to start', 0xC0000094: 'integer division by zero', 0xC000013A: 'closed with Ctrl+C', 0x40010004: 'ended by the system' };
const SIGNALS = { SIGSEGV: 'segmentation fault (bad memory access)', SIGABRT: 'aborted (an assert or an uncaught exception)', SIGBUS: 'bus error (bad memory access)',
  SIGFPE: 'arithmetic error (e.g. division by zero)', SIGILL: 'illegal instruction', SIGKILL: 'killed', SIGTERM: 'asked to quit', SIGTRAP: 'trap (debugger breakpoint)' };
function describeExit(code, signal) {
  if (signal) return `signal ${signal}${SIGNALS[signal] ? ': ' + SIGNALS[signal] : ''}`;
  if (code == null) return 'unknown exit';
  const u = code >>> 0;
  if (NTSTATUS[u]) return `code 0x${u.toString(16).toUpperCase()}: ${NTSTATUS[u]}`;
  if (code > 128 && code < 160 && !IS_WIN) { const sig = Object.entries(os.constants.signals).find(([, n]) => n === code - 128); if (sig) return `code ${code} (signal ${sig[0]}${SIGNALS[sig[0]] ? ': ' + SIGNALS[sig[0]] : ''})`; }
  return `code ${code}${u > 0xffff ? ` (0x${u.toString(16).toUpperCase()})` : ''}`;
}

class Run extends EventEmitter {
  /** cfg: {target (inspect result), plan, args[], env{}, cwd, durationMs|null, resumeFrom, vm, vmPassword, fuzz (opts.fuzz), seed (uint32), skip (actions already played), hangMs} */
  constructor(cfg) {
    super(); this.cfg = cfg; this.child = null; this.state = 'idle'; this.timer = null; this.killT = null; this.cleanup = []; this.stopReason = ''; this.startedAt = 0;
    this.events = []; this.errorLines = 0; this.segments = 0; this.preview = cfg.preview !== false; this.warned = {}; this.tele = { n: 0, cpuSum: 0, cpuPeak: 0, memPeak: 0, last: null, lastWrite: 0 };
    this.t0 = new Date(); this.audit = new checks.LogAudit(); this.samples = []; this.pausedMs = 0; this.pausedAt = 0; this.check = cfg.check || '';
    // everything that happens also goes to the Run Bundle
    this.on('event', (e) => this.record(e));
  }
  record(e) {
    const b = this.bundle, time = new Date().toTimeString().slice(0, 8);
    if (e.type === 'out' || e.type === 'err') { b?.line(e.type === 'out' ? 'stdout' : 'stderr', e.text); if (ERROR_LINE.test(e.text)) this.errorLines++; this.audit.line(e.text); this.audit.any = true; return; }
    if (e.type === 'info' || e.type === 'warn') return b?.line('colander', (e.type === 'warn' ? '! ' : '') + e.text);
    if (['freeze', 'crash', 'still', 'fullscreen'].includes(e.type)) { b?.line(e.type, e.text); this.events.push({ time, type: e.type, text: e.text }); }
    if (e.type === 'state' && e.state === 'running') this.events.push({ time, type: 'start', text: 'The game is running' });
  }
  info(text, type = 'info') { this.emit('event', { type, text }); }
  setState(state) { this.state = state; this.emit('event', { type: 'state', state, startedAt: this.startedAt }); }

  async start() {
    const { target: t, plan } = this.cfg;
    this.setState('starting');
    if (this.cfg.bundleRoot) {
      try { this.bundle = new Bundle(this.cfg.bundleRoot, t.name, this.check && this.check !== 'monkey' ? this.check : ''); this.info(`Run Bundle: ${this.bundle.dir}`); }
      catch (e) { this.info(`The Run Bundle folder could not be made (${e.code || e.message}): this run is not saved. Choose another folder in Debug Options › Capture.`, 'warn'); }
    }
    if (plan.how !== 'native') this.info(`Using ${plan.layer.name}: ${plan.layer.path}`);
    try {
      const cmd = await this.command(t, plan);
      if (this.stopReason) return this.finish({ code: null, signal: null });         // Stop was pressed while a VM was starting
      this.info(`Launching: ${[cmd.file, ...cmd.args].map(q).join(' ')}${cmd.cwd ? `  (in ${cmd.cwd})` : ''}`);
      const child = this.child = spawn(cmd.file, cmd.args, { cwd: cmd.cwd, env: cmd.env, windowsHide: false, detached: !IS_WIN, stdio: ['ignore', 'pipe', 'pipe'] });
      this.lines(child.stdout, 'out'); this.lines(child.stderr, 'err');
      child.once('error', (e) => { this.spawnError = e; if (!this.startedAt) setTimeout(() => this.finish({ code: null, signal: null }), 50); });
      child.once('spawn', () => {
        this.startedAt = Date.now(); this.setState('running');
        this.info(`Started (process ${child.pid})${plan.how !== 'native' ? ' through ' + plan.layer.name : ''}.`);
        const left = this.cfg.durationMs == null ? null : Math.max(1000, this.cfg.durationMs - (this.cfg.resumeFrom || 0));
        // the sweep has no fixed time: it ends when every input was sent (with a 10-minute safety limit)
        if (left != null || this.check === 'sweep') this.armTimer(left ?? 600000);
        this.watch().catch((e) => this.info('Watchdog: ' + e.message, 'warn'));
      });
      child.once('close', (code, signal) => this.finish({ code, signal }));
    } catch (e) { this.info(e.message, 'warn'); this.finish({ code: null, signal: null, failed: e.message }); }
  }

  armTimer(ms) { this.timerEnd = Date.now() + ms; clearTimeout(this.timer); this.timer = setTimeout(() => this.stop('timeout'), ms); }
  /** pause(on): no input (held keys and buttons released), the run's clock stops; the game keeps running and is still watched */
  async pause(on) {
    on = !!on;
    if (this.state !== 'running' || this.stopReason || on === !!this.pausedAt) return false;
    if (on) { this.pausedAt = Date.now(); if (this.timer) { clearTimeout(this.timer); this.timer = null; this.timeLeft = Math.max(1000, this.timerEnd - Date.now()); } }
    else { this.pausedMs += Date.now() - this.pausedAt; this.pausedAt = 0; if (this.timeLeft != null) { this.armTimer(this.timeLeft); this.timeLeft = null; } }
    if (this.fuzzer) await this.fuzzer.pause(on);
    this.bundle?.line('colander', on ? 'Paused (no input; the clock stops).' : 'Resumed.');
    this.events.push({ time: new Date().toTimeString().slice(0, 8), type: on ? 'paused' : 'resumed', text: on ? 'Paused by you' : 'Resumed' });
    this.emit('event', { type: 'paused', paused: on, pausedMs: this.pausedMs, pausedAt: this.pausedAt });
    return true;
  }
  activeMs() { return this.startedAt ? Date.now() - this.startedAt - this.pausedMs - (this.pausedAt ? Date.now() - this.pausedAt : 0) : 0; }
  // the command line for each way of running
  async command(t, plan) {
    const args = this.cfg.args || [], userEnv = this.cfg.env || {}, env = { ...process.env, ...userEnv };
    const own = t.kind === 'app' ? path.dirname(t.path) : path.dirname(t.launch || t.path);
    let cwd = this.cfg.cwd || own;
    if (plan.how === 'native') {
      // an unpackaged project: the user's engine binary with the project and mode flags (main.js builds t.projectArgs)
      if (t.project) { const dir = t.project === 'godot' ? t.path : path.dirname(t.path); return { file: t.launch, args: [...t.projectArgs, ...args], cwd: this.cfg.cwd || dir, env }; }
      if (t.kind === 'dmg') { const app = await this.mountDmg(t.path); return { file: app.launch, args, cwd: this.cfg.cwd || path.dirname(app.path), env }; }
      if (t.kind === 'script' && /\.(bat|cmd)$/i.test(t.path)) return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/c', t.path, ...args], cwd, env };
      if (!IS_WIN) this.ensureExecutable(t.launch);
      return { file: t.launch, args, cwd, env };
    }
    if (plan.how === 'wine') {
      if (!('WINEDEBUG' in userEnv)) env.WINEDEBUG = '-all';           // Wine's own chatter would bury the game's output
      return { file: plan.layer.path, args: [t.launch, ...args], cwd, env };
    }
    if (plan.how === 'wsl') {
      const pairs = Object.entries(userEnv).map(([k, v]) => `${k}=${v}`);
      return { file: plan.layer.path, args: ['--cd', wslPath(cwd), '--exec', 'env', ...pairs, wslPath(t.launch), ...args], cwd: undefined, env: process.env };
    }
    if (plan.how === 'virtualbox') return this.vboxCommand(plan, args, userEnv);
    throw new Error('Unknown way of running: ' + plan.how);
  }

  // the freeze watchdog and, when asked, the random input - both on the game's own window
  async watch() {
    const { plan } = this.cfg, f = this.cfg.fuzz || { on: false }, direct = plan.how === 'native' || plan.how === 'wine';
    if (!direct) {
      this.info(`${plan.layer.name}: Colander sees only whether the game exits, so freezes are not detected${f.on ? ' and random input can’t reach the game yet' : ''}.`, 'warn');
      setTimeout(() => this.record_(null), 3000);              // the whole screen is filmed (the VM's or WSL's window is on it)
      return;
    }
    if (this.cfg.target.headless) this.info('Headless: the game runs without a window, so there is no input, no video and no picture checks; crashes, exit codes and deadlocks are still detected.', 'warn');
    const B = backendClass(), chk = B.check();
    let backend = null;
    if (chk.ok) {
      const b = new B(), r = await b.start();
      if (this.state !== 'running') { b.close(); return; }
      if (r.ok) backend = b; else { b.close(); this.info(r.why, 'warn'); }
    } else if (f.on || IS_WIN) this.info(chk.why, 'warn');
    this.backend = backend;
    const dog = this.dog = new Watchdog({ root: this.child.pid, timeoutMs: (this.cfg.hangMs || 10000), backend, lastOutput: () => this.lastOutputAt });
    dog.on('window', async (w) => {
      this.info(w ? `Game window found: ${w.w}×${w.h} at ${w.x},${w.y}.` : 'The game’s window is gone.');
      if (!w) return;
      this.sawWindow = true;
      if (await this.placeOnScreen(w)) return;                      // it moves: the 'moved' handler starts the recording there
      this.fullscreenCheck(w); if (!this.rec) this.record_(w);
    });
    dog.on('moved', (w) => this.moved(w));
    dog.on('sample', (s) => this.sample(s));
    // no window after 10 s (a console program, or no window lookup on this system): film the whole screen
    setTimeout(() => { if (!this.rec && this.state === 'running') this.record_(null); }, 10000);
    dog.on('freeze', ({ why }) => { this.problem = why; this.emit('event', { type: 'freeze', text: why }); this.stop('freeze'); });
    dog.on('crash', ({ why }) => { this.problem = why; this.emit('event', { type: 'crash', text: why }); this.stop('crash'); });
    dog.start();
    if (f.on && backend) {
      let pad = null;
      if (f.gamepad) {
        pad = this.pad = new PadOut(backend); const r = await pad.open();
        if (r.ok) this.info('Virtual gamepad plugged in (Xbox 360 layout).'); else { this.info('Gamepad: ' + r.why, 'warn'); this.pad = pad = null; }
        if (this.state !== 'running') return;
      }
      const fz = this.fuzzer = new Fuzzer({ backend, watchdog: dog, fuzz: f, seed: this.cfg.seed >>> 0, skip: this.cfg.skip || 0, pad, sweep: this.check === 'sweep', displays: this.cfg.displays });
      fz.on('done', () => { this.info(`Sweep finished: all ${fz.sweep.total} inputs were sent.`); setTimeout(() => this.stop('done'), 2000); });
      fz.on('event', (e) => this.emit('event', e));
      fz.on('progress', (p) => { this.actions = p.actions; this.emit('event', { type: 'progress', ...p }); });
      fz.on('action', (a) => this.bundle?.input(a));
      fz.on('person', () => { this.info('You used the mouse or keyboard: stopping the run (Debug Options › When I use the computer).'); this.personStop = true; this.stop('user'); });
      if (backend.layout) this.layout0 = await backend.layout();
      this.info(this.check === 'sweep' ? `Input / Bounds Check: ${fz.sweep.total} fixed inputs (every key, a grid of clicks, wheel, drag, corners${f.gamepad ? ', pad buttons' : ''}) at ${f.rate}/s, with ${backend.name}.`
        : `Random input: ${f.rate} actions/s${this.cfg.skip ? `, continuing from action ${this.cfg.skip}` : ''}, with ${backend.name}.`);
      fz.start();
    } else if (f.on) this.info('Random input is off for this run (see the message above).', 'warn');
  }
  // the recording (video, or a 2 fps film kept only for the last picture)
  async record_(w) {
    const c = this.cfg.capture || {}; if (this.rec || !(c.video || c.screenshot || this.preview) || this.state !== 'running' || this.cfg.target.headless) return;
    if (!this.bundle) return;
    if (!this.cfg.ffmpeg) { this.info('Video and screenshots need ffmpeg, which was not found. ' + (process.platform === 'darwin' ? 'Install it with: brew install ffmpeg' : 'Install it with your package manager (for example: sudo apt install ffmpeg).'), 'warn'); return; }
    const n = ++this.segments, name = n === 1 ? 'video.mp4' : `video-${n}.mp4`;
    const file = c.video ? this.bundle.file(n === 1 ? 'video' : 'video' + n, name) : path.join(this.bundle.dir, n === 1 ? '.screen.mp4' : `.screen-${n}.mp4`);
    this.lastFilm = file;
    const stillSec = Math.round((this.cfg.hangMs || 10000) / 1000);
    const rec = this.rec = new Recorder({ ffmpeg: this.cfg.ffmpeg, file, fps: c.video ? c.fps : 2, region: w ? { x: w.x, y: w.y, w: w.w, h: w.h } : null, stillSec: c.video || c.stillEnds ? stillSec : 0, mac: { scale: this.cfg.macScale || 1 } });
    rec.on('error', ({ text }) => this.info(text, 'warn'));
    rec.on('frame', (jpg) => { if (this.preview) this.emit('event', { type: 'frame', jpg: jpg.toString('base64') }); });
    rec.on('still', () => {
      if (this.dog?.win && this.coversDisplay(this.dog.win)) this.fullscreenCheck(this.dog.win, true);
      const why = `the picture did not change for ${stillSec} s`;
      this.emit('event', { type: 'still', text: why[0].toUpperCase() + why.slice(1) + (c.stillEnds ? '' : ' (the run goes on)') });
      if (c.stillEnds && this.state === 'running') { this.problem = why; this.emit('event', { type: 'freeze', text: why }); this.stop('freeze'); }
    });
    const r = await rec.start();
    if (!r.ok) { this.rec = null; this.info('Recording could not start: ' + r.why, 'warn'); return; }
    this.info(c.video ? `Recording ${r.region ? `the game window (${r.region.w}×${r.region.h})` : 'the whole screen'} at ${c.fps} fps.` : 'Filming at 2 fps for the final screenshot.');
    if (this.state !== 'running' && this.state !== 'stopping') rec.stop();
  }
  // the window moved or changed size: wait until it settles, then film the new area into the next video file
  moved(w) {
    clearTimeout(this.moveT);
    this.moveT = setTimeout(async () => {
      const now = this.dog?.win; if (!now || this.state !== 'running') return;
      this.info(`The game’s window moved or changed size: ${now.w}×${now.h} at ${now.x},${now.y}.`);
      this.fullscreenCheck(now);
      const rec = this.rec; if (!rec) { if (this.state === 'running') this.record_(now); return; }
      this.rec = null; await rec.stop(); if (this.state === 'running') this.record_(now);
    }, 1500);
  }
  // "Run on screen": put the game's window on the chosen screen before anything else (Windows and Linux)
  async placeOnScreen(w) {
    const i = this.cfg.screen, d = (this.cfg.displays || [])[i];
    if (this.placed || i == null || i < 0 || !d) return false;
    this.placed = true;
    const inside = w.x >= d.x && w.y >= d.y && w.x + w.w <= d.x + d.w && w.y + w.h <= d.y + d.h;
    if (inside) return false;
    if (!this.backend?.place) { this.info('Moving the game to another screen is possible on Windows and Linux only.', 'warn'); return false; }
    await this.backend.place(w, d);
    this.info(`Moved the game’s window to screen ${i + 1}.`);
    return true;
  }
  coversDisplay(w) { return (this.cfg.displays || []).some(d => Math.abs(w.x - d.x) <= 2 && Math.abs(w.y - d.y) <= 2 && w.w >= d.w - 2 && w.h >= d.h - 2); }
  // a window that covers a whole screen may be exclusive fullscreen: on Windows it can record black and the safe zone is the whole screen
  fullscreenCheck(w, still) {
    if (!this.coversDisplay(w) || this.warned.fs === (still ? 2 : 1) || (this.warned.fs === 2)) return;
    this.warned.fs = still ? 2 : 1;
    const text = still ? 'The game fills the screen and the picture isn’t changing: if it uses exclusive fullscreen, the recording may be black or frozen. Switch the game to windowed or borderless fullscreen.'
      : 'The game fills the whole screen. If it uses exclusive fullscreen, the video may be black and Alt+Tab-style switching is slow; windowed or borderless fullscreen works best.';
    this.emit('event', { type: 'fullscreen', text });
  }
  setPreview(on) { this.preview = !!on; }

  // CPU (% of the whole computer, like Task Manager) and memory of the game's processes
  sample(s) {
    const T = this.tele, c = this.cfg.capture || {};
    if (s.cpu == null) return;
    if (T.last) {
      const dt = s.at - T.last.at, cpu = dt > 0 ? Math.max(0, Math.min(100, (s.cpu - T.last.cpu) / dt * 100 / os.cpus().length)) : 0, mem = Math.round((s.mem || 0) / 1048576);
      if (this.samples.length < 50000) this.samples.push({ t: s.at, mem });
      T.n++; T.cpuSum += cpu; T.cpuPeak = Math.max(T.cpuPeak, cpu); T.memPeak = Math.max(T.memPeak, mem);
      if (c.telemetry && this.bundle && s.at - T.lastWrite >= (c.telemetryEvery || 5) * 1000 - 100) { T.lastWrite = s.at; this.bundle.sample({ cpu: cpu.toFixed(1), mem, procs: s.procs }); this.emit('event', { type: 'telemetry', cpu: +cpu.toFixed(1), mem }); }
    }
    T.last = s;
  }

  // input first, then the helpers: nothing may stay pressed
  async quiet() {
    const fz = this.fuzzer, b = this.backend; this.fuzzer = null; this.backend = null;
    if (this.dog) { this.dog.stop(); this.dog = null; }
    const pad = this.pad; this.pad = null;
    try {
      if (fz) await fz.stop(); if (pad) await pad.close();
      // a keyboard layout switch during the run (Windows: Alt+Shift) is undone, so the person's keys keep working
      if (b?.layout && this.layout0 != null) { const now = await b.layout(); if (now != null && now !== this.layout0 && await b.setLayout(this.layout0)) this.info('The keyboard layout changed during the run: Colander switched it back.', 'warn'); }
    } finally { if (b) b.close(); }
  }

  ensureExecutable(p) {
    try { fs.accessSync(p, fs.constants.X_OK); } catch {
      try { fs.chmodSync(p, fs.statSync(p).mode | 0o111); this.info(`${path.basename(p)} was not marked as executable: Colander marked it (chmod +x).`); }
      catch (e) { throw new Error(`${path.basename(p)} is not executable and Colander can’t change it (${e.code}). Run: chmod +x "${p}"`); }
    }
  }

  // macOS: attach the disk image read-only without opening Finder, run the app inside, detach at the end
  async mountDmg(dmg) {
    const mnt = fs.mkdtempSync(path.join(os.tmpdir(), 'colander-dmg-'));
    this.info('Opening the disk image…');
    const r = await exec('hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mnt, dmg], 120000);
    if (!r.ok) throw new Error('The disk image could not be opened: ' + (r.err || r.out).trim().slice(0, 300));
    this.cleanup.push(() => execFile('hdiutil', ['detach', mnt, '-force'], () => fs.rm(mnt, { recursive: true, force: true }, () => { })));
    const appName = fs.readdirSync(mnt).find(f => f.endsWith('.app') && !f.startsWith('.'));
    if (!appName) throw new Error('The disk image has no .app at its top level.');
    const app = target.inspect(path.join(mnt, appName));
    if (!app.ok || !app.launch) throw new Error(`${appName} has no program inside Contents/MacOS.`);
    this.info(`Running ${appName} from the disk image.`);
    return app;
  }

  // VirtualBox: the VM must run with the Guest Additions; the build is reached through the shared folder
  async vboxCommand(plan, args, userEnv) {
    const vb = plan.layer.path, vm = this.cfg.vm;
    const vms = await vboxList(vb), me = vms.find(v => v.name === vm.name);
    if (!me) throw new Error(`The VirtualBox VM “${vm.name}” was not found. Choose another one in Preferences › Virtual machine.`);
    if (!me.running) {
      this.info(`Starting the VM “${vm.name}”… (Colander waits up to 3 minutes for a user to be logged in)`);
      const s = await exec(vb, ['startvm', vm.name, '--type', 'gui'], 60000);
      if (!s.ok) throw new Error('The VM could not start: ' + (s.err || s.out).trim().slice(0, 300));
      const until = Date.now() + 180000;
      for (;;) {
        if (this.stopReason) return {};
        const g = await exec(vb, ['guestproperty', 'get', vm.name, '/VirtualBox/GuestInfo/OS/LoggedInUsers']);
        if (/Value:\s*[1-9]/.test(g.out)) break;
        if (Date.now() > until) throw new Error('The VM started but nobody logged in within 3 minutes, or the Guest Additions are missing.');
        await new Promise(r => setTimeout(r, 3000));
      }
    }
    // the password goes in a private temp file, never on the command line (other programs could read it there)
    const pf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'colander-vb-')), 'p');
    fs.writeFileSync(pf, this.cfg.vmPassword || '', { mode: 0o600 });
    this.cleanup.push(() => fs.rm(path.dirname(pf), { recursive: true, force: true }, () => { }));
    this.vbox = { exe: vb, auth: ['--username', vm.user, '--passwordfile', pf] };
    const sep = plan.guestExe.startsWith('/') ? '/' : '\\', gdir = plan.guestExe.slice(0, plan.guestExe.lastIndexOf(sep)) || sep;
    const putenv = Object.entries(userEnv).flatMap(([k, v]) => ['--putenv', `${k}=${v}`]);
    return { file: vb, args: ['guestcontrol', vm.name, ...this.vbox.auth, 'run', '--exe', plan.guestExe, '--cwd', this.cfg.cwdGuest || gdir, '--wait-stdout', '--wait-stderr', ...putenv, '--', plan.guestExe, ...args], cwd: undefined, env: process.env };
  }

  lines(stream, type) {
    let buf = '';
    stream.setEncoding('utf8');
    stream.on('data', (d) => {
      buf += d; let i;
      this.lastOutputAt = Date.now();
      while ((i = buf.search(/\r?\n/)) >= 0) { this.emit('event', { type, text: buf.slice(0, i).slice(0, MAX_LINE) }); buf = buf.slice(buf[i] === '\r' ? i + 2 : i + 1); }
      if (buf.length > MAX_LINE) { this.emit('event', { type, text: buf.slice(0, MAX_LINE) }); buf = ''; }
    });
    stream.on('end', () => { if (buf) this.emit('event', { type, text: buf }); buf = ''; });
  }

  /** stop(reason): 'user' | 'timeout' | 'quit' | 'freeze' | 'crash'. Releases the input, asks the game to close, ends it after GRACE_MS. */
  async stop(reason = 'user') {
    if (this.stopReason || this.state === 'ended') return;
    this.stopReason = reason; clearTimeout(this.timer);
    await this.quiet().catch(() => { });
    const c = this.child;
    if (this.pausedAt) { this.pausedMs += Date.now() - this.pausedAt; this.pausedAt = 0; }
    if (!c || c.exitCode !== null || c.signalCode !== null || !c.pid) { if (this.state === 'starting' && !c) this.info('Stopping while the run was starting…'); return; }
    this.setState('stopping');
    this.info({ done: 'The sweep is done: closing the game.', timeout: 'Time is up: closing the game.', quit: 'Colander is closing: closing the game.', freeze: 'The game is frozen: closing it.', crash: 'The game crashed: closing it and its error dialog.' }[reason] || 'Stop: closing the game.');
    if (this.vbox) exec(this.vbox.exe, ['guestcontrol', this.cfg.vm.name, ...this.vbox.auth, 'closesession', '--all'], 10000);
    this.signal(false);
    this.killT = setTimeout(() => { if (this.state !== 'ended') { this.info(`The game did not close within ${GRACE_MS / 1000} s: ending it.`, 'warn'); this.signal(true); } }, GRACE_MS);
  }
  // POSIX: the whole process group (the game and anything it started); Windows: taskkill on the process tree
  signal(force) {
    const pid = this.child?.pid; if (!pid) return;
    if (IS_WIN) execFile('taskkill', ['/PID', String(pid), '/T', ...(force ? ['/F'] : [])], { windowsHide: true }, () => { });
    else { try { process.kill(-pid, force ? 'SIGKILL' : 'SIGTERM'); } catch { try { this.child.kill(force ? 'SIGKILL' : 'SIGTERM'); } catch { } } }
  }
  /** killNow(): used when Colander itself is going away - no waiting */
  killNow() {
    if (this.fuzzer) { try { this.fuzzer.releaseNow(); } catch { } }
    if (this.pad) { try { this.pad.close(); } catch { } }
    if (this.rec) this.rec.kill();
    if (this.backend) this.backend.close(); if (this.dog) this.dog.stop();
    const pid = this.child?.pid; if (!pid || this.state === 'ended') return;
    this.stopReason = this.stopReason || 'quit';
    try { if (IS_WIN) execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }); else process.kill(-pid, 'SIGKILL'); } catch { }
    for (const f of this.cleanup.splice(0)) try { f(); } catch { }
  }

  finish({ code, signal, failed }) {
    if (this.state === 'ended') return;
    clearTimeout(this.timer); clearTimeout(this.killT);
    const fz = this.fuzzer; const quieted = this.quiet().catch(() => { });            // the game ended by itself: release anything still held
    for (const f of this.cleanup.splice(0)) try { f(); } catch { }
    if (this.pausedAt) { this.pausedMs += Date.now() - this.pausedAt; this.pausedAt = 0; }
    const ranMs = this.startedAt ? Math.max(0, Date.now() - this.startedAt - this.pausedMs) : 0;
    let reason = this.stopReason || 'exited';
    if (this.spawnError) { failed = this.spawnError.code === 'ENOENT' ? `The program was not found: ${this.spawnError.path || ''}` : this.spawnError.code === 'EACCES' ? 'This computer did not allow the program to start (permission denied).' : this.spawnError.message; }
    if (failed) reason = 'failed';
    this.state = 'ended';
    const actions = fz ? fz.count : (this.actions ?? (this.cfg.skip || 0));
    let result = classify(reason, code, signal);
    // the check's own judgement of a run that otherwise passed (time up, sweep done)
    let judged = null;
    if (this.check) {
      judged = checks.verdict(this.check, { sawWindow: this.sawWindow, headless: this.cfg.target.headless, durationSec: Math.round((this.cfg.durationMs || 0) / 1000), audit: this.audit, samples: this.samples, sweep: fz?.sweep || this.sweepState, leak: this.cfg.leak });
      if (result === 'pass' && ['timeout', 'done'].includes(reason) && judged.result === 'issues') { result = 'issues'; this.problem = judged.problem; }
    }
    this.judged = judged;
    // closed by itself, cleanly, within seconds and without a window: a one-copy program handing over to an open copy, or a launcher
    if (reason === 'exited' && code === 0 && !signal && ranMs < 15000 && !this.sawWindow && !this.cfg.target.headless)
      this.problem = `closed by itself after ${Math.max(1, Math.round(ranMs / 1000))} s without a window of its own. This usually means it was already open (programs that allow one copy, like Spatula or other Electron apps, hand over to the open copy and quit), or it is a launcher that starts the real game and quits. Close the open copy and start again, or drop the real game’s .exe`;
    const end = { type: 'end', reason, result, code, signal, exit: describeExit(code, signal), ranMs, pausedMs: this.pausedMs, failed: failed || '', problem: this.problem || '', actions, errorLines: this.errorLines,
      check: this.check, findings: judged?.findings || [], memory: judged?.memory || null, sweep: fz?.sweep || null };
    this.events.push({ time: new Date().toTimeString().slice(0, 8), type: result, text: `${summaryText(end)} · ${end.exit}` });
    this.lastResult = result; this.lastSummary = summaryText(end).slice(0, 200);
    this.emit('event', end);
    this.finalised = quieted.then(() => this.finalise(end)).catch((e) => this.emit('event', { type: 'warn', text: 'The Run Bundle could not be finished: ' + e.message }));
  }

  // after the end: stop filming, keep the last picture, write the summary, name the folder with the result
  async finalise(end) {
    const b = this.bundle; if (!b) return;
    const c = this.cfg.capture || {}, rec = this.rec; this.rec = null;
    if (rec) await rec.stop();
    const film = this.lastFilm || path.join(b.dir, '.screen.mp4');
    if (c.screenshot && this.cfg.ffmpeg && fs.existsSync(film) && await Recorder.lastFrame(this.cfg.ffmpeg, film, b.file('screenshot', 'screenshot.png'))) b.line('colander', 'Final screenshot saved.');
    if (!b.files.video) for (let i = 1; i <= this.segments; i++) fs.rm(path.join(b.dir, i === 1 ? '.screen.mp4' : `.screen-${i}.mp4`), { force: true }, () => { });
    const t = this.cfg.target, T = this.tele, f = this.cfg.fuzz || {};
    const out = await b.finish({
      result: end.result, reason: end.reason, summary: summaryText(end), problem: end.problem,
      build: { name: t.name, path: t.path, kind: t.kindLabel, platform: t.platformName, arch: t.arch, engine: t.engine || '' },
      mode: this.cfg.plan.how === 'native' ? 'native' : this.cfg.plan.layer.name,
      startedAt: this.t0.toISOString(), endedAt: new Date().toISOString(), durationMs: end.ranMs, continuedFrom: this.cfg.resumeFrom || 0,
      exit: { code: end.code, signal: end.signal, text: end.exit }, seed: this.cfg.seedText || String(this.cfg.seed), seedValue: this.cfg.seed >>> 0,
      input: { on: !!f.on && end.actions > (this.cfg.skip || 0), rate: f.rate, from: this.cfg.skip || 0, to: end.actions },
      errorLines: end.errorLines, telemetry: T.n ? { cpuAvg: +(T.cpuSum / T.n).toFixed(1), cpuPeak: +T.cpuPeak.toFixed(1), memPeak: T.memPeak } : null,
      events: this.events, options: this.cfg.options || null,
      ...(this.check ? { check: { id: this.check, label: checks.CHECKS[this.check]?.label || this.check, findings: end.findings, memory: end.memory, sweep: end.sweep, queue: this.cfg.queue || null } } : {}),
      pausedMs: end.pausedMs || 0 });
    this.emit('event', { type: 'bundle', dir: out.dir, files: out.files, telemetry: T.n ? { cpuAvg: +(T.cpuSum / T.n).toFixed(1), cpuPeak: +T.cpuPeak.toFixed(1), memPeak: T.memPeak } : null });
  }
}
function classify(reason, code, signal) {
  if (reason === 'failed') return 'failed';
  if (reason === 'freeze' || reason === 'crash') return reason;
  if (reason === 'exited') return code === 0 && !signal ? 'exit' : 'crash';
  // 'done': the Input / Bounds sweep sent everything and the game survived
  return 'pass';
}
function summaryText(e) {
  if (e.result === 'issues') return 'the check found problems: ' + e.problem;
  return { done: 'every sweep input was sent and the game survived', timeout: 'time is up, the game was still running', user: 'stopped by you', quit: 'stopped because Colander closed', exited: e.code === 0 && !e.signal ? 'the game closed by itself' : 'the game ended with an error',
    failed: e.failed || 'the game could not start', ...(e.reason === 'exited' && e.problem ? { exited: e.problem } : {}), freeze: 'the game froze: ' + e.problem, crash: 'the game crashed: ' + (e.problem || e.exit) }[e.reason] || e.reason;
}
const q = (s) => /[\s"]/.test(String(s)) ? `"${String(s).replace(/"/g, '\\"')}"` : String(s);

module.exports = { Run, describeExit, classify, GRACE_MS };
