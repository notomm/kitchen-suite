// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The run setup: every Pre-run Debug Option as one plain JSON object, the built-in presets, validation and the seed.
// No DOM here: the runner (Milestone 2+) receives exactly this object, normalised by normalize().

export const DEFAULTS = {
  duration: { mode: 'fixed', minutes: 5 },                 // mode: 'fixed' | 'untilCrash'
  fuzz: {
    on: true, keyboard: true, mouse: true, gamepad: false,
    rate: 10,                                              // input actions per second
    keys: 'game',                                          // 'game' | 'all' | 'custom'
    customKeys: 'W A S D Space Enter Shift Up Down Left Right',
    safeZone: true, margin: 8,                             // keep the pointer inside the game window, this many px from its edges
    blockSystemKeys: true, allowEsc: false,                // never Alt+F4 / Windows / Alt+Tab / Alt+Shift / Ctrl+S…; Esc often opens a quit menu
    onUser: 'stop',                                        // the person uses the mouse or keyboard: 'stop' | 'pause' | 'ignore' (Windows)
  },
  capture: { video: true, fps: 30, logs: true, screenshot: true, telemetry: false, telemetryEvery: 5, stillEnds: false, outDir: '' },
  hang: { timeout: 10 },                                   // seconds without a responding window = freeze
  launch: { args: '', env: '', cwd: '', projectMode: 'window', screen: -1 },      // screen: -1 = wherever it opens, else the screen's number             // projectMode: unpackaged Godot/Unreal projects only
  seed: '',                                                // empty = a new random seed each run
  platformMode: 'auto',                                    // 'auto' | 'native' | 'compat'
  // the deterministic checks (zero AI): each ticked check is one run with its own Run Bundle, one after another
  checks: { smoke: false, monkey: true, soak: false, audit: false, sweep: false, leak: false },
  checkCfg: { smokeSec: 20, auditSec: 60, soakMin: 30, leakMin: 10, leakMbPerMin: 10 },
  ai: { critique: false },                                 // optional: an AI critique after the checks (needs OpenRouter or Claude)
};
// the checks, in the order they run (quick ones first: a build that can't start fails in seconds)
export const CHECK_ORDER = ['smoke', 'audit', 'sweep', 'monkey', 'leak', 'soak'];
export const CHECK_INFO = {
  smoke: { label: 'Smoke / Launch', icon: 'flame', tip: 'Starts the game without any input and waits: it passes when a window appears and the game is still running at the end.' },
  audit: { label: 'Asset / Log Audit', icon: 'file-search', tip: 'Runs the game with gentle input and reads everything it prints: missing assets, files that failed to load, errors and exceptions. Any of those = issues found.' },
  sweep: { label: 'Input / Bounds Check', icon: 'grid-3x3', tip: 'The same fixed list every time: every key once, a 5×5 grid of clicks, right and double click, wheel, a drag and the four corners. Checks the game survives each input and its window stays in place and on screen.' },
  monkey: { label: 'Monkey test', icon: 'shuffle', tip: 'Random, seeded keyboard / mouse / gamepad input for the run duration (the Input fuzzing and Run duration settings).' },
  leak: { label: 'Resource / Leak Watch', icon: 'trending-up', tip: 'Random input while memory is measured every 2 seconds; memory that keeps growing steadily is reported as a possible leak.' },
  soak: { label: 'Soak / Stability', icon: 'hourglass', tip: 'A long run with slow input (at most 3 per second) to find crashes and freezes that only happen after a while.' },
};
/** the checks to run, in order */
export const checkPlan = (o) => CHECK_ORDER.filter(k => o.checks[k]);
/** checkOptions(o, id): the options one check runs with (copies; the user's options are not changed) */
export function checkOptions(o, id) {
  const r = clone(o), c = o.checkCfg;
  if (id === 'smoke') { r.fuzz.on = false; r.duration = { mode: 'fixed', minutes: c.smokeSec / 60 }; }
  if (id === 'audit') { r.capture.logs = true; r.fuzz.rate = Math.min(r.fuzz.rate, 4); r.duration = { mode: 'fixed', minutes: c.auditSec / 60 }; }
  if (id === 'sweep') { r.fuzz.on = true; if (!r.fuzz.keyboard && !r.fuzz.mouse && !r.fuzz.gamepad) { r.fuzz.keyboard = r.fuzz.mouse = true; } r.fuzz.rate = Math.min(r.fuzz.rate, 5); r.duration = { mode: 'untilCrash' }; }
  if (id === 'leak') { r.capture.telemetry = true; r.capture.telemetryEvery = 2; r.duration = { mode: 'fixed', minutes: c.leakMin }; }
  if (id === 'soak') { r.capture.telemetry = true; r.capture.telemetryEvery = Math.max(5, r.capture.telemetryEvery); r.fuzz.rate = Math.min(r.fuzz.rate, 3); r.duration = { mode: 'fixed', minutes: c.soakMin }; }
  return r;
}
/** how long a check runs, in words */
export function checkTime(o, id) {
  const c = o.checkCfg;
  return { smoke: `${c.smokeSec} s`, audit: `${c.auditSec} s`, sweep: 'fixed list', monkey: durationText(o), leak: `${c.leakMin} min`, soak: `${c.soakMin} min` }[id];
}
export const clone = (o) => JSON.parse(JSON.stringify(o));

