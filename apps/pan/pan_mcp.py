#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
Optional: stdio bridge so apps that only speak "stdio" MCP (e.g. Claude Desktop) can use Pan.
Pan must be running with the Claude connection switched on (Claude Code button in the app).

Claude Desktop config (claude_desktop_config.json):
  { "mcpServers": { "pan": { "command": "python", "args": ["C:\\\\path\\\\to\\\\pan_mcp.py"] } } }

It reads PanData/mcp.json (written by Pan) to find the port and token. Standard library only.
"""
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path


def find_config():
    here = Path(__file__).resolve().parent
    cands = [here / "PanData" / "mcp.json", Path.home() / "PanData" / "mcp.json"]
    if os.environ.get("PAN_DATA"):
        cands.insert(0, Path(os.environ["PAN_DATA"]) / "mcp.json")
    for c in cands:
        if c.is_file():
            return json.loads(c.read_text("utf-8"))
    return None


def post(cfg, msg):
    req = urllib.request.Request(cfg["url"], data=json.dumps(msg).encode(), method="POST", headers={
        "Content-Type": "application/json", "Authorization": "Bearer " + cfg["token"]})
    with urllib.request.urlopen(req, timeout=120) as r:
        body = r.read()
        return json.loads(body) if body.strip() else None


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        cfg = find_config()
        try:
            if not cfg:
                raise RuntimeError("Pan is not running (PanData/mcp.json not found). Start Pan first.")
            res = post(cfg, msg)
        except urllib.error.HTTPError as e:
            res = {"jsonrpc": "2.0", "id": msg.get("id"), "error": {"code": -32000, "message": f"Pan said {e.code}: switch the Claude connection on in Pan (Claude Code button)."}} if "id" in msg else None
        except Exception as e:
            res = {"jsonrpc": "2.0", "id": msg.get("id"), "error": {"code": -32000, "message": str(e)}} if "id" in msg else None
        if res is not None:
            sys.stdout.write(json.dumps(res) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
