// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The edges of Remove background, worked out away from the window so its sliders stay smooth. The pixels come once, the selection with every question.
import { matte } from './core/cutout.js';
let P = null;
onmessage = ({ data: q }) => { if (q.d) { P = q; return; } try { const r = matte(P.d, P.w, P.h, q.M, q.o); postMessage({ id: q.id, a: r.a, rgb: r.rgb }, [r.a.buffer, ...(r.rgb ? [r.rgb.buffer] : [])]); } catch (e) { postMessage({ id: q.id, error: String(e.message || e) }); } };
