# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
CryForge synth engine - procedural creature-cry synthesis.

Pure Python, standard library only. A "patch" is a flat dict of numeric
parameters (see PARAMS) plus an optional dict of qualities {name: 0..1}.
Qualities tweak the parameters AND add extra sound layers (chimes, crackle...).
"""
import io
import math
import random
import struct
import wave

SR = 22050                      # low sample rate = crunchy handheld feel
TWO_PI = 2.0 * math.pi
LN2_12 = math.log(2.0) / 12.0
MAX_SECONDS = 10.0

# (name, default, min, max, step, group, label)
PARAMS = [
    # ---- Pitch ----
    ("base_pitch",     440,  40, 3000, 1,    "Pitch", "Base pitch (Hz)"),
    ("pitch_start",      0, -24,   24, 0.1,  "Pitch", "Contour start (st)"),
    ("pitch_peak",       0, -24,   24, 0.1,  "Pitch", "Contour peak (st)"),
    ("pitch_end",        0, -24,   24, 0.1,  "Pitch", "Contour end (st)"),
    ("pitch_peak_pos", 0.3,   0,    1, 0.01, "Pitch", "Peak position"),
    ("pitch_shift",      0, -24,   24, 0.1,  "Pitch", "Global shift (st)"),
    ("vib_rate",         0,   0,   30, 0.1,  "Pitch", "Vibrato rate (Hz)"),
    ("vib_depth",        0,   0,    3, 0.01, "Pitch", "Vibrato depth (st)"),
    ("vib_delay",        0,   0,    1, 0.01, "Pitch", "Vibrato delay"),
    ("jitter",           0,   0,    1, 0.01, "Pitch", "Pitch jitter"),
    # ---- Tone ----
    ("wave_square",      0,   0,    1, 0.01, "Tone", "Square / pulse"),
    ("pulse_width",    0.5, 0.05, 0.5, 0.01, "Tone", "Pulse width"),
    ("pw_sweep",         0, -0.45, 0.45, 0.01, "Tone", "Pulse width sweep"),
    ("wave_saw",         0,   0,    1, 0.01, "Tone", "Saw"),
    ("wave_triangle",    0,   0,    1, 0.01, "Tone", "Triangle"),
    ("wave_sine",        0,   0,    1, 0.01, "Tone", "Sine"),
    ("noise_mix",        0,   0,    1, 0.01, "Tone", "Noise mix"),
    ("noise_tone",       0,   0,    1, 0.01, "Tone", "Noise white→metallic"),
    ("harm_mix",         0,   0,    1, 0.01, "Tone", "Harmony mix"),
    ("harm_interval",    7, -24,   24, 1,    "Tone", "Harmony interval (st)"),
    ("harm_detune",      0,   0,   50, 0.5,  "Tone", "Harmony detune (cents)"),
    ("fm_index",         0,   0,   10, 0.05, "Tone", "FM amount"),
    ("fm_ratio",         2, 0.25,   8, 0.05, "Tone", "FM ratio"),
    # ---- Filter ----
    ("cutoff_start",  3000, 100, 10000, 10,  "Filter", "Cutoff start (Hz)"),
    ("cutoff_peak",   3000, 100, 10000, 10,  "Filter", "Cutoff peak (Hz)"),
    ("cutoff_end",    3000, 100, 10000, 10,  "Filter", "Cutoff end (Hz)"),
    ("cutoff_peak_pos", 0.3,  0,    1, 0.01, "Filter", "Cutoff peak position"),
    ("resonance",      0.2,   0, 0.95, 0.01, "Filter", "Resonance"),
    ("bandpass",         0,   0,    1, 0.01, "Filter", "Lowpass→bandpass"),
    # ---- Envelope ----
    ("syl_dur",        0.4, 0.03,  2.0, 0.01, "Envelope", "Syllable length (s)"),
    ("attack",        0.05,   0,    1, 0.01, "Envelope", "Attack"),
    ("decay",          0.2,   0,    1, 0.01, "Envelope", "Decay"),
    ("sustain",        0.7,   0,    1, 0.01, "Envelope", "Sustain level"),
    ("release",        0.3,   0,    1, 0.01, "Envelope", "Release"),
    ("trem_rate",        0,   0,   40, 0.1,  "Envelope", "Tremolo rate (Hz)"),
    ("trem_depth",       0,   0,    1, 0.01, "Envelope", "Tremolo depth"),
    ("growl",            0,   0,    1, 0.01, "Envelope", "Growl / roughness"),
    # ---- Rhythm ----
    ("syllables",        1,   1,    8, 1,    "Rhythm", "Syllables"),
    ("syl_gap",       0.05,   0,  0.5, 0.005, "Rhythm", "Gap (s)"),
    ("syl_pitch_step",   0, -12,   12, 0.1,  "Rhythm", "Pitch step / syllable"),
    ("syl_dur_mult",     1, 0.3,  1.6, 0.01, "Rhythm", "Length × / syllable"),
    ("syl_amp_mult",     1, 0.3,  1.3, 0.01, "Rhythm", "Volume × / syllable"),
    ("syl_variation",    0,   0,    1, 0.01, "Rhythm", "Random variation"),
    # ---- FX ----
    ("ring_freq",        0,   0, 2000, 1,    "FX", "Ring mod freq (Hz)"),
    ("ring_mix",         0,   0,    1, 0.01, "FX", "Ring mod mix"),
    ("drive",            0,   0,    1, 0.01, "FX", "Drive"),
    ("bitcrush",        16,   2,   16, 1,    "FX", "Bit depth"),
    ("downsample",       1,   1,   16, 1,    "FX", "Downsample ×"),
    ("echo_time",     0.12, 0.02, 0.6, 0.005, "FX", "Echo time (s)"),
    ("echo_fb",        0.3,   0,  0.9, 0.01, "FX", "Echo feedback"),
    ("echo_mix",         0,   0,    1, 0.01, "FX", "Echo mix"),
    ("reverb",           0,   0,    1, 0.01, "FX", "Reverb"),
    ("reverse",          0,   0,    1, 1,    "FX", "Reverse (0/1)"),
    ("volume",         0.9,   0,    1, 0.01, "FX", "Volume"),
]
PARAM_INDEX = {p[0]: p for p in PARAMS}
DEFAULTS = {p[0]: p[1] for p in PARAMS}
LOG_PARAMS = {"base_pitch", "cutoff_start", "cutoff_peak", "cutoff_end", "ring_freq"}


def clamp_params(p):
    out = {}
    for name, default, lo, hi, step, _g, _l in PARAMS:
        v = p.get(name, default) if p else default
        try:
            v = float(v)
        except (TypeError, ValueError):
            v = float(default)
        if v != v:  # NaN
            v = float(default)
        v = min(hi, max(lo, v))
        if step >= 1:
            v = int(round(v))
        out[name] = v
    return out


# --------------------------------------------------------------------------
# Qualities: parameter modifiers + extra layers. ops: add / mul / set(lerp)
# "cutoff" is shorthand for all three cutoff params.
# --------------------------------------------------------------------------
QUALITIES = {
    "frosty":   {"icon": "snowflake", "desc": "icy chimes, shimmer, glassy tone",
                 "mods": {"pitch_shift": ("add", 2), "reverb": ("add", 0.35), "cutoff": ("mul", 1.35),
                          "wave_triangle": ("add", 0.35), "vib_rate": ("add", 6), "vib_depth": ("add", 0.08)},
                 "layers": [("chimes", 1.0)]},
    "fiery":    {"icon": "flame", "desc": "crackling embers, hot distortion",
                 "mods": {"drive": ("add", 0.4), "noise_mix": ("add", 0.15), "cutoff": ("mul", 1.2),
                          "jitter": ("add", 0.3), "pitch_shift": ("add", -1)},
                 "layers": [("crackle", 1.0)]},
    "electric": {"icon": "zap", "desc": "buzzing ring-mod, zaps",
                 "mods": {"ring_freq": ("add", 180), "ring_mix": ("add", 0.35), "wave_square": ("add", 0.4),
                          "trem_rate": ("add", 25), "trem_depth": ("add", 0.25)},
                 "layers": [("zap", 1.0)]},
    "watery":   {"icon": "droplet", "desc": "bubbles, wobbly vibrato",
                 "mods": {"vib_rate": ("add", 5), "vib_depth": ("add", 0.4), "bandpass": ("add", 0.3),
                          "wave_sine": ("add", 0.4), "echo_mix": ("add", 0.2), "cutoff": ("mul", 0.8)},
                 "layers": [("bubbles", 1.0)]},
    "ghostly":  {"icon": "ghost", "desc": "hollow, echoing, wind",
                 "mods": {"reverb": ("add", 0.5), "echo_mix": ("add", 0.35), "echo_fb": ("add", 0.3),
                          "vib_rate": ("set", 3), "vib_depth": ("add", 0.5), "wave_sine": ("add", 0.5),
                          "cutoff": ("mul", 0.6), "harm_detune": ("add", 25), "harm_mix": ("add", 0.3)},
                 "layers": [("whoosh", 0.7)]},
    "metallic": {"icon": "cog", "desc": "clangy FM and ring mod",
                 "mods": {"ring_mix": ("add", 0.4), "ring_freq": ("add", 420), "fm_index": ("add", 3),
                          "fm_ratio": ("set", 3.5), "resonance": ("add", 0.35), "noise_tone": ("add", 0.6)},
                 "layers": [("chimes", 0.35)]},
    "robotic":  {"icon": "bot", "desc": "bitcrushed, quantized, buzzy",
                 "mods": {"bitcrush": ("add", -10), "downsample": ("add", 3), "jitter": ("mul", 0),
                          "vib_depth": ("mul", 0), "ring_mix": ("add", 0.3), "ring_freq": ("add", 90),
                          "wave_square": ("add", 0.5)},
                 "layers": []},
    "cute":     {"icon": "heart", "desc": "higher, shorter, sparkly",
                 "mods": {"pitch_shift": ("add", 7), "syl_dur": ("mul", 0.75), "cutoff": ("mul", 1.4),
                          "vib_rate": ("add", 8), "vib_depth": ("add", 0.25)},
                 "layers": [("sparkle", 0.3)]},
    "giant":    {"icon": "mountain", "desc": "huge, slow, rumbling",
                 "mods": {"pitch_shift": ("add", -12), "syl_dur": ("mul", 1.5), "drive": ("add", 0.3),
                          "growl": ("add", 0.4), "reverb": ("add", 0.25), "cutoff": ("mul", 0.7)},
                 "layers": [("rumble", 1.0)]},
    "fairy":    {"icon": "sparkles", "desc": "magical arpeggios and bells",
                 "mods": {"pitch_shift": ("add", 4), "reverb": ("add", 0.3), "wave_triangle": ("add", 0.4),
                          "wave_sine": ("add", 0.3), "harm_mix": ("add", 0.25), "harm_interval": ("set", 12)},
                 "layers": [("sparkle", 1.0), ("chimes", 0.4)]},
    "grassy":   {"icon": "leaf", "desc": "leafy rustle, soft and airy",
                 "mods": {"bandpass": ("add", 0.2), "noise_mix": ("add", 0.1), "vib_rate": ("add", 2),
                          "cutoff": ("mul", 0.9)},
                 "layers": [("rustle", 1.0)]},
    "earthy":   {"icon": "pickaxe", "desc": "gritty, low, rocky",
                 "mods": {"pitch_shift": ("add", -4), "noise_mix": ("add", 0.25), "growl": ("add", 0.2),
                          "cutoff": ("mul", 0.7), "drive": ("add", 0.2)},
                 "layers": [("rumble", 0.6), ("crackle", 0.25)]},
    "psychic":  {"icon": "tb-crystal-ball", "desc": "detuned, swirling hum",
                 "mods": {"harm_detune": ("add", 30), "harm_mix": ("add", 0.35), "reverb": ("add", 0.3),
                          "fm_index": ("add", 1.5), "vib_rate": ("set", 2), "vib_depth": ("add", 0.3)},
                 "layers": [("hum", 1.0)]},
    "toxic":    {"icon": "biohazard", "desc": "gurgly, bubbling, nasal",
                 "mods": {"growl": ("add", 0.3), "bandpass": ("add", 0.3), "resonance": ("add", 0.3),
                          "jitter": ("add", 0.4), "noise_mix": ("add", 0.1)},
                 "layers": [("bubbles", 0.6)]},
    "draconic": {"icon": "tb-dragon", "desc": "roaring, distorted, massive",
                 "mods": {"pitch_shift": ("add", -5), "drive": ("add", 0.5), "growl": ("add", 0.5),
                          "noise_mix": ("add", 0.2), "harm_mix": ("add", 0.3), "harm_interval": ("set", -12)},
                 "layers": [("rumble", 0.5), ("crackle", 0.3)]},
    "windy":    {"icon": "tornado", "desc": "gusts of airy noise",
                 "mods": {"noise_mix": ("add", 0.15), "vib_rate": ("add", 1), "reverb": ("add", 0.15)},
                 "layers": [("whoosh", 1.0)]},
}


def apply_qualities(params, qualities):
    P = clamp_params(params)
    layers = []
    for name, amt in (qualities or {}).items():
        q = QUALITIES.get(name)
        try:
            amt = max(0.0, min(1.0, float(amt)))
        except (TypeError, ValueError):
            continue
        if not q or amt <= 0:
            continue
        for key, (op, v) in q["mods"].items():
            keys = ("cutoff_start", "cutoff_peak", "cutoff_end") if key == "cutoff" else (key,)
            for k in keys:
                if op == "add":
                    P[k] += v * amt
                elif op == "mul":
                    P[k] *= 1 + (v - 1) * amt
                elif op == "set":
                    P[k] += (v - P[k]) * amt
        for lname, lamt in q["layers"]:
            layers.append((lname, lamt * amt))
    return clamp_params(P), layers


# --------------------------------------------------------------------------
# Voice
# --------------------------------------------------------------------------
def _seg(t, a, b, c, p):
    """3-point smoothstep contour a -> b (at p) -> c."""
    if t < p:
        u = t / p
        return a + (b - a) * u * u * (3 - 2 * u)
    d = 1.0 - p
    u = (t - p) / d if d > 1e-9 else 1.0
    return b + (c - b) * u * u * (3 - 2 * u)


def _render_syllable(P, buf, start, n, pitch_off, amp, rng):
    sin, exp, floor, tan = math.sin, math.exp, math.floor, math.tan
    sr_inv = 1.0 / SR
    nyq = SR * 0.45
    base = P["base_pitch"] * exp((P["pitch_shift"] + pitch_off) * LN2_12)
    ps, pk, pe, pp = P["pitch_start"], P["pitch_peak"], P["pitch_end"], P["pitch_peak_pos"]
    lc0, lc1, lc2 = math.log(P["cutoff_start"]), math.log(P["cutoff_peak"]), math.log(P["cutoff_end"])
    cp = P["cutoff_peak_pos"]
    ws, wsa, wt, wsi = P["wave_square"], P["wave_saw"], P["wave_triangle"], P["wave_sine"]
    nmix, ntone = P["noise_mix"], P["noise_tone"]
    wsum = ws + wsa + wt + wsi
    if wsum < 1e-6:
        if nmix < 1e-6:
            ws = wsum = 1.0
        else:
            wsum, nmix = 1.0, 1.0
    inv = 1.0 / wsum
    vib_rate, vib_depth, vib_delay = P["vib_rate"], P["vib_depth"], P["vib_delay"]
    jit, growl = P["jitter"], P["growl"]
    hm = P["harm_mix"]
    hratio = exp((P["harm_interval"] + P["harm_detune"] / 100.0) * LN2_12)
    fmi, fmr = P["fm_index"] / TWO_PI, P["fm_ratio"]
    pw0, pws = P["pulse_width"], P["pw_sweep"]
    k = 2.0 - 1.96 * P["resonance"]
    bp = P["bandpass"]
    trd, trr = P["trem_depth"], P["trem_rate"]

    a, d, r = P["attack"], P["decay"], P["release"]
    s = a + d + r
    if s > 1:
        a, d, r = a / s, d / s, r / s
    S = P["sustain"]
    A = max(16.0, a * n)
    R = max(16.0, r * n)
    RS = n - R
    AD = min(A + d * n, RS)
    D = AD - A

    ph = ph2 = mph = vph = tph = gph = 0.0
    ic1 = ic2 = 0.0
    lfsr, lacc, lval = 1, 0.0, 1.0
    jv = jt = 0.0
    grate, glev, gm = 40.0, 1.0, 0.0
    a1 = a2 = a3 = 0.0

    end = min(n, len(buf) - start)
    for i in range(end):
        t = i / n
        semis = _seg(t, ps, pk, pe, pp)
        if vib_depth > 0 and t > vib_delay:
            fade = (t - vib_delay) / 0.12
            if fade > 1:
                fade = 1.0
            semis += vib_depth * fade * sin(TWO_PI * vph)
        vph += vib_rate * sr_inv
        if jit > 0:
            if (i & 255) == 0:
                jt = rng.uniform(-1, 1)
            jv += (jt - jv) * 0.004
            semis += jit * 2.5 * jv
        if growl > 0:
            gph += grate * sr_inv
            if gph >= 1:
                gph -= 1
                grate = rng.uniform(22, 48)
                glev = rng.uniform(0.6, 1)
            gm = 0.5 + 0.5 * math.cos(TWO_PI * gph)
            semis += growl * 0.4 * glev * (gm - 0.5)
        f = base * exp(semis * LN2_12)
        if f > nyq:
            f = nyq
        ph += f * sr_inv
        if ph >= 1:
            ph -= 1
        pw = pw0 + pws * t
        if pw < 0.02:
            pw = 0.02
        elif pw > 0.98:
            pw = 0.98
        if fmi > 0:
            mph += f * fmr * sr_inv
            mph -= floor(mph)
            x = ph + fmi * sin(TWO_PI * mph)
            x -= floor(x)
        else:
            x = ph
        v = 0.0
        if ws:
            v += ws if x < pw else -ws
        if wsa:
            v += wsa * (2 * x - 1)
        if wt:
            v += wt * (4 * abs(x - 0.5) - 1)
        if wsi:
            v += wsi * sin(TWO_PI * x)
        v *= inv
        if hm > 0:
            ph2 += f * hratio * sr_inv
            ph2 -= floor(ph2)
            x2 = ph2
            v2 = 0.0
            if ws:
                v2 += ws if x2 < pw else -ws
            if wsa:
                v2 += wsa * (2 * x2 - 1)
            if wt:
                v2 += wt * (4 * abs(x2 - 0.5) - 1)
            if wsi:
                v2 += wsi * sin(TWO_PI * x2)
            v = (v + hm * v2 * inv) / (1 + hm)
        if nmix > 0:
            nz = rng.random() * 2 - 1
            if ntone > 0:
                lacc += f * 8 * sr_inv
                while lacc >= 1:
                    lacc -= 1
                    bit = (lfsr ^ (lfsr >> 6)) & 1
                    lfsr = (lfsr >> 1) | (bit << 14)
                    lval = 1.0 if lfsr & 1 else -1.0
                nz = nz * (1 - ntone) + lval * ntone
            v = v * (1 - nmix) + nz * nmix
        # TPT state-variable filter (cutoff updated every 8 samples)
        if (i & 7) == 0:
            fc = exp(_seg(t, lc0, lc1, lc2, cp))
            if fc > nyq:
                fc = nyq
            g = tan(math.pi * fc * sr_inv)
            a1 = 1.0 / (1.0 + g * (g + k))
            a2 = g * a1
            a3 = g * a2
        v3 = v - ic2
        v1 = a1 * ic1 + a2 * v3
        vl = ic2 + a2 * ic1 + a3 * v3
        ic1 = 2 * v1 - ic1
        ic2 = 2 * vl - ic2
        y = vl * (1 - bp) + v1 * bp * 1.6
        # envelope
        if i < A:
            e = i / A
        elif i < AD:
            e = 1 - (1 - S) * (i - A) / D
        elif i < RS:
            e = S
        else:
            e = S * (1 - (i - RS) / R)
        if trd > 0:
            tph += trr * sr_inv
            e *= 1 - trd * (0.5 + 0.5 * sin(TWO_PI * tph))
        if growl > 0:
            e *= 1 - growl * 0.75 * glev * gm
        buf[start + i] += y * e * amp


# --------------------------------------------------------------------------
# Layers (added by qualities)
# --------------------------------------------------------------------------
PENT = (1.0, 9 / 8, 5 / 4, 3 / 2, 5 / 3)


def _root_near(base, target):
    return base * 2 ** round(math.log2(target / base))


def _layer_chimes(buf, amt, rng, span, base):
    root = _root_near(base, 1046.5)
    for _ in range(int(round(2 + amt * 12))):
        f = root * rng.choice(PENT) * rng.choice((1, 1, 2))
        while f > SR * 0.2:
            f /= 2
        st = int(rng.uniform(0, span) * SR)
        dur = rng.uniform(0.25, 0.7)
        n = int(dur * SR)
        a = 0.22 * amt * rng.uniform(0.5, 1)
        w1, w2, w3 = TWO_PI * f / SR, TWO_PI * f * 3.5 / SR, TWO_PI * f * 2.76 / SR
        dk = 5.0 / n
        for i in range(min(n, len(buf) - st)):
            env = math.exp(-i * dk) * min(1.0, i / 40)
            v = math.sin(w1 * i + 1.8 * env * math.sin(w2 * i)) + 0.35 * env * math.sin(w3 * i)
            buf[st + i] += a * env * v


def _layer_crackle(buf, amt, rng, span, base):
    for _ in range(int(amt * span * 70) + 1):
        st = int(rng.uniform(0, span) * SR)
        n = rng.randint(15, 150)
        a = 0.6 * amt * rng.uniform(0.2, 1) ** 2
        lp = 0.0
        for i in range(min(n, len(buf) - st)):
            lp += (rng.random() * 2 - 1 - lp) * 0.5
            buf[st + i] += a * lp * math.exp(-i * 5.0 / n)


def _layer_zap(buf, amt, rng, span, base):
    for _ in range(1 + int(amt * 4)):
        st = int(rng.uniform(0, span) * SR)
        n = int(rng.uniform(0.05, 0.15) * SR)
        f0, f1 = rng.uniform(2500, 4000), rng.uniform(150, 400)
        a = 0.25 * amt
        ph = 0.0
        for i in range(min(n, len(buf) - st)):
            u = i / n
            f = f0 * (f1 / f0) ** u
            ph = (ph + f / SR) % 1.0
            buzz = 1.0 if (i // 90) % 2 else 0.4
            buf[st + i] += a * (2 * ph - 1) * (1 - u) * buzz


def _layer_bubbles(buf, amt, rng, span, base):
    for _ in range(int(amt * span * 22) + 1):
        st = int(rng.uniform(0, span) * SR)
        n = int(rng.uniform(0.03, 0.09) * SR)
        f0 = rng.uniform(250, 900)
        a = 0.3 * amt * rng.uniform(0.4, 1)
        ph = 0.0
        for i in range(min(n, len(buf) - st)):
            u = i / n
            ph += f0 * (1 + 1.8 * u) / SR
            buf[st + i] += a * math.sin(TWO_PI * ph) * math.sin(math.pi * u)


def _layer_rustle(buf, amt, rng, span, base):
    n = min(len(buf), int((span + 0.2) * SR))
    lp1 = lp2 = 0.0
    env = tgt = 0.0
    a = 0.3 * amt
    for i in range(n):
        if i % 1500 == 0:
            tgt = rng.random() ** 2
        env += (tgt - env) * 0.002
        w = rng.random() * 2 - 1
        lp1 += (w - lp1) * 0.15
        hp = w - lp1
        lp2 += (hp - lp2) * 0.6
        fade = min(1.0, (n - i) / 2000)
        buf[i] += a * lp2 * env * fade


def _layer_sparkle(buf, amt, rng, span, base):
    root = _root_near(base, 1568)
    for _ in range(1 + int(amt * 3)):
        st = rng.uniform(0, span)
        notes = rng.randint(4, 6)
        for j in range(notes):
            f = root * PENT[j % 5] * (2 if j >= 5 else 1)
            while f > SR * 0.2:
                f /= 2
            s0 = int((st + j * 0.045) * SR)
            n = int(0.18 * SR)
            a = 0.18 * amt
            for i in range(min(n, len(buf) - s0)):
                x = (f * i / SR) % 1.0
                buf[s0 + i] += a * (4 * abs(x - 0.5) - 1) * math.exp(-i / (0.05 * SR)) * min(1.0, i / 30)


def _layer_rumble(buf, amt, rng, span, base):
    n = min(len(buf), int((span + 0.3) * SR))
    f = min(90.0, max(35.0, base / 4))
    lp = 0.0
    a = 0.35 * amt
    for i in range(n):
        lp += (rng.random() * 2 - 1 - lp) * 0.01
        env = min(1.0, i / (0.05 * SR)) * min(1.0, (n - i) / (0.3 * n + 1))
        buf[i] += a * env * (0.7 * math.sin(TWO_PI * f * i / SR) + 3.0 * lp)


def _layer_whoosh(buf, amt, rng, span, base):
    n = min(len(buf), int((span + 0.3) * SR))
    ic1 = ic2 = 0.0
    k = 1.2
    a = 0.4 * amt
    l0, l1, l2 = math.log(300), math.log(2500), math.log(400)
    a1 = a2 = a3 = 0.0
    for i in range(n):
        t = i / n
        if (i & 15) == 0:
            g = math.tan(math.pi * math.exp(_seg(t, l0, l1, l2, 0.45)) / SR)
            a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2
        v = rng.random() * 2 - 1
        v3 = v - ic2
        v1 = a1 * ic1 + a2 * v3
        vl = ic2 + a2 * ic1 + a3 * v3
        ic1 = 2 * v1 - ic1
        ic2 = 2 * vl - ic2
        buf[i] += a * v1 * math.sin(math.pi * t)


def _layer_hum(buf, amt, rng, span, base):
    n = min(len(buf), int((span + 0.4) * SR))
    f = max(60.0, base * 0.5)
    a = 0.2 * amt
    for i in range(n):
        t = i / SR
        env = min(1.0, i / (0.1 * SR)) * min(1.0, (n - i) / (0.3 * SR))
        wob = 0.5 + 0.5 * math.sin(TWO_PI * 0.9 * t)
        v = (math.sin(TWO_PI * f * t) + math.sin(TWO_PI * f * 1.006 * t)
             + math.sin(TWO_PI * f * 0.994 * t) + 0.4 * wob * math.sin(TWO_PI * f * 1.5 * t))
        buf[i] += a * env * v * (0.6 + 0.4 * wob)


LAYERS = {"chimes": _layer_chimes, "crackle": _layer_crackle, "zap": _layer_zap,
          "bubbles": _layer_bubbles, "rustle": _layer_rustle, "sparkle": _layer_sparkle,
          "rumble": _layer_rumble, "whoosh": _layer_whoosh, "hum": _layer_hum}


# --------------------------------------------------------------------------
# FX
# --------------------------------------------------------------------------
def _normalize(buf, peak=0.9):
    m = max((abs(x) for x in buf), default=0.0)
    if m > 1e-9:
        g = peak / m
        for i in range(len(buf)):
            buf[i] *= g


def _echo(buf, t, fb, mix):
    D = max(1, int(t * SR))
    y = buf[:]
    for i in range(D, len(y)):
        y[i] += fb * y[i - D]
    for i in range(len(buf)):
        buf[i] += mix * (y[i] - buf[i])


def _reverb(buf, amount):
    n = len(buf)
    wet = [0.0] * n
    fb, damp = 0.78 + 0.1 * amount, 0.3
    for dsec in (0.0297, 0.0371, 0.0411, 0.0437):
        d = int(dsec * SR)
        line = [0.0] * d
        idx = 0
        lp = 0.0
        for i in range(n):
            o = line[idx]
            lp = o * (1 - damp) + lp * damp
            line[idx] = buf[i] + lp * fb
            idx += 1
            if idx == d:
                idx = 0
            wet[i] += o
    for dsec in (0.005, 0.0017):
        d = int(dsec * SR)
        line = [0.0] * d
        idx = 0
        for i in range(n):
            bo = line[idx]
            x = wet[i]
            y = -0.7 * x + bo
            line[idx] = x + 0.7 * y
            wet[i] = y
            idx += 1
            if idx == d:
                idx = 0
    for i in range(n):
        buf[i] = buf[i] * (1 - 0.35 * amount) + wet[i] * 0.22 * amount


# --------------------------------------------------------------------------
# Main render
# --------------------------------------------------------------------------
def render(params, qualities=None, seed=1):
    """Render a patch. Returns a list of floats in [-1, 1] at SR."""
    rng = random.Random(seed)
    P, layers = apply_qualities(params, qualities)

    # syllable timeline
    events = []
    t = 0.0
    dur, amp, poff = P["syl_dur"], 1.0, 0.0
    var = P["syl_variation"]
    for _ in range(int(P["syllables"])):
        d = dur * (1 + var * rng.uniform(-0.3, 0.3))
        events.append((t, d, poff + var * rng.uniform(-2, 2), amp))
        t += d + P["syl_gap"]
        dur *= P["syl_dur_mult"]
        amp *= P["syl_amp_mult"]
        poff += P["syl_pitch_step"]
        if t > 6.0:
            break
    voice_len = events[-1][0] + events[-1][1]

    tail = 0.05
    if layers:
        tail = max(tail, 0.75)
    if P["echo_mix"] > 0:
        fb = max(P["echo_fb"], 0.05)
        tail = max(tail, min(2.0, P["echo_time"] * math.log(0.01) / math.log(fb)))
    if P["reverb"] > 0:
        tail = max(tail, 0.4 + 1.2 * P["reverb"])
    total = min(MAX_SECONDS, voice_len + tail)
    buf = [0.0] * int(total * SR)

    for st, d, po, a in events:
        _render_syllable(P, buf, int(st * SR), int(d * SR), po, a, rng)
    _normalize(buf, 0.8)

    base = P["base_pitch"] * 2 ** (P["pitch_shift"] / 12)
    for lname, lamt in layers:
        fn = LAYERS.get(lname)
        if fn and lamt > 0:
            fn(buf, min(1.0, lamt), rng, voice_len, base)

    if P["reverse"] >= 1:
        last = max((i for i, x in enumerate(buf) if abs(x) > 1e-4), default=0)
        buf[:last + 1] = buf[last::-1]

    rm, rf = P["ring_mix"], P["ring_freq"]
    if rm > 0 and rf > 0:
        w = TWO_PI * rf / SR
        for i in range(len(buf)):
            buf[i] *= (1 - rm) + rm * math.sin(w * i)

    if P["drive"] > 0:
        _normalize(buf, 0.9)
        gain = 1 + P["drive"] * 12
        norm = 1 / math.tanh(gain)
        for i in range(len(buf)):
            buf[i] = math.tanh(buf[i] * gain) * norm

    if P["echo_mix"] > 0:
        _echo(buf, P["echo_time"], P["echo_fb"], P["echo_mix"])
    if P["reverb"] > 0:
        _reverb(buf, P["reverb"])

    _normalize(buf, 0.95)

    bits = int(P["bitcrush"])
    if bits < 16:
        q = 2 ** (bits - 1)
        for i in range(len(buf)):
            buf[i] = round(buf[i] * q) / q
    ds = int(P["downsample"])
    if ds > 1:
        for i in range(len(buf)):
            if i % ds:
                buf[i] = buf[i - i % ds]

    # trim trailing silence, short fades
    last = max((i for i, x in enumerate(buf) if abs(x) > 2e-3), default=len(buf) - 1)
    buf = buf[:min(len(buf), last + 200)]
    fade = min(200, len(buf) // 4)
    for i in range(fade):
        buf[-1 - i] *= i / fade
    for i in range(min(32, len(buf))):
        buf[i] *= i / 32
    vol = P["volume"]
    return [x * vol for x in buf]


def to_wav(samples, sr=SR):
    data = struct.pack("<%dh" % len(samples),
                       *(int(max(-1.0, min(1.0, s)) * 32767) for s in samples))
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(data)
    return out.getvalue()


def render_wav(params, qualities=None, seed=1):
    return to_wav(render(params, qualities, seed))
