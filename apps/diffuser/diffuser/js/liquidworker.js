// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Runs a LiquidSolver off the page: a light live preview (coarse surface, particles), or the bake
// (fine smoothed surface, steady over time, spray/foam/bubbles). Posts one frame at a time.
import { LiquidSolver } from './liquidsolver.js';
let current = 0;
function quantMesh(mesh, size) {
  const n = mesh.pos.length / 3; const pos = new Uint16Array(n * 3), nor = new Int8Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { pos[i * 3 + c] = Math.max(0, Math.min(65535, Math.round((mesh.pos[i * 3 + c] / size[c] + 0.5) * 65535))); nor[i * 3 + c] = Math.round(mesh.nor[i * 3 + c] * 127); }
  return { pos, nor, idx: mesh.idx };
}
onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'stop') { current++; return; }
  if (m.type !== 'run') return;
  const mine = ++current; const bake = m.mode === 'bake'; const p = m.props;
  try {
    const s = new LiquidSolver(p, m.scene, { maxParticles: p.max_particles || 400000 });
    const dt = (p.time_scale ?? 1) / m.fps; let prevField = null; let t0 = performance.now();
    for (let f = 0; f < m.frames; f++) {
      if (f === 0) { s.emit(0, true); s.filled = true; s.updateColliders(0, dt); } else s.step(dt, f);
      // surface relax: the baked mesh gets mesh_relax Taubin passes (6 when unset), the live preview 2
      const surf = s.n ? s.surface(bake ? { scale: p.mesh_scale || 2, smooth: p.smoothing ?? 3, prev: prevField, temporal: p.temporal ?? 0.25, relax: p.mesh_relax ?? 6 } : { scale: 1, smooth: 1, relax: 2 }) : null;
      if (surf) prevField = surf.field;
      const frame = { parts: s.particles(bake ? 300000 : 80000), mesh: surf && surf.idx.length ? quantMesh(surf, p.size) : null, sec: bake && p.spray ? s.secondary(40000) : null };
      const tr = [frame.parts.buffer]; if (frame.mesh) tr.push(frame.mesh.pos.buffer, frame.mesh.nor.buffer, frame.mesh.idx.buffer); if (frame.sec) tr.push(frame.sec.pos.buffer, frame.sec.type.buffer);
      postMessage({ type: 'frame', job: m.job, i: f, frame, stats: { ...s.stats(), ms: Math.round((performance.now() - t0) / (f + 1)) } }, tr);
      await new Promise((r) => setTimeout(r, 0)); if (mine !== current) return;
    }
    postMessage({ type: 'done', job: m.job });
  } catch (err) { postMessage({ type: 'error', job: m.job, message: String(err?.message || err) }); }
};
