# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Tiny Standard MIDI File writer (server side: kit export of MIDI sounds from the CLI / Claude)."""
import struct


def _vlq(n):
    out = [n & 0x7F]
    n >>= 7
    while n:
        out.insert(0, (n & 0x7F) | 0x80)
        n >>= 7
    return bytes(out)


def write_mid(notes, bpm=120, name="Pan", drums=False):
    div = 480
    tempo = int(60_000_000 / max(20, bpm))
    t0 = b"\x00\xff\x51\x03" + tempo.to_bytes(3, "big") + b"\x00\xff\x2f\x00"
    ch = 9 if drums else 0
    ev = []
    for n in notes:
        a, b = int(round(float(n["t"]) * div)), int(round((float(n["t"]) + float(n["d"])) * div))
        v = max(1, min(127, int(round(float(n.get("v", 0.8)) * 127))))
        ev += [(a, 1, 0x90 | ch, int(n["p"]) & 127, v), (b, 0, 0x80 | ch, int(n["p"]) & 127, 0)]
    ev.sort(key=lambda e: (e[0], e[1]))
    nm = name.encode("utf-8")[:120]
    data = b"\x00\xff\x03" + _vlq(len(nm)) + nm
    last = 0
    for e in ev:
        data += _vlq(e[0] - last) + bytes(e[2:])
        last = e[0]
    data += b"\x00\xff\x2f\x00"
    chunk = lambda tag, d: tag + struct.pack(">I", len(d)) + d
    return chunk(b"MThd", struct.pack(">HHH", 1, 2, div)) + chunk(b"MTrk", t0) + chunk(b"MTrk", data)
