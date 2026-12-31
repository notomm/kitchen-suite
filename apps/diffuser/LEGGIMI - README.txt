DIFFUSER 1.0.0-beta.10
Real-time VFX authoring for games · part of the Kitchen Suite
==============================================================================

THIS IS A BETA. Thank you for testing it! Please report bugs, and anything that
confuses you or that you would like next.

HOW TO START
  1. Unzip this folder anywhere (for example in Documents).
  2. Double-click Diffuser.exe.
  3. The first time, Windows SmartScreen may say "Windows protected your PC",
     because Diffuser is not code-signed: click "More info" -> "Run anyway".
  No installer, no admin rights. Diffuser adds its own Start Menu shortcut, and the
  first start offers a desktop shortcut and to open .dfsr files with a double-click.
  Never copy Diffuser.exe alone somewhere else: it needs the files next to it.

WHAT IS IN 0.13
  - A 3D viewport with Godot's node types: meshes (box, sphere, cylinder, capsule,
    plane, prism, torus), empty Node3D, Camera3D and lights.
  - Import: .blend (through your own Blender 3.6+), Whisk kits (.wsk), .glb, .gltf,
    .obj, .fbx, .stl, .ply; .abc and .dae through Blender.
  - Animation: a 1:1 copy of Godot's AnimationPlayer (position, rotation, scale,
    property and Bezier tracks, easing, interpolation, loop modes, autoplay).
  - Projects saved as one .dfsr file (everything inside), recovery copies,
    undo/redo, workspaces, modular panels, themes (.uitheme), a manual (F1).
  - Claude Code can drive Diffuser (the Claude button shows the command).

NEW IN 0.13 - WORLD AUTHORING
  - A World workspace: the Lighting panel (every light, light rigs, global
    illumination), the World, Render and Bake panels and the Material Library.
  - Light rigs: Daylight, Sunset, Night (with a matching sky) and Studio.
  - Global illumination for the game engine: VoxelGI, SDFGI or a baked light map
    (Diffuser's, or Godot's LightmapGI). Unreal gets Lumen or static lighting.
  - Screen shaders: Godot post-processing shaders on the whole picture, shown in
    Material shading and in renders, with their parameters. Add them from
    godotshaders.com (desktop app), a .gdshader file or pasted code. Their author
    and license stay with them and go into the export (CREDITS.txt).
  - Adjustments (brightness, contrast, saturation) and sky shaders.
  - Godot export: all of the above 1:1. Unreal export: a Post Process Volume,
    height fog and Sky Light; Godot-only shaders are left out, with a warning.

NEW IN 0.12 - RENDERS FOR GAME ENGINES
  - Render panel > Game engine: render for Godot 4 or Unreal Engine 5. Pick what it
    is for and Diffuser picks the formats that engine plays, then writes a folder
    ready to use there.
  - Cutscenes: Ogg Theora (.ogv) for Godot; MP4, HAP with alpha (.mov), PNG or EXR
    sequences for Unreal. See-through cutscenes for Godot become PNG sequences.
  - Backgrounds: a picture (PNG or HDR EXR) or a looping video.
  - Flipbook textures for particles, with Godot particle materials or an Unreal
    SubUV material.
  - Environment (360°): an HDR panorama of the scene around the camera, as a Godot
    sky (Environment .tres) or an Unreal Sky Light.
  - Godot gets a small project with a scene; Unreal gets import_into_unreal.py
    (Tools > Execute Python Script), which makes the media assets and materials.
  - FFmpeg (LGPL, resources/ffmpeg) comes with Diffuser for the Theora and HAP videos.

