#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Checks Ladle's manual (ladle/docs/manual.html, edited by hand): every data-doc anchor and every link exists, and so does every picture."""
import pathlib, re, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent / 'ladle'
html = (ROOT / 'docs/manual.html').read_text(encoding='utf-8')
ids = re.findall(r'\bid="([^"]+)"', html); bad = [f'id used twice: {i}' for i in set(ids) if ids.count(i) > 1]
used = {a for f in [ROOT / 'index.html', *ROOT.glob('js/**/*.js')] for a in re.findall(r'data-doc="([\w-]+)"', f.read_text(encoding='utf-8'))} | {'report-bug', 'preferences'}   # the last two: the shared kit
bad += [f'tooltip without a section: {a}' for a in sorted(used - set(ids))] + [f'broken link: #{a}' for a in re.findall(r'href="#([^"]+)"', html) if a not in ids]
bad += [f'missing picture: {s}' for s in re.findall(r'<img src="([^"]+)"', html) if not (ROOT / 'docs' / s).exists()]
if bad: sys.exit('\n'.join(bad))
print(f'{len(used)} tooltip anchors, {len(ids)} sections, no broken links')
