#!/usr/bin/env bash
# Builds the ready-to-run Windows folder of Pan (like Whisk's): unzip it and double-click Pan.exe.
#   Pan.exe + Electron files     the window (Electron, same version as Whisk)
#   resources/app                desktop/ (main.js, preload.js, loading screen, icons)
#   resources/pan                the sound engine and the interface (pan.py, *.py, static/, examples/)
#   resources/python             a private Python (python-build-standalone) that runs the engine
# Needs: the Electron Windows zip, the python-build-standalone Windows tarball, node + the "resedit" npm package.
#   tools/build_win.sh ELECTRON_WIN_ZIP PYTHON_TGZ OUT_DIR [RESEDIT_NODE_MODULES]
# Shortcut for a code-only update: copy the files over resources/pan and resources/app of an existing build.
set -euo pipefail
EZIP=${1:?electron-v33.4.11-win32-x64.zip}; PYTGZ=${2:?cpython-3.12.x-x86_64-pc-windows-msvc-install_only_stripped.tar.gz}; OUT=${3:?output folder}
RS=${4:-}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
VER=$(node -p "require('$ROOT/desktop/package.json').version")
DIR="$OUT/Pan"
rm -rf "$DIR"; mkdir -p "$DIR"
echo "· Electron"; unzip -q "$EZIP" -d "$DIR"
mv "$DIR/electron.exe" "$DIR/Pan.exe"; rm -f "$DIR/resources/default_app.asar"; mv "$DIR/LICENSE" "$DIR/LICENSE.electron.txt"
echo "· desktop shell"; mkdir -p "$DIR/resources/app"; cp -r "$ROOT/desktop/"{main.js,preload.js,loading.html,package.json,assets} "$DIR/resources/app/"
echo "· engine + interface"; mkdir -p "$DIR/resources/pan"
cp "$ROOT"/*.py "$DIR/resources/pan/"
cp -r "$ROOT/static" "$ROOT/examples" "$DIR/resources/pan/"
cp "$ROOT/README.md" "$ROOT/THIRD_PARTY.md" "$DIR/resources/pan/" 2>/dev/null || true
find "$DIR/resources/pan" -name __pycache__ -prune -exec rm -rf {} +
echo "· private Python"; tar xzf "$PYTGZ" -C "$DIR/resources"           # -> resources/python/python.exe
rm -rf "$DIR/resources/python/Lib/test" "$DIR/resources/python/Lib/idlelib" "$DIR/resources/python/Lib/tkinter" "$DIR/resources/python/tcl" 2>/dev/null || true
echo "· icon + version info"
NODE_PATH="${RS:-$(npm root -g)}" node "$ROOT/tools/winexe.mjs" "$DIR/Pan.exe" "$ROOT/desktop/assets/icon.ico" "$VER"
cp "$ROOT/desktop/ship/LEGGIMI - README.txt" "$DIR/"; cp "$ROOT/THIRD_PARTY.md" "$DIR/THIRD-PARTY LICENSES.txt"; cp "$ROOT/static/assets/ICON-LICENSES.txt" "$DIR/LICENSE-icons.txt"
echo "done: $DIR (add Pan Manual.pdf, then zip)"
