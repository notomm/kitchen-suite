// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The deterministic, zero-AI checks a run can do. Each check is one run with its own Run Bundle; the page queues them one
// after another. This module only judges a finished run (pure Node, no Electron): verdict(check, facts) -> {result, problem, findings[]}.
'use strict';

const CHECKS = {
  smoke: { label: 'Smoke / Launch', short: 'smoke' },
  monkey: { label: 'Monkey test', short: 'monkey' },
  soak: { label: 'Soak / Stability', short: 'soak' },
  audit: { label: 'Asset / Log Audit', short: 'audit' },
  sweep: { label: 'Input / Bounds Check', short: 'sweep' },
  leak: { label: 'Resource / Leak Watch', short: 'leak' },
};
const ORDER = ['smoke', 'audit', 'sweep', 'monkey', 'leak', 'soak'];      // quick checks first: a game that can't start fails in seconds

// lines that point at a broken or missing asset, or an engine error (Godot, Unity, Unreal, generic)
const ASSET = /(\bmissing\b|\bnot found\b|could ?n[o']?t (find|load|open|import)|failed to (load|find|open|import|compile|create)|cannot (find|load|open)|no such file|unable to (load|open|find)|shader.*(error|fail)|\bnull ?reference|script error|res:\/\/\S+.*\b(error|fail)|\bLog\w+: Error\b|\bERROR:|\bE \d|\binvalid (path|resource|file))/i;
const ERROR = /(exception\b|\bfatal\b|assert(ion)? failed|\bpanic(ked)?\b|segmentation fault|stack ?trace|\bunhandled\b|\bcrash(ed)?\b|\berror\s*:)/i;
const WARN = /\bwarn(ing)?\b/i;

/** Log audit: collects error, asset and warning lines (same line with other numbers = one finding with a count) */
class LogAudit {
  constructor() { this.map = new Map(); this.counts = { error: 0, asset: 0, warning: 0 }; }
  line(text) {
    const kind = ASSET.test(text) ? 'asset' : ERROR.test(text) ? 'error' : WARN.test(text) ? 'warning' : '';
    if (!kind) return;
    this.counts[kind]++;
    const key = kind + ':' + text.replace(/0x[0-9a-f]+|\d+/gi, '#').slice(0, 200);
    const f = this.map.get(key); if (f) f.count++; else if (this.map.size < 500) this.map.set(key, { kind, text: text.slice(0, 300), count: 1 });
  }
  findings(max = 40) { const rank = { asset: 0, error: 1, warning: 2 }; return [...this.map.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || b.count - a.count).slice(0, max); }
}

/** memory trend of the game's processes: least squares over the samples after a warm-up (the first 20 % or 30 s) */
function memoryTrend(samples) {
  if (samples.length < 6) return null;
  const t0 = samples[0].t, end = samples.at(-1).t, warm = Math.max(30000, (end - t0) * 0.2);
  const s = samples.filter(x => x.t - t0 >= warm); if (s.length < 5) return null;
  const n = s.length, xs = s.map(x => (x.t - t0) / 60000), ys = s.map(x => x.mem);
  const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  const slope = sxx ? sxy / sxx : 0, r2 = sxx && syy ? (sxy * sxy) / (sxx * syy) : 0;
  return { slope: +slope.toFixed(1), r2: +r2.toFixed(2), from: Math.round(ys[0]), to: Math.round(ys.at(-1)), peak: Math.round(Math.max(...ys)), minutes: +(xs.at(-1) - xs[0]).toFixed(1) };
}

/**
 * verdict(check, f): the check's own judgement of a run that otherwise passed (time up / sweep done).
 * f: {sawWindow, headless, durationSec, audit (LogAudit), samples [{t, mem}], sweep {sent, total, moved, resized, gone}, leak {mbPerMin, minGrowth}}
 */
function verdict(check, f) {
  const out = { result: 'pass', problem: '', findings: [] };
  const issue = (text) => { out.result = 'issues'; out.problem = out.problem || text; };
  if (check === 'smoke') {
    if (!f.headless && !f.sawWindow) issue(`no window appeared within ${f.durationSec} s`);
    if (f.audit.counts.error) out.findings.push({ kind: 'note', text: `${f.audit.counts.error} error line(s) in the output (see the Asset / Log Audit check)` });
  }
  if (check === 'audit') {
    out.findings = f.audit.findings();
    const { asset, error, warning } = f.audit.counts;
    if (asset || error) issue(`${asset ? `${asset} missing-asset / load problem line(s)` : ''}${asset && error ? ' and ' : ''}${error ? `${error} error line(s)` : ''} in the log${warning ? ` (plus ${warning} warnings)` : ''}`);
    else if (!f.audit.any) out.findings.push({ kind: 'note', text: 'The game printed nothing: the audit had no log to read (Unity: add -logFile -, Unreal: -stdout, Godot on Windows: drop the .console.exe).' });
  }
  if (check === 'sweep') {
    const s = f.sweep || {};
    if (s.sent < s.total) out.findings.push({ kind: 'note', text: `${s.sent} of ${s.total} sweep inputs were sent before the run ended` });
    if (s.gone) issue('the game window disappeared or was minimized during the sweep');
    if (s.offscreen) issue('the game window moved partly off the screen during the sweep');
    if (s.moved) out.findings.push({ kind: 'warning', text: `the game window moved ${s.moved} time(s) during the sweep (input reached the title bar, or the game moved itself)` });
    if (s.resized) out.findings.push({ kind: 'warning', text: `the game window changed size ${s.resized} time(s) during the sweep` });
    if (s.outside) issue(`${s.outside} input position(s) would have been outside the game window (safe-zone error)`);
  }
  if (check === 'leak' || check === 'soak') {
    const m = memoryTrend(f.samples || []), lim = f.leak || { mbPerMin: 10, minGrowth: 50 };
    if (m) {
      const grew = m.to - m.from, text = `memory went from ${m.from} MB to ${m.to} MB in ${m.minutes} min (trend ${m.slope >= 0 ? '+' : ''}${m.slope} MB/min, fit ${m.r2})`;
      out.findings.push({ kind: 'note', text: 'Memory: ' + text });
      out.memory = m;
      if (m.slope >= lim.mbPerMin && grew >= lim.minGrowth && m.r2 >= 0.6) { if (check === 'leak') issue('possible memory leak: ' + text); else out.findings.push({ kind: 'warning', text: 'possible memory leak: ' + text }); }
    } else if (check === 'leak') out.findings.push({ kind: 'note', text: 'Too few memory samples to judge (the run was too short, or the game’s processes could not be measured).' });
  }
  return out;
}
module.exports = { CHECKS, ORDER, LogAudit, verdict, memoryTrend };
