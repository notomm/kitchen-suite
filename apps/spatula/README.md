# Spatula (source)

2D & 3D rigging and animation for games: Blender + Godot workflows, After Effects ergonomics, Godot AnimationPlayer animations 1:1.
Part of the Kitchen Suite (see `Kitchen_Suite_Guide.md`, the shared style and architecture guide).

## Layout
- `app/` – the Electron shell (`main.js`, `preload.js`, loading screen, icons). Goes to `resources/app`.
- `spatula/` – the program: plain ES modules, no framework, no bundler, no build step. Goes to `resources/spatula`.
  - `js/core/anim.js` Godot animation model and evaluation (no DOM) · `js/core/doc.js` the document, undo, events
  - `js/edit.js` property ↔ track mapping (the After Effects rule) · `js/viewport.js` (also: the orientation gizmo, Shift 90° snap, G grab, bone shapes, 3D weight painting stored in `rig3d.paint`) · `js/timeline.js` · `js/inspector.js` · `js/scene.js`
  - `js/io/` .spat, import (glTF/FBX/Whisk/PNG/ORA/audio; `gltfpack.js` packs a .gltf with separate .bin and pictures into a GLB), Whisk geometry, `models.js` model instances (with `applied`, the Apply Transform matrix) · `js/mocap.js` the local model state + Mocap editor
  - `js/core/tree.js` the Animation Tree (Godot state machine data + playback, no DOM) · `js/treeeditor.js` its graph editor and preview
  - `js/io/export.js` Godot `.tscn`/`.tres` writers, glTF export, clip baking · `js/exportui.js` the Export dialog · `app/blender/spatula_blender.py` headless Blender (.glb → .fbx/.blend)
  - `js/kits.js` rig profiles, relative animations, `.skit` / `.sanim` kits, applying / retargeting packs · `js/packs.js` CC0 pack installer (catalog, OpenGameArt download in `main.js` `packDownload`, unzip, `SpatulaData/Library/Packs/<id>/pack.json`, starter zips from `resources/starter`) · `js/bodymask.js` Body-Mask states (mask sets, Godot Blend2 filters, baking) · `js/kitpanel.js` the Kits panel (character slots with thumbnails; the solo view is `SOLO` in `viewport.js`, viewport-only) and the library (SpatulaData/Library on desktop, IndexedDB in the browser), with one-click Starter animations for a selected humanoid (`starterRow`, `applyPackNow`)
  - `js/sheetfx.js` the spritesheet effects stack (outline, dither, posterize, palette, adjust, alpha)
  - `js/spritesheet.js` spritesheets (render camera, directions, layout, Godot SpriteFrames; capture via `captureFrame` in `viewport.js`) · `js/sheetui.js` its dialog
  - `js/rig3d.js` also finds the wrist (`findWrist`) and the fingers of a hand (`detectFingers`) and maps finger names of every common convention (`fingerCanon`); `freshBounds` refreshes skinned bounds before measuring
  - `js/autorig2d.js` Auto-rig 2D: side/front humanoid templates fitted to a 2D character's outline, parts attached by name (`adoptParts` for picture groups); the 3D Adjust-joints mode lives in `viewport.js` (`startJoints`)
  - `js/mocap2d.js` motion capture onto 2D characters (bones by name, solved in 2D)
  - `js/director.js` the Director workspace (registered through `layout.registerWorkspace` / `registerPanel`): cutscenes, cameras and cuts, actors' clips, sounds, Perform (WASD / gamepad), render and export · `js/core/cutscene.js` cutscene data (`clipLayers`, `camAt`, `flatten`) · `js/io/render.js` video render (WebCodecs + vendored webm-muxer / mp4-muxer) · `js/lipsync.js` lip-sync from a sound (Simple / AI; record a voice, strength and smoothing in Director) (Simple analyser; optional HeadAudio model installed from Preferences)
  - `js/io/tscn.js` Godot scene (.tscn) import for the Director: instanced models (nested scenes too) and Camera3D nodes
  - `js/core/cutscene.js` cutscene data: cameras' keyed `current`, clip layers (blends, face lane), flatten (Unreal), sound-bound keys, and `upgradeDoc` (older projects: shared clips split, cuts → current keys, 3D / 2D scenes)
  - `js/face.js` facial rigging: blend-shape names → the 52 ARKit controls (`canonFace`), presets, sliders, Remap, bone face rig (`addFaceBones`; weights by `rig3d.faceFalloff`), face mocap baking (`faceBake`) · `js/facewin.js` the Face panel (macro sliders, links, Key pose) · `js/facetrack.js` MediaPipe Face Landmarker (optional model, `models-face`)
  - `assets/extras/` extra characters unlocked in Preferences, as ready .skit files (MakeHuman CC0 base meshes: `tools/extras/make_basemeshes.py` then `make_extras.txt`; `faber.skit`: Faber, the hand-drawn 2D test character, built from the artist's PSD on Ratchet's rig, bones and clips)
  - Edit skeleton (3D, build bones by hand) lives in `viewport.js` (`startJoints`, `jointOps`) with its panel in `rigpanel.js`
  - `js/mirrorpose.js` mirror posing (a bone's partner on the other side follows, keys included)
  - `js/animmanage.js` deleting animations (one, many in the Manage animations window, a pack's clips on one character; tree-use warnings)
  - `js/mocapsolve.js` tracked points → bone keys (limbs out of the picture stay at rest) · `js/mocap.js` the Mocap editor (trim strip, crop, mirror, tracking) · `js/mocapcam.js` the webcam recorder (countdown, MediaRecorder; video only) · quick prep (`prepFrame`) lives in `js/posetrack.js`
  - `js/io/layered.js` layered pictures (the reader is shared with Ladle: `packages/suite-core/ui/layered.js`): PSD/PSB reader, Procreate (plist + NSKeyedArchiver + LZO), Illustrator via PDF.js → one tree for `importLayered`
  - `js/mascot.js` Spat, the built-in mascot, from the hand-made source files in `assets/mascot/` (2D: a body puppet with Body/Head bones, four limb puppets and a Face swap group that follow them (`o.follow`, a RemoteTransform2D in Godot); 3D: the model auto-rigged, with a face plane; Idle/Wave/Walk/Run and the tutorial Animation Tree). `tools/make_mascot.py` makes those assets (and the example files) from `tools/mascot/mascot.ai` and `mascot.glb`, reading the .ai's native data (hidden groups included) with `tools/ai_native.py`
  - `js/faces.js` facial elements: 2D swap groups and 3D face planes (the keyable `expression` property) and how each export bakes them into stepped keys
  - `js/dialogs.js` start window, Welcome, Preferences, Claude · `js/app.js` wiring · `js/mcp-tools.json` the MCP tool list
  - `vendor/` three.js r170 and add-ons, PDF.js 4.10.38 (`vendor/pdfjs`) (imports rewritten to relative paths), `assets/` icons, fonts, Whisk textures
- `tools/` – `build_win.sh` (+ `winexe.mjs`), `make_docs.py` (manual + anchor check + PDF), `shots.py` / `shots_electron.sh` (manual screenshots), `build_icons.mjs`, `make_icons.py`, `make_examples.mjs`
  - `tools/starter/make_side.js` Ratchet (the primitive-shape test character the clips were made on; the shipped extra is Faber) and the Side-view Humanoid clips, called by make_starter
  - `tools/starter/make_starter.js` (+ `make_starter.txt`) rebuilds `starter/*.sanim` (and `spatula-starter-ratchet.skit`) in the browser version: the humanoid pack (overlap-animated: lags, hip sway compensated by the legs) on a capsule mannequin with adult joint proportions (no third-party mesh is used or shipped) Spat's cartoon pack and the 2D side-scroller pack (Spat 2D)
- `examples/`, `plugin-examples/hello-spatula/`

## Run from source
Install Electron 33.4.11 (`npm i -g electron@33.4.11`), then `electron app` from this folder. The page also runs in a normal browser
(serve the folder and open `spatula/index.html`): settings then live in localStorage and desktop-only features are disabled.

## Build (Windows zip)
```
npm i resedit pe-library lucide-static @tabler/icons      # once, anywhere
node tools/build_icons.mjs <node_modules>                  # after using new icons
python3 tools/make_icons.py spatula/assets/icon.svg app/assets
python3 tools/make_docs.py --check --pdf <chrome> "Spatula Manual.pdf"
tools/build_win.sh electron-v33.4.11-win32-x64.zip <node_modules> <out dir> "Spatula Manual.pdf"
```
Developer self-test: `SPATULA_SELFTEST=out.png [SPATULA_SELFTEST_JS=script.js] electron app` captures the window and quits.
