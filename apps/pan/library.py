# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
Bridge to free online sound libraries (like Whisk's bridge to godotshaders.com):
  Freesound (freesound.org)        : huge SFX library, needs a free API key (Preferences)
  Wikimedia Commons (commons.wikimedia.org) : public-domain and Creative Commons recordings, no key needed
Pan's server does the requests so the app page never talks to other sites, and downloads only from these hosts.
"""
import html
import json
import re
import urllib.parse
import urllib.request

UA = "Pan/1.0 (open-source sound tool for game makers)"
ALLOWED_HOSTS = {"freesound.org", "cdn.freesound.org", "upload.wikimedia.org", "commons.wikimedia.org"}
MAX_DOWNLOAD = 80_000_000

LICENSES = [("publicdomain/zero", "CC0"), ("publicdomain/mark", "Public domain"), ("by-nc-sa", "CC BY-NC-SA"), ("by-nc-nd", "CC BY-NC-ND"),
            ("by-nc", "CC BY-NC"), ("by-sa", "CC BY-SA"), ("by-nd", "CC BY-ND"), ("sampling+", "Sampling+"), ("/by/", "CC BY")]


def short_license(url_or_name):
    s = str(url_or_name or "")
    for key, name in LICENSES:
        if key in s.lower():
            return name
    return s[:30] or "unknown"


def _get(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def search_freesound(q, page=1, key="", cc0=False, max_dur=0):
    if not key:
        raise PermissionError("freesound-key")
    flt = []
    if cc0:
        flt.append('license:"Creative Commons 0"')
    if max_dur:
        flt.append(f"duration:[0 TO {float(max_dur)}]")
    qs = {"query": q, "page": int(page), "page_size": 30, "token": key,
          "fields": "id,name,duration,username,license,url,previews,tags"}
    if flt:
        qs["filter"] = " ".join(flt)
    d = _get("https://freesound.org/apiv2/search/text/?" + urllib.parse.urlencode(qs))
    return parse_freesound(d)


def parse_freesound(d):
    out = []
    for r in d.get("results", []):
        pv = r.get("previews") or {}
        out.append({"source": "freesound", "id": f"fs{r.get('id')}", "name": r.get("name"), "duration": r.get("duration"),
                    "author": r.get("username"), "license": short_license(r.get("license")), "license_url": r.get("license"),
                    "url": r.get("url"), "file": pv.get("preview-hq-mp3") or pv.get("preview-lq-mp3"), "ext": "mp3",
                    "tags": (r.get("tags") or [])[:6]})
    return {"results": out, "next": bool(d.get("next")), "count": d.get("count")}


def search_commons(q, page=1):
    qs = {"action": "query", "format": "json", "generator": "search", "gsrnamespace": 6, "gsrsearch": f"{q} filetype:audio",
          "gsrlimit": 30, "gsroffset": (int(page) - 1) * 30, "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata",
          "iiextmetadatafilter": "LicenseShortName|Artist|LicenseUrl|ObjectName"}
    d = _get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(qs))
    return parse_commons(d)


def _strip(s):
    return html.unescape(re.sub(r"<[^>]+>", "", str(s or ""))).strip()


def parse_commons(d):
    out = []
    pages = sorted((d.get("query") or {}).get("pages", {}).values(), key=lambda p: p.get("index", 0))
    for p in pages:
        ii = (p.get("imageinfo") or [{}])[0]
        md = ii.get("extmetadata") or {}
        url = ii.get("url") or ""
        ext = url.rsplit(".", 1)[-1].lower() if "." in url else ""
        if ext not in ("ogg", "oga", "opus", "wav", "flac", "mp3", "webm"):
            continue
        title = (p.get("title") or "").removeprefix("File:")
        out.append({"source": "commons", "id": f"wc{p.get('pageid')}", "name": _strip((md.get("ObjectName") or {}).get("value")) or title.rsplit(".", 1)[0],
                    "duration": None, "size": ii.get("size"), "author": _strip((md.get("Artist") or {}).get("value"))[:80] or "unknown",
                    "license": _strip((md.get("LicenseShortName") or {}).get("value"))[:30] or "unknown",
                    "license_url": (md.get("LicenseUrl") or {}).get("value"), "url": ii.get("descriptionurl"), "file": url, "ext": ext})
    return {"results": out, "next": "continue" in d, "count": None}


def fetch(url):
    """Download a library file (only from the allowed hosts). Returns (bytes, content_type)."""
    u = urllib.parse.urlparse(url)
    if u.scheme != "https" or u.hostname not in ALLOWED_HOSTS:
        raise ValueError("Pan only downloads from Freesound and Wikimedia Commons")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        if urllib.parse.urlparse(r.geturl()).hostname not in ALLOWED_HOSTS:
            raise ValueError("redirected to another site")
        data = r.read(MAX_DOWNLOAD + 1)
        if len(data) > MAX_DOWNLOAD:
            raise ValueError("file is too large")
        return data, r.headers.get("Content-Type", "application/octet-stream")
