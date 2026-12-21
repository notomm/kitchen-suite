# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Checks the manual (static/docs.html): every data-doc anchor used by the interface exists, no duplicate ids, no broken links."""
import glob
import re
import sys
from pathlib import Path
root = Path(__file__).resolve().parent.parent
docs = (root / "static/docs.html").read_text(encoding="utf-8")
ids = re.findall(r'id="([^"]+)"', docs)
used = set()
for f in glob.glob(str(root / "static/js/**/*.js"), recursive=True) + [str(root / "static/index.html")]:
    s = open(f, encoding="utf-8").read()
    used |= set(re.findall(r'data-doc="([a-z0-9-]+)"', s)) | set(re.findall(r"doc: '([a-z0-9-]+)'", s))
missing = sorted(used - set(ids)); dups = sorted({i for i in ids if ids.count(i) > 1}); bad = sorted(set(re.findall(r'href="#([^"]+)"', docs)) - set(ids))
imgs = [p for p in re.findall(r'src="/static/([^"]+)"', docs) if not (root / "static" / p).exists()]
print("missing anchors:", missing, "| duplicate ids:", dups, "| broken links:", bad, "| missing images:", imgs)
sys.exit(1 if missing or dups or bad or imgs else 0)
