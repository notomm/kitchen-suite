// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Runs a GasSolver off the page so the editor stays smooth; posts one frame at a time.
import { GasSolver } from './gassolver.js';
let current = 0;
onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'stop') { current++; return; }
  if (m.type !== 'run') return;
  const mine = ++current;
  const g = new GasSolver(m.props, m.colliders || []);
  const dt = (m.props.time_scale ?? 1) / m.fps; const sub = m.props.substeps || (m.props.resolution > 70 ? 2 : 1);
  for (let f = 0; f < m.frames; f++) {
    if (f > 0) for (let s = 0; s < sub; s++) g.step(dt / sub, m.emit ? (m.emit[f] ?? 1) : 1);
    const snap = g.snapshot();
    postMessage({ type: 'frame', job: m.job, i: f, ...snap }, [snap.data.buffer]);
    if (f % 2 === 1) { await new Promise((r) => setTimeout(r, 0)); if (mine !== current) return; }
  }
  postMessage({ type: 'done', job: m.job });
};