NEW IN 0.11 - REAL LIQUIDS
  - Liquids are set in real units: viscosity (Pa.s), density (kg/m3) and surface
    tension (N/m), the values a lab measures.
  - Presets with measured values: water, milk, olive oil, maple syrup, honey,
    mud (approximate), molten steel, basaltic lava.
  - Scale: real metres per scene unit, so a liquid behaves right at its real
    size (honey coils in a jar, not across a 3 m box).
  - Your own presets: save, update, rename, delete, export and import them
    (Inspector > the ... next to Preset); kept for every project.
  - Presets can bring the matching PBR material from the material library;
    dropping a liquid material on a liquid sets its physics too.
  - Projects from earlier versions open with exactly the same motion.

NEW IN 0.10 - RENDERING
  - LuxCoreRender 2.11 is built in (Render panel > Engine > LuxCoreRender):
    a production renderer that needs no Blender and no internet. Unbiased light
    on the CPU, or the GPU through OpenCL (the first GPU render compiles kernels
    for a few minutes, once), with
    bidirectional light paths, caustics through glass and liquids, real
    displacement of height maps, coloured glass and liquids, depth of field and
    Intel's AI denoiser. Stills and videos, transparent backgrounds included.
  - It renders the same scene as the other engines: PBR materials and maps,
    lights, the world (sky or HDRI), the camera; particles and gas are drawn on top.
  - Five engines now: Material, Baked lighting, Path tracer (GPU),
    LuxCoreRender, Cycles (in your Blender).
  - Why LuxCoreRender: OSPRay (GPU only on Intel, no caustics) and Appleseed
    (no release since 2019) were evaluated too; see the manual.
  - The download is bigger: LuxCoreRender and the Python that runs it are in
    resources\luxcore.

NEW IN 0.9 - MATERIALS
  - Every mesh has a full PBR material (Godot StandardMaterial3D): base colour,
    metallic, roughness, specular, ORM, normal (OpenGL or DirectX), height (bump or
    displacement), AO, emission, transparency, refraction, clear coat, tiling,
    with texture maps you load, drop or pick.
  - A material library in every project: shared materials, linked meshes,
    library materials on single meshes of imported models, liquid surfaces.
  - Extract materials from imported models (Blender's displacement included),
    make a material from a texture set (Blender/Unreal/Substance/Poly Haven/
    ambientCG names), .dmat material files.
  - Exports: Godot StandardMaterial3D with every map, Blender Principled BSDF
    (plus the Displacement node), Unreal Material assets built by the script.
  - PBR Maker add-on (Preferences > Add-ons, off by default): a Materials
    workspace with 25 presets (gold, marble, kintsugi, stone, metals, glass,
    water, honey, lava...), My library for every project, a studio preview and
    drag-and-drop onto meshes.

NEW IN 0.8 - WHISK AND BLENDER INTERCHANGE
  - Smart .wsk import: Diffuser reads the file first, refuses it if it has no
    meshes, then lets you import the kit library and/or load a level, each on
    its own. Kit pieces sit in Assets: drag them into the viewport like in Whisk.
    Levels come back tile by tile on Whisk's grid; groups, names and animations
    are kept.
  - File > Export > Whisk kit (.wsk): Whisk pieces and levels go back exactly
    (levels as you edited them), other meshes become Whisk pieces.
  - .blend animation: every action as a clip (objects, armatures, shape keys),
    the scene timeline as one clip, constraints and drivers baked, and a report
    of what can't come along (animated materials, lights, cameras, markers...).

NEW IN 0.7 - HDRI AND SCREEN EFFECTS
  - World > Background > HDRI: light the scene with a 360-degree photo. 15 built-in
    HDRIs (CC0, Poly Haven: studio, indoor, daylight, overcast, sunset, night) in a
    browser with thumbnails, or your own .hdr / .exr (saved inside the .dfsr).
    Energy, rotation, blur and "show behind". Used by every engine, by light-map
    baking and by the exports (Godot sky, Blender world, Unreal Sky Light).
  - In the shaded view, renders and videos: ambient occlusion, screen-space
    reflections and height fog (World panel), and depth of field on each camera
    (click the point to focus on, or follow an object; f-stop; near/far
    transition). They export to Godot's Environment and CameraAttributes.

NEW IN 0.6 - QUICK FX
  - A Quick FX workspace: one-click game effects tuned for Godot (Healing aura,
    Explosion, Fire burst, Magic shield, Sparkles, Smoke puff, Hit impact, Poison
    cloud, Water splash, Level up, Coin burst, Landing dust), in Pixel style
    (pixel-art sprites, pixel snap, stepped colours) or Hi-bit style (smooth, glow).
  - Live tweaks in plain words: colours, count, lifetime, speed, gravity, spread,
    shape, scale, one shot, blend, pixel snap, billboard.
  - Sprites: a built-in pixel-art library (some animated), your own PNGs and sprite
    sheets, and a sprite editor like Whisk's (pencil, fill, line, shapes, dither,
    mirror, palette, frames with onion skin) that updates the particles as you draw.
  - Export to Godot in one click: a ready .tscn with a GPUParticles3D (or a
    GPUParticles2D), its ParticleProcessMaterial .tres, the sprite PNG and a
    pixel-snap .gdshader.
  - Every particle effect can now use sprite sheets and pixel snap (Inspector >
    Render), and the whole-project exports carry them.

