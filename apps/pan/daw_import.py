# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
Reading other music programs' projects into a simplified Pan mixer session.

Ableton Live (.als)      : real import. Audio clips with their positions, trims, loops, fades and clip gain; track
                           volume / pan / mute; common Ableton effects converted to the closest Pan effect.
Logic Pro (.logicx) and  : Apple keeps the arrangement in a closed, undocumented format. Pan reads the tempo and
GarageBand (.band)         sample rate and brings in every audio file of the project, one per track, from the start.

Everything returns plain dicts; the page decodes the audio and builds the tracks. 'warnings' lists what was simplified.
"""
import gzip
import math
import plistlib
import re
import xml.etree.ElementTree as ET

AUDIO_EXT = re.compile(r"\.(wav|wave|aif|aiff|aifc|mp3|m4a|caf|flac|ogg)$", re.I)


def _v(el, path, default=None):
    if el is None:
        return default
    e = el.find(path)
    return e.get("Value", default) if e is not None else default


def _f(el, path, default=0.0):
    try:
        return float(_v(el, path, default))
    except (TypeError, ValueError):
        return default


def _b(el, path, default=False):
    v = _v(el, path, None)
    return default if v is None else str(v).lower() == "true"


def _norm01(v):
    return v / 100 if v > 1.0001 else v


def _clamp(x, lo, hi):
    return max(lo, min(hi, x))


# ----------------------------------------------------------- Ableton devices
def _device(dev, spb):
    """Ableton device element -> (pan fx list, note or None)."""
    tag = dev.tag
    p = lambda name, d=0.0: _f(dev, f"{name}/Manual", d)
    on = _b(dev, "On/Manual", True)
    fx = []
    if tag == "Reverb":
        fx.append(("reverb", {"size": _clamp(p("DecayTime", 2000) / 1000, 0.2, 8), "pre": _clamp(p("PreDelay", 10) / 1000, 0, 0.2),
                              "mix": _norm01(p("DryWet", 0.3))}))
    elif tag in ("Delay", "SimpleDelay", "PingPongDelay", "FilterDelay", "Echo"):
        synced = _b(dev, "DelayLine_SyncL/Manual", False) or _b(dev, "SyncL/Manual", False) or _b(dev, "Sync/Manual", False)
        t = None
        for name in ("DelayLine_TimeL", "TimeL", "DelayTime", "L_Time"):
            if dev.find(f"{name}/Manual") is not None:
                t = p(name)
                break
        if synced or t is None:
            t = spb / 2                                    # an eighth note
        elif t > 5:
            t /= 1000                                      # stored in ms
        fx.append(("echo", {"time": _clamp(t, 0.01, 1.5), "fb": _clamp(_norm01(p("Feedback", 0.35)), 0, 0.95), "mix": _norm01(p("DryWet", 0.35))}))
    elif tag in ("AutoFilter", "AutoFilter2"):
        c = p("Cutoff", 100)
        f = 440 * 2 ** ((c - 69) / 12) if c <= 140 else c
        mode = {0: 0, 1: 1, 2: 2}.get(int(p("FilterType", 0)), 0)
        fx.append(("filter", {"mode": mode, "freq": _clamp(f, 20, 20000), "q": _clamp(0.7 + p("Resonance", 0) * 10, 0.1, 18)}))
    elif tag in ("Redux", "Redux2"):
        bits = p("BitDepth", 8)
        rate = p("SampleRate", 0) or (44100 / max(1, p("Downsample", 1)))
        fx.append(("crush", {"bits": _clamp(round(bits), 1, 16), "rate": _clamp(rate, 1000, 44100), "mix": _norm01(p("DryWet", 1)) if dev.find("DryWet") is not None else 1}))
    elif tag in ("Saturator", "Overdrive", "DrumBuss", "Pedal", "Roar"):
        d = p("Drive", 10)
        amt = d / 36 if tag == "Saturator" else d / 100
        fx.append(("drive", {"amt": _clamp(amt, 0, 1), "mix": _norm01(p("DryWet", 1))}))
    elif tag in ("Compressor2", "Compressor"):
        thr = p("Threshold", 0.3)
        thr = 20 * math.log10(thr) if 0 < thr <= 1.5 else thr
        att, rel = p("Attack", 10), p("Release", 100)
        fx.append(("comp", {"thr": _clamp(thr, -60, 0), "ratio": _clamp(p("Ratio", 4), 1, 20), "att": _clamp(att / 1000, 0.001, 0.3),
                            "rel": _clamp(rel / 1000, 0.02, 1), "gain": _clamp(p("Gain", 0), 0, 24)}))
    elif tag == "GlueCompressor":
        fx.append(("comp", {"thr": _clamp(p("Threshold", -10), -60, 0), "ratio": [2, 4, 10][int(_clamp(p("Ratio", 1), 0, 2))],
                            "gain": _clamp(p("Makeup", 0), 0, 24)}))
    elif tag in ("Eq8", "FilterEQ3", "ChannelEq"):
        if tag == "Eq8":
            low = mid = high = 0.0
            midf = 1000
            for band in dev.iter():
                if not band.tag.startswith("Bands."):
                    continue
                pa = band.find("ParameterA")
                if pa is None or not _b(pa, "IsOn/Manual", True):
                    continue
                mode, freq, gain = int(_f(pa, "Mode/Manual", 3)), _f(pa, "Freq/Manual", 1000), _f(pa, "Gain/Manual", 0)
                if mode in (0, 1):
                    fx.append(("filter", {"mode": 1, "freq": _clamp(freq, 20, 20000), "q": 0.7}))
                elif mode in (6, 7):
                    fx.append(("filter", {"mode": 0, "freq": _clamp(freq, 20, 20000), "q": 0.7}))
                elif abs(gain) > 0.05:
                    if freq < 250:
                        low += gain
                    elif freq > 3500:
                        high += gain
                    else:
                        mid, midf = gain, freq
            if low or mid or high:
                fx.insert(0, ("eq", {"low": _clamp(low, -18, 18), "mid": _clamp(mid, -18, 18), "midf": _clamp(midf, 200, 6000), "high": _clamp(high, -18, 18)}))
        else:
            fx.append(("eq", {"low": _clamp(p("GainLo", 0), -18, 18), "mid": _clamp(p("GainMid", 0), -18, 18), "high": _clamp(p("GainHi", 0), -18, 18)}))
    elif tag == "StereoGain":
        g = p("Gain", 0)
        fx.append(("gain", {"db": _clamp(20 * math.log10(g) if 0 < g < 10 else g, -36, 24), "width": _clamp(p("StereoWidth", 1), 0, 2)}))
    elif tag in ("Tremolo", "AutoPan", "AutoPan2"):
        fx.append(("trem", {"rate": _clamp(p("Frequency", 4), 0.5, 40), "depth": _clamp(_norm01(p("LfoAmount", p("Amount", 0.5))), 0, 1)}))
    if fx:
        return [{"type": t, "on": on, "p": prm} for t, prm in fx], None
    if tag in ("PluginDevice", "AuPluginDevice", "Vst3PluginDevice"):
        name = _v(dev, ".//PlugName") or _v(dev, ".//Name") or "a plug-in"
        return [], f"plug-in “{name}” (plug-ins can't be loaded)"
    return [], f"“{tag}” (no Pan equivalent)"


# ----------------------------------------------------------- Ableton clips
def _file_ref(clip):
    fr = clip.find("SampleRef/FileRef")
    if fr is None:
        return {}
    rel = _v(fr, "RelativePath")
    if rel is None:
        parts = [e.get("Dir", "") for e in fr.findall("RelativePath/RelativePathElement")]
        nm = _v(fr, "Name", "")
        rel = "/".join([p for p in parts if p] + [nm]) if (parts or nm) else None
    path = _v(fr, "Path")
    name = (rel or path or _v(fr, "Name", "") or "").replace("\\", "/").rsplit("/", 1)[-1]
    return {"relative": (rel or "").replace("\\", "/"), "absolute": (path or "").replace("\\", "/"), "name": name}


def _beat_to_sec(markers, beat):
    """Warp markers [(sec, beat)] -> sample seconds for a clip beat (piecewise linear)."""
    if len(markers) < 2:
        return markers[0][0] + beat - markers[0][1] if markers else beat
    for i in range(len(markers) - 1):
        (s0, b0), (s1, b1) = markers[i], markers[i + 1]
        if beat <= b1 or i == len(markers) - 2:
            return s0 + (beat - b0) * (s1 - s0) / ((b1 - b0) or 1)
    return beat


def _clip_parts(clip, spb, warns):
    cs, ce = _f(clip, "CurrentStart", float(clip.get("Time", 0) or 0)), _f(clip, "CurrentEnd", 0)
    if ce <= cs or _b(clip, "Disabled", False):
        return []
    warped = _b(clip, "IsWarped", False)
    ls, le, rel = _f(clip, "Loop/LoopStart", 0), _f(clip, "Loop/LoopEnd", 0), _f(clip, "Loop/StartRelative", 0)
    loop_on = _b(clip, "Loop/LoopOn", False)
    markers = sorted((float(m.get("SecTime", 0)), float(m.get("BeatTime", 0))) for m in clip.findall("WarpMarkers/WarpMarker"))
    to_sec = (lambda b: _beat_to_sec(markers, b)) if warped else (lambda t: t)       # clip time -> sample seconds
    if warped and len(markers) >= 2:
        ratio = ((markers[-1][0] - markers[0][0]) / ((markers[-1][1] - markers[0][1]) or 1)) / spb
        if abs(ratio - 1) > 0.03:
            warns.add("Warped (time-stretched) clips play at their original speed, so they can drift from the beat.")
    if abs(_f(clip, "PitchCoarse", 0)) + abs(_f(clip, "PitchFine", 0)) > 0.01:
        warns.add("Clip transpose was ignored.")
    gain = _f(clip, "SampleVolume", 1.0)
    gain_db = 20 * math.log10(gain) if gain > 0 else -60
    total_beats = ce - cs
    parts = []
    pos = 0.0                                        # arrangement beats from clip start
    cur = ls + rel                                   # clip time where playback starts
    end = le if loop_on and le > ls else None
    guard = 0
    while pos < total_beats - 1e-6 and guard < 256:
        guard += 1
        # how many arrangement beats are left before the loop end (warped: clip beats = arrangement beats; unwarped: clip time is seconds)
        avail = math.inf if end is None else ((end - cur) if warped else (end - cur) / spb)
        take = min(total_beats - pos, avail)
        if take <= 1e-6:
            break
        off = to_sec(cur)
        parts.append({"start": (cs + pos) * spb, "offset": max(0.0, off), "len": take * spb, "gain": gain_db})
        pos += take
        if end is None:
            break
        cur = ls
    if len(parts) > 1:
        warns.add("Looped clips were split into repeated copies.")
    fi, fo = _f(clip, "Fades/FadeInLength", 0), _f(clip, "Fades/FadeOutLength", 0)
    if parts:
        parts[0]["fadeIn"] = _clamp(fi * spb, 0, parts[0]["len"])
        parts[-1]["fadeOut"] = _clamp(fo * spb, 0, parts[-1]["len"])
    return parts


def parse_als(data):
    """Ableton Live Set (.als, gzipped XML) -> simplified session."""
    try:
        raw = gzip.decompress(data)
    except OSError:
        raw = data
    root = ET.fromstring(raw)
    ls = root.find("LiveSet")
    if ls is None:
        raise ValueError("This is not an Ableton Live Set")
    master = ls.find("MainTrack")
    if master is None:
        master = ls.find("MasterTrack")
    tempo = _f(master, "DeviceChain/Mixer/Tempo/Manual", 120.0) or 120.0
    spb = 60.0 / tempo
    if master is not None and master.find("DeviceChain/Mixer/Tempo/ArrangerAutomation/Events") is not None and \
            len(master.findall("DeviceChain/Mixer/Tempo/ArrangerAutomation/Events/*")) > 1:
        tempo_auto = True
    else:
        tempo_auto = False
    warns, skipped_fx = set(), []
    if tempo_auto:
        warns.add(f"Tempo changes were ignored: the whole song uses {tempo:g} BPM.")
    tracks, midi, returns, groups = [], 0, 0, 0
    for t in list(ls.find("Tracks") or []):
        if t.tag == "MidiTrack":
            midi += 1
            continue
        if t.tag == "ReturnTrack":
            returns += 1
            continue
        if t.tag == "GroupTrack":
            groups += 1
            continue
        if t.tag != "AudioTrack":
            continue
        name = _v(t, "Name/EffectiveName") or _v(t, "Name/UserName") or "Audio"
        mixer = t.find("DeviceChain/Mixer")
        vol = _f(mixer, "Volume/Manual", 1.0)
        tr = {"name": name, "vol": round(20 * math.log10(vol), 2) if vol > 0 else -60, "pan": _clamp(_f(mixer, "Pan/Manual", 0), -1, 1),
              "mute": not _b(mixer, "Speaker/Manual", True), "fx": [], "clips": []}
        devs = t.find("DeviceChain/DeviceChain/Devices")
        for d in list(devs or []):
            fx, note = _device(d, spb)
            tr["fx"] += fx
            if note:
                skipped_fx.append(f"{name}: {note}")
        arr = t.find("DeviceChain/MainSequencer/Sample/ArrangerAutomation")
        for clip in (arr.iter("AudioClip") if arr is not None else []):
            ref = _file_ref(clip)
            for part in _clip_parts(clip, spb, warns):
                tr["clips"].append({**part, "name": _v(clip, "Name") or ref.get("name") or "clip", "file": ref})
        tracks.append(tr)
    m_fx = []
    for d in list((master.find("DeviceChain/DeviceChain/Devices") if master is not None else None) or []):
        fx, note = _device(d, spb)
        m_fx += fx
        if note:
            skipped_fx.append(f"Master: {note}")
    mvol = _f(master, "DeviceChain/Mixer/Volume/Manual", 1.0)
    if midi:
        warns.add(f"{midi} MIDI track{'s' if midi > 1 else ''} skipped: Pan can't play Ableton instruments. In Live, use Freeze and Flatten (or export the tracks as audio) first.")
    if returns:
        warns.add(f"{returns} return track{'s' if returns > 1 else ''} and all sends were skipped (reverbs/delays on returns are missing).")
    if groups:
        warns.add("Group tracks were flattened: their own volume and effects were not imported.")
    if skipped_fx:
        warns.add("Effects without a Pan equivalent were left out: " + "; ".join(skipped_fx[:12]) + ("…" if len(skipped_fx) > 12 else ""))
    warns.add("Automation (volume, pan and effect changes over time) is not imported.")
    return {"format": "Ableton Live", "tempo": round(tempo, 3), "tracks": tracks,
            "master": {"vol": round(20 * math.log10(mvol), 2) if mvol > 0 else 0, "fx": m_fx}, "warnings": sorted(warns)}


# ----------------------------------------------------------- Logic / GarageBand
def _find_keys(obj, want, out):
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in want and k not in out:
                out[k] = v
            _find_keys(v, want, out)
    elif isinstance(obj, list):
        for v in obj:
            _find_keys(v, want, out)


def parse_apple(fmt, files, plists):
    """fmt: 'Logic Pro' | 'GarageBand'. files: relative paths inside the package. plists: {path: bytes}."""
    info = {}
    for path, raw in plists.items():
        try:
            d = plistlib.loads(raw)
        except Exception:
            continue
        _find_keys(d, {"BeatsPerMinute", "SampleRate", "AudioFiles", "SongSignatureNumerator", "SongKey", "SongGenderKey", "NumberOfTracks"}, info)
    audio = [f for f in files if AUDIO_EXT.search(f)]
    listed = info.get("AudioFiles") if isinstance(info.get("AudioFiles"), list) else []
    chosen = []
    names = {f.replace("\\", "/").rsplit("/", 1)[-1].lower(): f for f in audio}
    for a in listed:
        hit = names.get(str(a).replace("\\", "/").rsplit("/", 1)[-1].lower())
        if hit and hit not in chosen:
            chosen.append(hit)
    if not chosen:
        chosen = [f for f in audio if re.search(r"(^|/)(Media/)?Audio Files/", f, re.I)]
    output = [f for f in audio if re.search(r"(^|/)Output/", f, re.I)]
    bounces = [f for f in audio if re.search(r"(^|/)Bounces/", f, re.I)]
    try:
        tempo = float(info.get("BeatsPerMinute") or 120)
    except (TypeError, ValueError):
        tempo = 120.0
    warns = [f"{fmt} keeps where clips sit on the timeline, the effects and the instruments in a closed format that only Apple can read. "
             "Pan imports every audio file of the project on its own track, starting at the beginning.",
             f"For an exact copy of your arrangement, in {fmt} use File ▸ Export ▸ All Tracks as Audio Files (every file starts at bar 1), "
             "then import that folder with Import ▸ Audio files as aligned tracks."]
    if int(info.get("NumberOfTracks") or 0) > len(chosen):
        warns.append("Software instrument (MIDI) tracks have no audio files and were skipped.")
    return {"format": fmt, "tempo": round(tempo, 3), "sample_rate": info.get("SampleRate"), "audio": sorted(chosen),
            "output": output[:1], "bounces": bounces[:20], "warnings": warns}
