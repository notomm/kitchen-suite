# Export jobs

An export job runs a Kitchen program with no window: it opens one project file, exports it with the program's own Godot exporter and then quits. The Godot add-on [Kitchen Easy Import](https://github.com/notomm/godot-kitchen-easy-import) uses export jobs, so the files it brings into Godot are the same as the ones you get from **File ▸ Export** in each program. Whisk, Diffuser, Spatula and Ladle can also export [for Unreal](#for-unreal-engine).

```
<program executable> --kitchen-export=<spec.json>
```

```json
{ "input": "C:/Projects/Forest.dfsr", "out": "C:/Temp/kei-123", "what": ["scene"], "options": {}, "timeout": 900 }
```

- `input` is the project. The program reads it and never changes it.
- `out` is the folder the job writes into. The job writes nothing anywhere else.
- `what` says which parts to export. Each program has its own list (see below). An empty list means the program's default.
- `options` holds settings for each program.
- `timeout` is in seconds (30–7200; the default is 900).

A job has its own throw-away settings folder, so it can run while you have the same program open. It never shows the start window, the language picker or the update check, and it doesn't start the program's Claude (MCP) server.

When the job ends, the program writes `<out>/kitchen-export.json` and quits:

| Exit code | Meaning |
|---|---|
| 0 | Done. `ok` is `true`. |
| 1 | The export failed. `error` says why. |
| 2 | The job took longer than `timeout`. |
| 3 | The spec could not be read (the message is on stderr, and there is no `kitchen-export.json`). |

```json
{ "format": "kitchen-export", "version": 1, "app": "whisk", "appVersion": "1.0.0-beta.2",
  "input": "…", "what": ["library", "levels"], "ok": true,
  "items": [ { "id": "whisk:library:Dungeon", "kind": "meshlib", "name": "Dungeon", "main": "library/Dungeon.glb",
               "files": ["library/Dungeon.glb", "…"], "deps": [], "meta": { } } ],
  "warnings": [] }
```

Paths in `items` are relative to `out`. Item `id`s don't change between exports of the same project, so a tool can use them to find what it imported last time.

## Whisk (`.wsk`)

| `what` | Item `kind` | What it holds |
|---|---|---|
| `library` | `meshlib` | `library/<name>.glb` (one MeshInstance3D per piece, in MeshLibrary order), `shaders/`, `textures/`, and `make_meshlibrary.gd` (the same files as Export ▸ Godot MeshLibrary). `meta.surfaces` maps glTF material names to shaders and textures. `meta.pieces` lists the item names in order. |
| `levels` | `level` | `levels/<level>.json` with `cells` (the packed triples that a GridMap keeps in `data.cells`), `cell_size` and `cell_center_y`. `under` (only when there is some, from beta.13): the triples of the ground tiles that lie under another piece of `cells`, for a second GridMap. `deps` holds the library item. Asking for `levels` also exports `library`. |

Options: `collision` (true): adds trimesh collision to each item. `unlit` (true): shows the baked shading exactly as in Whisk.

## Diffuser (`.dfsr`)

| `what` | Item `kind` | What it holds |
|---|---|---|
| `scene` (default) | `godot-project` | `<name>_godot/`, the same Godot 4 project as Export ▸ Godot 4 project: `<name>.tscn` (GPUParticles3D, WorldEnvironment, lights, meshes, AnimationPlayer), `diffuser/` (shaders, scripts, sprites, textures). Its paths start at `res://`, so a tool that puts the folder somewhere else has to change them. `meta.node_types` counts the nodes of each type. |

Rendered videos and pictures are files on disk already. Godot imports them without a job.

## Spatula (`.spat`)

| `what` | Item `kind` | What it holds |
|---|---|---|
| `scene` (default) | `spatula-scene` | `scene/<name>.tscn` with every model, AnimationPlayer (cutscenes included) and AnimationTree, `animations/*.tres`, `models/*.glb`. |
| `kit` | `spatula-kit` | `kit/characters/<character>.tscn` for each character, with its rig and animations. `main` is `spatula_export.json`, which lists them. |
| `character` | `spatula-character` | `character_<name>/…` for one character (`options.character` is its name or id; it can be left out when the project has only one). |
| `library` | `spatula-library` | `library/…` with the AnimationLibrary resources only. |

Options: `withAnims` (true), `reset` (true), `bakeTree` (true). `meta` lists `characters`, `cutscenes` and `animations`. Files inside each folder point to each other with relative paths.

## Ladle (`.ladl`)

| `what` | Item `kind` | What it holds |
|---|---|---|
| `pieces` (default) | `ladle-piece` | One item for each artboard: `pieces/<artboard>.tscn` (Control nodes and an AnimationPlayer), with the `pieces/art/`, `pieces/fonts/`, `pieces/shaders/` and `pieces/models/` files it uses, and `ladle_ui.gd` or `ladle_3d.gd` when it has buttons or 3D views. Artboards of one project share those folders. |

Options: `piece`: the name or id of one artboard (all of them without it). `meta` has `size` and `animations`. Ids use the artboard's own id, so renaming it doesn't change them. Files point to each other with relative paths.

## Pan (`.pan`)

Pan has no export job. A `.pan` file is a zip with the project JSON and its audio files, which the add-on reads directly.

## For Unreal Engine

With `"engine": "unreal"` in `options`, Whisk, Diffuser, Spatula and Ladle give the files of their Unreal export. Whisk and Ladle do this from Kitchen Suite 1.0.0-beta.12, Diffuser and Spatula from 1.0.0-beta.13. Older versions don't know the option and give the Godot files, so check that the item `kind`s start with `unreal-`.

| Program | Item `kind` | What it holds |
|---|---|---|
| Whisk, `library` | `unreal-library` | `library/<name>.glb`, its textures, `whisk_unreal.json` and `whisk_unreal_import.py`, which makes the meshes and materials inside Unreal. Set the global `KITCHEN_DEST` before you run the script to choose the Content Browser folder. `meta.pieces` lists the mesh names. |
| Whisk, `levels` | `unreal-level` | `levels/<level>.json`. `instances` holds `[piece, x, y, z, turns]`: the place of the piece in `pieces`, its position in metres with Y up, and its quarter turns around Y. `deps` holds the library item. |
| Ladle | `unreal-ui` | `project/Ladle/<name>/` with `ladle.json` and the textures: one plan for all the artboards. `meta.script` is the importer, and its `project(subsystem, data, folder, base)` makes the Widget Blueprints in the folder `base`. |
| Ladle | `unreal-plugin` | `project/Plugins/LadleUI/`, the plug-in that runs the buttons, puppets and 3D views. |
| Diffuser | `unreal-scene` | `<name>_unreal/` with `scene.glb`, `manifest.json`, its textures and caches, and `import_to_unreal.py` (`meta.script`). Set `KITCHEN_DEST` to choose the folder, and `KITCHEN_PLACE` to `False` to leave the open level alone. With `KITCHEN_DEST` the script leaves the scattered plants to you: they are in `scatter` in the manifest. |
| Spatula, `characters` | `unreal-characters` | `characters/<model>.glb` for each 3D model, with every animation as a clip. `meta.models` lists the files and clips. |
| Spatula, `cutscenes` | `unreal-cutscene` | One item for each cutscene: `cutscene_<name>/` with its actors, sounds and level, and `spatula_unreal_cutscene.py` (`meta.script`), which builds a Level Sequence in the open level. Set `KITCHEN_DEST` to choose the folder. |