// Built-in presets (Adobe Media Encoder style): pick one, tweak it, start. Users can save their own.
export const PRESETS = {
  'Smoke test': { duration: { mode: 'fixed', minutes: 1 }, fuzz: { rate: 5 }, capture: { telemetry: false } },
  'Standard': {},
  'Stress': { duration: { mode: 'fixed', minutes: 15 }, fuzz: { rate: 40 }, capture: { telemetry: true } },
  'Soak (until crash)': { duration: { mode: 'untilCrash' }, fuzz: { rate: 4 }, capture: { telemetry: true, telemetryEvery: 15 } },
  'Menus only (mouse)': { duration: { mode: 'fixed', minutes: 3 }, fuzz: { keyboard: false, gamepad: false, rate: 3 } },
};
export const PRESET_INFO = {
  'Smoke test': 'One minute of gentle input: does the build start and survive?',
  'Standard': 'Five minutes of keyboard and mouse input, video and logs.',
  'Stress': 'Fifteen minutes of fast input with telemetry: finds race conditions and leaks.',
  'Soak (until crash)': 'Slow input until it crashes or you press Stop. Leave it running overnight.',
  'Menus only (mouse)': 'Three minutes of clicks only: menus, buttons and UI flows.',
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export function merge(base, patch) {
  const out = clone(base);
  for (const [k, v] of Object.entries(patch || {})) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : v;
  return out;
}
export const fromPreset = (name, mine = {}) => normalize(merge(DEFAULTS, PRESETS[name] || mine[name] || {}));

// clamp every number, keep only known keys and values, so settings or a hand-edited file can never break a run
export function normalize(o) {
  const d = merge(DEFAULTS, isObj(o) ? o : {}), n = (v, a, b, f) => Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : f;
  const pick = (v, list, f) => list.includes(v) ? v : f, bool = (v, f) => typeof v === 'boolean' ? v : f, str = (v, max = 4000) => String(v ?? '').slice(0, max);
  return {
    duration: { mode: pick(d.duration.mode, ['fixed', 'untilCrash'], 'fixed'), minutes: n(d.duration.minutes, 0.25, 1440, 5) },
    fuzz: {
      on: bool(d.fuzz.on, true), keyboard: bool(d.fuzz.keyboard, true), mouse: bool(d.fuzz.mouse, true), gamepad: bool(d.fuzz.gamepad, false),
      rate: Math.round(n(d.fuzz.rate, 1, 60, 10)), keys: pick(d.fuzz.keys, ['game', 'all', 'custom'], 'game'), customKeys: str(d.fuzz.customKeys, 600),
      safeZone: bool(d.fuzz.safeZone, true), margin: Math.round(n(d.fuzz.margin, 0, 200, 8)), blockSystemKeys: bool(d.fuzz.blockSystemKeys, true), allowEsc: bool(d.fuzz.allowEsc, false), onUser: pick(d.fuzz.onUser, ['stop', 'pause', 'ignore'], 'stop'),
    },
    capture: {
      video: bool(d.capture.video, true), fps: pick(+d.capture.fps, [15, 24, 30, 60], 30), logs: bool(d.capture.logs, true), screenshot: bool(d.capture.screenshot, true),
      telemetry: bool(d.capture.telemetry, false), telemetryEvery: Math.round(n(d.capture.telemetryEvery, 1, 60, 5)), stillEnds: bool(d.capture.stillEnds, false), outDir: str(d.capture.outDir, 1000),
    },
    hang: { timeout: Math.round(n(d.hang.timeout, 3, 300, 10)) },
    launch: { args: str(d.launch.args, 4000), env: str(d.launch.env, 8000), cwd: str(d.launch.cwd, 1000), projectMode: pick(d.launch.projectMode, ['window', 'lowgpu', 'headless'], 'window'), screen: Math.round(n(d.launch.screen, -1, 15, -1)) },
    seed: str(d.seed, 64).trim(),
    platformMode: pick(d.platformMode, ['auto', 'native', 'compat'], 'auto'),
    checks: Object.fromEntries(CHECK_ORDER.map(k => [k, bool(d.checks[k], k === 'monkey')])),
    checkCfg: { smokeSec: Math.round(n(d.checkCfg.smokeSec, 5, 600, 20)), auditSec: Math.round(n(d.checkCfg.auditSec, 10, 1800, 60)), soakMin: n(d.checkCfg.soakMin, 1, 1440, 30), leakMin: n(d.checkCfg.leakMin, 1, 240, 10), leakMbPerMin: n(d.checkCfg.leakMbPerMin, 1, 1000, 10) },
    ai: { critique: bool(d.ai.critique, false) },
  };
}
export const same = (a, b) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

// ---- seed: a number from 0 to 4294967295, or any word (hashed), so "bossfight" always gives the same inputs
export function seedValue(text) {
  const t = String(text ?? '').trim();
  if (/^\d{1,10}$/.test(t) && +t <= 0xffffffff) return +t;
  let h = 0x811c9dc5;                                        // FNV-1a, 32-bit
  for (const ch of new TextEncoder().encode(t)) { h ^= ch; h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
export const randomSeed = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000);

// ---- launch flags: split like a shell (quotes keep spaces), env lines KEY=VALUE
export function splitArgs(s) {
  const out = []; let cur = '', q = '', has = false;
  for (const ch of String(s || '')) {
    if (q) { if (ch === q) q = ''; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; has = true; continue; }
    if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ''; has = false; continue; }
    cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}
export function parseEnv(s) {
  const env = {}, bad = [];
  String(s || '').split(/\r?\n/).forEach((line, i) => {
    const l = line.trim(); if (!l || l.startsWith('#')) return;
    const m = /^([A-Za-z_][A-Za-z0-9_.]*)=(.*)$/.exec(l);
    if (m) env[m[1]] = m[2]; else bad.push(i + 1);
  });
  return { env, bad };
}
export const KEYSETS = {
  game: 'W A S D Q E R F Space Enter Shift Ctrl Tab Up Down Left Right 1 2 3 4',
  all: 'Letters, numbers, arrows, Space, Enter, Shift, Ctrl, Alt, Tab, F1–F12',
};

/** problems(opts, build): what stops a run (errors) and what is worth knowing (warnings) */
export function problems(o, build) {
  const errors = [], warnings = [];
  if (!build) errors.push('Drop your game first: an exported game (.exe, .app, .dmg, Linux program) or a Godot / Unreal project folder.');
  else if (!build.ok) errors.push(build.why || 'The build cannot be run.');
  if (!CHECK_ORDER.some(k => o.checks[k])) errors.push('No check is ticked: tick at least one in Debug Options › Checks (or Run All).');
  if (o.fuzz.on && !o.fuzz.keyboard && !o.fuzz.mouse && !o.fuzz.gamepad) errors.push('Input fuzzing is on but no device is ticked. Tick keyboard, mouse or gamepad, or switch fuzzing off.');
  if (o.fuzz.on && o.fuzz.keyboard && o.fuzz.keys === 'custom' && !o.fuzz.customKeys.trim()) errors.push('The custom key list is empty.');
  const env = parseEnv(o.launch.env); if (env.bad.length) errors.push(`Environment variables: line ${env.bad.join(', ')} is not NAME=value.`);
  if (o.duration.mode === 'untilCrash' && !o.capture.video && !o.capture.logs) warnings.push('Nothing is captured: tick video or logs to learn why it crashed.');
  if (o.fuzz.on && !o.fuzz.safeZone) warnings.push('Safe zone is off: random clicks can reach other windows and the desktop.');
  if (o.fuzz.on && o.fuzz.allowEsc) warnings.push('Esc is allowed: many games open a quit menu with it, which can end the run early.');
  if (build?.ok && !build.native && o.platformMode !== 'native') warnings.push('cross-platform');
  return { errors, warnings };
}
export const durationText = (o) => o.duration.mode === 'untilCrash' ? 'until crash or Stop' : o.duration.minutes >= 60 && o.duration.minutes % 60 === 0 ? `${o.duration.minutes / 60} h` : `${o.duration.minutes} min`;
