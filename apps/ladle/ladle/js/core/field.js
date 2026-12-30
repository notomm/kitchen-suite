// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Liquify's field (no DOM): for every spot of the result, where its picture comes from: source = spot + D(spot). D lives on a grid of G pixels.
const G = 4;
export class Field {
  constructor(w, h) { this.w = Math.ceil(w / G) + 2; this.h = Math.ceil(h / G) + 2; this.d = new Float32Array(this.w * this.h * 2); }
  at(x, y, d = this.d) { const { w, h } = this; x = Math.max(0, Math.min(w - 1.001, x / G)); y = Math.max(0, Math.min(h - 1.001, y / G)); const i = x | 0, j = y | 0, u = x - i, v = y - j, a = (j * w + i) * 2, b = a + w * 2, q = (k) => (d[a + k] * (1 - u) + d[a + 2 + k] * u) * (1 - v) + (d[b + k] * (1 - u) + d[b + 2 + k] * u) * v; return [q(0), q(1)]; }
  /** one touch of the brush at (cx, cy): kind push (by dx, dy), twirl, grow, shrink, restore */
  touch(kind, cx, cy, r, k, dx = 0, dy = 0) {
    const { w, h } = this, old = this.d, d = old.slice(), m = kind === 'push' ? 1 : 0; for (let j = Math.max(0, Math.floor((cy - r) / G) - m); j <= Math.min(h - 1, Math.ceil((cy + r) / G) + m); j++) for (let i = Math.max(0, Math.floor((cx - r) / G) - m); i <= Math.min(w - 1, Math.ceil((cx + r) / G) + m); i++) { const x = i * G, y = j * G, X = x - cx, Y = y - cy, s = (X * X + Y * Y) / (r * r); if (s >= 1) continue; const f = (1 - s) ** 2 * k, o = (j * w + i) * 2; if (kind === 'restore') { d[o] = old[o] * (1 - f); d[o + 1] = old[o + 1] * (1 - f); continue; } let qx = x, qy = y; if (kind === 'push') { qx -= dx * f; qy -= dy * f; } else if (kind === 'twirl') { const a = f * dx, c = Math.cos(a), n = Math.sin(a); qx = cx + X * c + Y * n; qy = cy - X * n + Y * c; } else { const z = 1 + (kind === 'grow' ? -f : f) * 0.12; qx = cx + X * z; qy = cy + Y * z; } const e = this.at(qx, qy, old); d[o] = qx - x + e[0]; d[o + 1] = qy - y + e[1]; } this.d = d;
  }
  get moved() { return this.d.some((v) => Math.abs(v) > 0.05); }
  /** where a point of the original ends up */
  carry(x, y) { let px = x, py = y; for (let i = 0; i < 24; i++) { const [a, b] = this.at(px, py), nx = x - a, ny = y - b; if (Math.hypot(nx - px, ny - py) < 0.01) break; px += (nx - px) * 0.8; py += (ny - py) * 0.8; } return [px, py]; }
}
