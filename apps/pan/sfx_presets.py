# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Pan SFX presets: one fixed sound per category (seeded generator), plus blend / mutate / random helpers."""
import random

import presets as lib
import sfx

PRESETS = {}
for _i, (_cat, _icon, _label) in enumerate(sfx.CATEGORIES[:-1]):
    PRESETS[_cat] = {"icon": _icon, "params": sfx.generate(_cat, random.Random(1000 + _i)), "label": _label}


def full_params(p):
    return lib.full_params(p, sfx)


def blend(mix, library):
    return lib.blend(mix, library, sfx)


def mutate(params, amount, rng):
    return lib.mutate(params, amount, rng, sfx)


def random_sfx(library, rng=None, category=None):
    rng = rng or random.Random()
    cat = category if category in dict((c, 1) for c, _i, _l in sfx.CATEGORIES) else rng.choice([c for c, _i, _l in sfx.CATEGORIES[:-1]])
    params = sfx.generate(cat, rng)
    quals = {}
    if rng.random() < 0.25:
        q = rng.choice(list(sfx.QUALITIES))
        quals[q] = round(rng.uniform(0.3, 0.8), 2)
    label = dict((c, l) for c, _i, l in sfx.CATEGORIES)[cat]
    return {"params": params, "qualities": quals, "mix": {}, "seed": rng.randint(1, 99999), "label": label.split(" /")[0].lower()}
