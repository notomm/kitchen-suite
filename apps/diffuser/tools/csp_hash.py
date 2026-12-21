# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Recompute the CSP sha256 of index.html's inline import map and patch it in. Run after editing the import map."""
import base64, hashlib, re, sys
p = sys.argv[1] if len(sys.argv) > 1 else 'diffuser/index.html'
s = open(p, encoding='utf-8').read()
m = re.search(r'<script type="importmap">(.*?)</script>', s, re.S)
h = "'sha256-" + base64.b64encode(hashlib.sha256(m.group(1).encode()).digest()).decode() + "'"
s2 = re.sub(r"'sha256-[A-Za-z0-9+/=]+'", h, s, count=1)
open(p, 'w', encoding='utf-8').write(s2)
print('CSP import-map hash', h, '(changed)' if s2 != s else '(unchanged)')
