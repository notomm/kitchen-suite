#!/bin/bash
# Builds "Spatula <ver> beta (Windows).zip": a folder that runs straight away (no installer).
#  1. unzip electron-v33.4.11-win32-x64.zip   2. rename electron.exe to Spatula.exe, delete default_app.asar
#  3. copy app/ into resources/app and spatula/ into resources/spatula   4. resedit (icon + version info)   5. zip
# Usage: tools/build_win.sh <electron-v33.4.11-win32-x64.zip> <node_modules with resedit + pe-library> <out dir> [manual pdf]
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; EZIP="$1"; NM="$2"; OUT="$3"; PDF="$4"
VER=$(node -p "require('$ROOT/app/package.json').version.replace(/-beta$/, '')"); SHORT=$(echo "$VER" | sed -E 's/^([0-9]+\.[0-9]+)\.0$/\1/')
NAME="Spatula $SHORT beta"; STAGE=$(mktemp -d); D="$STAGE/$NAME"; mkdir -p "$D"
echo "checking the code"; for f in $(find "$ROOT/app" "$ROOT/spatula/js" "$ROOT/tools" -name '*.js' -o -name '*.mjs' | grep -v node_modules); do node --check "$f"; done
python3 "$ROOT/tools/make_docs.py" --check >/dev/null
unzip -q "$EZIP" -d "$D"; mv "$D/electron.exe" "$D/Spatula.exe"; rm -f "$D/resources/default_app.asar"; mv "$D/LICENSE" "$D/LICENSE.electron.txt"; mv "$D/LICENSES.chromium.html" "$D/LICENSES.chromium.html" 2>/dev/null || true
mkdir -p "$D/resources/app" "$D/resources/spatula"; cp -r "$ROOT/app/." "$D/resources/app/"; cp -r "$ROOT/spatula/." "$D/resources/spatula/"
if [ -d "$ROOT/starter" ] && ls "$ROOT/starter"/* >/dev/null 2>&1; then cp -r "$ROOT/starter" "$D/resources/"; echo "starter packs: $(ls "$ROOT/starter")"; fi   # CC0 starter libraries (installed into the library on first start)
cp -r "$ROOT/plugin-examples" "$ROOT/examples" "$D/"; cp "$ROOT/LEGGIMI - README.txt" "$ROOT/LICENSE.txt" "$ROOT/LICENSE-icons.txt" "$ROOT/THIRD-PARTY LICENSES.txt" "$D/"
[ -n "$PDF" ] && cp "$PDF" "$D/Spatula Manual.pdf"
NM_DIR="$NM" node "$ROOT/tools/winexe.mjs" "$D/Spatula.exe" "$ROOT/app/assets/icon.ico" "$VER"
mkdir -p "$OUT"; rm -f "$OUT/$NAME (Windows).zip"; (cd "$STAGE" && zip -qr -9 "$OUT/$NAME (Windows).zip" "$NAME")
rm -rf "$STAGE"; echo "built: $OUT/$NAME (Windows).zip"
