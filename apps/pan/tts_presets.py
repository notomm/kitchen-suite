# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
CryForge TTS voice presets. Unlisted params fall back to tts.DEFAULTS.
Blending / mutation reuse the generic helpers in presets.py.
"""
import random

import presets as lib
import tts

PRESETS = {
    "narrator": {"icon": "mic", "params": dict(
        pitch=105, intonation=0.8, brightness=0.25, breath=0.06, vib_depth=0.05)},
    "robot": {"icon": "bot", "params": dict(
        pitch=110, monotone=0.85, chip=0.6, pulse_width=0.3, width=0.5, ring_freq=60, ring_mix=0.25,
        bitcrush=10, jitter=0, brightness=0.5)},
    "animalese": {"icon": "paw-print", "params": dict(
        mode=1, pitch=230, blip_len=0.075, blip_range=10, blip_random=0.35, blip_glide=0.35,
        formant_shift=2, brightness=0.4, chip=0.15, intonation=0.5)},
    "retro-npc": {"icon": "message-circle", "params": dict(
        mode=1, pitch=200, chip=1, pulse_width=0.25, blip_len=0.05, blip_range=6, blip_random=0.2,
        blip_glide=0, bitcrush=7, downsample=2, brightness=0.6, width=0.6, breath=0)},
    "handheld": {"icon": "gamepad-2", "params": dict(
        pitch=160, chip=1, pulse_width=0.125, monotone=0.4, bitcrush=6, downsample=3, speed=1.05,
        formant_shift=1.5, intonation=0.3, width=0.5, brightness=0.6)},
    "device": {"icon": "tablet-smartphone", "params": dict(
        pitch=150, chip=0.45, monotone=0.5, pitch_quant=1, brightness=0.5, bitcrush=9, reverb=0.08,
        width=0.7, jitter=0)},
    "fairy": {"icon": "wand-sparkles", "params": dict(
        pitch=300, formant_shift=5, breath=0.2, vib_rate=6.5, vib_depth=0.25, reverb=0.35, brightness=0.5,
        intonation=1.0, speed=1.05, harm_mix=0.12, harm_interval=12)},
    "wizard": {"icon": "ip-magic-hat", "params": dict(
        pitch=82, formant_shift=-1.5, vib_rate=4.5, vib_depth=0.35, jitter=0.4, rough=0.3, breath=0.15,
        speed=0.85, reverb=0.2, intonation=0.9)},
    "demon": {"icon": "tb-mood-angry", "params": dict(
        pitch=62, formant_shift=-4, rough=0.85, drive=0.5, harm_mix=0.45, harm_interval=-12, echo_mix=0.2,
        echo_time=0.09, speed=0.8, brightness=0.1, intonation=0.4, reverb=0.25, width=1.4)},
    "orc": {"icon": "tb-mood-wrrr", "params": dict(
        pitch=78, formant_shift=-3.5, rough=0.45, drive=0.35, breath=0.12, speed=0.9, intonation=0.5,
        stress_pitch=4, width=1.3)},
    "child": {"icon": "baby", "params": dict(
        pitch=270, formant_shift=4, intonation=1.2, speed=1.12, breath=0.08, vib_depth=0.1)},
    "granny": {"icon": "tb-old", "params": dict(
        pitch=200, formant_shift=1, vib_rate=5, vib_depth=0.45, jitter=0.5, breath=0.2, speed=0.9,
        intonation=0.9, rough=0.15)},
    "announcer": {"icon": "radio", "params": dict(
        pitch=100, radio=0.9, drive=0.25, intonation=1.0, brightness=0.45, speed=1.05)},
    "whisper": {"icon": "ear", "params": dict(
        whisper=1, breath=0.5, pitch=120, intonation=0.4, brightness=0.6, reverb=0.1)},
    "ghost": {"icon": "ghost", "params": dict(
        whisper=0.55, breath=0.4, pitch=140, formant_shift=-1, vib_rate=3, vib_depth=0.5, reverb=0.65,
        echo_mix=0.35, echo_time=0.22, echo_fb=0.5, speed=0.8, harm_mix=0.2)},
    "alien": {"icon": "tb-alien", "params": dict(
        pitch=150, formant_shift=3, vib_rate=11, vib_depth=1.2, ring_freq=180, ring_mix=0.3, width=0.7,
        intonation=1.4, speed=1.1, brightness=0.5)},
}

DEFAULT_TEXT = {"en": "Hello traveller! Welcome to the world of creatures. Are you ready?",
                "it": "Ciao viaggiatore! Benvenuto nel mondo delle creature. Sei pronto?"}


def full_params(p):
    return lib.full_params(p, tts)


# old names, so older projects and presets still load
ALIASES = {"pokedex": "device", "gameboy": "handheld"}


def blend(mix, library):
    mix = {ALIASES.get(k, k): v for k, v in mix.items()}
    return lib.blend(mix, library, tts)


def mutate(params, amount=0.3, rng=None):
    return lib.mutate(params, amount, rng, tts)


def random_voice(library, rng=None):
    rng = rng or random.Random()
    names = rng.sample(sorted(library), k=rng.choice((1, 2, 2, 3)))
    mix = {n: round(rng.uniform(0.3, 1.0), 2) for n in names}
    b = blend(mix, library)
    params = mutate(b["params"], rng.uniform(0.15, 0.4), rng)
    quals = dict(b["qualities"])
    for q in rng.sample(sorted(tts.QUALITIES), k=rng.choice((0, 0, 1, 1, 2))):
        quals[q] = round(rng.uniform(0.3, 0.9), 2)
    return {"params": params, "qualities": quals, "mix": mix, "seed": rng.randint(1, 99999),
            "label": " + ".join(names + [q for q in quals if quals[q] > 0])}
