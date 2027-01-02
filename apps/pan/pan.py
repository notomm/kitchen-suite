#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
Pan - procedural creature-cry + voice (TTS) synth, with sound kits.

  python pan.py                         open the app
  python pan.py serve --browser         use your normal browser instead of an app window
  python pan.py list                    list cry presets, voices and qualities
  python pan.py render dog:0.6 bird:0.4 -q frosty=0.8 --seed 7 -o pup.wav
  python pan.py say "Hello traveller!" -v robot -q ghostly=0.4 -o hello.wav
  python pan.py random -n 12 -o cries/
  python pan.py kits                    list your kits
  python pan.py export-kit "My kit" -o out_folder --rate 44100 --bits 16

Only the Python 3.9+ standard library is needed.  Build a Windows .exe with
build_exe.bat (see README.md).
"""
import argparse
import json
import os
import queue
import random
import re
import secrets
import select
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import daw_import
import exporter
import helptext
import midiwrite
import library as soundlib
import nativedlg
import presets as lib
import sfx
import sfx_presets as slib
import synth
import tts
import tts_presets as tlib

VERSION = "1.0.0-beta.13"
FROZEN = getattr(sys, "frozen", False)
BUNDLE = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))   # read-only resources
STATIC = BUNDLE / "static"


def _app_dir():
    return Path(sys.executable).parent if FROZEN else Path(__file__).resolve().parent


def _data_dir():
    """Where Pan keeps presets, kits and settings: $PAN_DATA (the desktop app sets it to %APPDATA%/Pan/PanData),
    else PanData next to the app if writable, else ~/PanData."""
    if os.environ.get("PAN_DATA"):
        return Path(os.environ["PAN_DATA"])
    here = _app_dir()
    return (here if os.access(here, os.W_OK) else Path.home()) / "PanData"


DATA = _data_dir()
PRESET_DIR = {"cry": DATA / "presets", "voice": DATA / "presets_tts", "sfx": DATA / "presets_sfx"}
KIT_DIR = DATA / "kits"
EXPORT_DIR = DATA / "exports"
SETTINGS_FILE = DATA / "settings.json"
MEDIA_DIR = KIT_DIR / "media"
STEMS_DIR = DATA / "stems"
RECOVERY = DATA / "recovery.pan"
MEDIA_RE = re.compile(r"^[a-z0-9]{6,24}\.(wav|mp3|ogg|oga|opus|flac|aif|aiff|aifc|m4a|webm|caf)$")
exporter.MEDIA_ROOT = MEDIA_DIR
SLUG = re.compile(r"[^a-z0-9_-]+")
ID_RE = re.compile(r"^[a-z0-9_-]{1,60}$")
# the suite's shared interface kit (packages/suite-core/ui), handed over by the desktop app
KITCHEN_UI = Path(os.environ['PAN_KITCHEN_UI']) if os.environ.get('PAN_KITCHEN_UI') else None
CTYPES = {".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".mjs": "application/javascript; charset=utf-8",
          ".html": "text/html; charset=utf-8", ".png": "image/png", ".ico": "image/x-icon",
          ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8", ".json": "application/json"}
KINDS = {"cry": synth, "voice": tts, "sfx": sfx}
MAX_KIT_BYTES = 8_000_000


def migrate_old_data():
    """CryForge stored presets in user_presets/ next to the app. Copy them over once."""
    for base in {_app_dir(), Path.home() / "CryForge"}:
        old = base / "user_presets"
        if old.is_dir() and not PRESET_DIR["cry"].exists():
            try:
                shutil.copytree(old, PRESET_DIR["cry"], ignore=shutil.ignore_patterns("tts"))
                if (old / "tts").is_dir():
                    shutil.copytree(old / "tts", PRESET_DIR["voice"])
            except OSError:
                pass


# ------------------------------------------------------------------ settings
class Settings:
    def __init__(self):
        self.lock = threading.Lock()
        self.d = {}
        try:
            self.d = json.loads(SETTINGS_FILE.read_text("utf-8"))
        except (OSError, ValueError):
            pass
        if not self.d.get("mcp_token"):
            self.d["mcp_token"] = secrets.token_urlsafe(24)
            self._save()

    def _save(self):
        try:
            DATA.mkdir(parents=True, exist_ok=True)
            tmp = SETTINGS_FILE.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.d, indent=1), "utf-8")
            os.replace(tmp, SETTINGS_FILE)
        except OSError:
            pass

    def public(self):
        with self.lock:
            return {k: v for k, v in self.d.items() if k != "mcp_token"}

    def get(self, k, default=None):
        with self.lock:
            return self.d.get(k, default)

    def update(self, patch):
        with self.lock:
            for k, v in patch.items():
                if k in ("mcp_token",):
                    continue
                self.d[k] = v
            self._save()

    def new_token(self):
        with self.lock:
            self.d["mcp_token"] = secrets.token_urlsafe(24)
            self._save()
            return self.d["mcp_token"]


SETTINGS = None          # created in main()
RUNTIME = {"port": 8765}


# --------------------------------------------------------------- event bus
class Bus:
    """Pushes events (kits changed, MCP calls to the page) to every open window."""
    def __init__(self):
        self.lock = threading.Lock()
        self.subs = []

    def subscribe(self):
        q = queue.Queue(maxsize=200)
        with self.lock:
            self.subs.append(q)
        return q

    def unsubscribe(self, q):
        with self.lock:
            if q in self.subs:
                self.subs.remove(q)

    def publish(self, event, data=None):
        msg = json.dumps({"event": event, "data": data})
        with self.lock:
            for q in self.subs:
                try:
                    q.put_nowait(msg)
                except queue.Full:
                    pass

    def windows(self):
        with self.lock:
            return len(self.subs)


BUS = Bus()
PENDING = {}                       # id -> {"ev": Event, "result": ...}


def ui_call(method, args=None, timeout=20):
    """Ask the open Pan window to do something (play a sound, read the current sound...)."""
    if BUS.windows() == 0:
        raise RuntimeError("No Pan window is open. Open Pan and try again.")
    cid = uuid.uuid4().hex
    slot = {"ev": threading.Event(), "result": None}
    PENDING[cid] = slot
    try:
        BUS.publish("mcp-call", {"id": cid, "method": method, "args": args or {}})
        if not slot["ev"].wait(timeout):
            raise RuntimeError("The Pan window did not answer in time.")
        res = slot["result"]
        if isinstance(res, dict) and res.get("error"):
            raise RuntimeError(res["error"])
        return res
    finally:
        PENDING.pop(cid, None)


# ------------------------------------------------------------------ libraries
def _user_presets(folder, mod):
    out = {}
    if folder.is_dir():
        for f in sorted(folder.glob("*.json")):
            try:
                d = json.loads(f.read_text("utf-8"))
                out["my:" + f.stem] = {"icon": d.get("icon", "star"), "params": lib.full_params(d.get("params"), mod),
                                       "qualities": d.get("qualities") or {}, "user": True}
            except (OSError, ValueError):
                pass
    return out


def library(kind="cry"):
    if kind == "voice":
        out = {n: {"icon": p["icon"], "params": tlib.full_params(p["params"]), "qualities": {}, "user": False}
               for n, p in tlib.PRESETS.items()}
    elif kind == "sfx":
        out = {n: {"icon": p["icon"], "params": slib.full_params(p["params"]), "qualities": {}, "user": False}
               for n, p in slib.PRESETS.items()}
    else:
        out = {n: {"icon": p["icon"], "params": lib.full_params(p["params"]), "qualities": {}, "user": False}
               for n, p in lib.PRESETS.items()}
    out.update(_user_presets(PRESET_DIR[kind], KINDS[kind]))
    return out


def _meta(kind):
    mod = KINDS[kind]
    m = {
        "sample_rate": mod.SR,
        "params": [dict(name=n, default=d, min=lo, max=hi, step=st, group=g, label=l,
                        help={"cry": helptext.CRY, "voice": helptext.VOICE, "sfx": helptext.SFX}[kind].get(n, ""),
                        doc=helptext.DOC_GROUP[kind].get(g, ""))
                   for n, d, lo, hi, st, g, l in mod.PARAMS],
        "presets": library(kind),
        "qualities": {n: {"icon": q["icon"], "desc": q["desc"]} for n, q in mod.QUALITIES.items()},
    }
    if kind == "sfx":
        m["categories"] = [{"id": c, "icon": i, "label": l} for c, i, l in sfx.CATEGORIES]
    if kind == "voice":
        m["default_text"] = tlib.DEFAULT_TEXT
        m["max_chars"] = tts.MAX_CHARS
    return m


def meta():
    return {"version": VERSION, "cry": _meta("cry"), "voice": _meta("voice"), "sfx": _meta("sfx"), "settings": SETTINGS.public(),
            "data_dir": str(DATA)}


def norm_sound(d, default_kind="cry"):
    """Canonical sound patch from anything a client / agent sends: clamped params, known qualities only."""
    d = d or {}
    kind = d.get("kind", default_kind)
    if kind == "audio":
        kit, media = str(d.get("kit") or ""), str(d.get("media") or "")
        if not ID_RE.match(kit) or not MEDIA_RE.match(media) or not media.endswith(".wav"):
            raise ValueError("bad audio sound")
        out = {"kind": "audio", "kit": kit, "media": media}
        for k in ("edit", "meta"):
            if isinstance(d.get(k), dict) and len(json.dumps(d[k])) < 60_000:
                out[k] = d[k]
        return out
    if kind == "midi":
        m = d.get("midi") or {}
        notes = []
        for n in (m.get("notes") or [])[:20000]:
            try:
                notes.append({"p": max(0, min(127, int(n["p"]))), "t": max(0.0, float(n["t"])), "d": max(0.001, float(n["d"])),
                              "v": max(0.0, min(1.0, float(n.get("v", 0.8))))})
            except (KeyError, TypeError, ValueError):
                continue
        out = {"kind": "midi", "midi": {"name": clean_name(m.get("name"), "MIDI"), "beats": max(0.25, min(4096.0, float(m.get("beats") or 4))), "notes": notes},
               "bpm": max(20.0, min(400.0, float(d.get("bpm") or 120)))}
        if isinstance(d.get("instrument"), dict) and len(json.dumps(d["instrument"])) < 60_000:
            out["instrument"] = d["instrument"]
        return out
    if kind not in KINDS:
        raise ValueError("kind must be 'cry', 'voice', 'sfx', 'audio' or 'midi'")
    mod = KINDS[kind]
    quals = {}
    for k, v in (d.get("qualities") or {}).items():
        if k in mod.QUALITIES:
            try:
                v = max(0.0, min(1.0, float(v)))
            except (TypeError, ValueError):
                continue
            if v > 0:
                quals[k] = round(v, 3)
    out = {"kind": kind, "params": lib.full_params(d.get("params"), mod), "qualities": quals,
           "seed": max(1, int(d.get("seed") or 1)) % 1_000_000_000}
    if kind == "voice":
        out["text"] = str(d.get("text") or "")[:tts.MAX_CHARS]
        out["lang"] = "it" if d.get("lang") == "it" else "en"
    return out


def blend_for(kind, mix):
    libr = library(kind)
    if kind == "sfx":
        return slib.blend(mix, libr)
    return (tlib if kind == "voice" else lib).blend(mix, libr)


def mutate_for(kind, params, amount, rng):
    if kind == "sfx":
        return slib.mutate(params, amount, rng)
    return (tlib if kind == "voice" else lib).mutate(params, amount, rng)


def random_for(kind, rng=None, category=None):
    if kind == "sfx":
        return slib.random_sfx(library("sfx"), rng, category)
    return (tlib.random_voice if kind == "voice" else lib.random_creature)(library(kind), rng)


# ---------------------------------------------------------------------- kits
def _kit_path(kid):
    if not ID_RE.match(str(kid or "")):
        raise ValueError("bad kit id")
    return KIT_DIR / f"{kid}.json"


def new_id():
    return uuid.uuid4().hex[:10]


def clean_name(s, fallback="untitled"):
    s = re.sub(r"[\x00-\x1f/\\]", "", str(s or "")).strip()[:60]
    return s or fallback


def clean_tree(nodes, depth=0, counter=None):
    counter = counter if counter is not None else [0]
    out = []
    if depth > 12:
        return out
    for n in nodes or []:
        counter[0] += 1
        if counter[0] > 3000 or not isinstance(n, dict):
            break
        nid = n.get("id") if ID_RE.match(str(n.get("id") or "")) else new_id()
        if n.get("type") == "folder":
            f = {"type": "folder", "id": nid, "name": clean_name(n.get("name"), "folder"),
                 "children": clean_tree(n.get("children"), depth + 1, counter)}
            if n.get("ignore"):
                f["ignore"] = True
            out.append(f)
        elif n.get("type") == "sound":
            try:
                snd = norm_sound(n.get("sound"))
            except (ValueError, TypeError):
                continue
            out.append({"type": "sound", "id": nid, "name": clean_name(n.get("name"), "sound"), "sound": snd})
    return out


def kit_clean(d, kid=None):
    kid = kid if kid and ID_RE.match(kid) else (d.get("id") if ID_RE.match(str(d.get("id") or "")) else new_id())
    return {"id": kid, "name": clean_name(d.get("name"), "My kit"), "root": clean_tree(d.get("root"))}


def kit_save(kit):
    KIT_DIR.mkdir(parents=True, exist_ok=True)
    kit = kit_clean(kit, kit.get("id"))
    raw = json.dumps(kit, indent=1)
    if len(raw) > MAX_KIT_BYTES:
        raise ValueError("kit is too large")
    p = _kit_path(kit["id"])
    tmp = p.with_suffix(".tmp")
    tmp.write_text(raw, "utf-8")
    os.replace(tmp, p)
    _clean_media(kit)
    return kit


def _clean_media(kit):
    """Delete audio files of a kit that no sound uses any more (only files older than 10 minutes: uploads in progress are safe)."""
    folder = MEDIA_DIR / kit["id"]
    if not folder.is_dir():
        return
    used = set()
    for _p, n in walk_sounds(kit["root"]):
        s = n["sound"]
        if s.get("kind") == "audio":
            used.add(s["media"])
            orig = (s.get("edit") or {}).get("orig")
            if isinstance(orig, str):
                used.add(orig)
    for f in folder.iterdir():
        try:
            if f.name not in used and time.time() - f.stat().st_mtime > 600:
                f.unlink()
        except OSError:
            pass

def kit_load(kid):
    p = _kit_path(kid)
    if not p.is_file():
        raise ValueError("no such kit")
    return kit_clean(json.loads(p.read_text("utf-8")), kid)


def kit_find(ref):
    """A kit by id or (case-insensitive) name."""
    ref = str(ref or "").strip()
    if ID_RE.match(ref) and _kit_path(ref).is_file():
        return kit_load(ref)
    for k in kit_list(full=True):
        if k["name"].lower() == ref.lower():
            return k
    raise ValueError(f"no kit called '{ref}'")


def kit_list(full=False):
    out = []
    if KIT_DIR.is_dir():
        for f in sorted(KIT_DIR.glob("*.json")):
            try:
                k = kit_clean(json.loads(f.read_text("utf-8")), f.stem)
            except (OSError, ValueError):
                continue
            out.append(k if full else {"id": k["id"], "name": k["name"], "sounds": count_sounds(k["root"])})
    out.sort(key=lambda k: k["name"].lower())
    return out


def count_sounds(nodes):
    return sum(1 if n["type"] == "sound" else count_sounds(n.get("children")) for n in nodes)


def walk_sounds(nodes, prefix=(), skip_ignored=False):
    for n in nodes:
        if n["type"] == "sound":
            yield prefix, n
        elif not (skip_ignored and n.get("ignore")):
            yield from walk_sounds(n["children"], prefix + (n["name"],), skip_ignored)


def kit_folder(kit, path, create=False):
    """Folder node list for a 'a/b/c' path ('' = kit root)."""
    nodes = kit["root"]
    for part in [p for p in re.split(r"[\\/]+", str(path or "")) if p.strip()]:
        part = clean_name(part)
        hit = next((n for n in nodes if n["type"] == "folder" and n["name"].lower() == part.lower()), None)
        if hit is None:
            if not create:
                raise ValueError(f"no folder '{path}' in kit '{kit['name']}'")
            hit = {"type": "folder", "id": new_id(), "name": part, "children": []}
            nodes.append(hit)
        nodes = hit["children"]
    return nodes


def export_kit_to(kit, folder, opts=None):
    """Write every sound of the kit as WAV into folder/<KitName>/..., keeping sub-folders."""
    opts = opts or {}
    root = Path(folder).expanduser() / exporter.safe_name(kit["name"], "kit")
    root.mkdir(parents=True, exist_ok=True)
    written = []
    used = set()
    for prefix, n in walk_sounds(kit["root"], skip_ignored=True):
        d = root.joinpath(*[exporter.safe_name(p, "folder") for p in prefix])
        d.mkdir(parents=True, exist_ok=True)
        stem = exporter.safe_name(n["name"])
        name, i = stem, 2
        while (d / (name + ".wav")).as_posix().lower() in used:
            name, i = f"{stem} ({i})", i + 1
        used.add((d / (name + ".wav")).as_posix().lower())
        if n["sound"]["kind"] == "midi":           # MIDI is played by the Pan window; here it is written as a .mid file
            m = n["sound"]
            (d / (name + ".mid")).write_bytes(midiwrite.write_mid(m["midi"]["notes"], m.get("bpm", 120), n["name"], (m.get("instrument") or {}).get("type") == "drums"))
            written.append(str((d / (name + ".mid")).relative_to(root.parent)))
            continue
        x, sr = exporter.render_patch(n["sound"])
        x, sr = exporter.process(x, sr, {"sample_rate": opts.get("sample_rate", 0), "normalize": opts.get("normalize", True),
                                         "trim": opts.get("trim", False)})
        (d / (name + ".wav")).write_bytes(exporter.wav_bytes(x, sr, int(opts.get("bits", 16))))
        written.append(str((d / (name + ".wav")).relative_to(root.parent)))
    return str(root), written


# --------------------------------------------------------------- app lifetime
class Presence:
    """Counts open app windows (each holds an event-stream connection)."""
    def __init__(self):
        self.lock = threading.Lock()
        self.count = 0
        self.seen = False
        self.zero_since = time.time()

    def enter(self):
        with self.lock:
            self.count += 1
            self.seen = True

    def leave(self):
        with self.lock:
            self.count -= 1
            if self.count <= 0:
                self.count = 0
                self.zero_since = time.time()


PRESENCE = Presence()


def watchdog(grace=8.0):
    while True:
        time.sleep(1.0)
        with PRESENCE.lock:
            gone = PRESENCE.seen and PRESENCE.count == 0 and time.time() - PRESENCE.zero_since > grace
        if gone:
            os._exit(0)


# ------------------------------------------------------------------ MCP server
import pan_mcp_tools
import pan_vst  # noqa: E402

pan_mcp_tools.bind(sys.modules[__name__])      # the tool code calls back into this module


# ------------------------------------------------------------------ projects (.pan files)
def default_project_dir():
    docs = Path.home() / "Documents"
    return (docs if docs.is_dir() else Path.home()) / "Pan Projects"


def _check_pan_path(p):
    p = Path(str(p or "")).expanduser()
    if p.suffix.lower() != ".pan" or not p.is_absolute():
        raise ValueError("Pan project files must be absolute paths ending in .pan")
    return p


def add_recent(path):
    rec = [r for r in (SETTINGS.get("recent_projects") or []) if r != str(path)]
    SETTINGS.update({"recent_projects": [str(path)] + rec[:11], "last_project_dir": str(Path(path).parent)})


def r_startup(h, a):
    rec = []
    for p in SETTINGS.get("recent_projects") or []:
        q = Path(p)
        try:
            rec.append({"path": p, "name": q.stem, "dir": str(q.parent), "exists": q.is_file(), "time": q.stat().st_mtime if q.is_file() else 0})
        except OSError:
            pass
    recovery = None
    meta = DATA / "recovery.json"
    if RECOVERY.is_file() and meta.is_file():
        try:
            recovery = json.loads(meta.read_text("utf-8"))
        except ValueError:
            pass
    open_path = RUNTIME.pop("open", None)
    h._json({"recent": rec, "recovery": recovery, "open": open_path, "default_dir": str(default_project_dir()),
             "dialogs": sys.platform in ("win32", "darwin") or bool(shutil.which("zenity") or shutil.which("kdialog")),
             "demucs": demucs_cmd(check_only=True) is not None})


def r_dialog(h, b):
    save = b.get("mode") == "save"
    folder = b.get("dir") or SETTINGS.get("last_project_dir") or str(default_project_dir())
    if save:
        Path(folder).mkdir(parents=True, exist_ok=True)
    filters = [(str(f[0]), [re.sub(r"[^a-z0-9]", "", str(e).lower()) for e in f[1]]) for f in (b.get("filters") or [["Pan project", ["pan"]]])]
    res = nativedlg.ask(save, str(b.get("title") or ("Save Pan project" if save else "Open")), str(b.get("name") or ""), folder, filters)
    if res is None:
        return h._json({"unsupported": True, "default_dir": folder})
    if save and res and not Path(res).suffix and filters:
        res += "." + filters[0][1][0]
    h._json({"path": res, "cancel": not res})


def r_project_write(h, a):
    p = _check_pan_path(a.get("path"))
    data = h._raw()
    if data[:4] != b"PK\x03\x04":
        raise ValueError("not a Pan project")
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, p)
    add_recent(p)
    for f in (RECOVERY, DATA / "recovery.json"):
        try:
            f.unlink()
        except OSError:
            pass
    h._json({"ok": True, "path": str(p), "size": len(data)})


def r_project_read(h, b):
    p = _check_pan_path(b.get("path"))
    if not p.is_file():
        return h._json({"error": f"{p.name} was moved or deleted"}, 404)
    add_recent(p)
    h._send(200, p.read_bytes(), "application/zip")


def r_recovery_write(h, a):
    data = h._raw()
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = RECOVERY.with_suffix(".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, RECOVERY)
    (DATA / "recovery.json").write_text(json.dumps({"name": a.get("name", "Untitled"), "path": a.get("path") or None,
                                                     "time": time.time()}), "utf-8")
    h._json({"ok": True})


def r_recovery_read(h, a):
    if not RECOVERY.is_file():
        return h._json({"error": "no recovery"}, 404)
    h._send(200, RECOVERY.read_bytes(), "application/zip")


def r_recovery_clear(h, b):
    for f in (RECOVERY, DATA / "recovery.json"):
        try:
            f.unlink()
        except OSError:
            pass
    h._json({"ok": True})


def r_recent_remove(h, b):
    SETTINGS.update({"recent_projects": [r for r in (SETTINGS.get("recent_projects") or []) if r != b.get("path")]})
    h._json({"ok": True})


# ------------------------------------------------------------------ online sound libraries
def r_lib_search(h, a):
    src, q = a.get("src", "freesound"), a.get("q", "").strip()[:120]
    if not q:
        return h._json({"results": [], "next": False})
    try:
        if src == "commons":
            res = soundlib.search_commons(q, int(a.get("page") or 1))
        else:
            res = soundlib.search_freesound(q, int(a.get("page") or 1), SETTINGS.get("freesound_key") or "",
                                            a.get("cc0") == "1", float(a.get("maxdur") or 0))
        h._json(res)
    except PermissionError:
        h._json({"error": "freesound-key"}, 401)
    except urllib.error.HTTPError as e:
        h._json({"error": "freesound-key" if e.code in (401, 403) and src != "commons" else f"The library answered {e.code}"}, 502)
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        h._json({"error": f"Can't reach the library (are you online?) - {getattr(e, 'reason', e)}"}, 502)


def r_lib_fetch(h, a):
    try:
        data, ctype = soundlib.fetch(a.get("url", ""))
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        return h._json({"error": f"Download failed: {getattr(e, 'reason', e)}"}, 502)
    h._send(200, data, ctype)


# ------------------------------------------------------------------ DAW import
def r_import_als(h, a):
    h._json(daw_import.parse_als(h._raw(300_000_000)))


def r_import_apple(h, b):
    import base64
    plists = {}
    for k, v in (b.get("plists") or {}).items():
        try:
            plists[str(k)] = base64.b64decode(v)
        except ValueError:
            pass
    fmt = "GarageBand" if b.get("format") == "band" else "Logic Pro"
    h._json(daw_import.parse_apple(fmt, [str(f) for f in (b.get("files") or [])][:20000], plists))


# ------------------------------------------------------------------ stems (optional Demucs)
_DEMUCS = {}


def demucs_cmd(check_only=False):
    """Command that runs Demucs (high quality AI stem splitter) if the user installed it, else None."""
    if "cmd" in _DEMUCS:
        return _DEMUCS["cmd"]
    if check_only:                     # don't block: look in the background, answer next time
        if "checking" not in _DEMUCS:
            _DEMUCS["checking"] = True
            threading.Thread(target=demucs_cmd, daemon=True).start()
        return None
    cmd = None
    pylib = DATA / "pylib"
    if (pylib / "demucs").is_dir() and not FROZEN:      # installed by Pan itself (Sound → Split stems → install)
        cmd = [sys.executable, "-m", "demucs"]
    elif shutil.which("demucs"):
        cmd = [shutil.which("demucs")]
    else:
        flags = 0x08000000 if sys.platform == "win32" else 0
        for py in ("py", "python", "python3"):
            exe = shutil.which(py)
            if not exe or (FROZEN and Path(exe).resolve() == Path(sys.executable).resolve()):
                continue
            try:
                r = subprocess.run([exe, "-c", "import demucs"], capture_output=True, timeout=25, creationflags=flags)
                if r.returncode == 0:
                    cmd = [exe, "-m", "demucs"]
                    break
            except (OSError, subprocess.TimeoutExpired):
                continue
    _DEMUCS["cmd"] = cmd
    return cmd


_INSTALL = {"state": "idle", "log": "", "pct": 0}
DEMUCS_PKGS = ["demucs==4.0.1", "torch<2.9", "torchaudio<2.9", "soundfile"]


def _demucs_env():
    env = dict(os.environ)
    pylib = str(DATA / "pylib")
    env["PYTHONPATH"] = pylib + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    env["PYTHONIOENCODING"] = "utf-8"
    return env


def _install_demucs():
    _INSTALL.update(state="running", log="Starting…", pct=2)
    flags = 0x08000000 if sys.platform == "win32" else 0
    try:
        target = DATA / "pylib"
        target.mkdir(parents=True, exist_ok=True)
        if FROZEN:
            raise RuntimeError("this build of Pan has no Python of its own; use the desktop app or install Demucs with pip")
        p = subprocess.Popen([sys.executable, "-m", "pip", "install", "--upgrade", "--no-warn-script-location", "--disable-pip-version-check",
                              "--target", str(target)] + DEMUCS_PKGS, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             text=True, encoding="utf-8", errors="replace", creationflags=flags, env=_demucs_env())
        steps = 0
        for line in p.stdout:
            line = line.strip()
            if not line:
                continue
            if line.startswith(("Collecting", "Downloading", "Installing", "Successfully")):
                steps += 1
                _INSTALL["pct"] = min(95, 2 + steps * 3)
            _INSTALL["log"] = line[-200:]
        if p.wait() != 0:
            raise RuntimeError(_INSTALL["log"])
        _DEMUCS.pop("cmd", None)
        _DEMUCS.pop("checking", None)
        if not (target / "demucs").is_dir():
            raise RuntimeError("pip finished but Demucs was not found")
        _DEMUCS["cmd"] = [sys.executable, "-m", "demucs"]
        _INSTALL.update(state="done", log="Demucs is installed.", pct=100)
    except Exception as e:  # noqa: BLE001
        _INSTALL.update(state="error", log=str(e)[-400:])


def r_stems_install(h, a):
    if _INSTALL["state"] != "running":
        threading.Thread(target=_install_demucs, daemon=True).start()
        _INSTALL.update(state="running", log="Starting…", pct=1)
    h._json(dict(_INSTALL))


def r_stems_install_status(h, a):
    h._json(dict(_INSTALL, installed=bool(demucs_cmd(check_only=True)), can_install=not FROZEN))


def r_stems_demucs(h, a):
    cmd = demucs_cmd()
    if not cmd:
        return h._json({"error": "Demucs is not installed. Pan used its built-in splitter instead."}, 404)
    job = uuid.uuid4().hex[:12]
    d = STEMS_DIR / job
    d.mkdir(parents=True, exist_ok=True)
    src = d / "input.wav"
    src.write_bytes(h._raw())
    flags = 0x08000000 if sys.platform == "win32" else 0
    r = subprocess.run(cmd + ["-n", a.get("model") or "htdemucs", "-o", str(d / "out"), str(src)], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=3600, creationflags=flags, env=_demucs_env())
    found = {f.stem: f for f in (d / "out").rglob("*.wav")} if (d / "out").is_dir() else {}
    if r.returncode != 0 or not found:
        return h._json({"error": "Demucs failed: " + (r.stderr or r.stdout or "")[-400:]}, 500)
    h._json({"job": job, "stems": {k: f"/api/stems/file?job={job}&n={k}" for k in found if k in ("drums", "bass", "vocals", "other")}})


def r_stems_file(h, a):
    job, n = str(a.get("job", "")), str(a.get("n", ""))
    if not re.fullmatch(r"[a-f0-9]{12}", job) or n not in ("drums", "bass", "vocals", "other"):
        raise ValueError("bad stem")
    hit = next((STEMS_DIR / job).rglob(n + ".wav"), None)
    if not hit:
        return h._send(404, b"not found", "text/plain")
    h._send(200, hit.read_bytes(), "audio/wav")


# ------------------------------------------------------------------ kit audio files
def r_media_put(h, a):
    kid = str(a.get("kit", ""))
    ext = re.sub(r"[^a-z0-9]", "", str(a.get("ext") or "wav").lower())[:5]
    if not ID_RE.match(kid) or not _kit_path(kid).is_file():
        raise ValueError("no such kit")
    name = uuid.uuid4().hex[:16] + "." + ext
    if not MEDIA_RE.match(name):
        raise ValueError("unsupported audio type")
    folder = MEDIA_DIR / kid
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(h._raw(500_000_000))
    h._json({"media": name})


def r_media_get(h, a):
    kid, m = str(a.get("kit", "")), str(a.get("m", ""))
    if not ID_RE.match(kid) or not MEDIA_RE.match(m):
        raise ValueError("bad media")
    f = MEDIA_DIR / kid / m
    if not f.is_file():
        return h._send(404, b"not found", "text/plain")
    h._send(200, f.read_bytes(), "application/octet-stream")


def r_kit_pack(h, a):
    import io
    import zipfile
    kit = kit_load(a.get("id"))
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_STORED) as z:
        z.writestr("kit.json", json.dumps(kit))
        folder = MEDIA_DIR / kit["id"]
        if folder.is_dir():
            for f in folder.iterdir():
                if MEDIA_RE.match(f.name):
                    z.write(f, "media/" + f.name)
    h._send(200, b.getvalue(), "application/zip")


def r_kit_unpack(h, a):
    import io
    import zipfile
    z = zipfile.ZipFile(io.BytesIO(h._raw(1_500_000_000)))
    kit = json.loads(z.read("kit.json"))
    kit = kit_clean(kit, kit.get("id"))
    folder = MEDIA_DIR / kit["id"]
    folder.mkdir(parents=True, exist_ok=True)
    for name in z.namelist():
        base = name.rsplit("/", 1)[-1]
        if name.startswith("media/") and MEDIA_RE.match(base):
            (folder / base).write_bytes(z.read(name))
    kit_save(kit)
    BUS.publish("kits")
    h._json({"id": kit["id"], "name": kit["name"]})


# ------------------------------------------------------------------ ElevenLabs add-on
import eleven  # noqa: E402


def _eleven_key():
    if not SETTINGS.get("addon_eleven"):
        raise PermissionError("Turn on the ElevenLabs add-on in Preferences ▸ Add-ons first.")
    k = SETTINGS.get("eleven_key") or ""
    if not k:
        raise PermissionError("Paste your ElevenLabs API key in Preferences ▸ Add-ons.")
    return k


def _eleven(h, fn):
    try:
        res = fn()
    except PermissionError as e:
        return h._json({"error": str(e)}, 401)
    except (RuntimeError, OSError) as e:
        return h._json({"error": str(e) if isinstance(e, RuntimeError) else f"Can't reach ElevenLabs (are you online?): {e}"}, 502)
    if isinstance(res, (bytes, bytearray)):
        return h._send(200, bytes(res), "audio/mpeg")
    h._json(res)


def r_eleven_voices(h, a):
    _eleven(h, lambda: {"voices": eleven.voices(_eleven_key())})


def r_eleven_tts(h, b):
    _eleven(h, lambda: eleven.tts(_eleven_key(), str(b.get("voice") or ""), str(b.get("text") or ""), str(b.get("model") or "eleven_multilingual_v2"),
                                  b.get("stability"), b.get("similarity")))


def r_eleven_sfx(h, b):
    _eleven(h, lambda: eleven.sfx(_eleven_key(), str(b.get("text") or ""), b.get("duration"), b.get("influence", 0.3), bool(b.get("loop"))))


# ------------------------------------------------------------------ plugins (PanData/plugins/*.js)
PLUGIN_DIR = DATA / "plugins"
PLUGIN_RE = re.compile(r"^[A-Za-z0-9_-]{1,60}$")


def _plugin_meta(f):
    head = f.read_text("utf-8", "replace")[:4000]
    m = re.search(r"@pan-plugin\s+(\{.*?\})\s*$", head, re.M)
    meta = {}
    if m:
        try:
            meta = json.loads(m.group(1))
        except ValueError:
            pass
    return {"id": f.stem, "name": str(meta.get("name") or f.stem)[:60], "version": str(meta.get("version") or "")[:20],
            "description": str(meta.get("description") or "")[:300], "author": str(meta.get("author") or "")[:60],
            "enabled": f.stem in (SETTINGS.get("plugins_enabled") or [])}


def r_plugins(h, a):
    out = [_plugin_meta(f) for f in sorted(PLUGIN_DIR.glob("*.js"))] if PLUGIN_DIR.is_dir() else []
    h._json({"plugins": out, "folder": str(PLUGIN_DIR)})


def r_plugin_file(h, a):
    pid = str(a.get("id", ""))
    f = PLUGIN_DIR / (pid + ".js")
    if not PLUGIN_RE.match(pid) or not f.is_file():
        return h._send(404, b"not found", "text/plain")
    h._send(200, f.read_bytes(), "application/javascript; charset=utf-8")


def r_plugin_install(h, a):
    name = re.sub(r"\.m?js$", "", str(a.get("name") or "plugin"))
    pid = re.sub(r"[^A-Za-z0-9_-]+", "-", name).strip("-")[:60] or "plugin"
    data = h._raw(2_000_000)
    PLUGIN_DIR.mkdir(parents=True, exist_ok=True)
    (PLUGIN_DIR / (pid + ".js")).write_bytes(data)
    h._json(_plugin_meta(PLUGIN_DIR / (pid + ".js")))


def r_plugin_remove(h, b):
    pid = str(b.get("id", ""))
    if PLUGIN_RE.match(pid):
        try:
            (PLUGIN_DIR / (pid + ".js")).unlink()
        except OSError:
            pass
        SETTINGS.update({"plugins_enabled": [p for p in (SETTINGS.get("plugins_enabled") or []) if p != pid]})
    h._json({"ok": True})


RAW_POST = {"/api/kit/unpack": r_kit_unpack, "/api/plugins/install": r_plugin_install, "/api/project/write": r_project_write, "/api/project/recovery": r_recovery_write, "/api/import/als": r_import_als,
            "/api/stems/demucs": r_stems_demucs, "/api/stems/install": r_stems_install, "/api/kit/media": r_media_put}
JSON_POST = {"/api/eleven/tts": r_eleven_tts, "/api/eleven/sfx": r_eleven_sfx, "/api/plugins/remove": r_plugin_remove, "/api/dialog": r_dialog, "/api/project/read": r_project_read, "/api/project/recovery/clear": r_recovery_clear,
             "/api/recent/remove": r_recent_remove, "/api/import/apple": r_import_apple}
JSON_GET = {"/api/stems/install/status": r_stems_install_status, "/api/kit/pack": r_kit_pack, "/api/eleven/voices": r_eleven_voices, "/api/plugins": r_plugins, "/api/plugins/file": r_plugin_file, "/api/startup": r_startup, "/api/project/recovery": r_recovery_read, "/api/library/search": r_lib_search,
            "/api/library/fetch": r_lib_fetch, "/api/stems/file": r_stems_file, "/api/kit/media": r_media_get}
pan_vst.init(DATA, FROZEN)
RAW_POST.update(pan_vst.RAW_POST)
JSON_GET.update(pan_vst.JSON_GET)


# --------------------------------------------------------------------- server
LOOPBACK = {"127.0.0.1", "localhost", "[::1]", "::1"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, code=200):
        self._send(code, json.dumps(obj).encode("utf-8"), "application/json")

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 20_000_000:
            raise ValueError("request too large")
        return json.loads(self.rfile.read(n) or b"{}")

    def _raw(self, limit=2_000_000_000):
        n = int(self.headers.get("Content-Length") or 0)
        if n > limit:
            raise ValueError("file too large")
        chunks, left = [], n
        while left > 0:
            c = self.rfile.read(min(left, 1 << 20))
            if not c:
                break
            chunks.append(c)
            left -= len(c)
        return b"".join(chunks)

    def _guard(self):
        """Only this computer's own pages may talk to Pan (blocks DNS-rebinding and cross-site requests)."""
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0] if not (self.headers.get("Host") or "").startswith("[") \
            else (self.headers.get("Host") or "").split("]")[0] + "]"
        if RUNTIME.get("loopback", True) and host.lower() not in LOOPBACK:
            self._send(403, b"forbidden host", "text/plain")
            return False
        origin = self.headers.get("Origin")
        if origin and origin != "null":
            oh = origin.split("://", 1)[-1]
            if oh != self.headers.get("Host"):
                self._send(403, b"forbidden origin", "text/plain")
                return False
        return True

    def _events(self):
        """Server-sent events: stays open while a window is open; carries pushed events."""
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        PRESENCE.enter()
        q = BUS.subscribe()
        try:
            self.wfile.write(b"retry: 1500\n\n")
            self.wfile.flush()
            last = time.time()
            while True:
                r, _, _ = select.select([self.connection], [], [], 0.5)
                if r and not self.connection.recv(1024):
                    break
                try:
                    while True:
                        self.wfile.write(b"data: " + q.get_nowait().encode("utf-8") + b"\n\n")
                        self.wfile.flush()
                        last = time.time()
                except queue.Empty:
                    pass
                if time.time() - last > 10:
                    self.wfile.write(b": keepalive\n\n")
                    self.wfile.flush()
                    last = time.time()
        except (OSError, ValueError):
            pass
        finally:
            BUS.unsubscribe(q)
            PRESENCE.leave()

    def _static(self, rel, extra_headers=None, root=None):
        parts = rel.split("/")
        if (not rel or any(not re.fullmatch(r"[A-Za-z0-9_.-]+", p) or p.startswith(".") for p in parts)):
            return self._send(404, b"not found", "text/plain")
        f = (root or STATIC).joinpath(*parts)
        if f.is_file():
            self._send(200, f.read_bytes(), CTYPES.get(f.suffix, "application/octet-stream"))
        else:
            self._send(404, b"not found", "text/plain")

    def do_GET(self):
        if not self._guard():
            return
        path, _, qs = self.path.partition("?")
        args = {k: urllib.parse.unquote_plus(v) for k, v in (p.split("=", 1) for p in qs.split("&") if "=" in p)}
        try:
            if path in JSON_GET:
                return JSON_GET[path](self, args)
            if path in ("/", "/index.html"):
                self._static("index.html")
            elif path in ("/docs", "/docs.html"):
                self._static("docs.html")
            elif path.startswith("/static/"):
                self._static(path[8:])
            elif path.startswith("/kitchen-ui/") and KITCHEN_UI:
                self._static(path[12:], root=KITCHEN_UI)   # the suite's shared interface kit (packages/suite-core/ui)
            elif path == "/api/ping":
                self._json({"app": "pan", "version": VERSION})
            elif path == "/api/events":
                self._events()
            elif path == "/api/meta":
                self._json(meta())
            elif path == "/api/random":
                k = args.get("kind") if args.get("kind") in KINDS else "cry"
                self._json(random_for(k, None, args.get("cat")))
            elif path == "/api/kits":
                self._json({"kits": kit_list()})
            elif path == "/api/kit":
                self._json(kit_load(args.get("id")))
            elif path == "/api/mcp/info":
                self._json(mcp_info())
            else:
                self._send(404, b"not found", "text/plain")
        except ValueError as e:
            self._json({"error": str(e)}, 400)
        except Exception as e:
            self._json({"error": str(e)}, 500)

    def do_POST(self):
        if not self._guard():
            return
        path, _, qs = self.path.partition("?")
        args = {k: urllib.parse.unquote_plus(v) for k, v in (p.split("=", 1) for p in qs.split("&") if "=" in p)}
        try:
            if path == "/mcp":
                return pan_mcp_tools.handle_http(self)
            if path in RAW_POST:
                return RAW_POST[path](self, args)
            body = self._body()
            if path == "/api/render":
                s = norm_sound(body)
                x, sr = exporter.render_patch(s)
                hdr = {}
                if s["kind"] == "voice":
                    ph = tts.preview(s["text"], s["lang"], tts.apply_qualities(s["params"], s["qualities"]))[:900]
                    hdr["X-Phonemes"] = ph.encode("ascii", "replace").decode()
                self._send(200, exporter.wav_bytes(x, sr, 16), "audio/wav", hdr)
            elif path == "/api/export/render":
                s = norm_sound(body.get("sound"))
                o = body.get("options") or {}
                x, sr = exporter.render_patch(s)
                x, sr = exporter.process(x, sr, o)
                self._send(200, exporter.wav_bytes(x, sr, int(o.get("bits", 16))), "audio/wav")
            elif path == "/api/blend":
                self._json(blend_for(body.get("kind", "cry"), body.get("mix") or {}))
            elif path == "/api/mutate":
                rng = random.Random(body.get("seed"))
                kind = body.get("kind", "cry")
                self._json({"params": mutate_for(kind, body.get("params") or {}, float(body.get("amount", 0.3)), rng)})
            elif path == "/api/preset/save":
                kind = body.get("kind") if body.get("kind") in KINDS else "cry"
                name = SLUG.sub("-", str(body.get("name", "")).lower()).strip("-")[:40]
                if not name:
                    return self._json({"error": "bad name"}, 400)
                PRESET_DIR[kind].mkdir(parents=True, exist_ok=True)
                (PRESET_DIR[kind] / f"{name}.json").write_text(json.dumps({
                    "icon": str(body.get("icon") or "star")[:40],
                    "params": lib.full_params(body.get("params"), KINDS[kind]),
                    "qualities": norm_sound({"kind": kind, "qualities": body.get("qualities")})["qualities"]}, indent=2), "utf-8")
                self._json({"ok": True, "name": "my:" + name})
            elif path == "/api/preset/delete":
                kind = body.get("kind") if body.get("kind") in KINDS else "cry"
                name = SLUG.sub("", str(body.get("name", "")).removeprefix("my:"))
                f = PRESET_DIR[kind] / f"{name}.json"
                if name and f.is_file():
                    f.unlink()
                self._json({"ok": True})
            elif path == "/api/settings":
                if not isinstance(body, dict):
                    raise ValueError("bad settings")
                SETTINGS.update({k: v for k, v in body.items() if re.fullmatch(r"[a-z_]{1,30}", k)})
                self._json({"ok": True, "settings": SETTINGS.public()})
            elif path == "/api/kit/save":
                kit = kit_save(body)
                BUS.publish("kits")
                self._json(kit)
            elif path == "/api/kit/new":
                kit = kit_save({"name": body.get("name") or "My kit", "root": []})
                BUS.publish("kits")
                self._json(kit)
            elif path == "/api/kit/delete":
                p = _kit_path(body.get("id"))
                if p.is_file():
                    p.unlink()
                shutil.rmtree(MEDIA_DIR / body.get("id"), ignore_errors=True)
                BUS.publish("kits")
                self._json({"ok": True})
            elif path in JSON_POST:
                return JSON_POST[path](self, body)
            elif path == "/api/mcp/set":
                SETTINGS.update({"mcp_enabled": bool(body.get("enabled"))})
                if body.get("new_token"):
                    SETTINGS.new_token()
                write_mcp_file()
                self._json(mcp_info())
            elif path == "/api/mcp/result":
                slot = PENDING.get(str(body.get("id")))
                if slot:
                    slot["result"] = body.get("result")
                    slot["ev"].set()
                self._json({"ok": True})
            else:
                self._send(404, b"not found", "text/plain")
        except ValueError as e:
            self._json({"error": str(e)}, 400)
        except Exception as e:  # report errors to the UI instead of crashing
            self._json({"error": str(e)}, 500)


