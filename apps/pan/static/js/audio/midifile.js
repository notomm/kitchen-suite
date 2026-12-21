// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Standard MIDI File (.mid) reading and writing. Pan's MIDI: { name, beats, notes: [{p, t, d, v}] } with t/d in beats, v 0..1.
export function readMidi(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let p = 0;
  const str = (n) => String.fromCharCode(...u8.subarray(p, p + n));
  if (str(4) !== 'MThd') throw new Error('Not a MIDI file');
  const hlen = dv.getUint32(4); const ntr = dv.getUint16(10), div = dv.getUint16(12); p = 8 + hlen;
  if (div & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported');
  let bpm = 0; const tracks = [];
  for (let ti = 0; ti < ntr && p < u8.length; ti++) {
    if (str(4) !== 'MTrk') break; const len = dv.getUint32(p + 4); let q = p + 8; const end = q + len; p = end;
    let tick = 0, run = 0, name = ''; const open = {}, notes = [], drumsCh = new Set(); let prog = null;
    const vlq = () => { let v = 0, b; do { b = u8[q++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80 && q < end); return v; };
    while (q < end) {
      tick += vlq(); let st = u8[q];
      if (st & 0x80) q++; else st = run;
      if (st === 0xff) { const type = u8[q++], l = vlq(); if (type === 0x51 && !bpm) bpm = 60000000 / ((u8[q] << 16) | (u8[q + 1] << 8) | u8[q + 2]); if (type === 0x03) name = new TextDecoder().decode(u8.subarray(q, q + l)); q += l; continue; }
      if (st === 0xf0 || st === 0xf7) { q += vlq(); continue; }
      run = st; const cmd = st & 0xf0, ch = st & 15, a = u8[q++], b = (cmd === 0xc0 || cmd === 0xd0) ? 0 : u8[q++];
      if (cmd === 0x90 && b > 0) { (open[ch * 128 + a] ||= []).push({ tick, v: b / 127 }); if (ch === 9) drumsCh.add(9); }
      else if (cmd === 0x80 || (cmd === 0x90 && b === 0)) { const o = open[ch * 128 + a]?.shift(); if (o) notes.push({ p: a, t: o.tick / div, d: Math.max(1 / 64, (tick - o.tick) / div), v: +o.v.toFixed(3), ch }); }
      else if (cmd === 0xc0 && prog === null) prog = a;
    }
    if (notes.length) tracks.push({ name: name || `Track ${tracks.length + 1}`, notes: notes.sort((x, y) => x.t - y.t), drums: notes.every(n => n.ch === 9), program: prog });
  }
  for (const t of tracks) { const last = Math.max(...t.notes.map(n => n.t + n.d)); t.beats = Math.max(4, Math.ceil(last / 4) * 4); t.notes.forEach(n => delete n.ch); }
  return { bpm: bpm ? Math.round(bpm * 100) / 100 : 120, tracks };
}

/** tracks: [{name, notes, drums}] -> Uint8Array (.mid, type 1, 480 ticks per beat) */
export function writeMidi(tracks, bpm = 120) {
  const DIV = 480, bytes = [], u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const vlq = (n) => { const o = [n & 0x7f]; n >>>= 7; while (n) { o.unshift((n & 0x7f) | 0x80); n >>>= 7; } return o; };
  const chunks = [];
  const tempo = Math.round(60000000 / bpm);
  chunks.push([0, 0xff, 0x51, 3, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255, 0, 0xff, 0x58, 4, 4, 2, 24, 8, 0, 0xff, 0x2f, 0]);
  tracks.forEach((tr, i) => {
    const ch = tr.drums ? 9 : (i % 15 >= 9 ? i % 15 + 1 : i % 15), ev = [];
    for (const n of tr.notes) { const a = Math.round(n.t * DIV), b = Math.round((n.t + n.d) * DIV), v = Math.max(1, Math.min(127, Math.round((n.v ?? 0.8) * 127))); ev.push([a, 1, 0x90 | ch, n.p, v], [b, 0, 0x80 | ch, n.p, 0]); }
    ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const name = new TextEncoder().encode(tr.name || 'Pan'); const data = [0, 0xff, 0x03, ...vlq(name.length), ...name]; let last = 0;
    for (const e of ev) { data.push(...vlq(e[0] - last), e[2], e[3], e[4]); last = e[0]; }
    data.push(0, 0xff, 0x2f, 0); chunks.push(data);
  });
  bytes.push(...[77, 84, 104, 100], ...u32(6), 0, 1, 0, chunks.length, (DIV >> 8) & 255, DIV & 255);
  for (const c of chunks) bytes.push(...[77, 84, 114, 107], ...u32(c.length), ...c);
  return new Uint8Array(bytes);
}