NEW IN 0.5 - THE FLUID UPDATE
  - Liquids (Add > Liquid): a FLIP solver like Houdini FLIP and Blender's Mantaflow.
    It previews live while you edit (move the tap, change thickness: the flow updates
    in moments) and bakes into smooth, steady meshes with spray, foam and bubbles.
  - Seven presets: Water, Honey, Molten lava, Oil, Mud, Splash/waterfall, Milk/cream
    (thickness, surface tension, splashiness and a real liquid material: IOR,
    see-through, depth colour, glow, caustics in Material shading).
  - FluidInflow3D (pours along its arrow, or fills a shape at the start),
    FluidOutflow3D (drain), FluidDomain3D (auto-sized around the inflows).
  - Colliders without setup: visible meshes block liquids, gas and particles
    (cyan outlines, a shield in the Scene panel: Auto / On / Off; friction,
    stickiness, thickness). Moving colliders push the liquid.
  - A check before every bake (meshes that won't block, an inflow stuck inside a
    collider, extreme settings) with "Enable all visible colliders & bake".
  - Liquid exports: Godot (frames + refracting .gdshader), glTF, Blender (Alembic
    mesh cache), Houdini and Unreal (Alembic + .vdb level sets), and a new FBX
    export (through your Blender).

NEW IN 0.4
  - Video renders (Ctrl+F12, or File › Render animation): MP4 (H.264), WebM (VP9),
    PNG sequences, animated GIFs and flipbook sprite sheets for game engines.
  - Four engines for pictures and videos: Material (real time, instant),
    Baked lighting (instant, with the light you baked), the Path tracer (keeps the
    scene loaded between frames) and Cycles in your Blender.
  - Motion blur for the real-time engines; transparent backgrounds that keep the
    glow; the time left while a video renders; videos play in Render Result.
  - Fixed: Draft-quality path tracing left some pixels black (now 4 bounces at least).

NEW IN 0.3
  - Gas and fire: smoke and flames simulated on a grid (Campfire, Smoke plume,
    Explosion, Steam, Torch), previewed live, scrubbed on the timeline, baked.
  - The Bake panel: simulations frozen into frames, and baked lighting (light maps
    with bounce light). Render › Engine › Baked lighting then draws instantly.
  - Exports (File › Export, Ctrl+E): Godot 4 project, Unreal Engine 5, Blender
    .blend (built by your Blender), Houdini (.abc + .vdb) and glTF. Before writing,
    Diffuser shows what goes over 1:1, what is converted, baked or left out.
  - .vdb volumes import (one file or a numbered sequence).

