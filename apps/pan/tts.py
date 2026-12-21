# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
CryForge TTS - procedural formant / chiptune speech synthesis. Stdlib only.

Pipeline:  text -> tokens -> phonemes (rule-based EN / IT) -> timed segments
           -> formant synth (glottal / chip source -> resonators) -> FX -> WAV

A voice is a flat dict of numeric parameters (see PARAMS) plus optional
"qualities" {name: 0..1}.  Two speaking modes:
  * speech mode  (mode=0): phoneme-accurate formant speech with intonation
  * blip mode    (mode=1): one short pitched blip per letter (Animalese-style)
"""
import math
import random
import re
import unicodedata

import synth
from synth import SR, TWO_PI, LN2_12, _normalize, _echo, _reverb, to_wav

MAX_SECONDS = 30.0
MAX_CHARS = 800

# (name, default, min, max, step, group, label)
PARAMS = [
    # ---- Pitch ----
    ("pitch",          120,  50, 500, 1,    "Pitch", "Base pitch (Hz)"),
    ("pitch_shift",      0, -24,  24, 0.1,  "Pitch", "Global shift (st)"),
    ("intonation",     0.6,   0,   2, 0.01, "Pitch", "Intonation"),
    ("stress_pitch",   2.5,   0,  10, 0.1,  "Pitch", "Stress accent (st)"),
    ("question_rise",    4,   0,  14, 0.1,  "Pitch", "Question rise (st)"),
    ("monotone",         0,   0,   1, 0.01, "Pitch", "Monotone"),
    ("pitch_quant",      0,   0,  12, 0.5,  "Pitch", "Quantize pitch (st)"),
    ("vib_rate",       5.5,   0,  14, 0.1,  "Pitch", "Vibrato rate (Hz)"),
    ("vib_depth",        0,   0,   3, 0.01, "Pitch", "Vibrato depth (st)"),
    ("jitter",         0.1,   0,   1, 0.01, "Pitch", "Pitch jitter"),
    # ---- Timbre ----
    ("formant_shift",    0, -12,  12, 0.1,  "Timbre", "Formant shift (st)"),
    ("width",            1, 0.3,   3, 0.01, "Timbre", "Resonance width"),
    ("brightness",     0.2,   0,   1, 0.01, "Timbre", "Brightness"),
    ("nasal",            0,   0,   1, 0.01, "Timbre", "Nasal"),
    ("breath",        0.05,   0,   1, 0.01, "Timbre", "Breathiness"),
    ("whisper",          0,   0,   1, 0.01, "Timbre", "Whisper"),
    ("rough",            0,   0,   1, 0.01, "Timbre", "Roughness / growl"),
    ("chip",             0,   0,   1, 0.01, "Timbre", "Square wave"),
    ("pulse_width",    0.5, 0.05, 0.5, 0.01, "Timbre", "Pulse width"),
    ("saw",              0,   0,   1, 0.01, "Timbre", "Saw wave"),
    ("harm_mix",         0,   0,   1, 0.01, "Timbre", "Harmony voice"),
    ("harm_interval",    7, -24,  24, 1,    "Timbre", "Harmony interval (st)"),
    # ---- Speech ----
    ("speed",            1, 0.4, 2.5, 0.01, "Speech", "Speed"),
    ("vowel_scale",      1, 0.5,   2, 0.01, "Speech", "Vowel length"),
    ("consonant_scale",  1, 0.5,   2, 0.01, "Speech", "Consonant length"),
    ("pause_scale",      1,   0,   3, 0.01, "Speech", "Pause length"),
    ("clarity",        0.7,   0,   1, 0.01, "Speech", "Consonant loudness"),
    # ---- Letter blips ----
    ("mode",             0,   0,   1, 1,    "Blips", "Letter blips (0/1)"),
    ("blip_len",      0.07, 0.03, 0.25, 0.005, "Blips", "Blip length (s)"),
    ("blip_range",       8,   0,  24, 0.5,  "Blips", "Pitch spread (st)"),
    ("blip_random",    0.3,   0,   1, 0.01, "Blips", "Randomness"),
    ("blip_glide",     0.3,  -1,   1, 0.01, "Blips", "Pitch glide"),
    # ---- FX ----
    ("ring_freq",        0,   0, 2000, 1,   "FX", "Ring mod freq (Hz)"),
    ("ring_mix",         0,   0,   1, 0.01, "FX", "Ring mod mix"),
    ("radio",            0,   0,   1, 0.01, "FX", "Radio / telephone"),
    ("drive",            0,   0,   1, 0.01, "FX", "Drive"),
    ("bitcrush",        16,   2,  16, 1,    "FX", "Bit depth"),
    ("downsample",       1,   1,  16, 1,    "FX", "Downsample x"),
    ("echo_time",     0.12, 0.02, 0.6, 0.005, "FX", "Echo time (s)"),
    ("echo_fb",        0.3,   0, 0.9, 0.01, "FX", "Echo feedback"),
    ("echo_mix",         0,   0,   1, 0.01, "FX", "Echo mix"),
    ("reverb",           0,   0,   1, 0.01, "FX", "Reverb"),
    ("volume",         0.9,   0,   1, 0.01, "FX", "Volume"),
]
PARAM_INDEX = {p[0]: p for p in PARAMS}
DEFAULTS = {p[0]: p[1] for p in PARAMS}
LOG_PARAMS = {"pitch", "ring_freq"}


def clamp_params(p):
    out = {}
    for name, default, lo, hi, step, _g, _l in PARAMS:
        v = p.get(name, default) if p else default
        try:
            v = float(v)
        except (TypeError, ValueError):
            v = float(default)
        if v != v:
            v = float(default)
        v = min(hi, max(lo, v))
        if step >= 1:
            v = int(round(v))
        out[name] = v
    return out


# --------------------------------------------------------------------------
# Qualities (parameter modifiers, same ops as the cry synth: add / mul / set)
# --------------------------------------------------------------------------
QUALITIES = {
    "robotic":   {"icon": "bot", "desc": "flat, buzzy, bit-crushed",
                  "mods": {"monotone": ("add", .6), "chip": ("add", .5), "width": ("mul", .6), "ring_mix": ("add", .2),
                           "ring_freq": ("set", 70), "bitcrush": ("add", -5), "jitter": ("mul", 0)}},
    "cute":      {"icon": "heart", "desc": "higher, quicker, sing-songy",
                  "mods": {"pitch_shift": ("add", 6), "formant_shift": ("add", 3), "speed": ("mul", 1.12),
                           "intonation": ("mul", 1.3), "brightness": ("add", .2)}},
    "giant":     {"icon": "mountain", "desc": "huge, slow, rumbling",
                  "mods": {"pitch_shift": ("add", -9), "formant_shift": ("add", -4), "speed": ("mul", .8),
                           "drive": ("add", .25), "reverb": ("add", .25)}},
    "ghostly":   {"icon": "ghost", "desc": "airy, echoing, wavering",
                  "mods": {"whisper": ("add", .4), "breath": ("add", .3), "reverb": ("add", .5),
                           "echo_mix": ("add", .3), "echo_fb": ("add", .3), "vib_depth": ("add", .4)}},
    "radio":     {"icon": "radio", "desc": "tinny telephone / walkie-talkie",
                  "mods": {"radio": ("add", 1), "drive": ("add", .15)}},
    "demonic":   {"icon": "tb-mood-angry", "desc": "low, growling, doubled voice",
                  "mods": {"pitch_shift": ("add", -7), "formant_shift": ("add", -3), "rough": ("add", .6),
                           "drive": ("add", .4), "harm_mix": ("add", .35), "harm_interval": ("set", -12),
                           "echo_mix": ("add", .15)}},
    "alien":     {"icon": "tb-alien", "desc": "warbling, ring-modulated",
                  "mods": {"formant_shift": ("add", 3), "vib_rate": ("set", 10), "vib_depth": ("add", 1.0),
                           "ring_mix": ("add", .25), "ring_freq": ("set", 160), "width": ("mul", .75)}},
    "old":       {"icon": "tb-old", "desc": "wobbly, breathy, slow",
                  "mods": {"vib_rate": ("set", 5), "vib_depth": ("add", .35), "jitter": ("add", .4),
                           "rough": ("add", .3), "breath": ("add", .15), "speed": ("mul", .85),
                           "pitch_shift": ("add", -1)}},
    "excited":   {"icon": "party-popper", "desc": "fast, wide pitch swings",
                  "mods": {"speed": ("mul", 1.2), "intonation": ("mul", 1.6), "stress_pitch": ("add", 2),
                           "pitch_shift": ("add", 2)}},
    "sleepy":    {"icon": "ip-sleep", "desc": "slow, flat, breathy",
                  "mods": {"speed": ("mul", .75), "intonation": ("mul", .6), "breath": ("add", .2),
                           "pitch_shift": ("add", -1.5), "vib_depth": ("add", .1)}},
    "chiptune":  {"icon": "gamepad-2", "desc": "square-wave handheld voice",
                  "mods": {"chip": ("add", .8), "bitcrush": ("add", -6), "downsample": ("add", 2),
                           "brightness": ("add", .3)}},
    "muffled":   {"icon": "bubbles", "desc": "dull, underwater",
                  "mods": {"formant_shift": ("add", -2), "brightness": ("mul", 0), "width": ("mul", 1.5),
                           "reverb": ("add", .2)}},
    "singsong":  {"icon": "music", "desc": "stepped melody, vibrato",
                  "mods": {"pitch_quant": ("set", 2), "vib_depth": ("add", .6), "intonation": ("mul", 1.8)}},
    "gibberish": {"icon": "message-square-more", "desc": "turn speech into letter blips",
                  "mods": {"mode": ("set", 1)}},
    "cavern":    {"icon": "hole", "desc": "huge echoing room",
                  "mods": {"reverb": ("add", .7), "echo_mix": ("add", .3), "echo_time": ("set", .25)}},
}


def apply_qualities(params, qualities):
    P = clamp_params(params)
    for name, amt in (qualities or {}).items():
        q = QUALITIES.get(name)
        try:
            amt = max(0.0, min(1.0, float(amt)))
        except (TypeError, ValueError):
            continue
        if not q or amt <= 0:
            continue
        for k, (op, v) in q["mods"].items():
            if op == "add":
                P[k] += v * amt
            elif op == "mul":
                P[k] *= 1 + (v - 1) * amt
            elif op == "set":
                P[k] += (v - P[k]) * amt
    return clamp_params(P)


# --------------------------------------------------------------------------
# Phoneme data
# --------------------------------------------------------------------------
# vowels: F1, F2, F3, duration (ms)
VOW = {
    "IY": (270, 2290, 3010, 110), "IH": (390, 1990, 2550, 85), "EH": (530, 1840, 2480, 95),
    "AE": (660, 1720, 2410, 120), "AA": (730, 1090, 2440, 125), "AO": (570, 840, 2410, 120),
    "UH": (440, 1020, 2240, 85), "UW": (300, 870, 2240, 115), "AH": (640, 1190, 2390, 85),
    "AX": (500, 1500, 2500, 60), "ER": (490, 1350, 1690, 120),
}
DIPH = {"EY": ("EH", "IY", 170), "AY": ("AA", "IY", 190), "OW": ("AO", "UW", 170),
        "AW": ("AA", "UW", 190), "OY": ("AO", "IY", 200)}
# sonorants: F1, F2, F3, dur ms, gain, nasal?
SON = {
    "W": (290, 610, 2150, 70, .8, False), "Y": (260, 2070, 3020, 65, .8, False),
    "R": (310, 1060, 1380, 80, .9, False), "L": (360, 1300, 2800, 75, .85, False),
    "M": (250, 1100, 2200, 80, .6, True), "N": (250, 1650, 2600, 70, .6, True),
    "NG": (250, 1990, 2700, 85, .55, True),
}
# fricatives: voiced?, centre Hz, bandwidth, amp, dur ms
FRIC = {
    "F": (False, 4500, 4000, .11, 90), "V": (True, 4500, 4000, .07, 65),
    "TH": (False, 5200, 4500, .06, 85), "DH": (True, 5200, 4500, .05, 50),
    "S": (False, 6800, 2800, .135, 105), "Z": (True, 6800, 2800, .08, 80),
    "SH": (False, 3300, 1800, .64, 110), "ZH": (True, 3200, 1800, .40, 85),
}
# stops: voiced?, burst centre, burst bw, burst amp, closure ms, F2 locus (None = inherit)
STOP = {
    "P": (False, 1000, 1800, .11, 55, 800), "B": (True, 1000, 1800, .08, 45, 800),
    "T": (False, 4400, 2800, .18, 50, 1800), "D": (True, 4200, 2800, .13, 40, 1800),
    "K": (False, 2000, 1400, .20, 60, None), "G": (True, 1900, 1400, .14, 45, None),
}
AFFR = {"CH": ("T", "SH"), "JH": ("D", "ZH")}
NEUTRAL = (500, 1500, 2500)

FRIC_GAIN = 1.0
ASP_GAIN = 1.0


def _seg(d, f=None, av=0.0, ah=0.0, af=0.0, ff=3000, fb=2000, bw=(1, 1, 1), smooth=True):
    return {"d": max(0.004, d), "f": f, "av": av, "ah": ah, "af": af,
            "ff": ff, "fb": fb, "bw": bw, "smooth": smooth}


def _make_item(sym, stressed, long_, P, dur=None, reduced=False):
    """One phoneme -> item dict {kind, sym, segs, pk}."""
    ts = 1.0 / P["speed"]
    vs, cs = P["vowel_scale"], P["consonant_scale"]
    ca = 0.4 + 0.9 * P["clarity"]
    lg = 1.5 if long_ else 1.0
    pk = []
    if sym in VOW:
        f1, f2, f3, dms = VOW[sym]
        d = dms / 1000.0 * vs * ts * lg
        d *= 1.25 if stressed else (0.9 if sym == "AX" else (0.78 if reduced else 0.9))
        av = 1.0 if stressed else 0.85
        segs = [_seg(d, f=(f1, f2, f3), av=av)]
        pk = [(0.5, P["stress_pitch"] if stressed else 0.0)]
        kind = "V"
    elif sym in DIPH:
        a, b, dms = DIPH[sym]
        d = dms / 1000.0 * vs * ts * lg * (1.2 if stressed else 0.85)
        av = 1.0 if stressed else 0.85
        segs = [_seg(d * .55, f=VOW[a][:3], av=av), _seg(d * .45, f=VOW[b][:3], av=av * .9)]
        pk = [(0.5, P["stress_pitch"] if stressed else 0.0)]
        kind = "V"
    elif sym in SON:
        f1, f2, f3, dms, g, nas = SON[sym]
        d = dms / 1000.0 * cs * ts * lg
        segs = [_seg(d, f=(f1, f2, f3), av=g, bw=(1, 4, 4) if nas else (1, 1, 1))]
        kind = "C"
    elif sym in FRIC:
        voiced, fc, fbw, amp, dms = FRIC[sym]
        d = dms / 1000.0 * cs * ts * lg
        segs = [_seg(d, f=None, av=0.38 if voiced else 0.0, af=amp * ca, ff=fc, fb=fbw)]
        kind = "C"
    elif sym in STOP:
        voiced, bf, bb, ba, cms, loc = STOP[sym]
        cl = cms / 1000.0 * cs * ts * lg
        f = (250, loc, 2500) if loc else None
        segs = [_seg(cl, f=f, av=0.18 if voiced else 0.0, smooth=False),
                _seg(0.011, f=f, af=ba * ca, ff=bf, fb=bb, smooth=False)]
        if not voiced:
            segs.append(_seg(0.028 * cs * ts, f=None, ah=0.55 * ca))
        kind = "C"
    elif sym in AFFR:
        st, fr = AFFR[sym]
        voiced, bf, bb, ba, cms, loc = STOP[st]
        fv, fc, fbw, amp, dms = FRIC[fr]
        cl = cms / 1000.0 * cs * ts * lg
        segs = [_seg(cl, f=(250, loc, 2500), av=0.18 if voiced else 0.0, smooth=False),
                _seg(dms / 1000.0 * 0.85 * cs * ts, f=None, av=0.38 if fv else 0.0, af=amp * ca,
                     ff=fc, fb=fbw, smooth=False)]
        kind = "C"
    elif sym == "HH":
        segs = [_seg(0.065 * cs * ts, f=None, ah=0.65 * ca)]
        kind = "C"
    else:                                   # unknown symbol -> short schwa
        return _make_item("AX", False, False, P)
    if dur is not None:
        tot = sum(s["d"] for s in segs)
        k = dur / tot if tot > 0 else 1
        for s in segs:
            s["d"] = max(0.004, s["d"] * k)
    return {"kind": kind, "sym": sym, "segs": segs, "pk": pk, "sent": None}


def _pause(d):
    return {"kind": "P", "sym": "_", "segs": [_seg(d)], "pk": [], "sent": None}


# --------------------------------------------------------------------------
# Grapheme-to-phoneme: English (rough, rule-based) and Italian (near-phonetic)
# --------------------------------------------------------------------------
_EN_EXC = {
    "the": "DH AX", "a": "AX", "an": "AX N", "of": "AX V", "to": "T UW", "you": "Y UW", "your": "Y AO R",
    "are": "AA R", "was": "W AH Z", "is": "IH Z", "i": "AY", "he": "HH IY", "she": "SH IY", "we": "W IY",
    "me": "M IY", "be": "B IY", "they": "DH EY", "one": "W AH N", "two": "T UW", "do": "D UW",
    "does": "D AH Z", "said": "S EH D", "have": "HH AE V", "give": "G IH V", "live": "L IH V",
    "love": "L AH V", "come": "K AH M", "some": "S AH M", "hello": "HH AX L OW", "world": "W ER L D",
    "what": "W AH T", "who": "HH UW", "where": "W EH R", "there": "DH EH R", "here": "HH IY R",
    "their": "DH EH R", "would": "W UH D", "could": "K UH D", "should": "SH UH D", "been": "B IH N",
    "from": "F R AH M", "my": "M AY", "by": "B AY", "no": "N OW", "go": "G OW", "so": "S OW",
    "yes": "Y EH S", "this": "DH IH S", "that": "DH AE T", "with": "W IH TH", "for": "F AO R",
    "or": "AO R", "as": "AE Z", "at": "AE T", "on": "AA N", "in": "IH N", "it": "IH T",
    "and": "AE N D", "but": "B AH T", "not": "N AA T", "can": "K AE N", "will": "W IH L",
    "all": "AO L", "new": "N UW", "now": "N AW", "how": "HH AW", "out": "AW T", "up": "AH P",
    "good": "G UH D", "great": "G R EY T", "very": "V EH R IY", "again": "AX G EH N",
    "ready": "R EH D IY", "battle": "B AE T AX L", "welcome": "W EH L K AH M",
    "creature": "K R IY CH ER", "creatures": "K R IY CH ER Z", "trainer": "T R EY N ER", "traveller": "T R AE V AH L ER", "traveler": "T R AE V AH L ER",
    "pokemon": "P OW K IY M AA N", "pikachu": "P IY K AX CH UW", "water": "W AO T ER",
    "fire": "F AY ER", "thunder": "TH AH N D ER", "wild": "W AY L D", "appeared": "AX P IY R D",
    "today": "T AX D EY", "tomorrow": "T AX M AA R OW", "people": "P IY P AX L", "again": "AX G EH N",
    "of": "AX V", "were": "W ER", "when": "W EH N", "which": "W IH CH", "why": "W AY", "than": "DH AE N",
    "then": "DH EH N", "them": "DH EH M", "these": "DH IY Z", "those": "DH OW Z", "to": "T UW",
    "dont": "D OW N T", "cant": "K AE N T", "wont": "W OW N T", "im": "AY M", "its": "IH T S",
    "thats": "DH AE T S", "lets": "L EH T S", "youre": "Y UH R", "ive": "AY V", "ill": "IH L",
    "also": "AO L S OW", "only": "OW N L IY", "other": "AH DH ER", "another": "AX N AH DH ER",
    "because": "B IH K AO Z", "through": "TH R UW", "though": "DH OW", "enough": "IH N AH F",
    "too": "T UW", "who": "HH UW", "whose": "HH UW Z", "any": "EH N IY", "many": "M EH N IY",
    "mother": "M AH DH ER", "father": "F AA DH ER", "brother": "B R AH DH ER", "friend": "F R EH N D",
    "friends": "F R EH N D Z", "were": "W ER", "once": "W AH N S", "eye": "AY", "eyes": "AY Z",
}
_FUNC = {"a", "an", "the", "of", "to", "in", "on", "at", "and", "or", "but", "is", "it", "as", "for",
         "with", "from", "by", "be", "are", "was", "were", "you", "your", "i", "my", "we", "he", "she",
         "me", "so", "do", "that", "this", "than", "then"}
_EN_V = "aeiouy"
_MAGIC = re.compile(r"[aeiouy](?:[^aeiouy]|th|ch|sh|ph)(?:e(?:s|d|r)?|le)$")
_LONG = {"a": ["EY"], "e": ["IY"], "i": ["AY"], "o": ["OW"], "u": ["Y", "UW"], "y": ["AY"]}
_SHORT = {"a": "AE", "e": "EH", "i": "IH", "o": "AA", "u": "AH", "y": "IH"}
_EN_DIG = {"ee": ["IY"], "ea": ["IY"], "ai": ["EY"], "ay": ["EY"], "oa": ["OW"], "oo": ["UW"],
           "ou": ["AW"], "oi": ["OY"], "oy": ["OY"], "au": ["AO"], "aw": ["AO"], "ie": ["IY"],
           "ei": ["EY"], "ey": ["EY"], "ew": ["UW"], "ue": ["UW"], "ui": ["UW"], "eu": ["Y", "UW"]}
_EN_CONS = {"b": "B", "d": "D", "f": "F", "k": "K", "l": "L", "m": "M", "n": "N", "p": "P",
            "r": "R", "t": "T", "v": "V", "w": "W", "z": "Z", "h": "HH", "j": "JH", "q": "K"}
_VOICED_END = "bdgvzmnlraeiouyw"


def _g2p_en(w):
    if w in _EN_EXC:
        out = _EN_EXC[w].split()
        return out, _stress_index(out, w)
    out = []
    n = len(w)
    nvow = max(1, len(re.findall(r"[aeiouy]+", w)))
    i = 0
    while i < n:
        c = w[i]
        rest = w[i:]
        nxt = w[i + 1] if i + 1 < n else ""
        prev = w[i - 1] if i else ""
        if rest == "ed" and i > 1:
            p = w[i - 1]
            out += ["AX", "D"] if p in "td" else (["T"] if p in "pkfsx" or w[:i].endswith(("ch", "sh", "th")) else ["D"])
            break
        if rest == "es" and i > 1:
            p = w[i - 1]
            out += ["AX", "Z"] if (p in "sxz" or w[:i].endswith(("ch", "sh")) or p in "cg") else (["S"] if p in "ptkf" else ["Z"])
            break
        if rest.startswith("tch"):
            out.append("CH"); i += 3; continue
        if rest.startswith("dge"):
            out.append("JH"); i += 3; continue
        if rest.startswith("igh"):
            out.append("AY"); i += 3; continue
        if rest.startswith(("tion", "sion")):
            out += ["SH", "AX", "N"]; i += 4; continue
        if rest.startswith("ture"):
            out += ["CH", "ER"]; i += 4; continue
        if rest[:2] in ("kn", "gn", "wr") and i == 0:
            out.append({"kn": "N", "gn": "N", "wr": "R"}[rest[:2]]); i += 2; continue
        two = rest[:2]
        if two == "ch":
            out.append("CH"); i += 2; continue
        if two == "sh":
            out.append("SH"); i += 2; continue
        if two == "th":
            out.append("TH"); i += 2; continue
        if two == "ph":
            out.append("F"); i += 2; continue
        if two == "wh":
            out.append("W"); i += 2; continue
        if two == "ck":
            out.append("K"); i += 2; continue
        if two == "ng":
            out.append("NG"); i += 2; continue
        if two == "nk":
            out += ["NG", "K"]; i += 2; continue
        if two == "qu":
            out += ["K", "W"]; i += 2; continue
        if two == "gh":
            if i == 0:
                out.append("G")
            i += 2; continue
        if two == "mb" and i + 2 == n:
            out.append("M"); i += 2; continue
        if c not in _EN_V and nxt == c and c.isalpha():
            i += 1; continue                                    # doubled consonant
        if c in _EN_V:
            if c == "y" and i == 0 and nxt and nxt in _EN_V:
                out.append("Y"); i += 1; continue
            if c == "e" and i == n - 1 and i > 0 and prev not in _EN_V and nvow > 1:
                i += 1; continue                                # silent final e
            if rest == "le" and i > 0 and prev not in _EN_V:
                out += ["AX", "L"]; break
            if len(rest) == 3 and rest[1] == "r" and rest[2] == "e" and c in "aeiou":
                out += {"a": ["EH", "R"], "e": ["IY", "R"], "i": ["AY", "ER"], "o": ["AO", "R"], "u": ["Y", "UH", "R"]}[c]
                i += 3; continue
            if rest.startswith("ear"):
                out += ["IY", "R"]; i += 3; continue
            if rest.startswith("air"):
                out += ["EH", "R"]; i += 3; continue
            if nxt == "r" and c in "aeiou":
                out += {"a": ["AA", "R"], "o": ["AO", "R"]}.get(c, ["ER"]); i += 2; continue
            if two in _EN_DIG:
                out += _EN_DIG[two]; i += 2; continue
            if two == "ow":
                out.append("OW" if i + 2 == n else "AW"); i += 2; continue
            if _MAGIC.match(rest):
                out += _LONG[c]; i += 1; continue
            if i == n - 1:
                if nvow == 1:
                    out += _LONG[c]
                else:
                    out.append({"a": "AX", "i": "IY", "o": "OW", "u": "UW", "y": "IY", "e": "IY"}[c])
                i += 1; continue
            if c == "a" and i == 0 and nvow > 1 and nxt not in _EN_V:
                out.append("AX"); i += 1; continue
            out.append(_SHORT[c]); i += 1; continue
        # single consonants
        if c == "c":
            out.append("S" if nxt in ("e", "i", "y") and nxt else "K")
        elif c == "g":
            out.append("JH" if nxt in ("e", "i", "y") and nxt and i + 1 < n - 0 and w not in ("get", "give", "gift", "girl") else "G")
        elif c == "s":
            if i == n - 1 and i > 0:
                out.append("Z" if prev in _VOICED_END else "S")
            elif prev in _EN_V and nxt in _EN_V and prev and nxt:
                out.append("Z")
            else:
                out.append("S")
        elif c == "x":
            out += ["K", "S"]
        elif c == "y":
            out.append("Y")
        elif c in _EN_CONS:
            out.append(_EN_CONS[c])
        i += 1
    return out, _stress_index(out, w)


def _stress_index(syms, w):
    vow = [k for k, s in enumerate(syms) if s in VOW or s in DIPH]
    if not vow:
        return None
    if len(vow) == 1 and w in _FUNC:
        return None
    for k in vow:
        if syms[k] != "AX":
            return k
    return vow[0]


_IT_NUM = ["zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove"]
_EN_NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
_IT_V = "aeiou"
_IT_ACC = {"à": "a", "è": "e", "é": "e", "ì": "i", "î": "i", "ò": "o", "ó": "o", "ù": "u", "û": "u"}
_IT_VOW = {"a": "AA", "e": "EH", "i": "IY", "o": "AO", "u": "UW"}
_IT_CONS = {"b": "B", "d": "D", "f": "F", "l": "L", "m": "M", "n": "N", "p": "P", "r": "R", "t": "T",
            "v": "V", "k": "K", "j": "Y", "w": "W", "z": "T S"}


def _g2p_it(word):
    chars = []
    for ch in word.lower():
        if ch in _IT_ACC:
            chars.append((_IT_ACC[ch], True))
        else:
            b = unicodedata.normalize("NFKD", ch)[0]
            if b.isalpha():
                chars.append((b, False))
    w = [c for c, _ in chars]
    acc = [a for _, a in chars]
    n = len(w)
    out, outacc = [], []

    def emit(s, a=False):
        for t in s.split():
            out.append(t); outacc.append(a)

    def isv(k):
        return 0 <= k < n and w[k] in _IT_V

    i = 0
    while i < n:
        c = w[i]
        nx = w[i + 1] if i + 1 < n else ""
        nn = w[i + 2] if i + 2 < n else ""
        if c in _IT_V:
            glide = False
            if c in "iu" and not acc[i]:
                if nx and nx in "aeou" and not (i > 0 and isv(i - 1)):
                    glide = True
                elif i > 0 and w[i - 1] in "aeo" and not (nx and nx in _IT_V):
                    glide = True
            if glide:
                emit("Y" if c == "i" else "W")
            else:
                emit(_IT_VOW[c], acc[i])
            i += 1; continue
        if c == "c":
            dbl = nx == "c"
            j = i + (1 if dbl else 0)
            n1 = w[j + 1] if j + 1 < n else ""
            if n1 == "h":
                emit("K:" if dbl else "K"); i = j + 2; continue
            if n1 in ("e", "i"):
                emit("CH:" if dbl else "CH"); i = j + 1
                if n1 == "i" and j + 2 < n and w[j + 2] in "aou":
                    i += 1
                continue
            emit("K:" if dbl else "K"); i = j + 1; continue
        if c == "g":
            if nx == "l" and nn == "i":
                emit("L:"); i += 2
                if i + 1 < n and w[i] == "i" and isv(i + 1):
                    i += 1
                continue
            if nx == "n":
                emit("N: Y" if False else "N:"); emit("Y"); i += 2; continue
            dbl = nx == "g"
            j = i + (1 if dbl else 0)
            n1 = w[j + 1] if j + 1 < n else ""
            if n1 == "h":
                emit("G:" if dbl else "G"); i = j + 2; continue
            if n1 in ("e", "i"):
                emit("JH:" if dbl else "JH"); i = j + 1
                if n1 == "i" and j + 2 < n and w[j + 2] in "aou":
                    i += 1
                continue
            emit("G:" if dbl else "G"); i = j + 1; continue
        if c == "s":
            if nx == "c" and nn in ("e", "i"):
                emit("SH:"); i += 2; continue
            if nx == "c" and nn == "h":
                emit("S"); emit("K"); i += 3; continue
            if nx == "s":
                emit("S:"); i += 2; continue
            emit("Z" if (isv(i - 1) and isv(i + 1)) else "S"); i += 1; continue
        if c == "q":
            emit("K"); i += 1
            if i < n and w[i] == "u":
                emit("W"); i += 1
            continue
        if c == "h":
            i += 1; continue
        if c == "z":
            dbl = nx == "z"
            emit("T:" if dbl else "T"); emit("S"); i += 2 if dbl else 1; continue
        if c == "x":
            emit("K"); emit("S"); i += 1; continue
        if c in _IT_CONS:
            if nx == c:
                emit(_IT_CONS[c].split()[0] + ":"); i += 2; continue
            emit(_IT_CONS[c]); i += 1; continue
        i += 1
    nuc = [k for k, s in enumerate(out) if s in VOW]
    st = None
    for k in nuc:
        if outacc[k]:
            st = k
    if st is None and nuc:
        st = nuc[-2] if len(nuc) >= 2 else nuc[0]
    return out, st


# --------------------------------------------------------------------------
# Text -> items
# --------------------------------------------------------------------------
_TOKEN = re.compile(r"[^\W\d_]+(?:'[^\W\d_]+)?|\d|[.!?…]+|[,;:]|\n+", re.U)

_LETTER = {"a": "AA", "b": "B AH", "c": "K AH", "d": "D AH", "e": "EH", "f": "F AH", "g": "G AH",
           "h": "HH AH", "i": "IY", "j": "JH AH", "k": "K AH", "l": "L AH", "m": "M AH", "n": "N AH",
           "o": "AO", "p": "P AH", "q": "K UW", "r": "R AH", "s": "S AH", "t": "T AH", "u": "UW",
           "v": "V AH", "w": "W AH", "x": "K S", "y": "IY", "z": "Z AH"}


def _tokenize(text):
    out = []
    for m in _TOKEN.finditer(text):
        t = m.group(0)
        if t[0].isalpha():
            out.append(("w", t))
        elif t.isdigit():
            out.append(("d", t))
        elif t[0] == "\n":
            out.append(("p", "\n"))
        else:
            out.append(("p", t))
    return out


def _stretch(it, k):
    for s in it["segs"]:
        s["d"] *= k


def build_items(text, lang, P, rng):
    ts = 1.0 / P["speed"]
    ps = P["pause_scale"]
    blips = P["mode"] >= 0.5
    items, sents = [], []
    cur = [None]
    last_word_vow = [None]

    def open_sent():
        sents.append({"kind": "."})
        return len(sents) - 1

    def close(kind, pause):
        if cur[0] is not None:
            sents[cur[0]]["kind"] = kind
        if last_word_vow[0] is not None:
            _stretch(last_word_vow[0], 1.3)
            last_word_vow[0] = None
        cur[0] = None
        if pause > 0:
            items.append(_pause(pause * ps * ts))

    def add_word(word, digit=False):
        if cur[0] is None:
            cur[0] = open_sent()
        if items and items[-1]["kind"] != "P":
            items.append(_pause((0.012 if blips else 0.022) * ps * ts))
        new = []
        if blips:
            new = _blip_items(word, P, rng)
        else:
            w = word.lower().replace("'", "")
            if lang == "it":
                syms, st = _g2p_it(word)
            else:
                w = "".join(unicodedata.normalize("NFKD", w)[0] if not w[k].isascii() else w[k] for k in range(len(w)))
                syms, st = _g2p_en(w)
            nvow = sum(1 for s in syms if s in VOW or s in DIPH)
            for k, s in enumerate(syms):
                long_ = s.endswith(":")
                s = s.rstrip(":")
                new.append(_make_item(s, k == st, long_, P, reduced=(st is None and nvow <= 2)))
        for it in new:
            it["sent"] = cur[0]
            it["word"] = word
        if new:
            new[0]["wstart"] = True
        items.extend(new)
        vs = [it for it in new if it["kind"] == "V"]
        last_word_vow[0] = vs[-1] if vs else (new[-1] if new else None)

    for kind, tok in _tokenize(text):
        if kind == "w":
            add_word(tok)
        elif kind == "d":
            words = _IT_NUM if lang == "it" else _EN_NUM
            add_word(words[int(tok)])
        else:
            if tok == "\n":
                close(".", 0.35)
            elif tok[0] in ".…":
                close(".", 0.34)
            elif "?" in tok:
                close("?", 0.36)
            elif "!" in tok:
                close("!", 0.30)
            else:
                lv = last_word_vow[0]
                if lv is not None:
                    _stretch(lv, 1.25)
                    lv["bump"] = 1.5 * P["intonation"]
                    last_word_vow[0] = None
                items.append(_pause((0.16 if tok == "," else 0.22) * ps * ts))
    close(".", 0.0)
    if not items:
        return items, sents
    items.append(_pause(0.05))
    return items, sents


def _letter_semi(ch, P, rng):
    if "a" <= ch <= "z":
        idx = ord(ch) - 97
    elif ch.isdigit():
        idx = int(ch)
    else:
        idx = 0
    half = P["blip_range"] / 2.0
    base = (((idx * 7) % 13) / 12.0 - 0.5) * 2 * half
    base += rng.uniform(-1, 1) * P["blip_random"] * (half + 1.0)
    return base


def _blip_items(word, P, rng):
    ts = 1.0 / P["speed"]
    L = P["blip_len"] * ts
    g = P["blip_glide"] * 4.0
    out = []
    letters = [c for c in (unicodedata.normalize("NFKD", ch)[0] for ch in word.lower()) if c.isalnum()]
    for j, ch in enumerate(letters):
        syl = _LETTER.get(ch if ch.isalpha() else "aeiouy"[int(ch) % 6] if ch.isdigit() else "a", "AA").split()
        semi = _letter_semi(ch, P, rng)
        durs = [L] if len(syl) == 1 else [0.3 * L, 0.7 * L]
        for k, (s, d) in enumerate(zip(syl, durs)):
            it = _make_item(s, True, False, P, dur=d)
            if k == len(syl) - 1:
                it["pk"] = [(0.0, semi + g), (1.0, semi - g)]
            out.append(it)
        if j < len(letters) - 1:
            out.append(_pause(0.012 * ts * max(0.2, P["pause_scale"])))
    return out


def phoneme_string(items):
    parts, cur = [], []
    for it in items:
        if it["kind"] == "P":
            if it["segs"][0]["d"] > 0.1 and cur:
                parts.append(" ".join(cur)); cur = []; parts.append("/")
            continue
        if it.get("wstart") and cur:
            parts.append(" ".join(cur)); cur = []
        cur.append(it["sym"].lower())
    if cur:
        parts.append(" ".join(cur))
    return " | ".join(parts).replace("| / |", "//")


def preview(text, lang="en", params=None):
    P = clamp_params(params or {})
    items, _ = build_items((text or "")[:MAX_CHARS], lang, P, random.Random(1))
    return phoneme_string(items)


# --------------------------------------------------------------------------
# Synthesis
# --------------------------------------------------------------------------
def _res(f, bw):
    f = min(max(f, 40.0), SR * 0.46)
    bw = max(bw, 30.0)
    r = math.exp(-math.pi * bw / SR)
    c = -r * r
    b = 2.0 * r * math.cos(TWO_PI * f / SR)
    return 1.0 - b - c, b, c


def _synthesize(items, sents, P, rng, tail):
    ts = 1.0 / P["speed"]
    # --- timing -----------------------------------------------------------
    t = 0.04
    flat = []
    for it in items:
        it["t0"] = t
        for sg in it["segs"]:
            flat.append((t, t + sg["d"], sg))
            t += sg["d"]
        it["t1"] = t
    t_end = t + 0.1
    # inherit formants from the nearest voiced neighbour
    for k, (_a, _b, sg) in enumerate(flat):
        if sg["f"] is None:
            f = None
            for j in range(k + 1, min(len(flat), k + 6)):
                if flat[j][2]["f"] is not None:
                    f = flat[j][2]["f"]; break
            if f is None:
                for j in range(k - 1, max(-1, k - 6), -1):
                    if flat[j][2]["f"] is not None:
                        f = flat[j][2]["f"]; break
            sg["f"] = f or NEUTRAL

    # --- parameter keyframes ---------------------------------------------
    fs = 2.0 ** (P["formant_shift"] / 12.0)
    wd = P["width"]
    nas = P["nasal"]
    kt, kv = [0.0], [(500, 1500, 2500, 70, 100, 150, 0, 0, 0, 3000, 2000)]
    for (t0, t1, sg) in flat:
        d = t1 - t0
        f1, f2, f3 = sg["f"]
        b1, b2, b3 = sg["bw"]
        vec = (f1, f2, f3, b1, b2 * (1 + 2 * nas), b3 * (1 + 2 * nas),
               sg["av"], sg["ah"], sg["af"], sg["ff"], sg["fb"])
        if sg["smooth"] and d > 0.02:
            k0, k1 = t0 + 0.3 * d, t1 - 0.3 * d
        else:
            k0, k1 = t0, t1
        kt.append(k0); kv.append(vec)
        if k1 > k0:
            kt.append(k1); kv.append(vec)
    kt.append(t_end); kv.append((500, 1500, 2500, 70, 100, 150, 0, 0, 0, 3000, 2000))

    # --- pitch keyframes ---------------------------------------------------
    sb = {}
    for it in items:
        s = it["sent"]
        if s is not None:
            a, b = sb.get(s, (it["t0"], it["t1"]))
            sb[s] = (min(a, it["t0"]), max(b, it["t1"]))
    inton, q = P["intonation"], P["question_rise"]
    pt, pv = [], []
    for it in items:
        s = it["sent"]
        if s is None or not it["pk"]:
            continue
        a, b = sb[s]
        kind = sents[s]["kind"]
        for frac, off in it["pk"]:
            tt = it["t0"] + frac * (it["t1"] - it["t0"])
            u = (tt - a) / (b - a) if b > a else 0.0
            dec = inton * (1.5 - 4.0 * u)
            if kind == "?":
                dec += q * (max(0.0, (u - 0.55) / 0.45) ** 1.5)
            elif kind == "!":
                dec += 1.2 * inton * (1.0 - u)
            sem = (dec + off + it.get("bump", 0.0)) * (1.0 - P["monotone"])
            if pt and tt <= pt[-1]:
                tt = pt[-1] + 1e-4
            pt.append(tt); pv.append(sem)
    if not pt:
        pt, pv = [0.0], [0.0]

    # --- sample loop -------------------------------------------------------
    total = min(MAX_SECONDS, t_end + tail)
    n = int(total * SR)
    buf = [0.0] * n
    BL = 32
    sr_inv = 1.0 / SR
    base_f0 = P["pitch"] * 2.0 ** (P["pitch_shift"] / 12.0)
    quant, vr, vd, jit = P["pitch_quant"], P["vib_rate"], P["vib_depth"], P["jitter"]
    chip, saw = P["chip"], P["saw"]
    if chip + saw > 1.0:
        s_ = chip + saw
        chip, saw = chip / s_, saw / s_
    wg = 1.0 - chip - saw
    pw = P["pulse_width"]
    hm, hr = P["harm_mix"], 2.0 ** (P["harm_interval"] / 12.0)
    breath, whisper, rough = P["breath"], P["whisper"], P["rough"]
    tilt = 2.5 * P["brightness"]
    TP, TN = 0.40, 0.16
    A_RISE = 0.5 * math.pi / TP / 10.0
    A_FALL = math.pi / (2 * TN) / 10.0
    PI_TP = math.pi / TP
    PI_TN = math.pi / (2 * TN)
    sin, cos, exp = math.sin, math.cos, math.exp
    rnd = rng.random

    ph = ph2 = vph = 0.0
    jv = jt = 0.0
    flip = False
    s11 = s12 = s21 = s22 = s31 = s32 = s41 = s42 = sf1 = sf2 = sfp = ypre = 0.0
    j = 0
    jp = 0
    nk, npk = len(kt), len(pt)
    for bi in range(0, n, BL):
        tt = bi * sr_inv
        while j + 2 < nk and tt >= kt[j + 1]:
            j += 1
        a_t, b_t = kt[j], kt[j + 1]
        u = (tt - a_t) / (b_t - a_t) if b_t > a_t else 0.0
        if u > 1.0:
            u = 1.0
        va, vb = kv[j], kv[j + 1]
        (f1, f2, f3, b1, b2, b3, av, ah, af, ff, fb) = [x + (y - x) * u for x, y in zip(va, vb)]
        if av < 1e-4 and ah < 1e-4 and af < 1e-4:
            s11 = s12 = s21 = s22 = s31 = s32 = s41 = s42 = sf1 = sf2 = sfp = ypre = 0.0
            continue
        # pitch
        while jp + 2 < npk and tt >= pt[jp + 1]:
            jp += 1
        if npk == 1:
            sem = pv[0]
        elif tt <= pt[jp]:
            sem = pv[jp]
        elif tt >= pt[jp + 1]:
            sem = pv[jp + 1]
        else:
            uu = (tt - pt[jp]) / (pt[jp + 1] - pt[jp])
            sem = pv[jp] + (pv[jp + 1] - pv[jp]) * uu
        if quant > 0:
            sem = round(sem / quant) * quant
        if vd > 0:
            sem += vd * sin(TWO_PI * vph)
        vph += vr * BL * sr_inv
        if jit > 0:
            if (bi // BL) % 6 == 0:
                jt = rng.uniform(-1, 1)
            jv += (jt - jv) * 0.15
            sem += jit * 1.2 * jv
        f0 = base_f0 * exp(sem * LN2_12)
        if f0 > 1200.0:
            f0 = 1200.0
        elif f0 < 30.0:
            f0 = 30.0
        f0i = f0 * sr_inv
        # filter coefficients
        bwm = wd
        A1, B1, C1 = _res(f1 * fs, b1 * 70 * bwm * (1 + nas * 0.5))
        A2, B2, C2 = _res(f2 * fs, b2 * 100 * bwm)
        A3, B3, C3 = _res(f3 * fs, b3 * 150 * bwm)
        A4, B4, C4 = _res(3500 * fs, 250 * bwm)
        AF, BF, CF = _res(ff * (fs ** 0.5), fb)
        hpk = min(1.0, max(0.0, (ff - 1500.0) / 3000.0))
        # excitation levels
        vamp = av * (1.0 - whisper)
        nz_amp = (ah + av * (breath * 0.5 + whisper * 0.9)) * 0.45 * ASP_GAIN
        fr_amp = af * 0.06 * FRIC_GAIN
        for k in range(BL):
            idx = bi + k
            if idx >= n:
                break
            ph += f0i
            if ph >= 1.0:
                ph -= 1.0
                flip = not flip
            p_ = ph
            if p_ < TP:
                gl = A_RISE * sin(PI_TP * p_)
            elif p_ < TP + TN:
                gl = -A_FALL * sin(PI_TN * (p_ - TP))
            else:
                gl = 0.0
            src = wg * gl
            if chip > 0:
                src += chip * (0.4 if ph < pw else -0.4)
            if saw > 0:
                src += saw * 0.4 * (2.0 * ph - 1.0)
            if hm > 0:
                ph2 += f0i * hr
                if ph2 >= 1.0:
                    ph2 -= 1.0
                if ph2 < TP:
                    g2 = A_RISE * sin(PI_TP * ph2)
                elif ph2 < TP + TN:
                    g2 = -A_FALL * sin(PI_TN * (ph2 - TP))
                else:
                    g2 = 0.0
                src = (src + hm * (wg * g2 + (chip * (0.4 if ph2 < pw else -0.4)) + saw * 0.4 * (2.0 * ph2 - 1.0))) / (1.0 + hm)
            if rough > 0 and flip:
                src *= 1.0 - rough * 0.7
            e = vamp * src + nz_amp * (rnd() * 2.0 - 1.0)
            y = A1 * e + B1 * s11 + C1 * s12
            s12 = s11; s11 = y
            y = A2 * y + B2 * s21 + C2 * s22
            s22 = s21; s21 = y
            y = A3 * y + B3 * s31 + C3 * s32
            s32 = s31; s31 = y
            y = A4 * y + B4 * s41 + C4 * s42
            s42 = s41; s41 = y
            if fr_amp > 0:
                fr = AF * (rnd() * 2.0 - 1.0) + BF * sf1 + CF * sf2
                sf2 = sf1; sf1 = fr
                y += fr_amp * (fr - hpk * sfp) * 10.0
                sfp = fr
            if tilt > 0:
                yo = y + tilt * (y - ypre)
                ypre = y
                y = yo
            buf[idx] = y
    return buf


# --------------------------------------------------------------------------
# FX + public API
# --------------------------------------------------------------------------
def _radio(buf, amt):
    a_hp = math.exp(-TWO_PI * 380.0 / SR)
    a_lp = 1.0 - math.exp(-TWO_PI * 3000.0 / SR)
    hp_x = hp_y = 0.0
    lp1 = lp2 = 0.0
    for i in range(len(buf)):
        x = buf[i]
        hp_y = a_hp * (hp_y + x - hp_x)
        hp_x = x
        lp1 += (hp_y - lp1) * a_lp
        lp2 += (lp1 - lp2) * a_lp
        w = math.tanh(lp2 * 2.2) * 0.8
        buf[i] = x * (1 - amt) + w * amt * 1.4


def render(params, qualities=None, text="", lang="en", seed=1):
    """Speak `text` with the given voice. Returns floats in [-1, 1] at SR."""
    text = (text or "")[:MAX_CHARS]
    if not text.strip():
        raise ValueError("Type some text first")
    rng = random.Random(seed)
    P = apply_qualities(params, qualities)
    items, sents = build_items(text, lang, P, rng)
    if not any(it["kind"] != "P" for it in items):
        raise ValueError("Nothing to say (no letters found)")
    tail = 0.05
    if P["echo_mix"] > 0:
        fb = max(P["echo_fb"], 0.05)
        tail = max(tail, min(2.0, P["echo_time"] * math.log(0.01) / math.log(fb)))
    if P["reverb"] > 0:
        tail = max(tail, 0.4 + 1.2 * P["reverb"])
    buf = _synthesize(items, sents, P, rng, tail)
    _normalize(buf, 0.9)

    rm, rf = P["ring_mix"], P["ring_freq"]
    if rm > 0 and rf > 0:
        w = TWO_PI * rf / SR
        for i in range(len(buf)):
            buf[i] *= (1 - rm) + rm * math.sin(w * i)
    if P["radio"] > 0:
        _radio(buf, P["radio"])
    if P["drive"] > 0:
        _normalize(buf, 0.9)
        gain = 1 + P["drive"] * 10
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
        qv = 2 ** (bits - 1)
        for i in range(len(buf)):
            buf[i] = round(buf[i] * qv) / qv
    ds = int(P["downsample"])
    if ds > 1:
        for i in range(len(buf)):
            if i % ds:
                buf[i] = buf[i - i % ds]
    last = max((i for i, x in enumerate(buf) if abs(x) > 2e-3), default=len(buf) - 1)
    buf = buf[:min(len(buf), last + 300)]
    fade = min(300, len(buf) // 4)
    for i in range(fade):
        buf[-1 - i] *= i / fade
    for i in range(min(40, len(buf))):
        buf[i] *= i / 40
    vol = P["volume"]
    return [x * vol for x in buf]


def render_wav(params, qualities=None, text="", lang="en", seed=1):
    return to_wav(render(params, qualities, text, lang, seed))
