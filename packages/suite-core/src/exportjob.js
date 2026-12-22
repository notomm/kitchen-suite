// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Export jobs: a program started by another tool (the Godot add-on "Kitchen Easy Import") to turn a project file into
// Godot files with the program's own exporter, without showing its window, and then quit.
//
//   <program> --kitchen-export=<spec.json>
//   spec.json = { "input": "/path/Forest.dfsr", "out": "/tmp/kei-123", "what": ["effects", "world"], "options": {} }
//
// The program starts as usual but its window stays hidden. The page asks for the job (window.kitchen.job.get()), opens the
// project, runs its exporter, writes the files with job.write(rel, bytes) into `out` (nowhere else), and finishes with
// job.done({ items, warnings }). That writes <out>/kitchen-export.json and quits with code 0. job.fail(message) writes the
// error there and quits with code 1. A job that takes longer than `timeout` seconds (default 900) quits with code 2.
//
// kitchen-export.json = { format: "kitchen-export", version: 1, app, appVersion, input, what, ok, error?, items: [...],
//   warnings: [...] } with items = [{ id, kind, name, files: ["rel/path", …], main?: "rel/path", deps?: [ids], meta?: {} }].
// The item kinds of each program are listed in docs/EXPORT_JOBS.md.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const FLAG = '--kitchen-export=';

/** The spec from the command line, or null. Throws (with a readable message) if the spec can't be read. */
function readSpec(argv = process.argv) {
  const a = argv.find((x) => typeof x === 'string' && x.startsWith(FLAG));
  if (!a) return null;
  const file = a.slice(FLAG.length).replace(/^"|"$/g, '');
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!spec || !spec.input || !spec.out) throw new Error('An export job needs "input" and "out".');
  spec.input = path.resolve(spec.input); spec.out = path.resolve(spec.out);
  spec.what = Array.isArray(spec.what) ? spec.what.map(String) : [];
  spec.options = spec.options && typeof spec.options === 'object' ? spec.options : {};
  spec.timeout = Math.max(30, Math.min(7200, Number(spec.timeout) || 900));
  spec.specFile = file;
  return spec;
}

/** Inside `out` and nowhere else: a relative path, no "..", no drive letters. */
function safeJoin(out, rel) {
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.split('/').some((s) => s === '..' || s === '') || /^[a-z]:/i.test(clean)) throw new Error(`Not a file name inside the export folder: ${rel}`);
  const full = path.resolve(out, clean);
  if (!full.startsWith(path.resolve(out) + path.sep)) throw new Error(`Not a file name inside the export folder: ${rel}`);
  return full;
}

/**
 * Called by install() before the app is ready. With no job on the command line it does nothing and returns null.
 * With a job it gives the program a throw-away profile (so it can run next to an open copy of itself), hides every
 * window it opens, registers the kitchen:job:* IPC and returns the spec.
 */
function setup({ app, ipcMain, id, version, argv = process.argv }) {
  let spec;
  try { spec = readSpec(argv); } catch (e) {
    // a broken spec can't report into "out": say it on stderr and quit
    process.stderr.write(`[${id}] export job: ${e.message}\n`); app.exit(3); return { broken: true };
  }
  if (!spec) { try { ipcMain.handle('kitchen:job:get', () => null); } catch { /* registered already */ } return null; }   // pages ask on every start
  fs.mkdirSync(spec.out, { recursive: true });
  // its own profile: the copy the user has open keeps its window, recovery files and single-instance lock
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `kitchen-${id}-job-`));
  try { app.setPath('userData', profile); app.setPath('sessionData', profile); } catch { /* older Electron: userData is enough */ }
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  // windows are created as usual (the page needs a real WebGL canvas) but never shown
  app.on('browser-window-created', (_e, w) => {
    try { w.setSkipTaskbar(true); w.webContents.setBackgroundThrottling(false); } catch { /* fine */ }
    const hide = () => { try { w.setOpacity(0); w.setPosition(-32000, -32000); w.blur(); w.minimize(); } catch { /* fine */ } };
    w.on('show', hide); w.once('ready-to-show', hide); hide();
  });
  const manifest = { format: 'kitchen-export', version: 1, app: id, appVersion: version, input: spec.input, what: spec.what, ok: false, items: [], warnings: [] };
  const finish = (code, extra) => {
    Object.assign(manifest, extra);
    try { fs.writeFileSync(path.join(spec.out, 'kitchen-export.json'), JSON.stringify(manifest, null, 2)); } catch (e) { process.stderr.write(`[${id}] export job: ${e.message}\n`); }
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* the OS cleans tmp */ }
    setTimeout(() => app.exit(code), 50);
  };
  const timer = setTimeout(() => finish(2, { ok: false, error: `The export took longer than ${spec.timeout} s and was stopped.` }), spec.timeout * 1000);
  const H = (ch, fn) => { try { ipcMain.removeHandler(ch); } catch { /* first time */ } ipcMain.handle(ch, (_e, ...a) => fn(...a)); };
  H('kitchen:job:get', () => ({ input: spec.input, out: spec.out, what: spec.what, options: spec.options }));
  H('kitchen:job:write', (rel, data) => {
    const full = safeJoin(spec.out, rel); fs.mkdirSync(path.dirname(full), { recursive: true });
    const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
    fs.writeFileSync(full, buf); return { ok: true, bytes: buf.length };
  });
  H('kitchen:job:read', () => fs.readFileSync(spec.input));
  H('kitchen:job:progress', (msg) => { process.stdout.write(`[${id}] ${String(msg).slice(0, 300)}\n`); return true; });
  H('kitchen:job:done', (r = {}) => { clearTimeout(timer); finish(0, { ok: true, items: Array.isArray(r.items) ? r.items : [], warnings: Array.isArray(r.warnings) ? r.warnings.map(String) : [] }); return true; });
  H('kitchen:job:fail', (msg) => { clearTimeout(timer); finish(1, { ok: false, error: String(msg || 'The export failed.') }); return true; });
  // a program that never answers (crash in the page) still reports
  app.on('render-process-gone', (_e, _w, d) => { clearTimeout(timer); finish(1, { ok: false, error: `The program's page stopped (${d && d.reason}).` }); });
  return spec;
}

/** For a program whose data folder is worked out before install(): a throw-away one during an export job (so opening the
 *  project never touches the user's library, recent files or recovery copies), else null. */
function jobDataDir(appFolder, argv = process.argv) {
  if (!argv.some((x) => typeof x === 'string' && x.startsWith(FLAG))) return null;
  return path.join(os.tmpdir(), `kitchen-job-${process.pid}`, appFolder);
}

module.exports = { FLAG, readSpec, safeJoin, setup, jobDataDir };
