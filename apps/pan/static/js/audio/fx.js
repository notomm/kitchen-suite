// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Pan audio effects (Web Audio). The same definitions drive the live mixer, the Quick FX workspace and offline rendering.
// A chain is an array of { type, on, p: {param: value} }.

export const FX = {
  eq: { label: 'EQ', icon: 'sliders-vertical', doc: 'fx-eq', desc: 'Three-band tone control: bass, middle and treble.', params: [
    ['low', 'Low (bass)', -18, 18, 0.5, 0, 'dB', 'Boost or cut the bass (below about 200 Hz).'],
    ['mid', 'Middle', -18, 18, 0.5, 0, 'dB', 'Boost or cut the middle frequencies around the Mid frequency.'],
    ['midf', 'Mid frequency', 200, 6000, 1, 1000, 'Hz', 'Which middle frequency the Middle control works on.', 'log'],
    ['high', 'High (treble)', -18, 18, 0.5, 0, 'dB', 'Boost or cut the treble (above about 4 kHz).']] },
  filter: { label: 'Filter', icon: 'volume-1', doc: 'fx-filter', desc: 'Removes highs (low-pass), lows (high-pass) or keeps only a band.', params: [
    ['mode', 'Type', 0, 2, 1, 0, '', 'Low-pass keeps the lows (muffled), High-pass keeps the highs (thin), Band-pass keeps a band (radio).', 'sel', ['Low-pass', 'High-pass', 'Band-pass']],
    ['freq', 'Cutoff', 20, 20000, 1, 2000, 'Hz', 'Where the filter starts cutting.', 'log'],
    ['q', 'Resonance', 0.1, 18, 0.1, 0.7, '', 'Boost at the cutoff: higher values ring and whistle.']] },
  comp: { label: 'Compressor', icon: 'fold-vertical', doc: 'fx-comp', desc: 'Evens out loud and quiet parts so the sound is punchier and more even.', params: [
    ['thr', 'Threshold', -60, 0, 1, -20, 'dB', 'Sounds louder than this get turned down.'],
    ['ratio', 'Ratio', 1, 20, 0.5, 4, ':1', 'How strongly loud parts are turned down.'],
    ['att', 'Attack', 0.001, 0.3, 0.001, 0.01, 's', 'How fast it reacts. Slower lets the start of hits through (punchier).'],
    ['rel', 'Release', 0.02, 1, 0.01, 0.2, 's', 'How fast it lets go.'],
    ['gain', 'Make-up gain', 0, 24, 0.5, 4, 'dB', 'Turns the result back up.']] },
  drive: { label: 'Drive', icon: 'flame', doc: 'fx-drive', desc: 'Distortion and saturation: grit, warmth or fuzz.', params: [
    ['amt', 'Drive', 0, 1, 0.01, 0.4, '', 'How much distortion.'],
    ['tone', 'Tone', 500, 16000, 1, 8000, 'Hz', 'Darker or brighter distortion.', 'log'],
    ['mix', 'Mix', 0, 1, 0.01, 1, '', 'Blend between the clean and the distorted sound.']] },
  crush: { label: 'Bitcrusher', icon: 'gamepad-2', doc: 'fx-crush', desc: 'Lowers bit depth and sample rate: the crunchy sound of old consoles, like Pan\'s own synth.', params: [
    ['bits', 'Bit depth', 1, 16, 1, 8, 'bit', '16 = clean, 8 = retro console, 4 = very crunchy.'],
    ['rate', 'Sample rate', 1000, 44100, 1, 22050, 'Hz', 'Lower = more aliased and lo-fi. Pan makes its sounds at 22 050 Hz.', 'log'],
    ['mix', 'Mix', 0, 1, 0.01, 1, '', 'Blend between the clean and the crushed sound.']] },
  ring: { label: 'Ring mod', icon: 'bot', doc: 'fx-ring', desc: 'Multiplies the sound with a tone: metallic, robotic and alien voices.', params: [
    ['freq', 'Frequency', 1, 3000, 1, 80, 'Hz', 'Low = wobbly robot, high = metallic bell-like.', 'log'],
    ['mix', 'Mix', 0, 1, 0.01, 0.7, '', 'How much of the ring-modulated sound is heard.']] },
  trem: { label: 'Tremolo', icon: 'audio-waveform', doc: 'fx-trem', desc: 'Volume wobble: from gentle pulsing to a stuttering helicopter effect.', params: [
    ['rate', 'Speed', 0.5, 40, 0.1, 6, 'Hz', 'How fast the volume wobbles.', 'log'],
    ['depth', 'Depth', 0, 1, 0.01, 0.6, '', 'How deep the wobble is.']] },
  echo: { label: 'Echo', icon: 'repeat', doc: 'fx-echo', desc: 'Repeats of the sound (delay).', params: [
    ['time', 'Time', 0.01, 1.5, 0.01, 0.3, 's', 'Time between repeats.'],
    ['fb', 'Feedback', 0, 0.95, 0.01, 0.35, '', 'How many repeats you hear.'],
    ['tone', 'Tone', 500, 16000, 1, 6000, 'Hz', 'Darker repeats sound more natural.', 'log'],
    ['mix', 'Mix', 0, 1, 0.01, 0.35, '', 'Echo volume.']] },
  reverb: { label: 'Reverb', icon: 'church', doc: 'fx-reverb', desc: 'Room sound: from a small room to a huge cave.', params: [
    ['size', 'Size', 0.2, 8, 0.1, 1.8, 's', 'How long the reverb tail lasts.'],
    ['damp', 'Damping', 0, 1, 0.01, 0.4, '', 'Higher = darker, softer walls.'],
    ['pre', 'Pre-delay', 0, 0.2, 0.005, 0.01, 's', 'Gap before the reverb starts. More = bigger space, clearer sound.'],
    ['mix', 'Mix', 0, 1, 0.01, 0.3, '', 'Reverb volume.']] },
  gain: { label: 'Gain', icon: 'volume-2', doc: 'fx-gain', desc: 'Simple volume change and stereo width inside the chain.', params: [
    ['db', 'Gain', -36, 24, 0.5, 0, 'dB', 'Turn up or down.'],
    ['width', 'Stereo width', 0, 2, 0.01, 1, '', '0 = mono, 1 = unchanged, 2 = extra wide.']] },
};
Object.assign(FX, {
  amp: { label: 'Amp', icon: 'guitar', doc: 'fx-amp', desc: 'Guitar and bass amplifier with speaker cabinet: from clean to metal.', params: [
    ['model', 'Amp model', 0, 6, 1, 1, '', 'The kind of amp: clean, crunchy rock, singing lead, tight metal, bass amps and a fuzz box.', 'sel', ['Clean', 'Crunch', 'Lead', 'Metal', 'Bass clean', 'Bass drive', 'Fuzz box']],
    ['gain', 'Gain', 0, 1, 0.01, 0.5, '', 'How hard the amp is pushed: more = more distortion and sustain.'],
    ['bass', 'Bass', -12, 12, 0.5, 0, 'dB', 'Low end.'], ['mid', 'Middle', -12, 12, 0.5, 0, 'dB', 'Body. Cut it for a scooped metal sound, boost it to cut through a mix.'],
    ['treble', 'Treble', -12, 12, 0.5, 0, 'dB', 'Brightness.'], ['presence', 'Presence', 0, 1, 0.01, 0.3, '', 'Extra bite in the upper treble.'],
    ['cab', 'Cabinet', 0, 5, 1, 2, '', 'The speaker box the amp plays through. Off = direct (harsh) sound.', 'sel', ['Off (direct)', '1×12 open back', '2×12 combo', '4×12 closed', 'Bass 4×10', 'Tiny radio speaker']],
    ['level', 'Output', -24, 12, 0.5, 0, 'dB', 'Volume out of the amp.']] },
  fuzz: { label: 'Fuzz pedal', icon: 'tb-wave-square', doc: 'fx-fuzz', desc: 'Square-wave fuzz stompbox: thick, buzzy, 60s and stoner sounds.', params: [
    ['fuzz', 'Fuzz', 0, 1, 0.01, 0.7, '', 'Amount of fuzz.'], ['tone', 'Tone', 400, 8000, 1, 2500, 'Hz', 'Dark to bright.', 'log'], ['level', 'Level', -24, 12, 0.5, -6, 'dB', 'Output volume.']] },
  chorus: { label: 'Chorus', icon: 'tb-ripple', doc: 'fx-chorus', desc: 'Shimmering doubled sound, wide stereo (80s clean guitar, synth pads).', params: [
    ['rate', 'Speed', 0.05, 8, 0.01, 0.8, 'Hz', 'How fast it moves.', 'log'], ['depth', 'Depth', 0, 1, 0.01, 0.5, '', 'How much it wobbles.'], ['mix', 'Mix', 0, 1, 0.01, 0.5, '', 'Effect amount.']] },
  flanger: { label: 'Flanger', icon: 'plane', doc: 'fx-flanger', desc: 'Jet-plane whoosh sweep.', params: [
    ['rate', 'Speed', 0.02, 5, 0.01, 0.25, 'Hz', 'Sweep speed.', 'log'], ['depth', 'Depth', 0, 1, 0.01, 0.7, '', 'Sweep size.'], ['fb', 'Feedback', 0, 0.95, 0.01, 0.6, '', 'Metallic resonance.'], ['mix', 'Mix', 0, 1, 0.01, 0.5, '', 'Effect amount.']] },
  phaser: { label: 'Phaser', icon: 'waves', doc: 'fx-phaser', desc: 'Swirling, swooshing tone (funk guitar, electric piano).', params: [
    ['rate', 'Speed', 0.05, 8, 0.01, 0.5, 'Hz', 'Sweep speed.', 'log'], ['depth', 'Depth', 0, 1, 0.01, 0.7, '', 'Sweep range.'], ['fb', 'Feedback', 0, 0.9, 0.01, 0.4, '', 'Intensity.'], ['mix', 'Mix', 0, 1, 0.01, 0.5, '', 'Effect amount.']] },
  wah: { label: 'Wah', icon: 'tb-wave-sine', doc: 'fx-wah', desc: 'Wah-wah pedal: automatic (follows your playing), LFO, or fixed position.', params: [
    ['mode', 'Mode', 0, 2, 1, 0, '', 'Auto follows how hard you play; LFO sweeps by itself; Fixed stays where you put it.', 'sel', ['Auto (touch)', 'LFO', 'Fixed']],
    ['pos', 'Position', 0, 1, 0.01, 0.5, '', 'Fixed mode: heel (dark) to toe (bright). Auto/LFO: the lowest point.'], ['range', 'Range', 0, 1, 0.01, 0.7, '', 'How far it sweeps.'],
    ['rate', 'LFO speed', 0.1, 10, 0.01, 2, 'Hz', 'LFO mode speed.', 'log'], ['q', 'Resonance', 1, 15, 0.1, 6, '', 'How vocal the wah is.'], ['mix', 'Mix', 0, 1, 0.01, 1, '', 'Effect amount.']] },
  duck: { label: 'Sidechain (ducking)', icon: 'arrow-down-to-line', doc: 'fx-duck', desc: 'Turns this track down whenever another track plays (the classic “pumping” under a kick drum, or music that ducks under a voice).', params: [
    ['src', 'Listen to', 0, 0, 1, '', '', 'The track or bus that pushes this one down (the sidechain).', 'src'],
    ['thr', 'Threshold', -60, 0, 1, -30, 'dB', 'How loud the other track must be before this one ducks.'],
    ['depth', 'Amount', 0, 36, 0.5, 12, 'dB', 'How far this track is turned down at most.'],
    ['att', 'Attack', 0.001, 0.1, 0.001, 0.005, 's', 'How fast it ducks.'], ['rel', 'Release', 0.02, 1.5, 0.01, 0.25, 's', 'How fast it comes back up (sets the “pump”).']] },
  gate: { label: 'Noise gate', icon: 'door-open', doc: 'fx-gate', desc: 'Silences hum and hiss when you are not playing (put it first for guitars).', params: [
    ['thr', 'Threshold', -90, -10, 1, -50, 'dB', 'Below this level the gate closes.'], ['rel', 'Release', 0.01, 1, 0.01, 0.1, 's', 'How fast it closes after you stop.']] },
});
export const FX_ORDER = ['eq', 'filter', 'comp', 'duck', 'gate', 'drive', 'fuzz', 'amp', 'crush', 'ring', 'trem', 'chorus', 'flanger', 'phaser', 'wah', 'echo', 'reverb', 'gain'];
export const FX_GROUPS = [['Tone', ['eq', 'filter', 'comp', 'gate', 'gain']], ['Routing', ['duck']], ['Amps & pedals', ['amp', 'drive', 'fuzz', 'wah', 'chorus', 'flanger', 'phaser', 'trem']], ['Space', ['echo', 'reverb']], ['Lo-fi & weird', ['crush', 'ring']]];