NEW IN 0.2
  - Particle effects: Godot's GPUParticles3D 1:1 (10 presets: fire, smoke, sparks,
    explosion, magic, portal, fireflies, rain, snow, fountain), attractors and
    colliders, live in the viewport and exact on the timeline.
  - Node graphs for effects in Blender style or Houdini style (a POP network), and
    shader node graphs. Godot shaders (.gdshader code, nodes or ready presets) on
    any mesh, previewed live.
  - "Build for" Godot, Unreal or Blender, chosen before you start: Diffuser marks
    what exports 1:1 and what will be converted.
  - Rendered shading and a Rendering workspace: a path tracer (bounces, soft
    shadows, reflections, glass, emission, depth of field) with AI denoising
    (Intel Open Image Denoise, on WebGPU) or Diffuser's own GPU denoiser.
    Viewport speed: Fast / Balanced / Accurate. Final quality: one choice
    (Draft / Preview / Final / Maximum / Custom). F12 renders a still.
  - Animations inside .wsk, .glb, .fbx and .blend files play on the timeline;
    Whisk kits now import exactly (Whisk's own code: shaders, built-in textures,
    idle animations).
  - Themes and the top bar now match Whisk and Pan.

SHORTCUTS (more in the manual, F1)
  Ctrl+N / O / S / Shift+S   start window / open / save / save as
  Ctrl+I                     import
  Shift+A                    add a node
  G R S, then X Y Z          move, rotate, scale, lock an axis (like Blender)
  I                          insert keys on the selection
  Space                      play / pause
  Z                          solid -> material -> rendered shading
  F12                        render a still
  Ctrl+Z / Ctrl+Shift+Z      undo / redo
  F                          frame the selection
  Numpad 1 3 7 5 0           front, right, top, persp/ortho, camera
  F1                         manual

YOUR DATA
  %APPDATA%\Diffuser\DiffuserData  (settings, recovery copies, plug-ins, the Claude
  token). Deleting the Diffuser folder never deletes it.

KNOWN LIMITS OF 0.5
  - Liquids are simulated on the CPU (in the background): very high Bake detail
    (over ~120) takes long and needs a lot of memory; baked liquids make the .dfsr
    big (tens of MB). Caustics in Material shading are an approximation.
  - Godot can't simulate liquids: it plays the baked frames.
  - MP4 and WebM can't keep a transparent background: use PNG sequence, GIF or
    flipbook for that. Videos have no sound.
  - The Cycles engine needs Blender 3.6 or newer (Preferences › Blender).
  - Motion blur works with the Material and Baked lighting engines (and in Cycles
    only as Blender does it); the path tracer renders frames without it.
  - Blender, Unreal (particle caches) and Houdini (.abc) exports use your own
    Blender 3.6+; without it the folder has a script to finish the job by hand.
  - Unreal: run import_to_unreal.py inside the editor; check the particle cache
    scale the first time. Gas needs Unreal 5.3+ (Sparse Volume Textures).
  - .vdb files compressed with Blosc can't be read yet (use zip or none).
  - The AI denoiser needs WebGPU (most GPUs from 2016 on); otherwise Diffuser's own
    GPU denoiser is used automatically.
  - The path tracer draws particle sprites on top of the traced picture (they are
    not lit by it yet); mesh particles (spheres, boxes) are fully traced.
  - .blend import: procedural shader nodes become plain colours; particles,
    simulations, volumes and Grease Pencil are not brought in.
  - Whisk kits: the pixel AO bake is not applied (export a .glb from Whisk for it).
  - .vdb and .bgeo (Houdini) can't be read yet.

FILES IN THIS FOLDER
  Diffuser.exe, the Electron files and resources\   the program
  Diffuser Manual.pdf                              the manual (also F1 inside)
  examples\plugins\hello-diffuser                  an example plug-in
  LICENSE.txt, THIRD-PARTY LICENSES.txt, LICENSE.electron.txt, LICENSES.chromium.html
