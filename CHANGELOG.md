# Changelog

All notable changes to Kitchen Suite are written here, newest first.
Write your changes under **Unreleased** as you work (see CONTRIBUTING.md). When a stable version is
released, the release workflow renames "Unreleased" to that version automatically.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the suite uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **Ladle: Brush settings** window (`F5` in Raster, and on the tablet): stabilization, taper, pressure, tip and texture, with a live sample and a place to try the brush. New settings: Stabilization, Size at the tips.
- **Ladle: shapes and straight lines painted with a brush** (`U` in Raster, and on the tablet): line, arrow, rectangle, circle, triangle, polygon, star, sparkle; outlined or filled.
- **Ladle on a tablet: photos** from the tablet's library, camera or files, placed with the fingers, as a new layer or a new painting.
- **Ladle: copy guides** from one artboard to another, or to all.
- **Ladle: Alt** resizes and draws shapes from the middle, also together with `Shift`.
- **Ladle: Eyedropper** (`I`) in the Vector tools.
- **Ladle: Pucker and bloat**, and a Sparkle among the shapes.
- **Ladle: loose parts** of a shape can be moved with Edit points by dragging inside them, and Ungroup turns them into layers. Add points: hold to move the new point.
- **Ladle: pen tools** as in Illustrator, behind the Pen button: Add points (`+`), Remove points (`-`), Curve points (`Shift+C`).
- **Ladle: Apply rotation and scale** gives a turned shape or group a straight box again, without changing how it looks.
- **All programs, macOS:** every shortcut works with `Cmd` in place of `Ctrl`, and menus, tooltips and manuals show `Cmd` and `Option`.
- **Ladle:** `Ctrl+D` copies the artboard you clicked in the Artboards panel.
- **Ladle: flip** layers and paintings left to right (`Shift+H`) or upside down (`Shift+V`), with their animations.
- **Ladle: Patterns workspace**: 35 ready-made two-tone patterns (rhombi, hexagons, halftones, stripes…) with sliders, tiles you draw or paint with their repeats around them, and Pattern as a fill for any shape.
- **Ladle: paste pictures** copied from a website, a screenshot or a file, and SVG code, with `Ctrl+V`, also as a new layer of a painting.
- **Ladle: blending modes** as in Photoshop (Multiply, Screen, Overlay, Soft light, Hue…) for layers and groups, in the Godot export and, with limits, in Unreal. They also come in from PSD, SVG and Illustrator files, and from paintings.
- **Ladle: Edit points** picks points of several shapes with one drag box, also inside groups; the arrow keys move them.
- **Ladle: Shape builder** (`M`): drag across the areas of overlapping shapes to join them, `Alt` to take them away.
- **Ladle: preview of the finished artboard** (`Ctrl+È`): cropped to its edges, without guides, rulers and selection.
- **Ladle: Divide** now makes separate layers instead of a group, and lines cut the shapes they cross.
- **Ladle:** `Ctrl+E` no longer hides the guides (now `Ctrl+;`).
- **Ladle: rename in place**: double-click a layer, painting layer or artboard, or right-click › Rename, and type in its row.
- **Ladle: paint on an artboard in the Raster workspace**, with all its layers in view: paint can go between any two of them, for example behind a 3D object.
- **Ladle: Remove background**: magic wand, brush and one-click plain backgrounds, then hard, soft or mixed edges with a preview, as a mask or a transparent copy. Without AI.
- **Ladle: AI subject finder** (add-on, off by default): finds a whole subject from a click. Nothing of it is in the download; it is fetched once when you switch it on, and runs only on your computer.
- **Ladle 3D: Turn into a picture**: a 3D view becomes a 2D picture, next to it or in its place.
- **Ladle: groups, texts and several layers together can be scaled on the canvas**, and a new **Effects** menu holds the effect gallery, the shader library, Remove background, Image trace and Liquify.
- **Ladle: clip inside any of the selected layers**, also the one behind, which then stays visible as a background.
- **Ladle: number boxes are sliders**: drag over any number to change it. A chain links scale, or width and height, or leaves them separate.
- **Ladle: Align panel** with edges, middles, even spacing or an exact space, aligned to the selection, the first layer or the artboard. New snap: exactly in the middle between two neighbours, with the distances shown.
- **Ladle: rulers can start anywhere** (drag from their corner), and guides stop at the marks of the rulers.
- **Ladle: Smooth all, Expand and Scramble** for whole shapes, with a live preview.
- **Ladle 3D: easier handles** (move, turn and size together), a **Threshold** look, **Pose bones** for characters, with keys in Godot, and pictures, looks, swatches and shader files that can be dropped on objects.
- **First official plug-ins:** VJing for Diffuser, Montage and Character Creator for Spatula. Install them from Preferences ▸ Plug-ins ▸ Official plug-ins, or from the Manager.
- **Recipe joins the suite**: the scripting language for games, written as text or as nodes, has its place in the README and a card in Kitchen Suite Manager that leads to its own repository.
- **Diffuser: wind moves liquids.** Wind3D nodes, and a **Wind** of the liquid's own, carry streams, drops and spray, ripple pools and are stopped by what stands in the way; **Wind response** sets how much. Baked into the frames every export gets. A liquid baked with a Wind3D already in the scene asks to be baked again.
- **Diffuser: Show in renders** (the camera icon in the Scene panel, right-click, or the Inspector): leaves objects out of pictures and videos while they stay in the viewport and simulations still land on them, for example to reveal a text with a liquid. Godot, Blender and Unreal get them hidden their own way.
- **Diffuser: Inflatables** (add-on, off by default): shapes and 3D texts blown up like foil balloons, rubber balloons, pool toys and cushions. **Fill a box** swells all the letters together until they press against the walls of a box and against each other. Exports get the inflated shape baked into the mesh.
- **Diffuser: axis lines** while moving, rotating or scaling along an axis (G X, R Y, S Z…), as in Blender.
- **Whisk: Retro low-poly kit** (add-on, off by default): 108 textures (CC0 photos shrunk to a small dithered palette) and 158 prefabs for early-2000s console-style towns.
- **Whisk: High-poly modular kit** (add-on, off by default): 89 textures (mostly CC0 photos at 512 px) and 158 prefabs (leafy oak, ash, birch-like and pine trees among them) for modern realistic buildings.
- **Whisk: historic city set** in both style kits: arcades, columns, palazzo windows, church and tower parts, a fountain and stone paving; cast-iron fronts, stacking fire escapes, roof tanks.
- **Whisk: cars** in both style kits: saloon, city cab, SUV and van, with 15 interchangeable *Car paint* textures that fit every body. High-poly about 10,000 triangles, low-poly about 2,200.
- **Whisk: tower set** in both style kits: lobby, glass, slotted, plant, terrace and crown storeys plus a limestone tower, to stack into skyscrapers.
- **Whisk: Lit materials** for the high-poly kit: tiling textures with normal, roughness, metallic, occlusion and glow maps worked out from the colours (no AI), in the Level Tester (Lit preview) and in the .glb, Godot and Unreal exports. The Godot and Unreal exports also hide the texture repeat with a world-space Voronoi scrambler.
- **Whisk: contact shadows** under the cars, trees and props of both style kits: a soft patch of 2 triangles, a normal part you can move or delete. Lit materials leave it out.
- **Whisk: This piece stands on the ground** (bake panel): upper floors no longer get a dark line at the bottom. Kit pieces are guessed from your levels.
- **Whisk: AO looks**: Pixel bands, Retro vertex shading or Realistic smooth. Whisk asks before baking a piece that uses a style kit; the export windows have the choice too.
- **Diffuser: Custom viewport quality.** Rendering ▸ Viewport ▸ Custom sets the Rendered view's resolution, bounces, glass bounces, where it stops refining, when it denoises and the resolution while moving; Diffuser keeps them for every project.
- **Diffuser: cloth and hair simulations (experimental).** Any mesh can be cloth (pinned edge or corners, wind, landing on colliders and the floor) and any mesh or imported model can grow simulated hair. Godot gets them live (a SoftBody3D, and a strand script running Diffuser's solver); Blender, Unreal, Houdini and glTF get the exact motion as shape keys. A Plane now has Subdivide width / depth, like Godot's.
- **Diffuser: wind for cloth and hair** (Add ▸ Forces and colliders ▸ Wind3D): blows along its arrow, everywhere or inside a box, with gusts. Godot gets an Area3D with wind; other engines get it baked into the motion.
- **Diffuser: cloth and hair "In Godot: Baked"**: Diffuser's exact motion (wind included) as a .glb whose blend shapes are the frames, played in a loop, instead of Godot's live SoftBody3D.
- **Diffuser: hair grows on the whole surface** (or the top only, as before), with an **Angle** and a **Combed towards** direction; fur on a sphere, box, capsule or cylinder lies on its own mesh.
- **Diffuser: cloth Pressure** for closed meshes (cushions, balloons), and Godot's `pressure_coefficient` on export.
- **Diffuser: Fabric materials**: cotton, linen, denim, wool felt, silk, velvet, a see-through sheer curtain and lace; materials get **Sheen** (Godot Rim, glTF/Blender Sheen).
- **Diffuser: real-time fur** on any mesh or imported model, animated characters included: hundreds of thousands of strands drawn by a shader, with ready-made looks (fox, plush, shaggy, snow leopard, panther, wool, grass), hair lighting, clumps, and motion from the wind and from the object itself. Live in Godot with the same shader, a wind-driven material in Unreal, Blender's own hair in Blender and Cycles, ribbons elsewhere.
- **Diffuser: Pilot camera** (Inspector ▸ Camera, or Shift+C): goes to the camera's view and lets you fly it, as Blender's Lock Camera to View; with Auto-key it writes keys. 0 now also goes back to your view.
- **Diffuser: materials can be dropped on cloth and liquids** in the viewport, and Wireframe and Solid shading show the simulated cloth.
- **Diffuser: 3D text** (Add ▸ Text): typed straight in the viewport, with bundled, installed or your own fonts, extrusion (also by dragging its front), bevel, alignment and spacing.
- **Diffuser: booleans** (Inspector ▸ Boolean): cut, join or intersect meshes, live and without changing the originals. **Carve text** cuts a text into a surface and **Fill with liquid** fills the cavity.
- **Diffuser: simulations meet**: cloth lands on the real shape of any mesh, on top of fur and on other cloth, and liquids flow over cloth as it moves.
- **Diffuser: volumetric clouds** (World ▸ Clouds): a ray-marched cloud layer with coverage, density, height, thickness, size, wind and colours, drifting on the timeline. Godot gets the same clouds as a sky shader, Unreal a Volumetric Cloud with a Sky Atmosphere, Blender (and Cycles renders) a noise-cloud world.
- **Export jobs** for [Kitchen Easy Import](https://github.com/notomm/godot-kitchen-easy-import), the Godot plug-in: Whisk, Diffuser and Spatula can run hidden with `--kitchen-export=<spec.json>`, export one project with their own Godot exporter into a folder, and quit. They use their own throw-away settings, so they can run while the program is open ([docs/EXPORT_JOBS.md](docs/EXPORT_JOBS.md)).
- **Languages and Language Packs**: every program and the Manager can be used in English, Italiano, Español, Deutsch, Français, Português (Brasil), 简体中文, 日本語, 한국어, العربية (right-to-left) and Türkçe. A first-start picker (native names, no flags), *Preferences ▸ Language* in every program (installed and available packs with size and completion, keep or uninstall the previous pack, Uninstall, a clear restart note) and a Language page in the Manager with **Apply language to entire suite**. Packs (`kitchen-lang-<locale>.zip`) download once into `<appData>/Kitchen/languages`, are shared by every program, are attached to every release and listed in `suite-manifest.json`; until a release has them they come from the repository. Translated: every shared string, the whole Manager, each program's menus, Preferences, dialogs, start window and update and bug prompts, the first chapters of each manual and the whole Manager manual. **Every language except English is an initial AI draft waiting for review by native speakers** ([How to Translate Kitchen Suite](CONTRIBUTING.md#how-to-translate-kitchen-suite), [docs/LOCALIZATION.md](docs/LOCALIZATION.md)).
- Translated read-mes in `docs/readmes/` and a language bar on every read-me.
- **Português (Brasil)** joins the languages (interface, the first manual chapters, the Manager manual and the read-me; an AI draft like the others).
- **Panel texts are translatable**: about 5,100 texts of every program's panels, tooltips and messages are now in the English files (`ui.*` keys, `tools/i18n/harvest.mjs --deep`) and the programs translate them as soon as a language has them. Until translators fill them in, those panels stay English in every language.
- **Translation kits** (`tools/i18n/kit.mjs`): export what a language still needs as small files plus a ready prompt for Gemini, ChatGPT or any chat AI, and import the answers back with every key, placeholder, tag and picture checked ([docs/LOCALIZATION.md](docs/LOCALIZATION.md#translation-kits-translating-with-gemini-chatgpt-or-another-chat-ai)).
- **Plug-ins can be localized**: `window.kitchenI18n.strings({ en: {…}, it: {…} })` in every program, and `"languages"` in `plugin.json` ([docs/PLUGINS.md](docs/PLUGINS.md#localizing-a-plug-in)).
- **Release bot** (`.github/workflows/release-bot.yml`): every Monday it checks whether a new beta, release candidate or stable version is due and opens a "Release X" pull request with the version bump and a short AI-written summary of what's new (GitHub Models, no API key). Merging it publishes the release; closing it waits ([MAINTAINER_GUIDE.md › 2.0](docs/MAINTAINER_GUIDE.md)).
- **[docs/DOWNLOAD.md](docs/DOWNLOAD.md)**: direct downloads of the newest build of every program for every OS, updated by the release workflow; the read-me's Download buttons open it while there are only pre-releases.
- **Kitchen Suite Manager** (`apps/kitchen-suite-manager`): install, update, open, verify, repair and uninstall each program; Stable / Release candidate / Beta channels for the suite or per program; plug-ins of every program and the official list; one theme for the whole suite (*Apply Theme to the Suite*, *Default Dark* / *Default Light*); recent projects with previews; backup / restore of preferences; tray, start at login, background update checks, works offline. Optional: every program still installs and updates on its own.
- **Update check in every program** (Godot style): "Update to version X available. Would you like to install it right now?" with Install now · Later · Skip this version. Silent offline.
- **Light themes**: every program now has a Light theme next to its Dark one, and every program's Dark and Light themes are available in every program (and in the Manager).
- **Document icons** for `.wsk`, `.pan`, `.spat`, `.dfsr` and `.uitheme` on Windows, macOS (with UTIs) and Linux (MIME icons), and Linux file-manager thumbnails of the preview saved in a project.
- `TRADEMARKS.md`, `PLUGIN-EXCEPTION.md`, `docs/LICENSING.md` (license audit), `docs/FILE_TYPES.md`, `docs/BRANDING.md`.
- One monorepo for the whole suite: `apps/whisk`, `apps/pan`, `apps/spatula`, `apps/diffuser`, `apps/colander`.
- `packages/suite-core`: shared, cross-platform code for data folders, desktop shortcuts, Start Menu / Linux menu entries,
  file associations, the Kitchen hub registry, Blender lookup, the macOS menu bar, suite branding and the **Kitchen Package** save container.
- `window.kitchen` in every app (info, desktop shortcut, file associations, Kitchen Packages).
- macOS (`.dmg`, `.zip`) and Linux (`.AppImage`, `.deb`, `.tar.gz`) builds of every app, plus a per-user Windows installer next to the classic portable `.zip`.
- Whisk and Pan now write the Kitchen hub registry entry, like Spatula, Diffuser and Colander.
- `suite-manifest.json` and the update-check contract for the future launcher (`docs/UPDATE_CONTRACT.md`).
- GitHub Actions: CI on Windows, macOS and Linux; tag-driven beta / rc / stable releases.
- Community files: CONTRIBUTING, Code of Conduct, issue and pull-request templates, MAINTAINER_GUIDE.
- **Report a bug** button in every program (top right, next to Claude Code and Help): opens a pre-filled issue on GitHub with the program, its version and your system. Bug reports can be claimed by people who want to fix them (CONTRIBUTING › Claiming a bug).
- **Add-ons** and **Plug-ins** tabs in every program's Preferences, the same everywhere. Plug-ins install from a `.zip`, a folder or a `.js`; an **Official plug-ins** list reads `plugins-registry.json` ([docs/PLUGINS.md](docs/PLUGINS.md)).
- `packages/suite-core/ui`: the shared interface kit (top-right buttons, dialogs, Preferences, Bug Report, theme panel, manual window and manual styles).
- One version for the suite in `version.json`, `npm run bump -- <version>` to change it everywhere, and a CI check.
- `npm run docs:pdf` prints every manual; `tools/docs/run-shots.py` retakes screenshots with the suite's Electron.
- **Ladle, a new program** for interface, HUD and motion design. Artboards with shapes, gradients, a pen, a Pathfinder (unite, subtract, intersect, exclude, divide, trim, merge, crop, minus back), snapping to the real outlines of shapes, rulers, guides and a grid, ready-made shapes and grids, corners you can round and make sharp again, a gradient tool, perspective and skew, text to path, outline stroke, Image trace, a Smooth tool, **Simplify** to remove points a path does not need, text, pictures, groups and components with copies that keep their own text and actions; clipping masks, drop shadow and glow, text on a path, repeat in a circle or a grid, stretchable (9-slice) panels, colour swatches that change everywhere at once, a Paint tool to draw on an artboard; a Raster workspace with 17 brushes (taper, pen pressure for size, opacity and flow, paper grain, scatter, your own brushes) and a pixel-art pencil, layers, selections and **Send to Motion** (each layer becomes a piece you can animate, and can be updated later); a timeline with easing curves; a Shaders workspace with a node graph, a library of 42 ready-made shaders shown moving on your layer, and 2D shaders from godotshaders.com or pasted code, which also become Unreal materials; an effect gallery with 41 stackable effects (threshold, mosaic, hue, blurs, distortions, halftone…) that stay editable, and Liquify; low-poly outlines; puppet warp with keys for shapes, pictures and paintings, which moves in Godot and Unreal too; sprite sheets and trim sheets; before an export Ladle lists what will be different in the engine; shaders work on a layer or on a whole group, can be animated, and become `.gdshader` files in Godot; ready-made movements (pop in and out, slide, drop, pulse, shake…); buttons and toggles with states and actions, tested in **Try it** and exported working, with hooks for Recipe; values and screen pins; export to Unreal 5.9 as Widget Blueprints, with materials for shaders that move; import of Illustrator `.ai` files (artboards, groups, names, hidden states), `.psd`, `.procreate`, `.svg` shapes, Spatula 2D projects and Godot scenes (Control and Node2D, with their animations); `.ladl` projects; export of each artboard to a Godot scene with an AnimationPlayer, and to MP4, WebM with transparency, PNG frames or a sprite sheet. **Link to game** keeps artboards and the Godot scenes they came from in step: saving writes only what changed into the original `.tscn`, and changes in the game come into the open project. Screens that a script draws can be opened, changed and saved back too, with the Ladle pen (`ladle_pen.gd`). Font files can be put into the project. Brushes can be imported from Procreate (`.brush`, `.brushset`) and Photoshop (`.abr`), and there is a smudge tool. A **Draw on a tablet** add-on (off until you switch it on) lets you paint in Ladle from an iPad or another tablet: scan a QR code, nothing to install. A **3D HUD** add-on (off until you switch it on): 3D views between your 2D layers with models (`.glb`, `.gltf`, `.fbx`, `.obj`), 3D Godot scenes (you choose the meshes), 3D text from your shapes, lights, a camera with keys, seven looks and your own Godot 3D shaders, exported as real 3D to Godot and Unreal. Its panels dock, float and resize as in Spatula, with your own workspaces. Claude Code can work in it (off until you switch it on), and it is available in Italian. It has its own manual and document icon, works with Kitchen Easy Import, and the Kitchen Suite Manager installs it.

### Changed
- **Ladle: drawing on a tablet is much faster.** Only the part under the pen is drawn, instead of the whole picture for every point.
- **Ladle shortcuts**: `Ctrl+E` shows and hides the guides (Export to Godot is now `Ctrl+Shift+D`), `X` deletes, `T` is the Text tool, `Shift+T` the tool menu, `Ctrl+Shift+T` Image trace, which is also in the right-click menus, the Inspector and the Pathfinder panel.
- Diffuser lets plug-ins use the camera and microphone (the system still asks once) and connect to helpers on this computer (`ws://127.0.0.1`, `ws://localhost`), for VJing inputs. Nothing remote is allowed.
- Packaging on Windows no longer passes arguments to a shell (Node.js 24 deprecation DEP0190).
- The release bot no longer starts CI on its own pull requests: it only proposes a release from a green `main`, and the release workflow tests everything again (it saved a macOS build that waited for the same scarce runners).
- CI builds the programs on Windows and Linux on every push; macOS builds run in every release and when CI is run by hand (GitHub's free Mac machines are scarce).
- A beta build of the Kitchen Suite Manager starts on the **Beta** channel (a stable build on Stable), so it finds the betas it belongs to.
- The read-me's program cards: each logo now sits on the same line as the program's name and lines up with the text below it.
- **License: Kitchen Suite is now free software under the GNU GPL v3.0 or later** (with a plug-in exception). Diffuser was MIT; Whisk, Pan, Spatula and Colander had no open license. Source files carry SPDX headers.
- The README is a new showcase page.
- Spatula's icon backdrop is now wine red (`#2a0e12`), also on `.spat` document icons.
- The Claude Code connection is now off by default in every program (Whisk, Spatula and Diffuser used to start it on). The robot
  button stays, and turning it on is one click.
- README: the programs' screenshots line up side by side, each *manual* link opens that program's PDF, and a new
  *How Kitchen Suite is made* section.
- Kitchen Suite Manager has a PDF manual too (`npm run docs:pdf` prints all six), readable on GitHub.
- The programs' system IDs (Windows, macOS, Linux and the file types) are now `io.github.notomm.<program>`.
- Release file names never contain spaces (`Kitchen-Suite-Manager-…`).
- Windows-only code (shortcuts, registry, Start Menu, Blender search) now goes through suite-core; Windows behaviour is unchanged.
- Manuals live in `apps/<app>/docs/`.
- Every program is now **1.0.0-beta.1** (Whisk was 0.1, Pan 0.6.2, Spatula 1.35, Diffuser 0.13, Colander 0.6.2).
- The Claude Code, Report a bug and Help buttons look the same and sit in the same place in every program.
- Preferences, dialogs, Customize Theme and the manual window share one look; Colander's theme panel now matches the others.
- Spatula: Faber and the MakeHuman base meshes moved to Preferences ▸ Add-ons. Whisk: Reference images moved to Add-ons. Colander: the AI playtest critique is an add-on.
- The "Windows" tab in Spatula's and Diffuser's Preferences (and Pan's row) is now "This computer".
- Manuals: new Report a bug chapter, fresh screenshots, PDFs printed again.

### Fixed
- **Ladle on a tablet:** zooming no longer makes the drawing jagged, jump or flash, and large changes no longer stay slightly blurred.
- **Ladle: Low poly, Smooth and Smooth all** on a shape made of several parts no longer join one part to the next, and small parts keep their corners.
- **Manager:** the help link on the Plug-ins page is readable in every theme.
- **Project files open with a double-click and show their own icon**, also when the program came from Kitchen Suite Manager or the portable .zip. The Manager registers them when it installs a program, and each program repairs them when it starts. Whisk's `.wsk` files now have the document icon instead of the program's.
- **Pan: exports keep every note.** In a long song, or on a slow computer, some notes were cut before they were rendered, a different few each time.
- **Pan: Mutate and blending work in the SFX workspace.** They stopped with a server error. Mutate also changes lengths in proportion, so a sound no longer shrinks to a click.
- **Pan: the song generator stays in key.** Melodies were carried from chord to chord in semitones, so many of their notes fell outside the scale. They now move in steps of the scale, land on the chord on strong beats and end every phrase on a held note; the bass walks to the next chord inside the scale too. The same seed gives a different song than before.
- **Whisk: no more flickering on prefabs whose parts shared a surface**: plant floor, slotted glass tower and limestone tower, covered walk and battlement, railings, pilaster, bench, crate and a few windows. Pieces already in your projects keep their old parts.
- **Diffuser: path-traced renders and the Rendered view are much cleaner**: with few bounces some of the noise never went away, however many samples were taken. In a test with soft lights, 8 samples now have less noise than 512 had.
- **Diffuser: fur shows in reflections**, through glass and in the shadows it casts, in Rendered shading, path-traced and LuxCore renders. With Material shading's Reflections, fur no longer mirrors what is behind it.
- **Diffuser: objects stay selected** after moving, rotating or scaling them (G / R / S confirmed with a click, and small moves of the gizmo); right-click to cancel no longer opens the menu.
- **Diffuser: stopping a render** no longer freezes the window: the Rendered view rebuilt its whole scene afterwards even when nothing had changed. Stop also answers during the denoising and while waiting for a simulation.
- **Diffuser: perspective / orthographic** in Rendered shading switches at once, without a black background for the first seconds.
- **Diffuser: Add menu**: Text comes after meshes, particles and simulations. **Add particles** in the Nodes panel adds particles again (it added a mesh).
- **Diffuser: colliders centred on a simulation's grid** (a sphere in the middle of a liquid box) could be hollow along some rows, so liquid got inside.
- **Whisk: Level Tester** no longer copies whole textures for every cell, so levels with large textures open (they could fail with “Invalid string length”) and the others open faster.
- **Diffuser: black rectangles in denoised path-traced renders.** One broken sample (common in glass and liquids) made the AI denoiser blank a whole tile; bad pixels are now repaired before denoising, and the GPU denoiser ignores them too.
- **Diffuser: Rendered view stopped (no grid, no update) when hair was added**, and showed no clouds; hair and cloth are now traced (drawn over the picture while playing) and clouds show as the traced sky, also in path-traced and LuxCore renders.
- **Diffuser: orthographic views.** Zooming moved only the simulations in Rendered shading, because the path tracer always used a perspective camera; and a sky, HDRI or clouds showed as a small box on a black background. Both now draw the same view, in every shading and in LuxCore. Orbiting out of a front, side or top view goes back to perspective.
- **Diffuser: the view's scale drifted** every time you went between a camera's view, orthographic and perspective, or resized a panel in an orthographic view; a click no longer takes you out of the camera's view.
- **Diffuser: hair and cloth stayed visible after being turned off** when nothing else in the scene had any, or while simulations were paused.
- **Diffuser: liquids collided with a cloth's flat shape** instead of where it hangs.
- **Diffuser: the grid button did nothing while Clean preview was on**; it now turns Clean preview off, and Clean preview says what it hides.
- **Diffuser: choosing a shading mode while a render ran was undone when it finished.**
- **Diffuser: cloth poked through box corners and edges**: it now collides along its edges too and keeps a small distance that grows with its mesh size.
- **Diffuser: LuxCoreRender on systems where CUDA fails** renders on the CPU (two cores left free) instead of compiling OpenCL kernels for minutes at full load, and CPU renders always leave two cores for the rest of the system.
- **Diffuser: viewports went grey during path-traced, LuxCore and Cycles renders.** They now keep redrawing (a few times a second, when something changes), so you can look around while a render runs. A viewport in Rendered shading keeps its last picture and says so (two path tracers would share the GPU): Material shading is the one to look around in.
- **Every program now asks Windows for the fast graphics card.** On PCs that also have graphics built into the CPU, Windows could give the programs the integrated chip, and Diffuser's viewport and path tracer then ran many times slower. Diffuser's Rendered view shows which GPU it is using.
- **Diffuser: a Cycles still with Live on** rendered the liquid and gas at the timeline's time (often empty at 0 s) instead of what the viewport showed.
- **Diffuser: Rendered view and path-traced renders lagged far behind the mouse on fast GPUs.** Path-tracing work was sent faster than the GPU finished it, so seconds of work queued in front of every click. Now no more than two batches are ever waiting, batches grow while the GPU keeps up, and denoising no longer stalls the GPU (the GPU denoiser's result stays on the GPU).
- **Diffuser, running from the source folder:** LuxCoreRender is found in `dist/components` after `npm run prepare:components -- diffuser`, and the message says so.
- **Diffuser: LuxCoreRender failed with "CUDA_ERROR_NOT_INITIALIZED"** on some systems (seen with an RTX 50 card and a CUDA 13 driver). It now starts again without CUDA, on OpenCL, and says so.
- **Diffuser: the start window** left an empty grey strip on its right on wide screens.
- **Diffuser: the window (and on Windows the whole desktop) froze during path-traced renders.** Samples now go to the GPU in batches sized by how fast the window keeps drawing, and finished pictures are read back without stalling. Notes and a plan for a partial rewrite: [docs/DIFFUSER_RENDER_PERF.md](docs/DIFFUSER_RENDER_PERF.md).
- **Diffuser: Cycles renders failed to start** on Blender builds without OpenImageDenoise (they now render without denoising). Diffuser checks Blender before building the scene, and when Blender can't start or stops it says why and what to do (path, Windows permission, version, missing NumPy) instead of the first line of a Python traceback.
- **Diffuser: LuxCoreRender** no longer takes Diffuser down when its renderer process quits during a render, and on Windows a missing Visual C++ runtime is reported with the link to install it.
- **Spatula: face bones on the MakeHuman base meshes** no longer tear the lips at the corners: each lip corner takes a soft patch on its own side only, follows the jaw a third of the way, and a smile lifts the corners about 1 cm.
- **Spatula Director: a 2D actor placed in the 3D scene** now walks when rehearsed or recorded (its anchor moves) instead of playing the walk in place.
- **Kitchen Suite Manager:** when a newer Manager is out it asks to update itself first, instead of installing programs with an old Manager that can pick the wrong download.
- **Kitchen Suite Manager: installing and updating programs failed on Windows and macOS** with "The Manager needs the portable .zip of this release". It picked the installer (`-setup.exe` / `.dmg`) that the programs' own updater uses; it now always picks the portable `.zip` (the AppImage on Linux).
- **The programs of 1.0.0-beta.1 didn't start** ("ENOENT … i18n/locales.json"): the language list and the English strings were left out of the packaged apps. Every release build now also starts each program on Linux for 20 seconds before anything is published.
- `npm run bump` also updates the Language Packs' version, so a bumped version passes the checks.
- macOS: Cmd+C / Cmd+V / Cmd+Q work (a minimal menu bar), and files opened from Finder reach the running app.
- Linux: Blender is also found in snap, Flatpak, Steam and `/opt` installs.
- Manuals: long lines and wide tables no longer push Whisk's and Pan's manual sideways (cut-off text).
- Pan's manual cover showed an old version number.
