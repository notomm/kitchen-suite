#!/usr/bin/env bash
# Builds the ready-to-run Windows folder of Colander (like Whisk, Pan and Spatula): unzip it and double-click Colander.exe.
#   Colander.exe + Electron files   the window (Electron 33.4.11, renamed)
#   resources/app                   app/ (main.js, preload.js, overlay.js, mcp.js, core/, loading screen, package.json, icons)
#   resources/colander              the interface (colander/)
# Needs: the Electron Windows zip, node (tools/package.json: resedit, pe-library), the manual PDF (tools/make_pdf.py).
#   tools/build_win.sh electron-v33.4.11-win32-x64.zip OUT_DIR FFMPEG_EXE
#   FFMPEG_EXE: ffmpeg.exe for Windows (github.com/eugeneware/ffmpeg-static/releases/download/b6.0/ffmpeg-win32-x64.gz, gunzipped)
set -euo pipefail
EZIP=${1:?electron-v33.4.11-win32-x64.zip}; OUT=${2:?output folder}; FFMPEG=${3:?ffmpeg.exe for Windows}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
VER=$(node -p "require('$ROOT/app/package.json').version")              # 0.1.0-beta
SHORT=$(node -p "'$VER'.replace(/-beta$/, '').replace(/^(\d+\.\d+)\.0$/, '\$1')")   # 0.1.0-beta -> 0.1, 0.5.1-beta -> 0.5.1
NAME="Colander $SHORT beta"; DIR="$OUT/$NAME"
echo "· checks"; for f in "$ROOT"/app/*.js "$ROOT"/app/core/*.js "$ROOT"/colander/js/*.js; do node --check "$f"; done
node "$ROOT/tools/make_docs.mjs"
[ -f "$ROOT/docs/Colander Manual.pdf" ] || python3 "$ROOT/tools/make_pdf.py"
rm -rf "$DIR"; mkdir -p "$DIR"
echo "· Electron"; unzip -q "$EZIP" -d "$DIR"
mv "$DIR/electron.exe" "$DIR/Colander.exe"; rm -f "$DIR/resources/default_app.asar"; mv "$DIR/LICENSE" "$DIR/LICENSE.electron.txt"
echo "· desktop shell"; mkdir -p "$DIR/resources/app"; cp -r "$ROOT/app/"{main.js,preload.js,overlay.js,mcp.js,loading.html,package.json,assets,core} "$DIR/resources/app/"
echo "· interface"; cp -r "$ROOT/colander" "$DIR/resources/colander"
echo "· ffmpeg (recording)"; mkdir -p "$DIR/resources/ffmpeg"; cp "$FFMPEG" "$DIR/resources/ffmpeg/ffmpeg.exe"; cp "$ROOT/vendor/ffmpeg/"*.txt "$DIR/resources/ffmpeg/"
echo "· docs + licences"
cp "$ROOT/docs/Colander Manual.pdf" "$DIR/"
cp "$ROOT/ship/README.txt" "$DIR/LEGGIMI - README.txt"; cp "$ROOT/ship/LICENSE.txt" "$DIR/LICENSE.txt"; cp "$ROOT/ship/THIRD-PARTY LICENSES.txt" "$DIR/"
echo "· icon + version info"; (cd "$ROOT/tools" && node winexe.mjs "$DIR/Colander.exe" "$ROOT/app/assets/icon.ico" "$VER")
echo "· zip"; (cd "$OUT" && rm -f "$NAME (Windows).zip" && zip -qr -9 "$NAME (Windows).zip" "$NAME")
echo "done: $OUT/$NAME (Windows).zip"