// Plug-in effects (see plugins.js): registerEffect({type, label, icon, desc, params, build(ctx, item) -> {input, output, set(item)}})
export const PLUGIN_FX = {};
export function registerEffect(def) {
  if (!def?.type || !def.build) throw new Error('an effect needs a type and a build() function');
  FX[def.type] = { label: def.label || def.type, icon: def.icon || 'puzzle', doc: 'plugins', desc: def.desc || 'Plug-in effect', params: def.params || [] };
  PLUGIN_FX[def.type] = def.build; if (!FX_ORDER.includes(def.type)) FX_ORDER.push(def.type);
  let g = FX_GROUPS.find(x => x[0] === 'Plug-ins'); if (!g) FX_GROUPS.push(g = ['Plug-ins', []]); if (!g[1].includes(def.type)) g[1].push(def.type);
}
export const defaults = (type) => Object.fromEntries(FX[type].params.map(p => [p[0], p[5]]));
export const fxItem = (type, p = {}) => ({ type, on: true, p: { ...defaults(type), ...p } });

// Ready-made chains ("looks" for sound). The first one makes any recording sound like Pan's own synth.
export const PRESETS = {
  'Pan Retro': { icon: 'cpu', desc: '22 kHz / 8-bit crunch, like the sounds Pan synthesizes', chain: [fxItem('filter', { mode: 1, freq: 70 }), fxItem('crush', { bits: 8, rate: 22050 }), fxItem('filter', { mode: 0, freq: 9000, q: 0.5 }), fxItem('drive', { amt: 0.15, tone: 9000 })] },
  'Handheld': { icon: 'gamepad', desc: '4-bit, 11 kHz, small speaker (old handheld console)', chain: [fxItem('filter', { mode: 1, freq: 180 }), fxItem('crush', { bits: 4, rate: 11025 }), fxItem('filter', { mode: 0, freq: 4500, q: 0.7 }), fxItem('comp', { thr: -24, ratio: 6 })] },
  '8-bit Console': { icon: 'joystick', desc: '7-bit DAC at 16 kHz', chain: [fxItem('crush', { bits: 7, rate: 16000 }), fxItem('filter', { mode: 0, freq: 7000 }), fxItem('drive', { amt: 0.2 })] },
  Radio: { icon: 'radio', desc: 'old AM radio', chain: [fxItem('filter', { mode: 2, freq: 1600, q: 0.6 }), fxItem('drive', { amt: 0.35, tone: 4000 }), fxItem('comp', { thr: -26, ratio: 8 })] },
  Telephone: { icon: 'phone', desc: 'narrow, tinny phone line', chain: [fxItem('filter', { mode: 1, freq: 400 }), fxItem('filter', { mode: 0, freq: 3200 }), fxItem('crush', { bits: 12, rate: 8000 }), fxItem('drive', { amt: 0.2 })] },
  Megaphone: { icon: 'megaphone', desc: 'loud, honky and distorted', chain: [fxItem('filter', { mode: 2, freq: 1800, q: 1.4 }), fxItem('drive', { amt: 0.7, tone: 5000 }), fxItem('comp', { thr: -30, ratio: 10, gain: 6 })] },
  Underwater: { icon: 'waves', desc: 'muffled and wobbly', chain: [fxItem('filter', { mode: 0, freq: 450, q: 4 }), fxItem('trem', { rate: 2.5, depth: 0.25 }), fxItem('reverb', { size: 2.5, damp: 0.9, mix: 0.35 })] },
  Cave: { icon: 'hole', desc: 'big stone echo', chain: [fxItem('echo', { time: 0.32, fb: 0.4, tone: 2500, mix: 0.3 }), fxItem('reverb', { size: 4.5, damp: 0.5, pre: 0.04, mix: 0.45 })] },
  'Big Hall': { icon: 'church', desc: 'concert-hall reverb', chain: [fxItem('reverb', { size: 3.2, damp: 0.3, pre: 0.03, mix: 0.35 })] },
  Robot: { icon: 'bot', desc: 'metallic robot voice', chain: [fxItem('ring', { freq: 55, mix: 0.75 }), fxItem('crush', { bits: 10, rate: 16000, mix: 0.6 }), fxItem('comp', { thr: -24 })] },
  'Lo-fi Tape': { icon: 'cassette-tape', desc: 'warm, dusty cassette', chain: [fxItem('eq', { low: 3, high: -6 }), fxItem('drive', { amt: 0.25, tone: 6000 }), fxItem('trem', { rate: 0.8, depth: 0.08 }), fxItem('filter', { mode: 0, freq: 7000 })] },
  Ghost: { icon: 'ghost', desc: 'airy, haunted and far away', chain: [fxItem('filter', { mode: 1, freq: 300 }), fxItem('trem', { rate: 5, depth: 0.3 }), fxItem('echo', { time: 0.45, fb: 0.5, tone: 3000, mix: 0.35 }), fxItem('reverb', { size: 5, damp: 0.2, mix: 0.55 })] },
  Monster: { icon: 'tb-mood-wrrr', desc: 'growly and huge', chain: [fxItem('eq', { low: 8, mid: -4, midf: 900, high: -6 }), fxItem('ring', { freq: 30, mix: 0.35 }), fxItem('drive', { amt: 0.55, tone: 3000 }), fxItem('reverb', { size: 1.5, mix: 0.2 })] },
  'Clean up': { icon: 'sparkles', desc: 'remove rumble, even out the level', chain: [fxItem('filter', { mode: 1, freq: 80, q: 0.7 }), fxItem('eq', { low: -2, mid: 1, midf: 2500, high: 2 }), fxItem('comp', { thr: -22, ratio: 3, gain: 4 })] },
};
for (const p of Object.values(PRESETS)) p.group = 'Looks';
const G = (name, icon, desc, group, chain) => { PRESETS[name] = { icon, desc, group, chain }; };
G('Clean guitar', 'guitar', 'sparkly clean amp with chorus and room', 'Guitar', [fxItem('gate', { thr: -60 }), fxItem('amp', { model: 0, gain: 0.35, treble: 2, cab: 2 }), fxItem('chorus', { mix: 0.3 }), fxItem('reverb', { size: 1.6, mix: 0.2 })]);
G('Crunch guitar', 'hand-metal', 'classic rock crunch', 'Guitar', [fxItem('gate', { thr: -55 }), fxItem('amp', { model: 1, gain: 0.55, mid: 2, cab: 3 }), fxItem('reverb', { size: 1.2, mix: 0.15 })]);
G('Lead guitar', 'flame', 'singing lead with delay', 'Guitar', [fxItem('gate', { thr: -55 }), fxItem('amp', { model: 2, gain: 0.7, mid: 3, cab: 3 }), fxItem('echo', { time: 0.38, fb: 0.3, mix: 0.25 }), fxItem('reverb', { size: 2, mix: 0.2 })]);
G('Metal guitar', 'skull', 'tight, scooped high gain', 'Guitar', [fxItem('gate', { thr: -45, rel: 0.05 }), fxItem('amp', { model: 3, gain: 0.8, bass: 3, mid: -5, treble: 3, presence: 0.6, cab: 3 })]);
G('Fuzz pedalboard', 'tb-wave-square', 'fuzz, wah and a vintage amp', 'Guitar', [fxItem('wah', { mode: 0, mix: 0.8 }), fxItem('fuzz', { fuzz: 0.8 }), fxItem('amp', { model: 0, gain: 0.5, cab: 1 }), fxItem('reverb', { size: 1.5, mix: 0.2 })]);
G('Shoegaze', 'cloud-fog', 'fuzzy wall of chorus and reverb', 'Guitar', [fxItem('fuzz', { fuzz: 0.6, tone: 3500 }), fxItem('chorus', { depth: 0.8, mix: 0.6 }), fxItem('reverb', { size: 6, damp: 0.3, mix: 0.6 })]);
G('Funk guitar', 'tb-music-bolt', 'clean with touch wah and phaser', 'Guitar', [fxItem('comp', { thr: -28, ratio: 6, gain: 6 }), fxItem('wah', { mode: 0, q: 8 }), fxItem('amp', { model: 0, gain: 0.3, cab: 2 }), fxItem('phaser', { mix: 0.3 })]);
G('Bass DI', 'sliders-vertical', 'clean, punchy bass', 'Bass', [fxItem('comp', { thr: -24, ratio: 4, gain: 4 }), fxItem('amp', { model: 4, gain: 0.3, bass: 2, cab: 0 })]);
G('Bass amp', 'volume-2', 'warm bass cabinet', 'Bass', [fxItem('comp', { thr: -22, ratio: 4, gain: 3 }), fxItem('amp', { model: 4, gain: 0.45, bass: 3, mid: 1, cab: 4 })]);
G('Growl bass', 'paw-print', 'gritty driven bass', 'Bass', [fxItem('comp', { thr: -26, ratio: 5, gain: 4 }), fxItem('amp', { model: 5, gain: 0.65, mid: 4, cab: 4 })]);
G('Fuzz bass', 'tb-wave-square', 'fat fuzz bass', 'Bass', [fxItem('fuzz', { fuzz: 0.7, tone: 1500 }), fxItem('amp', { model: 4, gain: 0.4, cab: 4 })]);
G('Vocal clean', 'mic-vocal', 'clear, even vocal with a little room', 'Vocal', [fxItem('filter', { mode: 1, freq: 90 }), fxItem('comp', { thr: -24, ratio: 3.5, gain: 5 }), fxItem('eq', { low: -2, mid: 1.5, midf: 3000, high: 3 }), fxItem('reverb', { size: 1.4, mix: 0.15 })]);
G('Vocal doubler', 'users', 'wide, thick double-tracked voice', 'Vocal', [fxItem('comp', { thr: -24, ratio: 3, gain: 4 }), fxItem('chorus', { rate: 0.3, depth: 0.25, mix: 0.4 }), fxItem('reverb', { size: 1.8, mix: 0.2 })]);
G('Arena vocal', 'tb-building-stadium', 'big delay and hall', 'Vocal', [fxItem('comp', { thr: -26, ratio: 4, gain: 5 }), fxItem('echo', { time: 0.36, fb: 0.3, tone: 4000, mix: 0.2 }), fxItem('reverb', { size: 3.5, mix: 0.3 })]);
export const PRESET_GROUPS = ['Looks', 'Guitar', 'Bass', 'Vocal'];
export const clonePreset = (name) => JSON.parse(JSON.stringify(PRESETS[name].chain));

