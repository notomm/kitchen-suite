# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Pan's VST3 host: loads VST3 plug-ins (effects and instruments) with the pedalboard library and renders audio.

It runs as its own process, started by Pan's engine, so a plug-in that crashes can never take Pan down.
    python pan_vst_host.py serve            JSON lines on stdin/stdout, plug-ins stay loaded between renders
    python pan_vst_host.py probe <path>     print what a .vst3 file contains (used by the scan, one process per file)
    python pan_vst_host.py editor <job.json> open a plug-in's own window, play a preview through it, save its state on close
"""
import base64
import hashlib
import json
import os
import sys
import threading
import time
import traceback

import numpy as np
import pedalboard
from pedalboard import VST3Plugin
from pedalboard.io import AudioFile

SR = 44100


class _TestSine:
    """Only for Pan's own tests (PAN_VST_TEST=1): a tiny instrument, so the host can be tested without real plug-ins."""
    is_instrument, is_effect, name, manufacturer_name, category, parameters, reported_latency_samples = True, False, "Test Sine", "Pan", "Instrument", {}, 0
    raw_state = b""

    def __call__(self, msgs, duration, sample_rate, num_channels=2, reset=True, **k):
        n = int(duration * sample_rate)
        x = np.zeros(n, dtype=np.float32)
        on = {}
        for b, t in sorted(msgs, key=lambda m: m[1]):
            if b[0] & 0xF0 == 0x90 and b[2] > 0:
                on[b[1]] = (t, b[2])
            elif b[0] & 0xF0 in (0x80, 0x90) and b[1] in on:
                t0, v = on.pop(b[1])
                i0, i1 = int(t0 * sample_rate), min(n, int(t * sample_rate))
                tt = np.arange(i1 - i0) / sample_rate
                x[i0:i1] += 0.3 * v / 127 * np.sin(2 * np.pi * 440 * 2 ** ((b[1] - 69) / 12) * tt) * np.exp(-tt * 3)
        return np.vstack([x] * num_channels)


def load(path, name=None):
    if os.environ.get("PAN_VST_TEST") and path.startswith("builtin:"):
        what = path.split(":", 1)[1]
        return _TestSine() if what == "sine" else getattr(pedalboard, what)()
    return VST3Plugin(path, plugin_name=name) if name else VST3Plugin(path)


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- plug-in instances
class Slots:
    """Loaded plug-ins, one per slot (a track's instrument or one of its effects), so each keeps its own settings."""

    def __init__(self):
        self.items = {}  # slot id -> {"plugin", "key", "state_hash"}

    def get(self, slot):
        sid, path, name = slot["id"], slot["path"], slot.get("plugin") or None
        key = path + "|" + (name or "")
        it = self.items.get(sid)
        if not it or it["key"] != key:
            plugin = load(path, name)
            it = self.items[sid] = {"plugin": plugin, "key": key, "state_hash": None}
        st = slot.get("state")
        h = hashlib.md5(st.encode()).hexdigest() if st else None
        if st and h != it["state_hash"] and hasattr(it["plugin"], "raw_state"):
            try:
                it["plugin"].raw_state = base64.b64decode(st)
            except Exception as e:  # noqa: BLE001
                log("state not restored for", path, e)
            it["state_hash"] = h
        return it["plugin"]

    def drop(self, keep):
        for sid in list(self.items):
            if sid not in keep:
                self.items.pop(sid, None)


def read_wav(path):
    with AudioFile(path) as f:
        x = f.read(f.frames)
        return x, f.samplerate


def write_wav(path, x, sr):
    with AudioFile(path, "w", samplerate=sr, num_channels=x.shape[0], bit_depth=32) as f:  # 32-bit float
        f.write(x.astype(np.float32))


def to_stereo(x):
    if x.ndim == 1:
        x = x[None, :]
    if x.shape[0] == 1:
        x = np.vstack([x, x])
    return x[:2]


