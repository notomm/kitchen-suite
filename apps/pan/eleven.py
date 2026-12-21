# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Optional ElevenLabs add-on (off by default; the user pastes their own API key in Preferences ▸ Add-ons).
High-quality text-to-speech and text-to-sound-effects. Results are MP3 audio."""
import json
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.elevenlabs.io"


def _req(key, method, path, body=None, timeout=120):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        "xi-api-key": key, "Content-Type": "application/json", "Accept": "*/*", "User-Agent": "Pan/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read(), r.headers.get("Content-Type", "")
    except urllib.error.HTTPError as e:
        try:
            detail = json.loads(e.read().decode("utf-8", "replace")).get("detail")
            msg = detail.get("message") if isinstance(detail, dict) else (detail if isinstance(detail, str) else None)
        except Exception:
            msg = None
        if e.code == 401:
            raise PermissionError("ElevenLabs did not accept the API key (Preferences ▸ Add-ons).")
        raise RuntimeError(f"ElevenLabs answered {e.code}" + (f": {msg}" if msg else ""))


def voices(key):
    raw, _ = _req(key, "GET", "/v1/voices", timeout=30)
    return [{"id": v.get("voice_id"), "name": v.get("name"), "category": v.get("category"),
             "labels": v.get("labels") or {}} for v in json.loads(raw).get("voices", [])]


def tts(key, voice_id, text, model="eleven_multilingual_v2", stability=None, similarity=None):
    body = {"text": text[:5000], "model_id": model}
    vs = {}
    if stability is not None:
        vs["stability"] = float(stability)
    if similarity is not None:
        vs["similarity_boost"] = float(similarity)
    if vs:
        body["voice_settings"] = vs
    raw, _ = _req(key, "POST", f"/v1/text-to-speech/{urllib.parse.quote(voice_id)}?output_format=mp3_44100_128", body)
    return raw


def sfx(key, text, duration=None, influence=0.3, loop=False):
    body = {"text": text[:1000], "prompt_influence": max(0.0, min(1.0, float(influence)))}
    if duration:
        body["duration_seconds"] = max(0.5, min(30.0, float(duration)))
    if loop:
        body["loop"] = True
    raw, _ = _req(key, "POST", "/v1/sound-generation?output_format=mp3_44100_128", body)
    return raw