// ---------------------------------------------------------------- node builders
const dbg = (db) => Math.pow(10, db / 20);
const irCache = new Map();
function impulse(ctx, size, damp) {
  const key = `${ctx.sampleRate}|${size.toFixed(2)}|${damp.toFixed(2)}`;
  if (irCache.has(key) && irCache.get(key).sampleRate === ctx.sampleRate) return irCache.get(key);
  const sr = ctx.sampleRate, n = Math.max(1, Math.floor(sr * size)), b = ctx.createBuffer(2, n, sr);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff) - 1;
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c); let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n, env = Math.pow(1 - t, 2.2) * Math.exp(-3 * t);
      const a = Math.min(0.97, damp * (0.5 + 0.5 * t));   // walls get darker over time
      lp = lp * a + rnd() * (1 - a); d[i] = lp * env * (1 + 2 * damp);
    }
  }
  if (irCache.size > 24) irCache.clear();
  irCache.set(key, b); return b;
}
function driveCurve(amt) {
  const n = 2048, c = new Float32Array(n), k = 1 + amt * 60;
  for (let i = 0; i < n; i++) { const x = i * 2 / (n - 1) - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
  return c;
}

/** Creates one effect. Returns { input, output, set(item) }. Every effect has an internal dry/wet so it can be bypassed smoothly. */
// a placeholder for an effect skipped by Low Latency Mode: passes the sound through (with the compressor's make-up gain, so the level stays similar)
function passFx(ctx, item) { const g = ctx.createGain(), set = (it) => { g.gain.value = it.on === false ? 1 : Math.pow(10, (it.p?.gain || 0) / 20); }; set(item); return { input: g, output: g, set }; }
export function makeFx(ctx, item, ll = false) {
  const OS = ll ? 'none' : '4x';
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
  input.connect(dry).connect(output); wet.connect(output);
  const T = ctx.currentTime; let init = true; const extra = {}; let api = null;
  const sp = (param, v) => { if (init) param.value = v; else param.setTargetAtTime(v, ctx.currentTime, 0.01); };
  let set;
  const mixMode = { crush: 'x', drive: 'x', ring: 'x', echo: 'add', reverb: 'add', chorus: 'x', flanger: 'x', phaser: 'x', wah: 'x' }[item.type];
  const applyMix = (it) => {
    const on = it.on !== false, m = it.p.mix ?? 1;
    if (!mixMode) { sp(wet.gain, on ? 1 : 0); sp(dry.gain, on ? 0 : 1); }
    else if (mixMode === 'x') { sp(wet.gain, on ? m : 0); sp(dry.gain, on ? 1 - m : 1); }
    else { sp(wet.gain, on ? m : 0); sp(dry.gain, 1); }
  };
  switch (item.type) {
    case 'eq': {
      const lo = ctx.createBiquadFilter(), mi = ctx.createBiquadFilter(), hi = ctx.createBiquadFilter();
      lo.type = 'lowshelf'; lo.frequency.value = 200; mi.type = 'peaking'; mi.Q.value = 0.9; hi.type = 'highshelf'; hi.frequency.value = 4000;
      input.connect(lo).connect(mi).connect(hi).connect(wet);
      set = (it) => { sp(lo.gain, it.p.low); sp(mi.gain, it.p.mid); sp(mi.frequency, it.p.midf); sp(hi.gain, it.p.high); };
      break;
    }
    case 'filter': {
      const f = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(); input.connect(f).connect(f2).connect(wet);
      set = (it) => { const t = ['lowpass', 'highpass', 'bandpass'][it.p.mode | 0] || 'lowpass'; f.type = t; f2.type = t === 'bandpass' ? 'allpass' : t;
        sp(f.frequency, it.p.freq); sp(f2.frequency, it.p.freq); sp(f.Q, it.p.q); f2.Q.value = 0.7; };      // 2 stages = steeper (24 dB/oct)
      break;
    }
    case 'comp': {
      const c = ctx.createDynamicsCompressor(), g = ctx.createGain(); c.knee.value = 6; input.connect(c).connect(g).connect(wet);
      set = (it) => { sp(c.threshold, it.p.thr); sp(c.ratio, it.p.ratio); sp(c.attack, it.p.att); sp(c.release, it.p.rel); sp(g.gain, dbg(it.p.gain)); };
      break;
    }
    case 'drive': {
      const pre = ctx.createGain(), ws = ctx.createWaveShaper(), tone = ctx.createBiquadFilter(), post = ctx.createGain(); ws.oversample = OS; tone.type = 'lowpass';
      input.connect(pre).connect(ws).connect(tone).connect(post).connect(wet); let last = -1;
      set = (it) => { if (it.p.amt !== last) { ws.curve = driveCurve(it.p.amt); last = it.p.amt; } sp(pre.gain, 1 + it.p.amt * 2); sp(post.gain, 1 / (1 + it.p.amt * 1.2)); sp(tone.frequency, it.p.tone); };
      break;
    }
    case 'crush': {
      const n = new AudioWorkletNode(ctx, 'pan-crush', { outputChannelCount: [2] }); input.connect(n).connect(wet);
      set = (it) => { n.parameters.get('bits').setValueAtTime(it.p.bits, ctx.currentTime); n.parameters.get('rate').setValueAtTime(it.p.rate, ctx.currentTime); };
      break;
    }
    case 'ring': {
      const g = ctx.createGain(), osc = ctx.createOscillator(); g.gain.value = 0; osc.connect(g.gain); osc.start(T); input.connect(g).connect(wet);
      set = (it) => sp(osc.frequency, it.p.freq);
      break;
    }
    case 'trem': {
      const g = ctx.createGain(), osc = ctx.createOscillator(), dep = ctx.createGain(); osc.connect(dep).connect(g.gain); osc.start(T); input.connect(g).connect(wet);
      set = (it) => { sp(osc.frequency, it.p.rate); sp(dep.gain, it.p.depth / 2); sp(g.gain, 1 - it.p.depth / 2); };
      break;
    }
    case 'echo': {
      const d = ctx.createDelay(2), fb = ctx.createGain(), tone = ctx.createBiquadFilter(); tone.type = 'lowpass';
      input.connect(d); d.connect(tone).connect(fb).connect(d); tone.connect(wet);
      set = (it) => { sp(d.delayTime, it.p.time); sp(fb.gain, it.p.fb); sp(tone.frequency, it.p.tone); };
      break;
    }
    case 'reverb': {
      const pre = ctx.createDelay(1), conv = ctx.createConvolver(); input.connect(pre).connect(conv).connect(wet); let key = '';
      set = (it) => { const k = it.p.size.toFixed(2) + it.p.damp.toFixed(2); if (k !== key) { conv.buffer = impulse(ctx, it.p.size, it.p.damp); key = k; } sp(pre.delayTime, it.p.pre); };
      break;
    }
    case 'gain': {
      const sp1 = ctx.createChannelSplitter(2), mg = ctx.createChannelMerger(2), g = ctx.createGain();
      // mid/side width: L' = M + w*S, R' = M - w*S
      const mL = ctx.createGain(), mR = ctx.createGain(), sL = ctx.createGain(), sR = ctx.createGain(), sLn = ctx.createGain(), sRn = ctx.createGain();
      input.connect(g).connect(sp1);
      sp1.connect(mL, 0); sp1.connect(mR, 1); sp1.connect(sL, 0); sp1.connect(sLn, 1); sp1.connect(sR, 0); sp1.connect(sRn, 1);
      mL.connect(mg, 0, 0); mL.connect(mg, 0, 1); mR.connect(mg, 0, 0); mR.connect(mg, 0, 1);
      sL.connect(mg, 0, 0); sLn.connect(mg, 0, 0); sR.connect(mg, 0, 1); sRn.connect(mg, 0, 1); mg.connect(wet);
      set = (it) => { const w = it.p.width / 2; sp(g.gain, dbg(it.p.db)); [mL, mR].forEach(x => sp(x.gain, 0.5)); sp(sL.gain, w); sp(sLn.gain, -w); sp(sR.gain, -w); sp(sRn.gain, w); };
      break;
    }
    case 'amp': {
      // pre high-pass -> pre gain -> shaper -> inter-stage LP -> (2nd shaper) -> tone stack -> presence -> cabinet -> level
      const M = [{ pre: [0, 14], k: 1.4, hp: 80, lp: 9000, st: 1 }, { pre: [8, 32], k: 3, hp: 90, lp: 7500, st: 1 }, { pre: [18, 42], k: 4, hp: 100, lp: 6500, st: 2 },
        { pre: [24, 50], k: 6, hp: 160, lp: 7000, st: 2 }, { pre: [0, 12], k: 1.2, hp: 30, lp: 6000, st: 1 }, { pre: [10, 34], k: 3, hp: 35, lp: 5000, st: 1 }, { pre: [26, 46], k: 25, hp: 60, lp: 5000, st: 1 }];
      const CAB = [null, { hp: 75, pk: 110, lp: 5500, lp2: 9000 }, { hp: 70, pk: 100, lp: 5000, lp2: 8000 }, { hp: 65, pk: 95, lp: 4200, lp2: 7000 }, { hp: 40, pk: 80, lp: 3800, lp2: 6000 }, { hp: 350, pk: 1200, lp: 3000, lp2: 4500 }];
      const hp = ctx.createBiquadFilter(), pre = ctx.createGain(), ws1 = ctx.createWaveShaper(), lp1 = ctx.createBiquadFilter(), ws2 = ctx.createWaveShaper(), g2 = ctx.createGain();
      const lo = ctx.createBiquadFilter(), mi = ctx.createBiquadFilter(), hi = ctx.createBiquadFilter(), pres = ctx.createBiquadFilter();
      const c1 = ctx.createBiquadFilter(), c2 = ctx.createBiquadFilter(), c3 = ctx.createBiquadFilter(), c4 = ctx.createBiquadFilter(), lvl = ctx.createGain();
      hp.type = 'highpass'; lp1.type = 'lowpass'; lo.type = 'lowshelf'; lo.frequency.value = 120; mi.type = 'peaking'; mi.frequency.value = 750; mi.Q.value = 0.7; hi.type = 'highshelf'; hi.frequency.value = 2800;
      pres.type = 'highshelf'; pres.frequency.value = 5000; c1.type = 'highpass'; c2.type = 'peaking'; c2.Q.value = 1.2; c3.type = 'lowpass'; c3.Q.value = 0.9; c4.type = 'lowpass'; ws1.oversample = ws2.oversample = OS;
      input.connect(hp).connect(pre).connect(ws1).connect(lp1).connect(ws2).connect(g2).connect(lo).connect(mi).connect(hi).connect(pres).connect(c1).connect(c2).connect(c3).connect(c4).connect(lvl).connect(wet);
      const curve = (k, asym) => { const n = 4096, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * 2 / (n - 1) - 1, y = x + asym * x * x; c[i] = k >= 20 ? Math.max(-0.9, Math.min(0.9, y * k)) : Math.tanh(k * y) / Math.tanh(k); } return c; };
      let lastKey = '';
      set = (it) => {
        const m = M[it.p.model | 0] || M[1], cab = CAB[it.p.cab | 0], key = `${it.p.model}`;
        if (key !== lastKey) { ws1.curve = curve(m.k, 0.08); ws2.curve = m.st > 1 ? curve(m.k * 0.6, 0) : curve(0.01, 0); lastKey = key; }
        const preDb = m.pre[0] + (m.pre[1] - m.pre[0]) * it.p.gain;
        sp(hp.frequency, m.hp); sp(pre.gain, dbg(preDb)); sp(lp1.frequency, m.lp); sp(g2.gain, m.st > 1 ? 2 : 1);
        sp(lo.gain, it.p.bass); sp(mi.gain, it.p.mid); sp(hi.gain, it.p.treble); sp(pres.gain, it.p.presence * 9);
        if (cab) { c1.type = 'highpass'; c3.type = 'lowpass'; c4.type = 'lowpass'; sp(c1.frequency, cab.hp); sp(c2.frequency, cab.pk); sp(c2.gain, 3); sp(c3.frequency, cab.lp); sp(c4.frequency, cab.lp2); }
        else { c1.type = c3.type = c4.type = 'allpass'; sp(c2.gain, 0); }
        sp(lvl.gain, dbg(it.p.level - (m.k >= 20 ? 8 : 4) - preDb * 0.15));
      };
      break;
    }
    case 'fuzz': {
      const pre = ctx.createGain(), ws = ctx.createWaveShaper(), tone = ctx.createBiquadFilter(), lvl = ctx.createGain(); tone.type = 'lowpass'; ws.oversample = OS;
      const c = new Float32Array(2048); for (let i = 0; i < 2048; i++) { const x = i / 1023.5 - 1; c[i] = Math.sign(x) * Math.min(1, Math.pow(Math.abs(x) * 30, 0.35)) * (x > 0 ? 1 : 0.85); } ws.curve = c;
      input.connect(pre).connect(ws).connect(tone).connect(lvl).connect(wet);
      set = (it) => { sp(pre.gain, 0.05 + it.p.fuzz * 3); sp(tone.frequency, it.p.tone); sp(lvl.gain, dbg(it.p.level)); };
      break;
    }
    case 'chorus': case 'flanger': {
      const fl = item.type === 'flanger', sp1 = ctx.createChannelSplitter(2), mg = ctx.createChannelMerger(2), dl = ctx.createDelay(0.1), dr = ctx.createDelay(0.1);
      const osc = ctx.createOscillator(), dep = ctx.createGain(), inv = ctx.createGain(), fbL = ctx.createGain(), fbR = ctx.createGain(); inv.gain.value = -1; osc.start(T);
      input.connect(sp1); sp1.connect(dl, 0); sp1.connect(dr, 1); dl.connect(mg, 0, 0); dr.connect(mg, 0, 1); mg.connect(wet);
      osc.connect(dep); dep.connect(dl.delayTime); dep.connect(inv).connect(dr.delayTime);
      if (fl) { dl.connect(fbL).connect(dl); dr.connect(fbR).connect(dr); }
      set = (it) => { const base = fl ? 0.003 : 0.018, d = fl ? 0.0025 * it.p.depth : 0.008 * it.p.depth; sp(osc.frequency, it.p.rate); sp(dep.gain, d); sp(dl.delayTime, base); sp(dr.delayTime, base); if (fl) { sp(fbL.gain, it.p.fb); sp(fbR.gain, it.p.fb); } };
      break;
    }
    case 'phaser': {
      const ap = [0, 1, 2, 3, 4, 5].map(() => { const f = ctx.createBiquadFilter(); f.type = 'allpass'; f.Q.value = 0.5; return f; }), osc = ctx.createOscillator(), dep = ctx.createGain(), fb = ctx.createGain(); osc.start(T);
      let prev = input; for (const f of ap) { prev.connect(f); prev = f; osc.connect(dep); dep.connect(f.frequency); } prev.connect(wet); prev.connect(fb).connect(ap[0]);
      set = (it) => { sp(osc.frequency, it.p.rate); ap.forEach(f => sp(f.frequency, 700)); sp(dep.gain, 600 * it.p.depth); sp(fb.gain, it.p.fb); };
      break;
    }
    case 'wah': {
      const f = ctx.createBiquadFilter(), osc = ctx.createOscillator(), dep = ctx.createGain(), envN = new AudioWorkletNode(ctx, 'pan-env', { outputChannelCount: [1] }), envG = ctx.createGain(), mk = ctx.createGain();
      f.type = 'bandpass'; osc.start(T); input.connect(f).connect(mk).connect(wet); input.connect(envN); envN.connect(envG); osc.connect(dep);
      let mode = -1;
      set = (it) => { const lo = 350 + it.p.pos * 1500, span = it.p.range * 2200; sp(f.Q, it.p.q); sp(osc.frequency, it.p.rate); sp(mk.gain, 1 + it.p.q * 0.15);
        if ((it.p.mode | 0) !== mode) { try { envG.disconnect(); } catch { } try { dep.disconnect(); } catch { } mode = it.p.mode | 0; if (mode === 0) envG.connect(f.frequency); if (mode === 1) dep.connect(f.frequency); }
        sp(f.frequency, mode === 1 ? lo + span / 2 : lo); sp(envG.gain, span); sp(dep.gain, span / 2); };
      break;
    }
    case 'duck': {
      const n = new AudioWorkletNode(ctx, 'pan-duck', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2] }); input.connect(n, 0, 0); n.connect(wet);
      extra.keyIn = { node: n, input: 1 };
      set = (it) => { const P = (k, v) => n.parameters.get(k).setValueAtTime(v, ctx.currentTime); P('thr', it.p.thr ?? -30); P('depth', it.p.depth ?? 12); P('att', it.p.att ?? 0.005); P('rel', it.p.rel ?? 0.25); extra.keySrc = it.p.src || ''; api.keySrc = extra.keySrc; };
      break;
    }
    case 'gate': {
      const n = new AudioWorkletNode(ctx, 'pan-gate', { outputChannelCount: [2] }); input.connect(n).connect(wet);
      set = (it) => { n.parameters.get('thr').setValueAtTime(it.p.thr, ctx.currentTime); n.parameters.get('rel').setValueAtTime(it.p.rel, ctx.currentTime); };
      break;
    }
    default: {
      const build = PLUGIN_FX[item.type];
      if (build) { try { const n = build(ctx, item); input.connect(n.input); n.output.connect(wet); set = (it) => n.set?.(it); break; } catch (e) { console.error('plugin effect', e); } }
      input.connect(wet); set = () => { };
    }
  }
  api = { input, output, type: item.type, set: (it) => { set(it); applyMix(it); }, keyIn: extra.keyIn, keySrc: extra.keySrc };
  // initial values without ramps
  set(item); applyMix(item); init = false;
  return api;
}

