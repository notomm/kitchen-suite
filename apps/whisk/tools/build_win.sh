#!/usr/bin/env bash
# Builds the ready-to-run Windows folder of Whisk: unzip it and start Whisk.exe (or the shortcut it offers to make).
#   from Electron:            tools/build_win.sh electron-v33.4.11-win32-x64.zip OUT_DIR [NODE_MODULES]
#   update an existing build: tools/build_win.sh "Whisk 0.1 beta" OUT_DIR [NODE_MODULES]   (keeps its Electron files)
# NODE_MODULES must contain resedit, pe-library and @electron/asar (default: npm root -g).
set -euo pipefail
SRC=${1:?electron zip or existing Whisk folder}; OUT=${2:?output folder}; NM=${3:-$(npm root -g)}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
VER=$(node -p "require('$ROOT/app/package.json').version")
DIR="$OUT/${NAME:-Whisk}"
rm -rf "$DIR"; mkdir -p "$DIR"
if [ -d "$SRC" ]; then echo "· Electron files from $SRC"; cp -r "$SRC"/. "$DIR/"; rm -f "$DIR/resources/app.asar"
else echo "· Electron"; unzip -q "$SRC" -d "$DIR"; mv "$DIR/electron.exe" "$DIR/Whisk.exe"; rm -f "$DIR/resources/default_app.asar"; fi
echo "· icon (all sizes)"; python3 "$ROOT/tools/make_icon.py"
echo "· app.asar"; NODE_PATH="$NM" node -e "require('@electron/asar').createPackage(process.argv[1], process.argv[2]).then(()=>console.log('  packed'))" "$ROOT/app" "$DIR/resources/app.asar"
cp "$ROOT/README.md" "$DIR/LEGGIMI - README.txt"
echo "· icon + version info"; NODE_PATH="$NM" node "$ROOT/tools/winexe.mjs" "$DIR/Whisk.exe" "$ROOT/app/assets/icon.ico" "$VER"
echo "done: $DIR"
