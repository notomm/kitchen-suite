# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
Pan SFX engine: classic game sound effects (coins, lasers, explosions, jumps, power-ups, UI clicks...)
in the spirit of sfxr / bfxr, with friendlier units (Hz, seconds, octaves per second).
Pure Python, 44.1 kHz mono.
"""
import math
import random

SR = 44100
MAX_SECONDS = 6.0

WAVES = ["square", "saw", "sine", "noise", "triangle", "metal noise"]
# name, default, min, max, step, group, label
PARAMS = [
    ("wave", 0, 0, 5, 1, "Wave", "Waveform"),
    ("duty", 0.5, 0.05, 0.95, 0.01, "Wave", "Pulse width"),
    ("duty_sweep", 0.0, -1, 1, 0.01, "Wave", "Pulse width sweep"),
    ("freq", 440, 20, 4000, 1, "Pitch", "Start pitch (Hz)"),
    ("freq_min", 0, 0, 2000, 1, "Pitch", "Stop below (Hz)"),
    ("slide", 0.0, -24, 24, 0.1, "Pitch", "Slide (oct/s)"),
    ("delta_slide", 0.0, -60, 60, 0.5, "Pitch", "Slide change (oct/s²)"),
    ("vib_depth", 0.0, 0, 12, 0.05, "Pitch", "Vibrato depth (st)"),
    ("vib_speed", 6.0, 0, 50, 0.1, "Pitch", "Vibrato speed (Hz)"),
    ("arp_mult", 1.0, 0.25, 4, 0.01, "Pitch", "Jump to (× pitch)"),
    ("arp_time", 0.0, 0, 1.5, 0.005, "Pitch", "Jump after (s)"),
    ("repeat", 0.0, 0, 1.5, 0.005, "Pitch", "Repeat every (s)"),
    ("attack", 0.0, 0, 2, 0.001, "Envelope", "Attack (s)"),
    ("sustain", 0.15, 0, 2, 0.001, "Envelope", "Sustain (s)"),
    ("punch", 0.0, 0, 1, 0.01, "Envelope", "Punch"),
    ("decay", 0.25, 0.005, 4, 0.001, "Envelope", "Decay (s)"),
    ("lpf", 22050, 100, 22050, 1, "Filter", "Low-pass (Hz)"),
    ("lpf_sweep", 0.0, -10, 10, 0.05, "Filter", "Low-pass sweep (oct/s)"),
    ("lpf_res", 0.0, 0, 0.95, 0.01, "Filter", "Resonance"),
    ("hpf", 0, 0, 8000, 1, "Filter", "High-pass (Hz)"),
    ("hpf_sweep", 0.0, -10, 10, 0.05, "Filter", "High-pass sweep (oct/s)"),
    ("phaser_ms", 0.0, -10, 10, 0.05, "FX", "Phaser offset (ms)"),
    ("phaser_sweep", 0.0, -20, 20, 0.1, "FX", "Phaser sweep (ms/s)"),
    ("bitcrush", 16, 1, 16, 1, "FX", "Bit depth"),
    ("downsample", 1, 1, 16, 1, "FX", "Downsample"),
    ("echo_time", 0.0, 0, 1, 0.005, "FX", "Echo time (s)"),
    ("echo_fb", 0.3, 0, 0.9, 0.01, "FX", "Echo feedback"),
    ("reverse", 0, 0, 1, 1, "FX", "Reverse"),
    ("volume", 0.8, 0, 1, 0.01, "FX", "Volume"),
]
DEFAULTS = {p[0]: p[1] for p in PARAMS}
LOG_PARAMS = {"freq", "lpf"}
SCALE_PARAMS = {"attack", "sustain", "decay", "freq_min"}   # Mutate changes these in proportion, and 0 stays 0

QUALITIES = {
    "retro": {"icon": "gamepad-2", "desc": "8-bit crunch and lower sample rate", "mods": {"bitcrush": ("set", 6), "downsample": ("set", 3)}},
    "big": {"icon": "ip-elephant", "desc": "lower, longer and with a tail", "mods": {"freq": ("mul", 0.55), "decay": ("mul", 1.8), "sustain": ("mul", 1.4), "echo_time": ("set", 0.12), "echo_fb": ("set", 0.35)}},
    "tiny": {"icon": "rat", "desc": "higher and shorter", "mods": {"freq": ("mul", 1.9), "decay": ("mul", 0.55), "sustain": ("mul", 0.6)}},
    "distant": {"icon": "cloud-fog", "desc": "muffled and echoing, far away", "mods": {"lpf": ("mul", 0.25), "echo_time": ("set", 0.22), "echo_fb": ("set", 0.45), "volume": ("mul", 0.8)}},
    "punchy": {"icon": "boxing-glove", "desc": "harder attack", "mods": {"punch": ("add", 0.6), "attack": ("mul", 0.2)}},
    "soft": {"icon": "cloud", "desc": "gentle and rounded", "mods": {"lpf": ("mul", 0.35), "attack": ("add", 0.02), "punch": ("mul", 0.3)}},
    "wobbly": {"icon": "audio-waveform", "desc": "wavering pitch", "mods": {"vib_depth": ("add", 1.2), "vib_speed": ("set", 9)}},
    "sci-fi": {"icon": "tb-ufo", "desc": "phaser swirl and metal", "mods": {"phaser_ms": ("set", 2.5), "phaser_sweep": ("set", 6), "lpf_res": ("add", 0.4)}},
    "echo": {"icon": "repeat", "desc": "clear repeating echo", "mods": {"echo_time": ("set", 0.18), "echo_fb": ("set", 0.5)}},
    "glitchy": {"icon": "tablet-smartphone", "desc": "stuttering repeats", "mods": {"repeat": ("set", 0.06), "bitcrush": ("set", 5)}},
    "rising": {"icon": "trending-up", "desc": "slides up", "mods": {"slide": ("add", 4)}},
    "falling": {"icon": "trending-down", "desc": "slides down", "mods": {"slide": ("add", -4)}},
}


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
            else:
                P[k] = P[k] + (v - P[k]) * amt
    return clamp_params(P)


def render(params, qualities=None, seed=1):
    P = apply_qualities(params, qualities)
    rng = random.Random(seed)
    a, s, d = P["attack"], P["sustain"], P["decay"]
    total = min(MAX_SECONDS, a + s + d)
    n = max(1, int(total * SR))
    wave = int(P["wave"])
    noise_buf = [rng.uniform(-1, 1) for _ in range(32)]
    metal = [rng.choice((-1.0, 1.0)) for _ in range(32)]
    phase, f_arp, t_pitch = 0.0, 1.0, 0.0
    lp_y = lp_dy = hp_y = prev_lp = 0.0
    ph_buf = [0.0] * 1024
    ph_i = 0
    out = [0.0] * n
    dt = 1.0 / SR
    vib_w = 2 * math.pi * P["vib_speed"]
    stop_at = n
    for i in range(n):
        t = i * dt
        if P["repeat"] > 0 and t_pitch >= P["repeat"]:
            t_pitch, f_arp = 0.0, 1.0
        if P["arp_time"] > 0 and t_pitch >= P["arp_time"]:
            f_arp = P["arp_mult"]
        f = P["freq"] * f_arp * 2 ** (P["slide"] * t_pitch + 0.5 * P["delta_slide"] * t_pitch * t_pitch)
        if P["vib_depth"] > 0:
            f *= 2 ** (P["vib_depth"] / 12 * math.sin(vib_w * t))
        if P["freq_min"] > 0 and f < P["freq_min"] and P["slide"] < 0:
            stop_at = i
            break
        f = min(f, SR * 0.45)
        t_pitch += dt
        phase += f * dt
        if phase >= 1.0:
            phase -= math.floor(phase)
            if wave in (3, 5):
                for k in range(32):
                    noise_buf[k] = rng.uniform(-1, 1)
        duty = min(0.95, max(0.05, P["duty"] + P["duty_sweep"] * t))
        if wave == 0:
            v = 0.5 if phase < duty else -0.5
        elif wave == 1:
            v = 1.0 - 2.0 * phase
        elif wave == 2:
            v = math.sin(2 * math.pi * phase)
        elif wave == 3:
            v = noise_buf[int(phase * 32) & 31]
        elif wave == 4:
            v = 1.0 - 4.0 * abs(phase - 0.5)
        else:
            v = metal[int(phase * 32) & 31] * (0.7 + 0.3 * noise_buf[int(phase * 32) & 31])
        # filters (resonant low-pass + one-pole high-pass), swept exponentially
        lpf = min(SR * 0.45, P["lpf"] * 2 ** (P["lpf_sweep"] * t))
        if lpf < SR * 0.44 or P["lpf_res"] > 0:
            w = min(0.99, 2 * math.sin(math.pi * lpf / SR))
            damp = 1.0 - P["lpf_res"] * 0.97
            lp_dy += (v - lp_y) * w
            lp_dy *= damp
            lp_y += lp_dy
            v = lp_y
        if P["hpf"] > 0:
            hpf = max(1.0, min(SR * 0.45, P["hpf"] * 2 ** (P["hpf_sweep"] * t)))
            k = 1.0 / (1.0 + 2 * math.pi * hpf / SR)
            hp_y = k * (hp_y + v - prev_lp)
            prev_lp = v
            v = hp_y
        if P["phaser_ms"] != 0 or P["phaser_sweep"] != 0:
            off = int(abs(P["phaser_ms"] + P["phaser_sweep"] * t) * SR / 1000) % 1024
            ph_buf[ph_i & 1023] = v
            v += ph_buf[(ph_i - off) & 1023]
            ph_i += 1
        # envelope
        if t < a:
            env = t / a if a > 0 else 1.0
        elif t < a + s:
            env = 1.0 + P["punch"] * (1 - (t - a) / s if s > 0 else 0) * 2
        else:
            env = max(0.0, 1 - (t - a - s) / d)
        out[i] = v * env
    out = out[:max(1, stop_at)]
    # bit depth / sample rate reduction
    bits, ds = int(P["bitcrush"]), int(P["downsample"])
    if bits < 16 or ds > 1:
        q = 2 ** (bits - 1)
        hold = 0.0
        for i in range(len(out)):
            if i % ds == 0:
                hold = round(out[i] * q) / q if bits < 16 else out[i]
            out[i] = hold
    if P["echo_time"] > 0:
        dl = int(P["echo_time"] * SR)
        tail = int(dl * 6)
        out += [0.0] * tail
        for i in range(dl, len(out)):
            out[i] += out[i - dl] * P["echo_fb"]
        while len(out) > 1 and abs(out[-1]) < 1e-4:
            out.pop()
    peak = max(1e-9, max(abs(x) for x in out))
    g = P["volume"] * 0.95 / peak
    out = [x * g for x in out]
    fade = min(len(out) // 2, int(0.004 * SR))
    for i in range(fade):
        out[-1 - i] *= i / fade
    if P["reverse"]:
        out.reverse()
    return out


def to_wav(samples, sr=SR):
    import io
    import struct
    import wave
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(struct.pack("<%dh" % len(samples), *(int(max(-1, min(1, x)) * 32767) for x in samples)))
    return b.getvalue()


def render_wav(params, qualities=None, seed=1):
    return to_wav(render(params, qualities, seed))


# ------------------------------------------------------------------ generators
def generate(category, rng=None):
    """sfxr-style random sound of a category -> params dict."""
    r = rng or random.Random()
    u = r.uniform
    p = dict(DEFAULTS)
    c = category
    if c == "coin":
        p.update(wave=r.choice([0, 0, 4]), freq=u(700, 1500), sustain=u(0.03, 0.1), decay=u(0.1, 0.3), punch=u(0.3, 0.6),
                 arp_mult=u(1.3, 1.6), arp_time=u(0.04, 0.09), duty=u(0.3, 0.5))
    elif c == "laser":
        p.update(wave=r.choice([0, 1, 4]), freq=u(500, 2200), freq_min=u(80, 300), slide=u(-10, -3), delta_slide=u(-5, 5), sustain=u(0.05, 0.15),
                 decay=u(0.05, 0.3), duty=u(0.1, 0.5), duty_sweep=u(0, 0.5), hpf=u(0, 300))
        if r.random() < 0.3:
            p.update(phaser_ms=u(0.5, 3), phaser_sweep=u(-5, 5))
    elif c == "explosion":
        p.update(wave=3, freq=u(40, 250), slide=u(-2, 0.5), sustain=u(0.1, 0.35), decay=u(0.4, 1.2), punch=u(0.3, 0.8),
                 lpf=u(1500, 9000), lpf_sweep=u(-3, -0.5), repeat=r.choice([0, 0, u(0.15, 0.4)]))
        if r.random() < 0.4:
            p.update(phaser_ms=u(1, 6), phaser_sweep=u(-8, 0))
    elif c == "powerup":
        p.update(wave=r.choice([0, 1, 4]), freq=u(200, 600), slide=u(1, 4), sustain=u(0.15, 0.35), decay=u(0.15, 0.4), duty=u(0.2, 0.5))
        if r.random() < 0.5:
            p.update(repeat=u(0.08, 0.2))
        else:
            p.update(vib_depth=u(0.2, 1), vib_speed=u(10, 20))
    elif c == "hit":
        p.update(wave=r.choice([0, 1, 3]), freq=u(200, 900), slide=u(-8, -3), sustain=u(0.01, 0.06), decay=u(0.05, 0.2), punch=u(0.2, 0.6),
                 hpf=r.choice([0, u(100, 600)]))
    elif c == "jump":
        p.update(wave=0, freq=u(250, 600), slide=u(1.5, 4.5), sustain=u(0.05, 0.15), decay=u(0.08, 0.25), duty=u(0.2, 0.5), hpf=r.choice([0, u(80, 300)]))
    elif c == "blip":
        p.update(wave=r.choice([0, 4, 2]), freq=u(400, 1600), sustain=u(0.02, 0.06), decay=u(0.02, 0.08), duty=u(0.2, 0.5))
    elif c == "click":
        p.update(wave=r.choice([3, 0, 5]), freq=u(1500, 4000), sustain=0.0, decay=u(0.008, 0.03), punch=u(0.2, 0.6), hpf=u(500, 2500))
    elif c == "whoosh":
        p.update(wave=3, freq=u(300, 1200), attack=u(0.08, 0.25), sustain=u(0.05, 0.2), decay=u(0.2, 0.5), lpf=u(800, 3000), lpf_sweep=u(1.5, 4), lpf_res=u(0.3, 0.7))
    elif c == "magic":
        p.update(wave=r.choice([2, 4]), freq=u(600, 1400), slide=u(-0.5, 1.5), vib_depth=u(0.3, 1.2), vib_speed=u(12, 30), attack=u(0, 0.05),
                 sustain=u(0.2, 0.5), decay=u(0.4, 1.0), repeat=u(0.06, 0.15), echo_time=u(0.08, 0.15), echo_fb=u(0.3, 0.5))
    elif c == "alarm":
        p.update(wave=r.choice([0, 1]), freq=u(500, 1100), vib_depth=u(2, 5), vib_speed=u(2, 6), sustain=u(0.6, 1.2), decay=u(0.1, 0.3), duty=0.5)
    elif c == "step":
        p.update(wave=3, freq=u(60, 200), sustain=0.0, decay=u(0.04, 0.12), punch=u(0.3, 0.7), lpf=u(800, 2500), hpf=u(40, 120))
    elif c == "door":
        p.update(wave=r.choice([1, 5]), freq=u(60, 140), slide=u(-0.5, 0.5), vib_depth=u(0.5, 2), vib_speed=u(15, 30), sustain=u(0.3, 0.6),
                 decay=u(0.2, 0.4), lpf=u(1200, 3000), lpf_res=u(0.3, 0.6))
    elif c == "zap":
        p.update(wave=r.choice([1, 5]), freq=u(80, 300), vib_depth=u(3, 8), vib_speed=u(25, 50), sustain=u(0.08, 0.2), decay=u(0.1, 0.3),
                 bitcrush=r.choice([16, 6, 4]), hpf=u(100, 500))
    else:                                   # anything
        p.update(wave=r.randint(0, 5), freq=u(80, 2500), slide=u(-6, 6), delta_slide=u(-10, 10), vib_depth=u(0, 2) if r.random() < .4 else 0,
                 sustain=u(0.02, 0.4), decay=u(0.05, 0.8), punch=u(0, 0.7), duty=u(0.1, 0.9), duty_sweep=u(-0.5, 0.5),
                 lpf=u(1500, 22050), lpf_sweep=u(-2, 1), hpf=u(0, 400), repeat=r.choice([0, 0, u(0.05, 0.3)]),
                 arp_mult=u(0.5, 2), arp_time=r.choice([0, u(0.03, 0.2)]))
    return clamp_params(p)


CATEGORIES = [("coin", "coins", "Coin / pickup"), ("laser", "crosshair", "Laser / shoot"), ("explosion", "tb-boom", "Explosion"), ("powerup", "star", "Power-up"),
              ("hit", "bandage", "Hit / hurt"), ("jump", "rabbit", "Jump"), ("blip", "diamond", "Blip / select"), ("click", "mouse-pointer-click", "UI click"),
              ("whoosh", "wind", "Whoosh"), ("magic", "sparkles", "Magic"), ("alarm", "siren", "Alarm"), ("step", "footprints", "Footstep"),
              ("door", "door-open", "Door / creak"), ("zap", "zap", "Zap / electric"), ("random", "dices", "Anything")]
