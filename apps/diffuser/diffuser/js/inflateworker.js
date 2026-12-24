// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Runs inflatesolver.js off the page, so that the editor stays smooth while a shape fills with air.
import { inflateMesh, inflateInBox } from './inflatesolver.js';
onmessage = (e) => {
  const { job, tris, opts } = e.data;
  try { const r = opts.box ? inflateInBox(tris, opts) : inflateMesh(tris, opts); postMessage({ job, ...r }, r.error ? [] : [r.flat.buffer, r.full.buffer, r.idx.buffer]); }
  catch (err) { postMessage({ job, error: String(err?.message || err) }); }
};
