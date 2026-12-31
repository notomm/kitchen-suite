# Diffuser (source)

Real-time VFX authoring for games: Godot's node tree and AnimationPlayer, Blender's
viewport habits, GPUParticles3D 1:1 with Blender- or Houdini-style node graphs, .gdshader
materials, HDRI lighting (built-in CC0 library), ambient occlusion, reflections, fog and depth of field, one-click Quick FX game effects (pixel-art sprites, a sprite editor, one-click Godot 3D/2D export), FLIP liquids and grid gas and fire simulations (with automatic colliders), a path tracer with AI denoising, baked light maps,
exports to Godot, Unreal, Blender, Houdini (.abc/.vdb) and glTF, and video renders
(MP4, WebM, GIF, PNG sequences, flipbooks) with real-time, baked, path-traced or Cycles frames. Part of the Kitchen Suite
(Whisk, Pan, Diffuser); follows `Kitchen_Suite_Guide.md`.

## Stack (fixed)
- **Electron 33.4.11 + plain ES modules + three.js r170 in the renderer** (Whisk's model): viewport, timeline and, from milestone 2, WebGL2 GPU particles and the .gdshader-to-GLSL preview.
- **Node in the main process** for files, the .dfsr ZIP, the MCP bridge and the user's own **Blender** (headless) for .blend/.abc/.dae; later Node worker threads for the fast bake and writers for .vdb/.abc.
- **Rendering**: three-gpu-pathtracer (BVH path tracing on WebGL2, three-mesh-bvh) for the Rendered shading and F12 stills; denoising by Intel Open Image Denoise (oidn-web, WebGPU) or Diffuser's own guided à-trous GPU denoiser when WebGPU is missing. Final top quality via the user's Blender Cycles is planned for milestone 3/4.
- **Video** (milestone 4): offline frame rendering in the renderer, encoded by a bundled ffmpeg.

## Run from source
    npm install
    npm start                 # electron app  (the page is in diffuser/, the shell in app/)

The page also runs in a plain browser (`python3 -m http.server` in `diffuser/`, open
`index.html?nostart`): that is how the manual's screenshots are taken.

## Layout
    app/            Electron shell: main.js, preload.js, loading.html, icons/
    diffuser/       the program (no build step): index.html, css/, js/, vendor/three, fonts/, docs/
      js/doc.js         the document (P.doc), undo, scene helpers
      js/anim.js        AnimationPlayer data and maths (Godot 1:1), no UI
      js/player.js      playhead and evaluation
      js/edit.js        property changes and Auto-key rules
      js/viewport.js    three.js viewport, selection, gizmo, G/R/S
      js/timeline.js    the Animation panel
      js/files.js       .dfsr save/load, recovery, recent, imports
      js/importers.js, wsk.js   model loaders, Whisk kit reader (Whisk's own code in js/whisk/)
      js/pbr.js, pbrio.js, matui.js   PBR materials: model, import/export mappings, editor (0.9)
      js/pbrmaker.js, matpresets.js, matpreview.js   PBR Maker add-on: library, procedural presets, previews
      js/luxcore.js   LuxCoreRender scene writer (SDL, PLY, textures, world .hdr) (0.10)
      js/liquidpresets.js   liquid presets: built-in real liquids and the user's own (0.11)
      js/gameout.js   renders for game engines: Godot / Unreal formats, 360° panoramas, the Godot scene and Unreal import script (0.12)
      js/screenfx.js   screen shaders: Godot canvas_item / spatial post-processing shaders translated to full-screen passes, Godot 3 conversion, licenses (0.13)
      js/screenui.js   World panel: Adjustments, Screen shaders, Sky shader; the add / edit shader dialog (0.13)
      js/gsbrowser.js   godotshaders.com browser: list / search / shader page parsing, fetched by app/main.js (gs-fetch, that site only) (0.13)
      js/lightingui.js   Lighting panel: lights, light rigs, global illumination settings (0.13)
    app/luxcore/diffuser_luxcore.py   LuxCoreRender driver run by the bundled Python (resources/luxcore)
    resources/ffmpeg (build only)   FFmpeg (LGPL) for Ogg Theora and HAP videos, run by app/main.js (ff-* IPC); DIFFUSER_FFMPEG overrides its path
      js/particles.js   GPUParticles3D simulation (Godot ParticleProcessMaterial maths) and drawing
      js/graph.js, nodeeditor.js, fields.js   particle module graphs, the Nodes panel, curve/ramp fields
      js/render.js, renderui.js   path tracer, denoisers, Render and Render Result panels
      js/gassolver.js, gasworker.js, gas.js   grid smoke/fire solver (in a Worker), frame cache, ray-marched view
      js/liquidsolver.js, liquidworker.js, liquid.js   FLIP liquid solver (colliders as signed distance fields, marching-tetrahedra surfaces), Worker, presets, frame cache, viewport view
      js/quickfx.js, quickfxui.js, sprites.js, spriteeditor.js   Quick FX presets (Pixel / Hi-bit), the gallery and Quick FX panels, pixel-art sprites (built-in library, project sprites in doc.sprites, textures), the sprite editor
      js/hdri.js, post.js, worldui.js   HDRI environments (library in vendor/hdri, .hdr/.exr assets), Material-shading post (GTAO, SSR, height fog, depth of field), the World panel's HDRI browser and effect sections
      js/video.js        video jobs: frame range, writers (WebCodecs + mp4-muxer / webm-muxer, gifenc, PNG, flipbook), Cycles frames through Blender
      js/lightmap.js, bake.js, bakeui.js   UV2 unwrapping and packing, GPU light-map baker (three-mesh-bvh), Bake panel
      js/export/   godot.js (.tscn project), blender.js (+ the Blender script), scene3.js (glTF scene), vdb.js (OpenVDB read/write), common.js (EXR, PNG, caches), index.js (plans, dialog, Unreal, Houdini), whisk.js (back to .wsk), quickfx.js (one effect as a Godot 3D/2D scene)
      js/panels.js      docks and workspaces; theme.js Customize Theme; mcp.js Claude tools
    tools/          csp_hash.py (re-hash the import map after editing it), make_icons.py, make_icons_js.mjs, make_docs.py, check_docs.py,
                    shots.py (manual screenshots), make_pdf.py, winexe.mjs, build_win.sh
    examples/plugins/hello-diffuser

## Build the Windows deliverables
    bash tools/build_win.sh [electron-v33.4.11-win32-x64.zip]
Writes `dist/Diffuser 1.0.0-beta.10 (Windows).zip`, `dist/Diffuser 1.0.0-beta.1 - source code.zip`
and `dist/Diffuser Manual.pdf`. Needs node, python3 + playwright, a Chrome, rsvg-convert, zip.
