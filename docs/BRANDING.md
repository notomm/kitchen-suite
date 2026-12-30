# Logos and icons

| Program | Accent | Backdrop | Files |
|---|---|---|---|
| Whisk | `#56a3c1` | `#0a2532` | `packages/suite-core/branding/whisk/` |
| Pan | `#5ebf56` | `#0d2a12` | `…/pan/` |
| Spatula | `#bfa226` | `#2a0e12` | `…/spatula/` |
| Diffuser | `#b257bc` | `#280a2b` | `…/diffuser/` |
| Colander | `#bc6f57` | `#2d1710` | `…/colander/` |
| Ladle (in development) | `#9474d6` | `#190f33` | `…/ladle/` (`mark-editable-stroke.svg` = the line itself) |
| Kitchen Suite Manager | `#5665bf` | `#0d112b` | `…/kitchen-suite-manager/` (made from `kitchen-k-logo.svg`) |
| Recipe (language, own repository) | `#bf5670` | `#300a15` | `…/recipe/` (masters in `notomm/recipe`, folder `branding/`) |

Every program icon is the same recipe: a rounded square (corner radius 18 % of the side) in the accent darkened to about 11 %
lightness, the logo in the accent colour, drawn so its line is **about 79 px thick on a 1024 px icon** (measured on all seven logos)
and about 570–650 px wide and 580–690 px tall. Each folder has `icon.svg`, `icon-256.png`, `icon-1024.png` and `icon.ico`.

- **Kitchen Suite Manager:** `python3 packages/suite-core/branding/make-manager-icon.py [A|B|C|D|E]` rebuilds the icon from the
  K logo; the variant in use is `VARIANT` at the top of the script (**B · Spectrum ring**: the classic icon with a thin border in the five program colours).
- **Document icons** of the file types: `python3 packages/suite-core/branding/make-file-icons.py` (see [FILE_TYPES.md](FILE_TYPES.md)).
- The names and logos are covered by [TRADEMARKS.md](../TRADEMARKS.md).
