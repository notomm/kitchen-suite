// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Image trace away from the window, so its sliders never wait for it (pathops.js sends the pixels, and stops this worker when the answer is no longer wanted).
import { traceImage } from './core/trace.js';
onmessage = ({ data: { id, px, w, h, o } }) => { try { postMessage({ id, L: traceImage(px, w, h, o) }); } catch (e) { postMessage({ id, error: String(e.message || e) }); } };
