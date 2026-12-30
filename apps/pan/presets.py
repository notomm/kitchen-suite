# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
CryForge preset library: animal presets, blending (mix-mashing), mutation,
random creature generation. Unlisted params fall back to synth.DEFAULTS.
"""
import math
import random

import synth

PRESETS = {
    "dog": {"icon": "dog", "params": dict(
        base_pitch=380, pitch_start=5, pitch_peak=7, pitch_end=-8, pitch_peak_pos=0.15,
        wave_square=0.8, pulse_width=0.35, wave_saw=0.3, noise_mix=0.35, noise_tone=0.2,
        cutoff_start=1800, cutoff_peak=3500, cutoff_end=600, cutoff_peak_pos=0.15, resonance=0.35,
        syl_dur=0.16, attack=0.02, decay=0.3, sustain=0.5, release=0.4, growl=0.25,
        syllables=2, syl_gap=0.09, syl_pitch_step=-1, syl_dur_mult=0.9,
        drive=0.25, bitcrush=8, downsample=2)},
    "cat": {"icon": "cat", "params": dict(
        base_pitch=600, pitch_start=-2, pitch_peak=5, pitch_end=-3, pitch_peak_pos=0.45,
        wave_saw=0.6, wave_square=0.3, pulse_width=0.25, harm_mix=0.15, harm_interval=12,
        cutoff_start=500, cutoff_peak=3500, cutoff_end=900, cutoff_peak_pos=0.4, resonance=0.55, bandpass=0.35,
        syl_dur=0.75, attack=0.15, decay=0.2, sustain=0.8, release=0.35,
        vib_rate=6, vib_depth=0.25, vib_delay=0.5, jitter=0.15)},
    "bird": {"icon": "bird", "params": dict(
        base_pitch=1800, pitch_start=-4, pitch_peak=9, pitch_end=2, pitch_peak_pos=0.6,
        wave_sine=0.6, wave_triangle=0.5, wave_square=0.1,
        cutoff_start=6000, cutoff_peak=6000, cutoff_end=6000, resonance=0.1,
        syl_dur=0.07, attack=0.05, decay=0.3, sustain=0.6, release=0.3,
        syllables=6, syl_gap=0.04, syl_pitch_step=1, syl_dur_mult=0.95, syl_variation=0.4,
        reverb=0.15, bitcrush=10)},
    "wolf": {"icon": "moon", "params": dict(
        base_pitch=500, pitch_start=-7, pitch_peak=3, pitch_end=-4, pitch_peak_pos=0.35,
        wave_saw=0.4, wave_triangle=0.5, wave_square=0.2, harm_mix=0.2, harm_interval=12, harm_detune=10,
        cutoff_start=800, cutoff_peak=2600, cutoff_end=700, cutoff_peak_pos=0.35, resonance=0.4, bandpass=0.3,
        syl_dur=1.5, attack=0.2, decay=0.1, sustain=0.9, release=0.35,
        vib_rate=5, vib_depth=0.35, vib_delay=0.3, reverb=0.35)},
    "cow": {"icon": "ip-cattle", "params": dict(
        base_pitch=140, pitch_start=-1, pitch_peak=2, pitch_end=-3, pitch_peak_pos=0.5,
        wave_saw=0.8, wave_square=0.3, noise_mix=0.1,
        cutoff_start=250, cutoff_peak=1400, cutoff_end=300, cutoff_peak_pos=0.5, resonance=0.5, bandpass=0.2,
        syl_dur=1.1, attack=0.15, decay=0.1, sustain=0.85, release=0.3,
        vib_rate=4, vib_depth=0.1, growl=0.15, drive=0.2)},
    "lion": {"icon": "ip-tiger-zodiac", "params": dict(
        base_pitch=110, pitch_start=5, pitch_peak=7, pitch_end=-5, pitch_peak_pos=0.2,
        wave_saw=0.7, wave_square=0.5, noise_mix=0.5,
        cutoff_start=600, cutoff_peak=2500, cutoff_end=300, cutoff_peak_pos=0.2, resonance=0.3,
        syl_dur=1.0, attack=0.08, decay=0.3, sustain=0.6, release=0.45,
        growl=0.7, jitter=0.3, drive=0.6, reverb=0.2)},
    "mouse": {"icon": "rat", "params": dict(
        base_pitch=2600, pitch_start=0, pitch_peak=3, pitch_end=-1, pitch_peak_pos=0.3,
        wave_square=0.6, pulse_width=0.2, wave_sine=0.4,
        cutoff_start=8000, cutoff_peak=8000, cutoff_end=8000,
        syl_dur=0.06, attack=0.1, decay=0.3, sustain=0.6, release=0.3,
        syllables=3, syl_gap=0.06, syl_variation=0.3, bitcrush=9)},
    "frog": {"icon": "ip-frog", "params": dict(
        base_pitch=260, pitch_start=-3, pitch_peak=2, pitch_end=-4, pitch_peak_pos=0.3,
        wave_square=0.8, pulse_width=0.15, noise_mix=0.15, noise_tone=0.6,
        cutoff_start=700, cutoff_peak=2200, cutoff_end=500, resonance=0.7, bandpass=0.6,
        syl_dur=0.12, attack=0.05, decay=0.3, sustain=0.6, release=0.3,
        syllables=2, syl_gap=0.05, syl_pitch_step=3, trem_rate=35, trem_depth=0.6)},
    "owl": {"icon": "ip-owl", "params": dict(
        base_pitch=330, pitch_start=0, pitch_peak=1, pitch_end=-2, pitch_peak_pos=0.3,
        wave_sine=0.9, wave_triangle=0.3, noise_mix=0.08,
        cutoff_start=1200, cutoff_peak=1200, cutoff_end=1200, resonance=0.1,
        syl_dur=0.3, attack=0.25, decay=0.2, sustain=0.7, release=0.4,
        syllables=3, syl_gap=0.12, syl_pitch_step=-1, syl_dur_mult=1.3, reverb=0.3)},
    "snake": {"icon": "ip-snake-zodiac", "params": dict(
        base_pitch=350, pitch_start=3, pitch_peak=5, pitch_end=-6, pitch_peak_pos=0.3,
        wave_square=0.3, noise_mix=0.8,
        cutoff_start=5000, cutoff_peak=7000, cutoff_end=4000, resonance=0.3, bandpass=0.7,
        syl_dur=0.9, attack=0.2, decay=0.1, sustain=0.8, release=0.5)},
    "horse": {"icon": "tb-horse", "params": dict(
        base_pitch=900, pitch_start=2, pitch_peak=5, pitch_end=-10, pitch_peak_pos=0.15,
        wave_saw=0.5, wave_square=0.5, pulse_width=0.3,
        cutoff_start=1500, cutoff_peak=4000, cutoff_end=800, cutoff_peak_pos=0.2, resonance=0.4, bandpass=0.3,
        syl_dur=1.0, attack=0.05, decay=0.2, sustain=0.8, release=0.3,
        trem_rate=14, trem_depth=0.5, vib_rate=12, vib_depth=0.6)},
    "pig": {"icon": "tb-pig", "params": dict(
        base_pitch=220, pitch_start=2, pitch_peak=4, pitch_end=-2, pitch_peak_pos=0.3,
        wave_square=0.7, pulse_width=0.2, wave_saw=0.3, noise_mix=0.2, noise_tone=0.5,
        cutoff_start=900, cutoff_peak=1800, cutoff_end=700, resonance=0.75, bandpass=0.7,
        syl_dur=0.18, syllables=2, syl_gap=0.08, growl=0.5, ring_freq=70, ring_mix=0.3)},
    "elephant": {"icon": "ip-elephant", "params": dict(
        base_pitch=700, pitch_start=-5, pitch_peak=4, pitch_end=2, pitch_peak_pos=0.4,
        wave_saw=0.9, wave_square=0.4, harm_mix=0.3, harm_interval=12, harm_detune=15, noise_mix=0.15,
        cutoff_start=900, cutoff_peak=5000, cutoff_end=2500, cutoff_peak_pos=0.4, resonance=0.5,
        syl_dur=0.9, attack=0.1, drive=0.4, vib_rate=7, vib_depth=0.2, vib_delay=0.5,
        growl=0.2, reverb=0.2)},
    "duck": {"icon": "duck", "params": dict(
        base_pitch=450, pitch_start=1, pitch_peak=2, pitch_end=-4, pitch_peak_pos=0.2,
        wave_square=0.9, pulse_width=0.1, wave_saw=0.2, noise_mix=0.15,
        cutoff_start=700, cutoff_peak=2000, cutoff_end=600, cutoff_peak_pos=0.25, resonance=0.8, bandpass=0.8,
        syl_dur=0.22, syllables=3, syl_gap=0.07, syl_pitch_step=-1, syl_variation=0.2, growl=0.35)},
    "sheep": {"icon": "ip-sheep-zodiac", "params": dict(
        base_pitch=380, pitch_start=-1, pitch_peak=1, pitch_end=-2, pitch_peak_pos=0.3,
        wave_saw=0.6, wave_square=0.4,
        cutoff_start=700, cutoff_peak=2200, cutoff_end=1000, cutoff_peak_pos=0.25, resonance=0.5, bandpass=0.4,
        syl_dur=0.8, attack=0.08, release=0.3, trem_rate=9, trem_depth=0.55, vib_rate=9, vib_depth=0.35)},
    "monkey": {"icon": "ip-monkey", "params": dict(
        base_pitch=600, pitch_start=-5, pitch_peak=8, pitch_end=5, pitch_peak_pos=0.7,
        wave_square=0.6, pulse_width=0.3, wave_saw=0.3,
        cutoff_start=800, cutoff_peak=4000, cutoff_end=3000, cutoff_peak_pos=0.7, resonance=0.5, bandpass=0.3,
        syl_dur=0.18, syllables=4, syl_gap=0.05, syl_pitch_step=2, syl_dur_mult=1.1, syl_variation=0.2)},
    "dolphin": {"icon": "ip-dolphin", "params": dict(
        base_pitch=2200, pitch_start=-5, pitch_peak=7, pitch_end=-3, pitch_peak_pos=0.5,
        wave_sine=1.0, fm_index=0.5, fm_ratio=1.5,
        cutoff_start=9000, cutoff_peak=9000, cutoff_end=9000,
        syl_dur=0.45, vib_rate=18, vib_depth=0.8,
        syllables=2, syl_gap=0.06, syl_pitch_step=3, reverb=0.2)},
    "bat": {"icon": "tb-bat", "params": dict(
        base_pitch=2800, pitch_start=6, pitch_peak=6, pitch_end=-6, pitch_peak_pos=0.05,
        wave_square=0.5, pulse_width=0.12, wave_triangle=0.5,
        cutoff_start=9000, cutoff_peak=9000, cutoff_end=5000,
        syl_dur=0.05, attack=0.05, decay=0.4, sustain=0.4, release=0.4,
        syllables=5, syl_gap=0.035, syl_variation=0.5, bitcrush=7, echo_mix=0.3, echo_time=0.09)},
}


def full_params(p, mod=synth):
    return mod.clamp_params({**mod.DEFAULTS, **(p or {})})


def blend(mix, library, mod=synth):
    """mix: {preset_name: weight}. Weighted average of params (log-space for
    frequencies) and of qualities. Returns {"params", "qualities"}."""
    items = [(library[n], float(w)) for n, w in mix.items() if n in library and float(w) > 0]
    if not items:
        return {"params": full_params({}, mod), "qualities": {}}
    tot = sum(w for _, w in items)
    out = {}
    for name, *_ in mod.PARAMS:
        acc = 0.0
        for pr, w in items:
            v = full_params(pr["params"], mod)[name]
            if name in mod.LOG_PARAMS:
                v = math.log(max(v, 1e-3))
            acc += v * w / tot
        out[name] = math.exp(acc) if name in mod.LOG_PARAMS else acc
    # ring mod freq of 0 is "off": don't let log-blend invent one
    if "ring_freq" in out and all(full_params(pr["params"], mod)["ring_freq"] == 0 for pr, _ in items):
        out["ring_freq"] = 0
    quals = {}
    for pr, w in items:
        for q, a in (pr.get("qualities") or {}).items():
            quals[q] = quals.get(q, 0.0) + float(a) * w / tot
    return {"params": mod.clamp_params(out), "qualities": quals}


SKIP_MUTATE = {"volume", "reverse", "mode"}


def mutate(params, amount=0.3, rng=None, mod=synth):
    rng = rng or random.Random()
    p = full_params(params, mod)
    for name, _d, lo, hi, step, _g, _l in mod.PARAMS:
        if name in SKIP_MUTATE or rng.random() > 0.6:
            continue
        if name in mod.LOG_PARAMS | getattr(mod, "SCALE_PARAMS", set()) and p[name] > 0:
            p[name] *= math.exp(rng.gauss(0, 1) * amount * 0.5)
        elif name in getattr(mod, "SCALE_PARAMS", ()):
            continue
        else:
            p[name] += rng.gauss(0, 1) * amount * (hi - lo) * 0.12
    return mod.clamp_params(p)


def random_creature(library, rng=None):
    rng = rng or random.Random()
    names = rng.sample(sorted(library), k=rng.choice((1, 2, 2, 3)))
    mix = {n: round(rng.uniform(0.3, 1.0), 2) for n in names}
    b = blend(mix, library)
    params = mutate(b["params"], rng.uniform(0.15, 0.45), rng)
    quals = dict(b["qualities"])
    for q in rng.sample(sorted(synth.QUALITIES), k=rng.choice((0, 1, 1, 2))):
        quals[q] = round(rng.uniform(0.3, 0.9), 2)
    return {"params": params, "qualities": quals, "mix": mix,
            "seed": rng.randint(1, 99999),
            "label": " + ".join(names + [q for q in quals if quals[q] > 0])}