def mcp_info():
    port = RUNTIME["port"]
    token = SETTINGS.get("mcp_token")
    url = f"http://127.0.0.1:{port}/mcp"
    shim = str(_app_dir() / "pan_mcp.py")
    return {
        "enabled": bool(SETTINGS.get("mcp_enabled", False)),
        "port": port, "url": url, "token": token,
        "command": f'claude mcp add --transport http --scope user pan {url} --header "Authorization: Bearer {token}"',
        "desktop_config": {"mcpServers": {"pan": {"command": "python", "args": [shim]}}},
        "shim": shim, "config_file": str(DATA / "mcp.json"),
    }


def write_mcp_file():
    """Lets the optional stdio shim (pan_mcp.py, for Claude Desktop) find the running app."""
    try:
        DATA.mkdir(parents=True, exist_ok=True)
        (DATA / "mcp.json").write_text(json.dumps({"url": f"http://127.0.0.1:{RUNTIME['port']}/mcp",
                                                   "token": SETTINGS.get("mcp_token"),
                                                   "enabled": bool(SETTINGS.get("mcp_enabled", False))}), "utf-8")
    except OSError:
        pass


# --------------------------------------------------------------- app window
def _app_window_cmd(url):
    """Edge/Chrome in chromeless 'app' mode = a native-looking window, no install needed."""
    size = ["--window-size=1500,950"]
    cands = []
    if sys.platform == "win32":
        for env in ("ProgramFiles(x86)", "ProgramFiles", "LocalAppData"):
            base = os.environ.get(env)
            if base:
                cands += [Path(base) / "Microsoft/Edge/Application/msedge.exe",
                          Path(base) / "Google/Chrome/Application/chrome.exe",
                          Path(base) / "BraveSoftware/Brave-Browser/Application/brave.exe"]
    elif sys.platform == "darwin":
        for app in ("Microsoft Edge", "Google Chrome", "Brave Browser"):
            cands.append(Path(f"/Applications/{app}.app/Contents/MacOS/{app}"))
    else:
        cands += [Path(p) for n in ("microsoft-edge", "google-chrome", "chromium", "chromium-browser", "brave-browser")
                  if (p := shutil.which(n))]
    for c in cands:
        if c.is_file():
            return [str(c), f"--app={url}"] + size
    return None