def midi_messages(events):
    """[[seconds, status, data1, data2], ...] -> pedalboard's (bytes, seconds) pairs"""
    out = []
    for t, st, d1, d2 in events:
        out.append((bytes([int(st) & 0xFF, int(d1) & 0x7F, int(d2) & 0x7F]), max(0.0, float(t))))
    out.sort(key=lambda m: m[1])
    return out


def render(slots, job):
    """job: {inst: slot|None, fx: [slot], events, duration, input (wav path)|None, out, tail}"""
    sr = SR
    tail = float(job.get("tail", 3))
    x = None
    if job.get("inst"):
        inst = slots.get(job["inst"])
        dur = float(job.get("duration", 1)) + tail
        x = inst(midi_messages(job.get("events") or []), duration=dur, sample_rate=sr, num_channels=2, reset=True)
    elif job.get("input"):
        x, sr = read_wav(job["input"])
        pad = np.zeros((x.shape[0], int(tail * sr)), dtype=np.float32)
        x = np.concatenate([x, pad], axis=1)
    if x is None:
        raise ValueError("nothing to render")
    x = to_stereo(np.asarray(x, dtype=np.float32))
    for slot in job.get("fx") or []:
        p = slots.get(slot)
        y = p(x, sr, reset=True)
        x = to_stereo(np.asarray(y, dtype=np.float32))
    # latency compensation: plug-ins that report a delay (look-ahead limiters…) are pulled back in time
    lat = sum(int(getattr(slots.get(s), "reported_latency_samples", 0) or 0) for s in job.get("fx") or [])
    if lat > 0:
        x = np.concatenate([x[:, lat:], np.zeros((2, lat), dtype=np.float32)], axis=1)
    # trim the silent end of the tail
    keep = int(float(job.get("duration", x.shape[1] / sr)) * sr)
    loud = np.where(np.max(np.abs(x[:, keep:]), axis=0) > 1e-4)[0] if x.shape[1] > keep else []
    end = keep + (int(loud[-1]) + 1 if len(loud) else 0)
    write_wav(job["out"], x[:, : max(1, min(x.shape[1], end))], sr)
    return {"ok": True, "out": job["out"], "latency": lat}


