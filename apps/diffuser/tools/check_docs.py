#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Anchor check (guide §7): every data-doc anchor used by a tooltip has a section in
the manual, every internal link points at an existing id, every picture exists."""
import os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
manual = open(os.path.join(ROOT, 'diffuser', 'docs', 'manual.html'), encoding='utf-8').read()
ids = set(re.findall(r'id="([a-z0-9-]+)"', manual))
used = set()
for f in os.listdir(os.path.join(ROOT, 'diffuser', 'js')):
    if not f.endswith('.js'): continue
    src = open(os.path.join(ROOT, 'diffuser', 'js', f), encoding='utf-8').read()
    used |= set(re.findall(r'data-doc="([a-z0-9-]+)"', src))
    used |= set(re.findall(r"doc: '([a-z0-9-]+)'", src))
    used |= set(re.findall(r"openDocs\('([a-z0-9-]+)'\)", src))
    used |= set(re.findall(r"dataset\.doc = '([a-z0-9-]+)'", src))
bad = sorted(u for u in used - ids if not (u.endswith('-') and any(i.startswith(u) for i in ids)))
links = set(re.findall(r'href="#([a-z0-9-]+)"', manual)); badlinks = sorted(links - ids)
imgs = set(re.findall(r'src="img/([^"]+)"', manual)); badimg = sorted(i for i in imgs if not os.path.exists(os.path.join(ROOT, 'diffuser', 'docs', 'img', i)))
print(f'{len(used)} tooltip anchors, {len(links)} links, {len(imgs)} pictures checked')
for name, lst in (('missing sections for data-doc', bad), ('broken links', badlinks), ('missing pictures', badimg)):
    if lst: print(name + ':', ', '.join(lst))
sys.exit(1 if bad or badlinks or badimg else 0)
