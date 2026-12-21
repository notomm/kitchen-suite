# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
Pan's MCP server (Model Context Protocol, "Streamable HTTP" transport, JSON responses).
It lives inside the app at  http://127.0.0.1:<port>/mcp  and needs the bearer token from the
"Claude Code" dialog.  Most tools run in the background; a few (play, current sound) talk to the open window.
"""
import hmac
import json
import random
import re
import time
from pathlib import Path

import exporter
import helptext

P = None                                   # the pan module, set by bind()
PROTOCOL = "2025-03-26"

INSTRUCTIONS = """Pan is a procedural sound designer for games: game sound effects (kind 'sfx': coins, lasers, explosions...), TTS voices and creature cries, \
organised into kits (folders of sounds).
A "sound" is a patch: {kind: 'cry'|'voice', params: {...}, qualities: {name: 0..1}, seed: int, text/lang (voice only)}. \
Sounds are re-rendered from the patch, so they are tiny and always editable.
Workflow: list_presets -> design_sound (blend presets, add qualities, tweak params) -> analyze_sound to check it \
(duration, peak, pitch track) -> play_sound so the user hears it -> kit_add_sound to keep it -> kit_export to write WAV files.
Use describe_parameters before setting raw params: every parameter has a range and a plain-English help text.
Kits can also contain recorded/imported audio (kind 'audio', made in Pan's Quick FX or Mixer): you can list, play, analyze and export those, but you can't create them through these tools.
You cannot hear audio; trust analyze_sound numbers, and ask the user how it sounds after play_sound."""

SOUND_SCHEMA = {
    "type": "object",
    "description": "A sound patch. Missing params use defaults. Get one from design_sound.",
    "properties": {
        "kind": {"type": "string", "enum": ["cry", "voice", "sfx"]},
        "params": {"type": "object", "description": "parameter name -> number (see describe_parameters)"},
        "qualities": {"type": "object", "description": "quality name -> intensity 0..1 (see list_qualities)"},
        "seed": {"type": "integer"},
        "text": {"type": "string", "description": "voice only: what to say"},
        "lang": {"type": "string", "enum": ["en", "it"]},
    },
}
KIND = {"type": "string", "enum": ["cry", "voice", "sfx"], "description": "'sfx' = game sound effects (coins, lasers, explosions...), 'voice' = text-to-speech, 'cry' = creature sounds"}


def bind(module):
    global P
    P = module


def S(props, required=()):
    return {"type": "object", "properties": props, "required": list(required)}


# ------------------------------------------------------------------- tools
def t_status(a):
    kits = P.kit_list()
    return {"app": "Pan", "version": P.VERSION, "windows_open": P.BUS.windows(), "data_folder": str(P.DATA),
            "kits": kits, "cry_presets": len(P.library("cry")), "voice_presets": len(P.library("voice"))}


def t_list_presets(a):
    kind = a.get("kind", "cry")
    return {n: {"icon": p["icon"], "user_made": p["user"]} for n, p in P.library(kind).items()}


def t_list_qualities(a):
    mod = P.KINDS[a.get("kind", "cry")]
    return {n: q["desc"] for n, q in mod.QUALITIES.items()}


def t_describe_parameters(a):
    kind = a.get("kind", "cry")
    mod = P.KINDS[kind]
    h = {"cry": helptext.CRY, "voice": helptext.VOICE, "sfx": helptext.SFX}[kind]
    want = (a.get("group") or "").lower()
    out = {}
    for n, d, lo, hi, st, g, l in mod.PARAMS:
        if want and g.lower() != want:
            continue
        out.setdefault(g, {})[n] = {"label": l, "default": d, "min": lo, "max": hi, "step": st, "help": h.get(n, "")}
    return out


def t_design_sound(a):
    kind = a.get("kind", "cry")
    mix = a.get("mix") or {}
    base = {}
    if mix:
        libr = P.library(kind)
        bad = [n for n in mix if n not in libr]
        if bad:
            raise ValueError(f"unknown preset(s) {bad}. Use list_presets.")
        base = P.blend_for(kind, mix)
    params = {**(base.get("params") or {}), **(a.get("params") or {})}
    quals = {**(base.get("qualities") or {}), **(a.get("qualities") or {})}
    seed = int(a.get("seed") or random.randint(1, 99999))
    if a.get("mutate"):
        params = P.mutate_for(kind, P.lib.full_params(params, P.KINDS[kind]), float(a["mutate"]), random.Random(seed))
    snd = P.norm_sound({"kind": kind, "params": params, "qualities": quals, "seed": seed,
                        "text": a.get("text") or (P.tlib.DEFAULT_TEXT["en"] if kind == "voice" else ""),
                        "lang": a.get("lang")})
    mod = P.KINDS[kind]
    defaults = P.lib.full_params({}, mod)
    changed = {k: round(v, 4) for k, v in snd["params"].items() if abs(v - defaults[k]) > 1e-9}
    x, sr = exporter.render_patch(snd)
    return {"sound": {**snd, "params": changed, "_note": "params listed are the non-default ones; pass this object back as-is"},
            "analysis": exporter.analyze(x, sr)}


def t_analyze_sound(a):
    snd = P.norm_sound(a.get("sound"))
    x, sr = exporter.render_patch(snd)
    return exporter.analyze(x, sr)


def t_render_sound(a):
    snd = P.norm_sound(a.get("sound"))
    x, sr = exporter.render_patch(snd)
    x, sr = exporter.process(x, sr, {"sample_rate": a.get("sample_rate", 0), "normalize": a.get("normalize", True),
                                     "trim": a.get("trim", False)})
    folder = Path(a["folder"]).expanduser() if a.get("folder") else P.EXPORT_DIR
    folder.mkdir(parents=True, exist_ok=True)
    f = folder / (exporter.safe_name(a.get("name") or f"sound-{int(time.time())}") + ".wav")
    f.write_bytes(exporter.wav_bytes(x, sr, int(a.get("bits", 16))))
    return {"file": str(f), "duration_s": round(len(x) / sr, 3), "sample_rate": sr}


def t_save_preset(a):
    snd = P.norm_sound(a.get("sound"))
    name = re.sub(r"[^a-z0-9_-]+", "-", str(a.get("name", "")).lower()).strip("-")[:40]
    if not name:
        raise ValueError("give the preset a name")
    P.PRESET_DIR[snd["kind"]].mkdir(parents=True, exist_ok=True)
    (P.PRESET_DIR[snd["kind"]] / f"{name}.json").write_text(json.dumps(
        {"icon": str(a.get("icon") or "star")[:40], "params": snd["params"], "qualities": snd["qualities"]}, indent=2), "utf-8")
    P.BUS.publish("presets")
    return {"saved": "my:" + name}


def t_kit_list(a):
    return P.kit_list()


def _tree_view(nodes):
    out = []
    for n in nodes:
        if n["type"] == "folder":
            out.append({"folder": n["name"], "items": _tree_view(n["children"])})
        else:
            out.append({"sound": n["name"], "kind": n["sound"]["kind"]})
    return out


def t_kit_get(a):
    k = P.kit_find(a.get("kit"))
    if a.get("full"):
        return k
    return {"id": k["id"], "name": k["name"], "tree": _tree_view(k["root"])}


def t_kit_create(a):
    k = P.kit_save({"name": a.get("name") or "My kit", "root": []})
    P.BUS.publish("kits")
    return {"id": k["id"], "name": k["name"]}


def t_kit_add_folder(a):
    k = P.kit_find(a.get("kit"))
    P.kit_folder(k, a.get("path"), create=True)
    P.kit_save(k)
    P.BUS.publish("kits")
    return {"ok": True, "path": a.get("path")}


def t_kit_add_sound(a):
    k = P.kit_find(a.get("kit"))
    nodes = P.kit_folder(k, a.get("folder"), create=True)
    snd = P.norm_sound(a.get("sound"))
    name = P.clean_name(a.get("name"), "sound")
    nodes.append({"type": "sound", "id": P.new_id(), "name": name, "sound": snd})
    P.kit_save(k)
    P.BUS.publish("kits")
    return {"ok": True, "kit": k["name"], "folder": a.get("folder") or "", "name": name}


def t_kit_remove(a):
    """Remove a sound or folder by path 'folder/sub/name' (folders are removed with everything in them)."""
    k = P.kit_find(a.get("kit"))
    parts = [p for p in re.split(r"[\\/]+", str(a.get("path") or "")) if p]
    if not parts:
        raise ValueError("path is required")
    nodes = P.kit_folder(k, "/".join(parts[:-1]))
    last = parts[-1].lower()
    for i, n in enumerate(nodes):
        if n["name"].lower() == last:
            del nodes[i]
            P.kit_save(k)
            P.BUS.publish("kits")
            return {"ok": True}
    raise ValueError(f"nothing called '{parts[-1]}' there")


def t_kit_rename(a):
    k = P.kit_find(a.get("kit"))
    if a.get("path"):
        parts = [p for p in re.split(r"[\\/]+", str(a["path"])) if p]
        nodes = P.kit_folder(k, "/".join(parts[:-1]))
        hit = next((n for n in nodes if n["name"].lower() == parts[-1].lower()), None)
        if not hit:
            raise ValueError("not found")
        hit["name"] = P.clean_name(a.get("new_name"))
    else:
        k["name"] = P.clean_name(a.get("new_name"))
    P.kit_save(k)
    P.BUS.publish("kits")
    return {"ok": True}


def t_kit_delete(a):
    k = P.kit_find(a.get("kit"))
    P._kit_path(k["id"]).unlink()
    P.BUS.publish("kits")
    return {"deleted": k["name"]}


def t_kit_export(a):
    k = P.kit_find(a.get("kit"))
    folder = a.get("folder") or str(P.EXPORT_DIR)
    root, files = P.export_kit_to(k, folder, {"sample_rate": a.get("sample_rate", 0), "bits": a.get("bits", 16),
                                              "normalize": a.get("normalize", True), "trim": a.get("trim", False)})
    return {"folder": root, "files": files, "count": len(files)}


def t_get_current_sound(a):
    return P.ui_call("get_sound")


def t_set_current_sound(a):
    snd = P.norm_sound(a.get("sound"))
    P.ui_call("set_sound", {"sound": snd})
    return {"ok": True}


def t_play_sound(a):
    args = {}
    if a.get("sound"):
        args["sound"] = P.norm_sound(a["sound"])
    P.ui_call("play", args)
    return {"ok": True, "note": "playing in the Pan window"}


TOOLS = [
    ("pan_status", "Overview: app version, open windows, kits and how many presets exist.", S({}), t_status),
    ("list_presets", "List the preset sounds (animals for cries, voices for TTS) you can blend.", S({"kind": KIND}), t_list_presets),
    ("list_qualities", "List the 'qualities' (stackable modifiers like frosty, giant, robotic) with descriptions.", S({"kind": KIND}), t_list_qualities),
    ("describe_parameters", "Every editable parameter with range, default and a plain-English explanation. Optionally one group (Pitch, Tone, Filter, Envelope, Rhythm, FX / Timbre, Speech, Blips).",
     S({"kind": KIND, "group": {"type": "string"}}), t_describe_parameters),
    ("design_sound", "Create a sound: blend presets (mix = {preset: weight}), add qualities, override parameters, optional random mutation. Returns the patch and an analysis (duration, peak, pitch track).",
     S({"kind": KIND, "mix": {"type": "object", "description": "preset name -> weight, e.g. {\"dog\":0.6,\"bird\":0.4}"},
        "qualities": {"type": "object"}, "params": {"type": "object"}, "seed": {"type": "integer"},
        "mutate": {"type": "number", "description": "0..1 random variation"},
        "text": {"type": "string", "description": "voice only"}, "lang": {"type": "string", "enum": ["en", "it"]}}), t_design_sound),
    ("analyze_sound", "Render a sound patch silently and return duration, peak/RMS, clipping and a pitch track so you can check it without hearing it.",
     S({"sound": SOUND_SCHEMA}, ["sound"]), t_analyze_sound),
    ("render_sound", "Render a sound patch to a WAV file on disk (default folder: PanData/exports).",
     S({"sound": SOUND_SCHEMA, "name": {"type": "string"}, "folder": {"type": "string"}, "sample_rate": {"type": "integer", "description": "0 = native 22050"},
        "bits": {"type": "integer", "enum": [8, 16, 24]}, "normalize": {"type": "boolean"}, "trim": {"type": "boolean"}}, ["sound"]), t_render_sound),
    ("save_preset", "Save a sound's parameters as a reusable user preset (shows up in the Presets list).",
     S({"sound": SOUND_SCHEMA, "name": {"type": "string"}, "icon": {"type": "string", "description": "an icon name, e.g. star, heart, flame, ghost, dog, coins (Lucide icon names)"}}, ["sound", "name"]), t_save_preset),
    ("kit_list", "List all kits.", S({}), t_kit_list),
    ("kit_get", "Show a kit's folders and sounds (full=true includes the patches).", S({"kit": {"type": "string", "description": "kit name or id"}, "full": {"type": "boolean"}}, ["kit"]), t_kit_get),
    ("kit_create", "Create an empty kit.", S({"name": {"type": "string"}}, ["name"]), t_kit_create),
    ("kit_add_folder", "Create a (nested) folder inside a kit, e.g. path 'Creatures/Small'.", S({"kit": {"type": "string"}, "path": {"type": "string"}}, ["kit", "path"]), t_kit_add_folder),
    ("kit_add_sound", "Put a sound into a kit (folder path is created if missing).",
     S({"kit": {"type": "string"}, "name": {"type": "string"}, "sound": SOUND_SCHEMA, "folder": {"type": "string", "description": "e.g. 'Creatures/Small'; empty = kit root"}}, ["kit", "name", "sound"]), t_kit_add_sound),
    ("kit_remove", "Remove a sound or a whole folder from a kit by path ('Creatures/Small/dog').", S({"kit": {"type": "string"}, "path": {"type": "string"}}, ["kit", "path"]), t_kit_remove),
    ("kit_rename", "Rename a kit (omit path) or a folder/sound inside it (path).", S({"kit": {"type": "string"}, "new_name": {"type": "string"}, "path": {"type": "string"}}, ["kit", "new_name"]), t_kit_rename),
    ("kit_delete", "Delete a whole kit. Ask the user first.", S({"kit": {"type": "string"}}, ["kit"]), t_kit_delete),
    ("kit_export", "Export a kit as a folder of WAV files with the same sub-folders (creates <folder>/<Kit name>/...). Default folder: PanData/exports.",
     S({"kit": {"type": "string"}, "folder": {"type": "string"}, "sample_rate": {"type": "integer"}, "bits": {"type": "integer", "enum": [8, 16, 24]},
        "normalize": {"type": "boolean"}, "trim": {"type": "boolean"}}, ["kit"]), t_kit_export),
    ("get_current_sound", "The sound currently open in the Pan window (cry or voice workspace).", S({}), t_get_current_sound),
    ("set_current_sound", "Load a sound patch into the Pan window so the user can keep editing it by hand.", S({"sound": SOUND_SCHEMA}, ["sound"]), t_set_current_sound),
    ("play_sound", "Play a sound in the Pan window (or the current one if no patch is given).", S({"sound": SOUND_SCHEMA}), t_play_sound),
]
BY_NAME = {t[0]: t for t in TOOLS}


# ------------------------------------------------------------- JSON-RPC glue
def _rpc_error(i, code, msg):
    return {"jsonrpc": "2.0", "id": i, "error": {"code": code, "message": msg}}


def handle_message(m):
    """One JSON-RPC message -> response dict (or None for notifications)."""
    if not isinstance(m, dict):
        return _rpc_error(None, -32600, "invalid request")
    method, i, params = m.get("method"), m.get("id"), m.get("params") or {}
    if method is None:
        return None                                     # a response from the client: ignore
    if i is None:
        return None                                     # notification
    if method == "initialize":
        return {"jsonrpc": "2.0", "id": i, "result": {
            "protocolVersion": params.get("protocolVersion") or PROTOCOL,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": "pan", "version": P.VERSION}, "instructions": INSTRUCTIONS}}
    if method == "ping":
        return {"jsonrpc": "2.0", "id": i, "result": {}}
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": i, "result": {"tools": [
            {"name": n, "description": d, "inputSchema": s} for n, d, s, _f in TOOLS]}}
    if method == "tools/call":
        name = params.get("name")
        t = BY_NAME.get(name)
        if not t:
            return _rpc_error(i, -32602, f"unknown tool {name}")
        try:
            res = t[3](params.get("arguments") or {})
            return {"jsonrpc": "2.0", "id": i, "result": {"content": [
                {"type": "text", "text": json.dumps(res, ensure_ascii=False, indent=1)}]}}
        except Exception as e:      # tool errors are reported to the model, not as protocol errors
            return {"jsonrpc": "2.0", "id": i, "result": {"isError": True, "content": [{"type": "text", "text": str(e)}]}}
    if method in ("resources/list", "prompts/list"):
        return {"jsonrpc": "2.0", "id": i, "result": {method.split("/")[0]: []}}
    return _rpc_error(i, -32601, f"method not found: {method}")


def handle_http(h):
    """POST /mcp"""
    if not P.SETTINGS.get("mcp_enabled", False):
        return h._send(403, b'{"error":"Claude connection is switched off in Pan (Claude Code button)."}', "application/json")
    auth = h.headers.get("Authorization") or ""
    want = "Bearer " + str(P.SETTINGS.get("mcp_token"))
    if not hmac.compare_digest(auth.encode(), want.encode()):
        return h._send(401, b'{"error":"missing or wrong bearer token"}', "application/json",
                       {"WWW-Authenticate": 'Bearer realm="pan"'})
    try:
        msg = h._body()
    except ValueError:
        return h._send(400, json.dumps(_rpc_error(None, -32700, "parse error")).encode(), "application/json")
    if isinstance(msg, list):
        out = [r for r in (handle_message(m) for m in msg) if r is not None]
        body = out
    else:
        body = handle_message(msg)
    if body is None or body == []:
        return h._send(202, b"", "application/json")
    h._send(200, json.dumps(body).encode("utf-8"), "application/json")
