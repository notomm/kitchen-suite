// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Track generator: key + chords + tempo + style -> MIDI parts (drums, bass, chords, arpeggio, pad, melody).
// Built from hand-made pattern templates that are transposed to the chords; the seed adds variation.
export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10], 'harmonic minor': [0, 2, 3, 5, 7, 8, 11], phrygian: [0, 1, 3, 5, 7, 8, 10] };
const X = 'x', o = '.';
// drum patterns: 16 steps per bar. k kick, s snare, h closed hat, O open hat, c clap
export const STYLES = {
  'Chiptune adventure': { bpm: 140, scale: 'major', prog: 'I V vi IV', inst: { drums: 'Chip Drums', bass: 'Chip Triangle Bass', chords: 'Chip Pulse 25%', arp: 'Chip Pulse 12.5%', pad: null, lead: 'Chip Square' },
    drums: { k: 'x...x...x...x...', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' }, bass: [[0, 0.5, 'R'], [0.5, 0.5, '8'], [1, 0.5, 'R'], [1.5, 0.5, '8'], [2, 0.5, 'R'], [2.5, 0.5, '8'], [3, 0.5, '5'], [3.5, 0.5, '8']],
    chords: 'offbeat', arp: [0, 1, 2, 3, 2, 1], arpStep: 0.25, lead: 'busy' },
  'Battle': { bpm: 160, scale: 'minor', prog: 'i VI VII i', inst: { drums: 'Rock Kit', bass: 'Synth Bass', chords: 'Brass', arp: 'Chip Arp Lead', pad: 'Strings', lead: 'Saw Lead' },
    drums: { k: 'x..x..x.x..x..x.', s: '....x.......x..x', h: 'xxxxxxxxxxxxxxxx' }, bass: [[0, 0.25, 'R'], [0.25, 0.25, 'R'], [0.5, 0.25, '8'], [0.75, 0.25, 'R'], [1, 0.25, 'R'], [1.25, 0.25, 'R'], [1.5, 0.25, '8'], [1.75, 0.25, 'R'], [2, 0.25, 'R'], [2.25, 0.25, 'R'], [2.5, 0.25, '8'], [2.75, 0.25, 'R'], [3, 0.25, '5'], [3.25, 0.25, '5'], [3.5, 0.25, '8'], [3.75, 0.25, 'A']],
    chords: 'stabs', arp: [0, 1, 2, 1], arpStep: 0.25, lead: 'heroic' },
  'Town / cozy': { bpm: 100, scale: 'major', prog: 'I vi IV V', inst: { drums: 'Chip Drums', bass: 'Sub Bass', chords: 'E-Piano', arp: 'Marimba', pad: 'Warm Pad', lead: 'Flute' },
    drums: { k: 'x.......x.......', s: '........x.......', h: '..x...x...x...x.' }, bass: [[0, 1.5, 'R'], [1.5, 0.5, '5'], [2, 1.5, 'R'], [3.5, 0.5, '3']],
    chords: 'half', arp: [0, 2, 1, 2], arpStep: 0.5, lead: 'calm' },
  'Dungeon / dark': { bpm: 80, scale: 'harmonic minor', prog: 'i iv V i', inst: { drums: 'Rock Kit', bass: 'Sub Bass', chords: null, arp: 'Bell', pad: 'Choir Ahh', lead: 'Soft Lead' },
    drums: { k: 'x.........x.....', s: '........x.......', h: '' }, bass: [[0, 4, 'R']], chords: 'whole', arp: [0, 1, 2, 3, 2, 1, 0, 1], arpStep: 0.5, lead: 'sparse' },
  'Boss': { bpm: 172, scale: 'phrygian', prog: 'i II i VII', inst: { drums: 'Rock Kit', bass: 'Acid Bass', chords: 'Brass', arp: 'Saw Lead', pad: 'Choir Ahh', lead: 'Saw Lead' },
    drums: { k: 'x.x.x.x.x.x.x.x.', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' }, bass: [[0, 0.25, 'R'], [0.25, 0.25, 'R'], [0.5, 0.25, 'R'], [0.75, 0.25, '8'], [1, 0.25, 'R'], [1.25, 0.25, 'R'], [1.5, 0.25, '5'], [1.75, 0.25, 'R'], [2, 0.25, 'R'], [2.25, 0.25, 'R'], [2.5, 0.25, 'R'], [2.75, 0.25, '8'], [3, 0.5, '5'], [3.5, 0.5, 'A']],
    chords: 'stabs', arp: [0, 2, 1, 3], arpStep: 0.25, lead: 'heroic' },
  'Lo-fi': { bpm: 82, scale: 'dorian', prog: 'ii7 V7 Imaj7 vi7', inst: { drums: '808 Drums', bass: 'Sub Bass', chords: 'E-Piano', arp: null, pad: 'Warm Pad', lead: 'Soft Lead' },
    drums: { k: 'x......x..x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.xx' }, bass: [[0, 1, 'R'], [1.75, 0.25, 'R'], [2.5, 1, '5'], [3.5, 0.5, 'A']], chords: 'lazy', arp: [0, 1, 2], arpStep: 0.5, lead: 'calm', swing: 0.12 },
  'Ambient': { bpm: 70, scale: 'major', prog: 'I IV vi IV', inst: { drums: null, bass: 'Sub Bass', chords: null, arp: 'Bell', pad: 'Warm Pad', lead: 'Soft Lead' },
    drums: { k: '', s: '', h: '' }, bass: [[0, 4, 'R']], chords: 'whole', arp: [0, 2, 4, 2], arpStep: 1, lead: 'sparse' },
  'Synthwave': { bpm: 108, scale: 'minor', prog: 'i VI III VII', inst: { drums: '808 Drums', bass: 'Synth Bass', chords: 'Warm Pad', arp: 'Pluck', pad: null, lead: 'Saw Lead' },
    drums: { k: 'x...x...x...x...', s: '....x.......x...', h: '..x...x...x...x.' }, bass: [[0, 0.5, 'R'], [0.5, 0.5, '8'], [1, 0.5, 'R'], [1.5, 0.5, '8'], [2, 0.5, 'R'], [2.5, 0.5, '8'], [3, 0.5, 'R'], [3.5, 0.5, '8']],
    chords: 'whole', arp: [0, 1, 2, 3], arpStep: 0.25, lead: 'heroic' },
};
export const PART_NAMES = { drums: 'Drums', bass: 'Bass', chords: 'Chords', arp: 'Arpeggio', pad: 'Pad', lead: 'Melody' };

// ---------------------------------------------------------------- chords
const QUAL = { '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], add9: [0, 4, 7, 14] };
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];
/** "C Am F G" or "I vi IV V" (relative to key/scale) -> [{root, ints, name}] */
export function parseChords(text, key = 0, scale = 'major') {
  const sc = SCALES[scale] || SCALES.major, out = [];
  for (const tok of String(text).trim().split(/[\s,|-]+/).filter(Boolean)) {
    const rm = tok.match(/^(b|#)?(vii|vi|v|iv|iii|ii|i|VII|VI|V|IV|III|II|I)(°|o|\+|maj7|m7b5|7|sus2|sus4|6|add9)?$/);
    if (rm) {
      const deg = ROMAN.indexOf(rm[2].toLowerCase()), upper = rm[2] === rm[2].toUpperCase(), acc = rm[1] === 'b' ? -1 : rm[1] === '#' ? 1 : 0;
      const root = (key + sc[deg] + acc + 12) % 12; let q = upper ? '' : 'm', ext = rm[3] || '';
      if (ext === '°' || ext === 'o') q = 'dim'; else if (ext === '+') q = 'aug'; else if (ext === '7') q = upper ? '7' : 'm7'; else if (ext) q = ext;
      out.push({ root, ints: QUAL[q] || QUAL[''], name: KEYS[root] + (q === '' ? '' : q) }); continue;
    }
    const m = tok.match(/^([A-Ga-g])(#|b)?(.*)$/); if (!m) continue;
    const root = ({ c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
    const q = m[3] === 'min' ? 'm' : m[3] === 'maj' ? '' : m[3]; out.push({ root, ints: QUAL[q] || QUAL[''], name: KEYS[root] + (m[3] || '') });
  }
  return out;
}
export const PROGRESSIONS = ['I V vi IV', 'I vi IV V', 'vi IV I V', 'I IV V IV', 'ii7 V7 Imaj7 vi7', 'i VI III VII', 'i iv V i', 'i VII VI V', 'i VI VII i', 'i II i VII', 'I bVII IV I'];

// ---------------------------------------------------------------- generator
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const near = (pc, around) => { let p = around - ((around - pc) % 12 + 12) % 12; if (around - p > 6) p += 12; return p; };
export function generate(o) {
  const st = STYLES[o.style] || STYLES['Chiptune adventure'], R = rng(o.seed || 1), key = o.key ?? 0, scale = o.scale || st.scale;
  const chords = parseChords(o.chords || st.prog, key, scale); if (!chords.length) throw new Error('No chords understood. Try "C G Am F" or "I V vi IV".');
  const bars = o.bars || 8, per = o.chordsPerBar === 2 ? 2 : 1, beats = bars * 4, sc = SCALES[scale] || SCALES.major;
  const chordAt = (beat) => chords[Math.floor(beat / (4 / per)) % chords.length];
  const parts = {}, want = o.parts || { drums: 1, bass: 1, chords: 1, arp: 1, pad: 1, lead: 1 }, swing = st.swing || 0;
  const sw = (t) => (Math.round(t * 4) % 2 === 1 ? t + swing : t);
  const push = (name, n) => (parts[name] ||= []).push(n);
  for (let bar = 0; bar < bars; bar++) {
    const b0 = bar * 4, fill = bar % 4 === 3;
    // drums
    if (want.drums && st.inst.drums) for (const [lane, pitch] of [['k', 36], ['s', 38], ['h', 42], ['O', 46], ['c', 39]]) {
      const pat = st.drums[lane] || ''; for (let i = 0; i < pat.length; i++) if (pat[i] === X) {
        if (fill && i >= 12 && lane !== 'k') continue; push('drums', { p: pitch, t: sw(b0 + i / 4), d: 0.2, v: lane === 'h' ? (i % 4 === 0 ? 0.7 : 0.45) : 0.9 }); }
      if (fill && lane === 's') for (let i = 12; i < 16; i++) push('drums', { p: [38, 48, 45, 41][i - 12], t: b0 + i / 4, d: 0.2, v: 0.6 + (i - 12) * 0.1 });
    }
    if (want.drums && st.inst.drums && bar === 0 && st.drums.k) push('drums', { p: 49, t: 0, d: 1, v: 0.7 });
    for (let half = 0; half < per; half++) {
      const cb = b0 + half * (4 / per), ch = chordAt(cb), len = 4 / per, next = chordAt(cb + len);
      const bassRoot = near(ch.root, 40);
      // bass
      if (want.bass && st.inst.bass) for (const [t, d, deg] of st.bass) {
        if (t >= len) continue; const nt = { R: bassRoot, '8': bassRoot + 12, '5': bassRoot + 7, '3': bassRoot + ch.ints[1], A: near(next.root, bassRoot) + (R() < 0.5 ? -1 : 2) }[deg] ?? bassRoot;
        push('bass', { p: nt, t: sw(cb + t), d: Math.min(d, len - t) * 0.95, v: 0.85 });
      }
      // chord voicing near middle C, voice-led
      const voicing = ch.ints.slice(0, 4).map(i => near((ch.root + i) % 12, 64)).sort((a, b) => a - b);
      if (want.chords && st.inst.chords) {
        const hits = { offbeat: [0.5, 1.5, 2.5, 3.5].map(t => [t, 0.35]), stabs: [[0, 0.25], [0.75, 0.25], [1.5, 0.5], [3, 0.25]], half: [[0, 1.9], [2, 1.9]], whole: [[0, 3.95]], lazy: [[0, 1.4], [1.75, 0.5], [2.5, 1.4]] }[st.chords] || [[0, 3.9]];
        for (const [t, d] of hits) if (t < len) for (const p of voicing) push('chords', { p, t: sw(cb + t + R() * 0.01), d: Math.min(d, len - t), v: 0.6 });
      }
      if (want.pad && st.inst.pad) for (const p of voicing) push('pad', { p: p - 12 + (p < 60 ? 12 : 0), t: cb, d: len * 0.98, v: 0.5 });
      if (want.arp && st.inst.arp) {
        const tones = [...voicing, ...voicing.map(p => p + 12)];
        let k = 0; for (let t = 0; t < len - 1e-6; t += st.arpStep) { push('arp', { p: tones[st.arp[k++ % st.arp.length] % tones.length] + 12, t: sw(cb + t), d: st.arpStep * 0.9, v: 0.55 }); }
      }
    }
  }
  // melody: motif of 2 bars, repeated with variation, resolving on the tonic
  if (want.lead && st.inst.lead) {
    const rhythms = { busy: [[0, 0.5], [0.5, 0.5], [1, 1], [2, 0.5], [2.5, 0.5], [3, 0.75]], heroic: [[0, 1.5], [1.5, 0.5], [2, 1], [3, 0.5], [3.5, 0.5]], calm: [[0, 1], [1, 1], [2, 2]], sparse: [[0, 2], [2.5, 1.5]] }[st.lead];
    const scaleNotes = []; for (let p = 55; p <= 88; p++) if (sc.includes(((p - key) % 12 + 12) % 12)) scaleNotes.push(p);
    let cur = near(key, 72), motif = [];
    for (let bar = 0; bar < 2; bar++) for (const [t, d] of rhythms) {
      const beat = bar * 4 + t, ch = chordAt(beat), strong = t % 2 === 0;
      let p = strong ? ch.ints.map(i => near((ch.root + i) % 12, cur)).sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur))[R() < 0.7 ? 0 : 1] : scaleNotes[Math.max(0, Math.min(scaleNotes.length - 1, scaleNotes.indexOf(scaleNotes.reduce((a, b) => Math.abs(b - cur) < Math.abs(a - cur) ? b : a)) + (R() < 0.5 ? 1 : -1) * (R() < 0.7 ? 1 : 2)))];
      p = Math.max(62, Math.min(86, p)); motif.push([beat, d, p - near(ch.root, p)]); cur = p;
    }
    for (let rep = 0; rep < bars / 2; rep++) {
      motif.forEach(([beat, d, rel], i) => {
        const t = rep * 8 + beat; if (t >= beats) return; const ch = chordAt(t);
        let p = near(ch.root, 74) + rel; if (rep % 2 === 1 && i >= motif.length - 2) p = near(key, 72) + (i === motif.length - 1 ? 0 : 2); // answer phrase ends home
        if (rep % 2 === 1 && R() < 0.25) p += sc.includes(((p + 2 - key) % 12 + 12) % 12) ? 2 : 1;
        push('lead', { p, t: sw(t), d: d * 0.92, v: 0.75 });
      });
    }
  }
  const order = ['drums', 'bass', 'chords', 'pad', 'arp', 'lead'];
  return { bpm: o.bpm || st.bpm, beats, parts: order.filter(k => parts[k]).map(k => ({ part: k, name: PART_NAMES[k], instrument: (o.inst || {})[k] || st.inst[k], drums: k === 'drums', notes: parts[k] })) };
}