def serve():
    slots = Slots()
    print(json.dumps({"ready": True, "pedalboard": pedalboard.__version__}), flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        rid = msg.get("rid")
        try:
            op = msg.get("op")
            if op == "render":
                res = render(slots, msg)
            elif op == "forget":
                slots.drop(set(msg.get("keep") or []))
                res = {"ok": True}
            elif op == "ping":
                res = {"ok": True}
            else:
                res = {"error": "unknown op " + str(op)}
        except Exception as e:  # noqa: BLE001
            log(traceback.format_exc())
            res = {"error": f"{type(e).__name__}: {e}"}
        res["rid"] = rid
        print(json.dumps(res), flush=True)


# ---------------------------------------------------------------- scan
def probe(path):
    names = []
    try:
        names = VST3Plugin.get_plugin_names_for_file(path)
    except Exception:  # noqa: BLE001
        names = []
    out = []
    for n in names or [None]:
        try:
            p = VST3Plugin(path, plugin_name=n) if n else VST3Plugin(path)
            out.append({"path": path, "plugin": n or "", "name": p.name, "vendor": p.manufacturer_name, "category": p.category,
                        "instrument": bool(p.is_instrument), "effect": bool(p.is_effect), "version": getattr(p, "version", ""),
                        "params": len(p.parameters)})
        except Exception as e:  # noqa: BLE001
            out.append({"path": path, "plugin": n or "", "error": f"{type(e).__name__}: {e}"})
    print(json.dumps(out), flush=True)


# ---------------------------------------------------------------- editor window with live preview
def editor(job_path):
    job = json.load(open(job_path, encoding="utf-8"))
    slot = job["slot"]
    plugin = load(slot["path"], slot.get("plugin"))
    if slot.get("state"):
        try:
            plugin.raw_state = base64.b64decode(slot["state"])
        except Exception as e:  # noqa: BLE001
            log("state not restored", e)
    pre = [load(s["path"], s.get("plugin")) for s in job.get("before") or []]
    for s, p in zip(job.get("before") or [], pre):
        if s.get("state"):
            try:
                p.raw_state = base64.b64decode(s["state"])
            except Exception:  # noqa: BLE001
                pass
    stop = threading.Event()
    result = {"state": None, "preview": False}

    def save_state():
        try:
            result["state"] = base64.b64encode(plugin.raw_state).decode()
            json.dump(result, open(job["result"] + ".tmp", "w"))
            os.replace(job["result"] + ".tmp", job["result"])
        except Exception as e:  # noqa: BLE001
            log("state not saved", e)

    def preview():
        """Loop the track's sound (or its MIDI) through the plug-in, live, while the window is open."""
        try:
            stream = pedalboard.io.AudioStream(output_device_name=pedalboard.io.AudioStream.default_output_device_name, num_input_channels=0)
            sr = stream.sample_rate
        except Exception as e:  # noqa: BLE001
            log("no live preview:", e)
            return
        result["preview"] = True
        src = None
        if job.get("input"):
            x, xsr = read_wav(job["input"])
            if xsr != sr:      # simple resample to the sound card's rate (preview only)
                n = int(x.shape[1] * sr / xsr)
                x = np.stack([np.interp(np.linspace(0, x.shape[1] - 1, n), np.arange(x.shape[1]), ch) for ch in x]).astype(np.float32)
            src = to_stereo(x)
        chain = pre + [plugin]                       # in playing order: [instrument], effects…
        inst = chain[0] if chain[0].is_instrument and job.get("events") is not None and src is None else None
        effects = [p for p in chain if p is not inst and not p.is_instrument]
        events = [(float(t), int(st), int(d1), int(d2)) for t, st, d1, d2 in job.get("events") or []]
        loop_len = float(job.get("duration") or (src.shape[1] / sr if src is not None else 4)) + 0.5
        block = int(sr * 0.05)
        pos = 0.0
        last_save = time.time()
        with stream:
            while not stop.is_set():
                t0, t1 = pos, pos + block / sr
                if inst is not None:
                    msgs = [(bytes([st, d1, d2]), t - t0) for t, st, d1, d2 in events if t0 <= t < t1]
                    if pos == 0:
                        msgs = [(bytes([0xB0, 123, 0]), 0.0)] + msgs      # all notes off at the loop start
                    y = inst(msgs, duration=block / sr, sample_rate=sr, num_channels=2, reset=False)
                elif src is not None:
                    i0 = int(t0 * sr) % max(1, src.shape[1])
                    y = src[:, i0:i0 + block]
                    if y.shape[1] < block:
                        y = np.concatenate([y, src[:, : block - y.shape[1]]], axis=1)
                else:
                    y = np.zeros((2, block), dtype=np.float32)
                for p in effects:
                    y = to_stereo(np.asarray(p(to_stereo(np.asarray(y, dtype=np.float32)), sr, reset=False), dtype=np.float32))
                stream.write(np.ascontiguousarray(to_stereo(np.asarray(y, dtype=np.float32))), sr)
                pos = t1 if t1 < loop_len else 0.0
                if time.time() - last_save > 1.5:
                    last_save = time.time()
                    save_state()

    th = threading.Thread(target=preview, daemon=True)
    if job.get("preview", True):
        th.start()
    try:
        plugin.show_editor(stop)
    finally:
        stop.set()
        save_state()
        result["closed"] = True
        json.dump(result, open(job["result"], "w"))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "serve"
    if cmd == "probe":
        probe(sys.argv[2])
    elif cmd == "editor":
        editor(sys.argv[2])
    else:
        serve()
