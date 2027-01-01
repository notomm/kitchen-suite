#!/usr/bin/env bash
# Builds the three deliverables (guide §7) into dist/:
#   "Diffuser 0.13 beta (Windows).zip", "Diffuser 0.13 beta - source code.zip", "Diffuser Manual.pdf"
# Steps: unzip Electron 33.4.11 for Windows, rename electron.exe to Diffuser.exe,
# delete default_app.asar, copy the shell into resources/app and the program into
# resources/diffuser, run resedit (icon and version info), zip.
# Needs: bash, zip, unzip, node (with npm), python3 + playwright + a Chrome (for the
# manual's screenshots and PDF), rsvg-convert (icons).
# Usage: tools/build_win.sh [path to electron-v33.4.11-win32-x64.zip]
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
APP=Diffuser; VER_SHORT="1.0.0-beta.12"; VERSION="1.0.0-beta.12"; ELECTRON=33.4.11
NAME="$APP $VER_SHORT beta"
DIST="$ROOT/dist"; STAGE="$DIST/$NAME"
EZIP="${1:-$ROOT/cache/electron-v$ELECTRON-win32-x64.zip}"
# LuxCoreRender (0.10): pyluxcore from PyPI (Apache-2.0) on a standalone CPython 3.12 (python-build-standalone, PSF + bundled licenses)
LUXVER=2.11.2; PYB="cpython-3.12.8+20241206-x86_64-pc-windows-msvc-install_only_stripped.tar.gz"
PYZIP="$ROOT/cache/$PYB"; LUXWHL="$ROOT/cache/pyluxcore-$LUXVER-cp312-cp312-win_amd64.whl"
# FFmpeg (0.12): BtbN's LGPL Windows build (LGPL v3), only ffmpeg.exe, for Ogg Theora (Godot) and HAP (Unreal) videos
FFZIP="$ROOT/cache/ffmpeg-win64-lgpl.zip"; FFREV="N-130238-gbd505dec27-20261218"
CHROME="${CHROME:-/usr/bin/google-chrome}"

echo "== 0. tools"
if [ ! -d "$ROOT/node_modules/resedit" ] || [ ! -d "$ROOT/node_modules/lucide-static" ]; then (cd "$ROOT" && npm install --no-audit --no-fund); fi
if [ ! -f "$EZIP" ]; then
  mkdir -p "$(dirname "$EZIP")"
  curl -L -o "$EZIP" "https://github.com/electron/electron/releases/download/v$ELECTRON/electron-v$ELECTRON-win32-x64.zip"
fi

if [ ! -f "$PYZIP" ]; then curl -L -o "$PYZIP" "https://github.com/astral-sh/python-build-standalone/releases/download/20241206/${PYB//+/%2B}"; fi
if [ ! -f "$FFZIP" ]; then curl -L -o "$FFZIP" "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl.zip"; fi
if [ ! -f "$LUXWHL" ]; then python3 -m pip download "pyluxcore==$LUXVER" --no-deps --only-binary=:all: --platform win_amd64 --python-version 3.12 -d "$ROOT/cache"; fi

