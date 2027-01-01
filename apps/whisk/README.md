WHISK 1.0.0-beta.12 - low-poly pixel-art kit builder
===================================================
"Like a blender, but less powerful."

>>> Start Whisk from the desktop shortcut. Do not copy Whisk.exe out of its installation directory. <<<
    Whisk.exe needs the files next to it (DLLs, resources): a copied Whisk.exe does not start on its own.
    The first time, double-click Whisk.exe inside this folder: the welcome window offers a desktop shortcut
    (and to open .wsk files with Whisk). Later: Workspace > Preferences > Desktop > Desktop shortcut.

Start: no installation, keep the whole folder together.
The first start adds a "Whisk" shortcut to the Start menu, so Windows search finds it as "Whisk" (it always points to the
version you opened last). To remove it: delete Whisk from %APPDATA%\Microsoft\Windows\Start Menu\Programs.
First start: Windows SmartScreen may say "Windows protected your PC" (the app is not code-signed): click "More info" -> "Run anyway".

Data (collections, your textures, your prefabs, settings) is saved automatically in %APPDATA%\Whisk\WhiskData
(Preferences > Desktop > Open data folder).

Mouse: left-drag orbit, right-drag (or Shift+drag) pan, wheel zoom toward the cursor, click to select.
Press "? Help" in the app for all shortcuts.

Kits / bundles: start screen > "Import a bundle" (drop a .wsk kit), or File > Import a bundle.

MANUAL
- "Whisk Manual.pdf" in this folder, and inside the app: ? Help or F1. Hover any button for a tooltip with "Open in docs".

THIS IS A BETA
- Thanks for testing! Things can break: save often (Ctrl+S). Whisk also keeps a recovery copy of unsaved work
  (start screen > Recover last session).
- REPORT A BUG: press the bug button (top right). Write what you did and what happened, then "Open on GitHub"
  (or "Copy report"). It adds the version, your system and the last errors. Nothing is sent automatically.
- Unzip into its own folder and keep the whole folder together.

WHAT'S IN IT
- Build pieces from primitives and prefabs, Edit Mode (extrude, inset, bevel, loop cut, hide H / Alt+H), pixel AO bake.
- Texture Editor (seamless, shapes, transparent pixels, effect masks) and Texture Paint directly on the model.
- Shading workspace: animated textures and shader materials (Godot .gdshader, or Blender / Unreal node names).
- Animation workspace: idle animations like Godot's AnimationPlayer.
- Level Tester: paint pieces on a GridMap-like grid with autotile, export as .glb or a Godot scene with a GridMap.
- Export: .glb / .gltf / .obj / .fbx / .blend (with Blender) / Unreal 5, and a Godot MeshLibrary export.
- Panels you can move like in Adobe apps: drag a panel tab to another dock, split, or float it; Window menu shows/hides
  panels; your own workspaces (Workspace > New workspace...), export / import them as .wskws.json.
- Customize Theme: colours, bundled fonts (or your own), wallpaper. Themes are .uitheme files shared with Pan.
- Library of collections, variants, voxelize, text tool, navmesh tiles, Claude Code (MCP) bridge, plugins.

KNOWN LIMITS
- Godot, Blender and Unreal exports were checked by their file formats; tell me if something imports wrong.
- Not code-signed: Windows SmartScreen asks "More info" -> "Run anyway" the first time.
