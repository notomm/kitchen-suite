# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""VST3 support for Pan's engine: install the host library on request, scan plug-in folders, render through plug-ins
and open plug-in windows. The plug-ins themselves only ever run inside pan_vst_host.py processes.
"""
import json
import os
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
HOST = HERE / "pan_vst_host.py"
NOWIN = 0x08000000 if sys.platform == "win32" else 0
PKGS = ["pedalboard>=0.9.6"]

S = {"data": None, "frozen": False}
INSTALL = {"state": "idle", "log": "", "pct": 0}
SCAN = {"state": "idle", "done": 0, "total": 0, "now": ""}
EDITORS = {}            # job id -> {"proc", "dir"}
_host = {"proc": None, "lock": threading.Lock()}


def init(data_dir, frozen):
    S["data"] = Path(data_dir)
    S["frozen"] = frozen
    (S["data"] / "vst").mkdir(parents=True, exist_ok=True)


def pylib():
    return S["data"] / "pylib_vst"


def env():
    e = dict(os.environ)
    e["PYTHONPATH"] = str(pylib()) + (os.pathsep + e["PYTHONPATH"] if e.get("PYTHONPATH") else "")
    e["PYTHONIOENCODING"] = "utf-8"
    return e


def installed():
    if (pylib() / "pedalboard").is_dir():
        return True
    try:  # already importable (installed with pip by the user)
        import importlib.util
        return importlib.util.find_spec("pedalboard") is not None
    except Exception:  # noqa: BLE001
        return False


def default_folders():
    if sys.platform == "win32":
        pf = os.environ.get("CommonProgramFiles", r"C:\Program Files\Common Files")
        out = [os.path.join(pf, "VST3")]
        la = os.environ.get("LOCALAPPDATA")
        if la:
            out.append(os.path.join(la, "Programs", "Common", "VST3"))
        return out
    if sys.platform == "darwin":
        return ["/Library/Audio/Plug-Ins/VST3", os.path.expanduser("~/Library/Audio/Plug-Ins/VST3")]
    return [os.path.expanduser("~/.vst3"), "/usr/lib/vst3", "/usr/local/lib/vst3"]


def cfg_path():
    return S["data"] / "vst" / "plugins.json"


def load_cfg():
    try:
        return json.loads(cfg_path().read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {"folders": [], "plugins": [], "failed": {}, "scanned": 0}


def save_cfg(c):
    cfg_path().write_text(json.dumps(c, indent=1), encoding="utf-8")


# ---------------------------------------------------------------- install
def _install():
    INSTALL.update(state="running", log="Starting…", pct=3)
    try:
        if S["frozen"]:
            raise RuntimeError("this build of Pan has no Python of its own; use the desktop app")
        pylib().mkdir(parents=True, exist_ok=True)
        p = subprocess.Popen([sys.executable, "-m", "pip", "install", "--upgrade", "--no-warn-script-location", "--disable-pip-version-check",
                              "--target", str(pylib())] + PKGS, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                             encoding="utf-8", errors="replace", creationflags=NOWIN, env=env())
        n = 0
        for line in p.stdout:
            line = line.strip()
            if line.startswith(("Collecting", "Downloading", "Installing", "Successfully")):
                n += 1
                INSTALL["pct"] = min(95, 5 + n * 12)
            if line:
                INSTALL["log"] = line[-200:]
        if p.wait() != 0:
            raise RuntimeError(INSTALL["log"])
        INSTALL.update(state="done", log="VST support is installed.", pct=100)
    except Exception as e:  # noqa: BLE001
        INSTALL.update(state="error", log=str(e)[-400:])


# ---------------------------------------------------------------- scan (one short process per file: a bad plug-in can't hang Pan)
def find_vst3(folders):
    seen = []
    for f in folders:
        f = Path(f)
        if not f.is_dir():
            continue
        for root, dirs, files in os.walk(f):
            for d in list(dirs):
                if d.lower().endswith(".vst3"):
                    seen.append(str(Path(root) / d))
                    dirs.remove(d)               # a .vst3 bundle is a folder: don't look inside it
            for fn in files:
                if fn.lower().endswith(".vst3"):
                    seen.append(str(Path(root) / fn))
    return sorted(set(seen))


def _scan(folders, rescan_all):
    c = load_cfg()
    c["folders"] = folders
    files = find_vst3(folders)
    old = {p["path"]: p for p in c.get("plugins", []) if not rescan_all}
    mt = {f: os.path.getmtime(f) for f in files if os.path.exists(f)}
    todo = [f for f in files if rescan_all or f not in {p["path"] for p in old.values()} or old.get(f, {}).get("mtime") != mt.get(f)]
    keep = [p for p in c.get("plugins", []) if p["path"] in files and p["path"] not in todo and not rescan_all]
    failed = {} if rescan_all else {k: v for k, v in c.get("failed", {}).items() if k in files and k not in todo}
    SCAN.update(state="running", done=0, total=len(todo), now="")
    for f in todo:
        SCAN["now"] = Path(f).stem
        try:
            r = subprocess.run([sys.executable, "-u", str(HOST), "probe", f], capture_output=True, text=True, encoding="utf-8",
                               errors="replace", timeout=60, creationflags=NOWIN, env=env())
            out = json.loads((r.stdout or "").strip().splitlines()[-1]) if r.stdout.strip() else []
            if not out:
                failed[f] = (r.stderr or "no answer")[-300:]
            for p in out:
                if p.get("error"):
                    failed[f] = p["error"]
                else:
                    p["mtime"] = mt.get(f)
                    p["id"] = p["path"] + "|" + p.get("plugin", "")
                    keep.append(p)
        except subprocess.TimeoutExpired:
            failed[f] = "took too long to load (more than 60 s)"
        except Exception as e:  # noqa: BLE001
            failed[f] = str(e)
        SCAN["done"] += 1
    keep.sort(key=lambda p: (p.get("vendor", "").lower(), p.get("name", "").lower()))
    c.update(plugins=keep, failed=failed, scanned=time.time())
    save_cfg(c)
    SCAN.update(state="done", now="")


# ---------------------------------------------------------------- the host process (plug-ins stay loaded between renders)
def _host_proc():
    p = _host["proc"]
    if p and p.poll() is None:
        return p
    p = subprocess.Popen([sys.executable, "-u", str(HOST), "serve"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         text=True, encoding="utf-8", errors="replace", creationflags=NOWIN, env=env(), bufsize=1)
    threading.Thread(target=lambda: [None for _ in p.stderr], daemon=True).start()     # drain the plug-ins' chatter
    first = p.stdout.readline()
    if not first:
        raise RuntimeError("the VST host could not start (is VST support installed?)")
    _host["proc"] = p
    return p


def host_call(msg, timeout=600):
    with _host["lock"]:
        p = _host_proc()
        msg["rid"] = uuid.uuid4().hex[:8]
        p.stdin.write(json.dumps(msg) + "\n")
        p.stdin.flush()
        res = {}
        t = threading.Timer(timeout, p.kill)
        t.start()
        try:
            while True:
                line = p.stdout.readline()
                if not line:
                    _host["proc"] = None
                    raise RuntimeError("a plug-in crashed the VST host (Pan restarts it next time)")
                try:
                    res = json.loads(line)
                except ValueError:
                    continue
                if res.get("rid") == msg["rid"]:
                    return res
        finally:
            t.cancel()


def stop_all():
    p = _host["proc"]
    if p and p.poll() is None:
        try:
            p.kill()
        except Exception:  # noqa: BLE001
            pass
    for j in EDITORS.values():
        try:
            j["proc"].kill()
        except Exception:  # noqa: BLE001
            pass


# ---------------------------------------------------------------- HTTP routes
def _framed(h):
    """body = one line of JSON, then (optionally) a WAV file"""
    raw = h._raw()
    nl = raw.find(b"\n")
    head = json.loads(raw[:nl].decode("utf-8")) if nl >= 0 else json.loads(raw.decode("utf-8"))
    wav = raw[nl + 1:] if nl >= 0 else b""
    return head, wav


def r_status(h, a):
    c = load_cfg()
    h._json({"installed": installed(), "can_install": not S["frozen"], "install": dict(INSTALL), "scan": dict(SCAN),
             "folders": c.get("folders") or default_folders(), "default_folders": default_folders(), "count": len(c.get("plugins", [])),
             "failed": c.get("failed", {}), "scanned": c.get("scanned", 0)})


def r_install(h, a):
    if INSTALL["state"] != "running":
        INSTALL.update(state="running", log="Starting…", pct=1)
        threading.Thread(target=_install, daemon=True).start()
    h._json(dict(INSTALL))


def r_scan(h, a):
    body = h._body() if hasattr(h, "_body") else {}
    if not installed():
        return h._json({"error": "VST support is not installed"}, 400)
    if SCAN["state"] != "running":
        folders = [f for f in (body.get("folders") or load_cfg().get("folders") or default_folders()) if f]
        SCAN.update(state="running", done=0, total=0, now="")
        threading.Thread(target=_scan, args=(folders, bool(body.get("all"))), daemon=True).start()
    h._json(dict(SCAN))


def r_list(h, a):
    c = load_cfg()
    h._json({"plugins": c.get("plugins", []), "failed": c.get("failed", {}), "folders": c.get("folders") or default_folders()})


def r_render(h, a):
    head, wav = _framed(h)
    d = S["data"] / "vst" / "tmp"
    d.mkdir(parents=True, exist_ok=True)
    job = uuid.uuid4().hex[:10]
    inp = d / f"{job}_in.wav"
    out = d / f"{job}_out.wav"
    try:
        if wav:
            inp.write_bytes(wav)
            head["input"] = str(inp)
        head["out"] = str(out)
        head["op"] = "render"
        res = host_call(head)
        if res.get("error"):
            return h._json({"error": res["error"]}, 500)
        h._send(200, out.read_bytes(), "audio/wav", {"X-Pan-Vst": json.dumps({"latency": res.get("latency", 0)})})
    except Exception as e:  # noqa: BLE001
        h._json({"error": str(e)}, 500)
    finally:
        for f in (inp, out):
            try:
                f.unlink()
            except OSError:
                pass


def r_editor(h, a):
    head, wav = _framed(h)
    job = uuid.uuid4().hex[:10]
    d = S["data"] / "vst" / "editors" / job
    d.mkdir(parents=True, exist_ok=True)
    if wav:
        (d / "input.wav").write_bytes(wav)
        head["input"] = str(d / "input.wav")
    head["result"] = str(d / "result.json")
    (d / "job.json").write_text(json.dumps(head), encoding="utf-8")
    proc = subprocess.Popen([sys.executable, "-u", str(HOST), "editor", str(d / "job.json")], stdout=subprocess.DEVNULL, stderr=open(d / "log.txt", "w"),
                            creationflags=NOWIN, env=env())
    EDITORS[job] = {"proc": proc, "dir": d}
    h._json({"job": job})


def r_editor_status(h, a):
    j = EDITORS.get(a.get("job", ""))
    if not j:
        return h._json({"error": "unknown window"}, 404)
    res = {}
    try:
        res = json.loads((j["dir"] / "result.json").read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        pass
    running = j["proc"].poll() is None
    if not running and not res.get("closed"):
        try:
            res["error"] = (j["dir"] / "log.txt").read_text(encoding="utf-8", errors="replace")[-400:] or "the plug-in window closed unexpectedly"
        except OSError:
            res["error"] = "the plug-in window closed unexpectedly"
    res["open"] = running
    h._json(res)


def r_editor_close(h, a):
    j = EDITORS.get(a.get("job", ""))
    if j and j["proc"].poll() is None:
        j["proc"].terminate()
    h._json({"ok": True})


def r_forget(h, a):
    body = h._body()
    try:
        if _host["proc"]:
            host_call({"op": "forget", "keep": body.get("keep") or []}, timeout=30)
    except Exception:  # noqa: BLE001
        pass
    h._json({"ok": True})


JSON_GET = {"/api/vst/status": r_status, "/api/vst/list": r_list, "/api/vst/editor/status": r_editor_status}
RAW_POST = {"/api/vst/render": r_render, "/api/vst/editor": r_editor, "/api/vst/install": r_install, "/api/vst/scan": r_scan,
            "/api/vst/editor/close": r_editor_close, "/api/vst/forget": r_forget}