echo "== 1. checks"
for f in app/*.js diffuser/js/*.js tools/*.mjs; do node --check "$f"; done
python3 -m py_compile tools/*.py app/luxcore/*.py

echo "== 2. icons, icon set, manual"
python3 tools/make_icons.py
node tools/make_icons_js.mjs "$ROOT/node_modules"
python3 tools/csp_hash.py diffuser/index.html
python3 tools/make_docs.py
python3 tools/check_docs.py
if [ "${SKIP_SHOTS:-0}" != "1" ]; then python3 tools/shots.py "$CHROME"; python3 tools/make_docs.py; fi
python3 tools/make_pdf.py "$DIST/$APP Manual.pdf" "$CHROME"

echo "== 3. Electron"
rm -rf "$STAGE"; mkdir -p "$STAGE"
unzip -q "$EZIP" -d "$STAGE"
mv "$STAGE/electron.exe" "$STAGE/$APP.exe"
rm -f "$STAGE/resources/default_app.asar"
mv "$STAGE/LICENSE" "$STAGE/LICENSE.electron.txt"

echo "== 4. the shell and the program"
mkdir -p "$STAGE/resources/app" "$STAGE/resources/diffuser"
cp -r app/. "$STAGE/resources/app/"; rm -rf "$STAGE/resources/app/luxcore/__pycache__"
cp -r diffuser/. "$STAGE/resources/diffuser/"
mkdir -p "$STAGE/examples"; cp -r examples/plugins "$STAGE/examples/"
cp "$DIST/$APP Manual.pdf" "$STAGE/"
cp LICENSE.txt "THIRD-PARTY LICENSES.txt" "$STAGE/"
cp "LEGGIMI - README.txt" "$STAGE/"

echo "== 4b. LuxCoreRender: Python + pyluxcore in resources/luxcore (no Blender needed)"
LUX="$STAGE/resources/luxcore"; mkdir -p "$LUX"
tar -xzf "$PYZIP" -C "$LUX"
PY="$LUX/python"
rm -rf "$PY/tcl" "$PY/include" "$PY/libs" "$PY/Scripts" "$PY/Lib/site-packages/"pip* \
  "$PY/Lib/"{test,idlelib,tkinter,turtledemo,ensurepip,lib2to3,pydoc_data,venv,__pycache__} \
  "$PY/DLLs/"{_tkinter.pyd,tcl86t.dll,tk86t.dll,_msi.pyd,winsound.pyd} "$PY/DLLs/"_test*.pyd
unzip -q "$LUXWHL" -d "$PY/Lib/site-packages" -x 'pyluxcoretest/*'
mkdir -p "$LUX/licenses"
cp "$PY/LICENSE.txt" "$LUX/licenses/Python LICENSE.txt"
cp "$PY/Lib/site-packages/pyluxcore-$LUXVER.dist-info/licenses/"* "$LUX/licenses/"
echo "LuxCoreRender $LUXVER (pyluxcore, Apache-2.0, https://luxcorerender.org) on CPython 3.12.8 (python-build-standalone)." > "$LUX/README.txt"

echo "== 4c. FFmpeg in resources/ffmpeg (a separate program Diffuser runs; LGPL v3)"
FF="$STAGE/resources/ffmpeg"; mkdir -p "$FF"
unzip -q -j -o "$FFZIP" '*/bin/ffmpeg.exe' -d "$FF"
unzip -q -p "$FFZIP" '*/LICENSE.txt' > "$FF/LICENSE.txt"
REV=$(grep -a -o 'N-[0-9]*-g[0-9a-f]*-[0-9]*' "$FF/ffmpeg.exe" | head -1 || true)
cat > "$FF/README.txt" <<EOT
FFmpeg ${REV:-$FFREV} (Windows x64, LGPL build by BtbN/FFmpeg-Builds), licensed under the GNU LGPL v3 (LICENSE.txt).
Diffuser runs it as a separate program to write Ogg Theora (.ogv, Godot) and HAP (.mov, Unreal) videos.
Corresponding source: FFmpeg https://git.ffmpeg.org/ffmpeg.git (the commit after "-g" in the version above),
and the build scripts with every library version: https://github.com/BtbN/FFmpeg-Builds
You can replace ffmpeg.exe with your own build of FFmpeg (it needs libtheora and the HAP encoder with snappy).
EOT

echo "== 5. icon and version info"
node tools/winexe.mjs "$STAGE/$APP.exe" app/icons/icon.ico "$VERSION"

echo "== 6. zips"
rm -f "$DIST/$NAME (Windows).zip" "$DIST/$NAME - source code.zip"
(cd "$DIST" && zip -q -r -9 "$NAME (Windows).zip" "$NAME")
(cd "$ROOT/.." && zip -q -r -9 "$DIST/$NAME - source code.zip" "$(basename "$ROOT")" -x "*/node_modules/*" "*/dist/*" "*/cache/*" "*/__pycache__/*")
ls -la "$DIST"
echo "done"
