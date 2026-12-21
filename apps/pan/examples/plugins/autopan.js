// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// @pan-plugin {"name": "Auto-pan", "version": "1.0", "author": "Pan examples", "description": "An effect that swings the sound left and right, plus a 'Merry-go-round' look."}
// Install: Preferences ▸ Plug-ins ▸ Install plug-in… and pick this file, then switch it on.
export function activate(pan) {
  pan.addEffect({
    type: 'autopan', label: 'Auto-pan', icon: 'move-horizontal', desc: 'Moves the sound from left to right and back.',
    params: [['rate', 'Speed', 0.05, 10, 0.01, 1, 'Hz', 'How fast it swings.', 'log'], ['depth', 'Width', 0, 1, 0.01, 0.8, '', 'How far it swings.']],
    build(ctx, item) {
      const input = ctx.createGain(), output = ctx.createGain(), pan = ctx.createStereoPanner(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.connect(depth).connect(pan.pan); lfo.start(); input.connect(pan).connect(output);
      return { input, output, set(it) { lfo.frequency.value = it.p.rate; depth.gain.value = it.p.depth; } };
    },
  });
  pan.addLook('Merry-go-round', 'refresh-cw', 'swinging stereo with a little echo', [{ type: 'autopan:autopan', p: { rate: 0.6, depth: 0.9 } }, { type: 'echo', p: { time: 0.25, fb: 0.3, mix: 0.2 } }]);
}