/** A chain of effects between input and output. update() changes values live; returns false when the structure changed (rebuild needed). */
// Low Latency Mode: live chains skip effects that delay the sound (look-ahead compressor) and turn oversampling off. Offline renders never do.
let LL = false; export const LOWLAT = () => LL; export const setLowLatency = (on) => { LL = on; };
const isLive = (ctx) => typeof OfflineAudioContext === 'undefined' || !(ctx instanceof OfflineAudioContext);
export const llBypassed = (type) => LL && type === 'comp';
export function makeChain(ctx, chain) {
  const input = ctx.createGain(), output = ctx.createGain();
  const ll = LL && isLive(ctx), nodes = (chain || []).map(it => ll && it.type === 'comp' ? passFx(ctx, it) : makeFx(ctx, it, ll));
  let prev = input; for (const n of nodes) { prev.connect(n.input); prev = n.output; } prev.connect(output);
  return {
    input, output, nodes,
    ll, update(ch) { if (ll !== (LL && isLive(ctx))) return false; if (!ch || ch.length !== nodes.length || ch.some((it, i) => it.type !== nodes[i].type)) return false; ch.forEach((it, i) => nodes[i].set(it)); return true; },
    dispose() { try { input.disconnect(); } catch { } nodes.forEach(n => { try { n.output.disconnect(); } catch { } }); },
  };
}