def open_window(url, use_browser):
    if not use_browser:
        cmd = _app_window_cmd(url)
        if cmd:
            try:
                subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return
            except OSError:
                pass
    webbrowser.open(url)


def _already_running(port):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping", timeout=0.6) as r:
            return json.loads(r.read()).get("app") == "pan"
    except Exception:
        return False


def cmd_serve(a):
    global SETTINGS
    if a.electron:            # started by the desktop app (Electron): it owns the window; we quit when it goes away
        a.no_browser = True
    frozen_default = FROZEN and not a.dev and not a.electron
    use_browser = a.browser or (not FROZEN and not a.window)
    auto_exit = a.auto_exit or frozen_default or (a.window and not a.keep_alive)
    q = ("?open=" + urllib.parse.quote(str(Path(a.file).resolve()))) if a.file else ""
    if not a.electron and _already_running(a.port):
        print(f"Pan is already running on port {a.port}; opening a window.")
        if not a.no_browser:
            open_window(f"http://127.0.0.1:{a.port}/{q}", use_browser)
        return
    if a.file:
        RUNTIME["open"] = str(Path(a.file).resolve())
    migrate_old_data()
    SETTINGS = Settings()
    srv, port = None, a.port
    for p in range(a.port, a.port + 20):
        try:
            srv = ThreadingHTTPServer((a.host, p), Handler)
            srv.daemon_threads = True
            port = srv.server_address[1]
            break
        except OSError:
            continue
    if srv is None:
        sys.exit(f"Could not open a port near {a.port}")
    RUNTIME["port"] = port
    RUNTIME["loopback"] = a.host in ("127.0.0.1", "localhost", "::1")
    write_mcp_file()
    url = f"http://{'localhost' if a.host in ('0.0.0.0', '') else a.host}:{port}/"
    print(f"Pan running at {url}  (Ctrl+C to stop)")
    if a.electron:
        RUNTIME["electron"] = True
        print("PAN_READY " + url, flush=True)

        def _parent_gone():          # the desktop app closes our stdin when it quits (or crashes)
            try:
                while sys.stdin.read(1):
                    pass
            except Exception:
                pass
            pan_vst.stop_all()
            os._exit(0)
        threading.Thread(target=_parent_gone, daemon=True).start()
    if auto_exit:
        threading.Thread(target=watchdog, daemon=True).start()
    if not a.no_browser:
        threading.Timer(0.5, lambda: open_window(url, use_browser)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nbye!")


# ----------------------------------------------------------------------- CLI
def _cli_init():
    global SETTINGS
    migrate_old_data()
    SETTINGS = Settings()


def _parse_quals(items):
    q = {}
    for it in items or []:
        name, _, amt = it.partition("=")
        q[name.strip()] = float(amt) if amt else 0.7
    return q


def _parse_mix(tokens, libr, what):
    mix = {}
    for tok in tokens:
        name, _, w = tok.partition(":")
        if name not in libr:
            sys.exit(f"unknown {what} '{name}'. Try: python pan.py list")
        mix[name] = float(w) if w else 1.0
    return mix


def cmd_render(a):
    _cli_init()
    libr = library("cry")
    mix = _parse_mix(a.presets, libr, "preset")
    b = lib.blend(mix, libr)
    quals = {**b["qualities"], **_parse_quals(a.quality)}
    params = b["params"]
    if a.mutate:
        params = lib.mutate(params, a.mutate, random.Random(a.seed))
    out = Path(a.output or ("_".join(mix) + ".wav"))
    out.write_bytes(synth.render_wav(params, quals, a.seed))
    print(f"wrote {out}")


def cmd_say(a):
    _cli_init()
    libr = library("voice")
    mix = _parse_mix(a.voice or ["narrator"], libr, "voice")
    b = tlib.blend(mix, libr)
    quals = {**b["qualities"], **_parse_quals(a.quality)}
    params = b["params"]
    if a.mutate:
        params = tlib.mutate(params, a.mutate, random.Random(a.seed))
    out = Path(a.output or "speech.wav")
    try:
        out.write_bytes(tts.render_wav(params, quals, a.text, a.lang, a.seed))
    except ValueError as e:
        sys.exit(str(e))
    print(f"wrote {out}")


def cmd_random(a):
    _cli_init()
    out = Path(a.output)
    out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(a.seed)
    libr = library("cry")
    for i in range(a.n):
        c = lib.random_creature(libr, rng)
        stem = f"{i + 1:03d}_" + re.sub(r"[^a-z0-9]+", "-", c["label"].lower()).strip("-")
        (out / f"{stem}.wav").write_bytes(synth.render_wav(c["params"], c["qualities"], c["seed"]))
        (out / f"{stem}.json").write_text(json.dumps(c, indent=2), "utf-8")
        print(f"  {stem}.wav")
    print(f"done: {a.n} cries in {out}/")


def cmd_kits(_a):
    _cli_init()
    ks = kit_list()
    if not ks:
        print("no kits yet - create one in the app (Kits tab)")
    for k in ks:
        print(f"  {k['name']:<30} {k['sounds']} sounds   [{k['id']}]")


def cmd_export_kit(a):
    _cli_init()
    try:
        kit = kit_find(a.kit)
    except ValueError as e:
        sys.exit(str(e))
    root, files = export_kit_to(kit, a.output, {"sample_rate": a.rate, "bits": a.bits, "normalize": not a.no_normalize,
                                                "trim": a.trim})
    for f in files:
        print("  " + f)
    print(f"exported {len(files)} sounds to {root}")


def cmd_list(_a):
    _cli_init()
    print("Cry presets:")
    for n, p in library("cry").items():
        print(f"  {n}")
    print("\nCry qualities:")
    for n, q in synth.QUALITIES.items():
        print(f"  {n:<10} {q['desc']}")
    print("\nVoices (TTS):")
    for n, p in library("voice").items():
        print(f"  {n}")
    print("\nVoice qualities:")
    for n, q in tts.QUALITIES.items():
        print(f"  {n:<10} {q['desc']}")


def main():
    ap = argparse.ArgumentParser(description="Pan - procedural creature cry + voice synth with sound kits")
    sub = ap.add_subparsers(dest="cmd")
    s = sub.add_parser("serve", help="start the app")
    s.add_argument("--host", default="127.0.0.1")
    s.add_argument("--port", type=int, default=8765)
    s.add_argument("--no-browser", action="store_true", help="don't open a window")
    s.add_argument("--browser", action="store_true", help="open in your normal browser instead of an app window")
    s.add_argument("--window", action="store_true", help="open an app window (default for the .exe)")
    s.add_argument("--auto-exit", action="store_true", help="quit when the window is closed")
    s.add_argument("--keep-alive", action="store_true", help="keep running after the window closes")
    s.add_argument("--dev", action="store_true", help=argparse.SUPPRESS)
    s.add_argument("--electron", action="store_true", help=argparse.SUPPRESS)
    s.add_argument("file", nargs="?", help="a .pan project to open")
    r = sub.add_parser("render", help="render cry presets (name or name:weight) to a WAV")
    r.add_argument("presets", nargs="+")
    r.add_argument("-q", "--quality", action="append", help="quality=amount, e.g. frosty=0.8")
    r.add_argument("--seed", type=int, default=1)
    r.add_argument("--mutate", type=float, default=0.0, help="random mutation amount 0..1")
    r.add_argument("-o", "--output")
    sy = sub.add_parser("say", help="text-to-speech with a voice preset")
    sy.add_argument("text")
    sy.add_argument("-v", "--voice", action="append", help="voice (name or name:weight), repeat to blend")
    sy.add_argument("-q", "--quality", action="append")
    sy.add_argument("--lang", choices=["en", "it"], default="en")
    sy.add_argument("--seed", type=int, default=1)
    sy.add_argument("--mutate", type=float, default=0.0)
    sy.add_argument("-o", "--output")
    rn = sub.add_parser("random", help="batch-generate random creature cries")
    rn.add_argument("-n", type=int, default=10)
    rn.add_argument("-o", "--output", default="random_cries")
    rn.add_argument("--seed", type=int, default=None)
    sub.add_parser("kits", help="list your kits")
    ek = sub.add_parser("export-kit", help="export a kit as a folder of WAV files (sub-folders kept)")
    ek.add_argument("kit", help="kit name or id")
    ek.add_argument("-o", "--output", default=".", help="parent folder; Pan creates <output>/<kit name>/")
    ek.add_argument("--rate", type=int, default=0, help="sample rate (0 = native 22050)")
    ek.add_argument("--bits", type=int, default=16, choices=[8, 16, 24])
    ek.add_argument("--no-normalize", action="store_true")
    ek.add_argument("--trim", action="store_true", help="trim silence")
    sub.add_parser("list", help="list presets, voices and qualities")
    argv = sys.argv[1:]
    if not argv or (argv[0] not in sub.choices and argv[0] not in ("-h", "--help")):   # also `Pan.exe song.pan`
        argv = ["serve"] + argv                      # bare `Pan.exe` / `Pan.exe --no-browser`
    a = ap.parse_args(argv)
    {"serve": cmd_serve, "render": cmd_render, "say": cmd_say, "random": cmd_random, "list": cmd_list,
     "kits": cmd_kits, "export-kit": cmd_export_kit}[a.cmd](a)


if __name__ == "__main__":
    main()
