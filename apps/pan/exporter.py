# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
Pan export helpers (stdlib only): rendering a sound patch, post-processing for export
(resample, normalise, trim, fades) and writing WAV files (8/16/24-bit PCM).
"""
import io
import math
import re
import struct
import wave

import sfx
import synth
import tts

SAMPLE_RATES = (0, 22050, 32000, 44100, 48000)          # 0 = native engine rate


MEDIA_ROOT = None          # set by pan.py: folder with kit audio (kits/media/<kit id>/<file>)


def read_wav(path):
    """PCM WAV (8/16/24/32-bit) -> ([channel lists], sr)."""
    with wave.open(str(path), "rb") as w:
        ch, sw, sr, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        raw = w.readframes(n)
    total = len(raw) // sw
    if sw == 2:
        vals = struct.unpack("<%dh" % total, raw)
        sc = 1 / 32768
    elif sw == 1:
        vals = [b - 128 for b in raw]
        sc = 1 / 128
    elif sw == 3:
        vals = [int.from_bytes(raw[i:i + 3], "little", signed=True) for i in range(0, total * 3, 3)]
        sc = 1 / 8388608
    else:
        vals = struct.unpack("<%di" % total, raw)
        sc = 1 / 2147483648
    return [[v * sc for v in vals[c::ch]] for c in range(ch)], sr


def render_patch(sound):
    """sound = {kind: 'cry'|'voice'|'audio', ...} -> ([channels], native_sr). Cry/voice are mono."""
    kind = sound.get("kind", "cry")
    if kind == "audio":
        if MEDIA_ROOT is None:
            raise ValueError("audio sounds need the Pan app")
        return read_wav(MEDIA_ROOT / sound["kit"] / sound["media"])
    if kind == "midi":
        raise ValueError("MIDI sounds are played by the Pan window (kit export writes them as .mid files)")
    x, sr = _render_synth(sound, kind)
    return [x], sr


def _render_synth(sound, kind):
    params = sound.get("params") or {}
    quals = sound.get("qualities") or {}
    seed = int(sound.get("seed") or 1)
    if kind == "sfx":
        return sfx.render(params, quals, seed), sfx.SR
    if kind == "voice":
        return tts.render(params, quals, str(sound.get("text") or ""),
                          "it" if sound.get("lang") == "it" else "en", seed), tts.SR
    return synth.render(params, quals, seed), synth.SR


def resample(x, sr_in, sr_out):
    """Catmull-Rom cubic resampling."""
    if sr_out == sr_in or not x:
        return list(x)
    n_out = max(1, int(round(len(x) * sr_out / sr_in)))
    step = sr_in / sr_out
    n = len(x)
    out = [0.0] * n_out
    for i in range(n_out):
        t = i * step
        k = int(t)
        f = t - k
        p0 = x[k - 1] if k >= 1 else x[0]
        p1 = x[k] if k < n else x[-1]
        p2 = x[k + 1] if k + 1 < n else x[-1]
        p3 = x[k + 2] if k + 2 < n else x[-1]
        out[i] = p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)))
    return out


def process(chans, sr_in, opts):
    """chans: list of channels. opts: sample_rate (0 = native), normalize (bool), peak_db (default -1), trim (bool), fade_ms."""
    if chans and not isinstance(chans[0], list):
        chans = [list(chans)]
    sr_out = int(opts.get("sample_rate") or 0) or sr_in
    chans = [resample(x, sr_in, sr_out) for x in chans]
    n = len(chans[0]) if chans else 0
    if opts.get("trim") and n:
        thr = 10 ** (-60 / 20)
        loud = lambda i: any(abs(x[i]) > thr for x in chans)
        a = next((i for i in range(n) if loud(i)), 0)
        b = next((i for i in range(n - 1, -1, -1) if loud(i)), n - 1)
        pad = int(0.005 * sr_out)
        chans = [x[max(0, a - pad):min(n, b + 1 + pad)] for x in chans]
    if opts.get("normalize", True) and chans and chans[0]:
        peak = max(max(abs(v) for v in x) for x in chans)
        if peak > 1e-6:
            g = 10 ** (float(opts.get("peak_db", -1.0)) / 20) / peak
            chans = [[v * g for v in x] for x in chans]
    n = len(chans[0]) if chans else 0
    fade = int(float(opts.get("fade_ms", 3)) * sr_out / 1000)
    if fade > 0 and n > 2 * fade:
        for x in chans:
            for i in range(fade):
                k = i / fade
                x[i] *= k
                x[-1 - i] *= k
    return chans, sr_out


def wav_bytes(chans, sr, bits=16):
    """chans: list of channels (or one flat list for mono)."""
    if chans and not isinstance(chans[0], list):
        chans = [list(chans)]
    ch = len(chans)
    x = [v for frame in zip(*chans) for v in frame] if ch > 1 else chans[0]
    bits = bits if bits in (8, 16, 24) else 16
    if bits == 16:
        data = struct.pack("<%dh" % len(x), *(int(max(-1.0, min(1.0, s)) * 32767) for s in x))
    elif bits == 8:
        data = bytes(int(max(-1.0, min(1.0, s)) * 127) + 128 for s in x)
    else:
        buf = bytearray()
        for s in x:
            v = int(max(-1.0, min(1.0, s)) * 8388607)
            buf += struct.pack("<i", v)[:3]
        data = bytes(buf)
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(ch)
        w.setsampwidth(bits // 8)
        w.setframerate(sr)
        w.writeframes(data)
    return out.getvalue()


_BAD = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_RESERVED = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)), *(f"lpt{i}" for i in range(1, 10))}


def safe_name(name, fallback="sound"):
    s = _BAD.sub("_", str(name or "")).strip(" .")
    s = re.sub(r"\s+", " ", s)[:80].strip(" .")
    if not s:
        return fallback
    if s.lower().split(".")[0] in _RESERVED:
        s = "_" + s
    return s


def analyze(chans, sr):
    """Small feature summary so a text-only agent can sanity-check a sound."""
    x = chans[0] if chans and isinstance(chans[0], list) and len(chans) == 1 else (
        [sum(f) / len(f) for f in zip(*chans)] if chans and isinstance(chans[0], list) else chans)
    if not x:
        return {"duration_s": 0}
    n = len(x)
    peak = max(abs(v) for v in x)
    rms = math.sqrt(sum(v * v for v in x) / n)
    out = {"duration_s": round(n / sr, 3), "peak": round(peak, 3), "rms": round(rms, 3),
           "clipping": peak >= 0.999}
    # pitch track by autocorrelation on 5 windows, brightness by zero-crossing rate
    win = int(0.04 * sr)
    pitches = []
    for c in range(5):
        a = int((c + 0.5) / 5 * n) - win // 2
        seg = x[max(0, a):max(0, a) + win]
        if len(seg) < win or math.sqrt(sum(v * v for v in seg) / len(seg)) < 0.02:
            pitches.append(None)
            continue
        best, bl = 0.0, 0
        for lag in range(int(sr / 1500), min(len(seg) - 1, int(sr / 60))):
            s = sum(seg[i] * seg[i + lag] for i in range(0, len(seg) - lag, 2))
            if s > best:
                best, bl = s, lag
        e0 = sum(v * v for v in seg[::2]) or 1.0
        pitches.append(round(sr / bl) if bl and best / e0 > 0.3 else None)
    out["pitch_track_hz"] = pitches
    zc = sum(1 for i in range(1, n) if (x[i - 1] < 0) != (x[i] < 0))
    out["zero_crossings_per_s"] = round(zc / (n / sr))
    return out
