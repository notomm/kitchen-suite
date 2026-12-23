#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Generates Diffuser's manual: diffuser/docs/manual.html (shown inside the app with
F1 and tooltips' "Open in docs ›") and, with tools/make_pdf.py, "Diffuser Manual.pdf".
Every anchor a tooltip points at (data-doc) must exist: tools/check_docs.py checks it."""
import os, html, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'diffuser', 'docs', 'manual.html')
VERSION = '1.0.0-beta.5'
K = lambda *keys: '+'.join(f'<kbd>{html.escape(k)}</kbd>' for k in keys)
def fig(img, cap, small=False):
    return f'<figure class="{"small" if small else ""}"><img src="img/{img}" alt=""><figcaption>{cap}</figcaption></figure>'
def tip(t): return f'<div class="tip">{t}</div>'
def warn(t): return f'<div class="warn">{t}</div>'
def table(head, rows): return '<table><thead><tr>' + ''.join(f'<th>{h}</th>' for h in head) + '</tr></thead><tbody>' + ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows) + '</tbody></table>'

# (group, [(anchor, title, html)]) - chapters are numbered in order
CH = []
def chapter(group, anchor, title, body, subs=()):
    CH.append((group, anchor, title, body, subs))

chapter('Getting started', 'welcome', 'Welcome', f'''
<p><b>Diffuser</b> makes real-time visual effects for games: fire, smoke, liquids, sparks, magic, glows, hovering pick-ups and spinning portals. It is a friendly alternative to Houdini that borrows what you already know from <b>Blender</b> (workspaces, the viewport, <kbd>G</kbd> <kbd>R</kbd> <kbd>S</kbd>) and from <b>Godot</b> (the node tree, the Inspector, and the AnimationPlayer timeline).</p>
<p>Diffuser is part of the <b>Kitchen Suite</b> with <b>Whisk</b> (3D kits) and <b>Pan</b> (sound): it looks, saves and behaves like them, and it opens Whisk kits directly.</p>
<h3>What version 0.13 does</h3>
<ul><li>A 3D viewport with Godot's node types: meshes, empties, cameras and lights.</li>
<li><b>Particle effects</b> exactly like Godot's <code>GPUParticles3D</code>, with attractors and colliders, ten ready presets and a <b>node graph</b> in Blender or Houdini style. See <a href="#particles">Particle effects</a>.</li>
<li><b>Godot shaders</b> on any mesh: write <code>.gdshader</code> code, connect shader nodes, or pick a ready effect. See <a href="#shaders">Shaders</a>.</li>
<li>A <b>path tracer</b> for the Rendered viewport and still renders, with AI denoising. See <a href="#render">Rendering</a>.</li>
<li><b>Video renders</b> (MP4, WebM, GIF, PNG sequences and flipbook sprite sheets for game engines) with four engines: real-time Material, Baked lighting, the path tracer, or Cycles in your Blender, plus motion blur. See <a href="#video">Rendering videos</a>.</li>
<li><b>World authoring</b> (new in 0.13): a World workspace with every light, light rigs and global illumination (VoxelGI, SDFGI, light maps) beside the sky, HDRI, ambient occlusion, fog and render settings; Godot post-processing shaders on the whole picture (from godotshaders.com, a file or pasted code, with their license and author kept); and the whole world exported to Godot and, where it can be, to Unreal. See <a href="#world-authoring">World authoring</a>.</li>
<li><b>Renders for game engines</b> (new in 0.12): cutscenes, backgrounds, flipbook textures and 360° HDR skies rendered in the formats Godot 4 and Unreal Engine 5 play (Ogg Theora, HAP with alpha, MP4, PNG and EXR sequences), with the Godot scene or the Unreal import script that puts them to use. See <a href="#game">Renders for game engines</a>.</li>
<li><b>Real liquids</b> (new in 0.11): liquids are described by their measured viscosity, density and surface tension, with presets for water, milk, olive oil, maple syrup, honey, mud, molten steel and basaltic lava, a <b>Scale</b> so they behave right at their real size, your own presets kept for every project, and the matching PBR materials from the material library. See <a href="#liquid-physics">Liquid</a>.</li>
<li><b>LuxCoreRender built in</b> (new in 0.10): a production renderer that comes with Diffuser, no Blender needed: unbiased light on the CPU (or the GPU), caustics through glass and liquids, bidirectional light paths, real displacement, the AI denoiser; pictures and videos, with the same materials, lights, world and camera as the other engines. See <a href="#render-luxcore">LuxCoreRender</a>.</li>
<li><b>PBR materials</b> (new in 0.9): every mesh has a full physically based material (base colour, metallic, roughness, specular, normal, height, ambient occlusion, emission, opacity, refraction, clear coat, with texture maps), a material library in every project, and materials that travel to Godot, Blender and Unreal. The optional <b>PBR Maker</b> add-on adds a Materials workspace with presets (gold, marble, kintsugi, stone, metals, glass, liquids…) and drag-and-drop onto meshes. See <a href="#materials">Materials</a> and <a href="#pbr-maker">PBR Maker</a>.</li>
<li><b>Whisk and Blender interchange</b> (new in 0.8): a smart <code>.wsk</code> import (kit library and level chosen separately), Whisk kits you can drag piece by piece into the viewport, export back to <code>.wsk</code>, and full animation import from <code>.blend</code> (every action, armatures, the scene timeline, with a report of what can't come along). See <a href="#whisk">Whisk kits</a> and <a href="#blender">Blender files</a>.</li>
<li><b>HDRI and screen effects</b> (new in 0.7): light a scene with an HDRI (15 built-in CC0 ones from Poly Haven, or your own .hdr / .exr), and turn on ambient occlusion, reflections, fog and depth of field in the shaded view, in renders and in videos. See <a href="#world-hdri">HDRI</a> and <a href="#world-post">Screen effects</a>.</li>
<li><b>Quick FX</b> (new in 0.6): a workspace of one-click game effects (healing aura, explosion, fire burst, magic shield, sparkles, smoke puff, hit impact, poison cloud, water splash and more) in pixel-art or hi-bit style, a sprite editor to draw your own particle sprites, and a one-click export to a ready Godot scene (3D or 2D). See <a href="#quickfx">Quick FX</a>.</li>
<li><b>Liquids</b> (new in 0.5): a FLIP solver like Houdini FLIP or Blender's Mantaflow, previewed live while you change it and baked into smooth meshes with spray, foam and bubbles. Seven presets (water, honey, lava, oil, mud, splash, milk), inflows, drains and automatic colliders. See <a href="#liquids">Liquids</a>.</li>
<li><b>Collisions without setup</b>: visible meshes block liquids, gas and particles by themselves (cyan outlines show which), one switch per mesh, and a check before every bake. See <a href="#colliders">Colliders</a>.</li>
<li><b>Gas and fire</b> simulated on a grid, like Houdini Pyro: smoke plumes, campfires, torches, explosions. See <a href="#gas">Gas and fire</a>.</li>
<li>The <b>fast bake</b>: simulations frozen into frames, and <b>baked lighting</b> (light maps with bounce light) that makes pictures instant. See <a href="#bake">Baking</a>.</li>
<li><b>Exports</b> to Godot 4, Unreal Engine 5, Blender, Houdini (.abc + .vdb), glTF and FBX, with a plan of what is 1:1 and what is converted. Unreal gets Godot shaders as Unreal materials and particles as live Niagara systems (new in update 6). See <a href="#export">Exporting</a>.</li>
<li>Import of <b>.blend</b> files (through your Blender), Whisk <b>.wsk</b> kits, and <b>.glb</b>, <b>.gltf</b>, <b>.obj</b>, <b>.fbx</b>, <b>.stl</b>, <b>.ply</b> models, with their animations.</li>
<li>Animation with a 1:1 copy of Godot's <b>AnimationPlayer</b>: position, rotation, scale, property, Bezier and animation playback tracks, easing, loop modes and autoplay.</li>
<li>Projects saved as one <b>.dfsr</b> file, with recovery copies, undo and redo.</li></ul>
<h3>What comes next</h3>
<p>This completes "The Fluid Update" (0.5 to 0.7). See <a href="#roadmap">Roadmap</a>.</p>
{fig('layout.jpg', 'The Layout workspace: the Scene panel on the left, the viewport in the middle, the Inspector on the right and the Animation timeline at the bottom.')}
{tip('Rest the mouse on any button for half a second: a tip explains it, with <b>Open in docs ›</b> to the right page of this manual. ' + K('F1') + ' opens the manual at any time.')}
''')
chapter('Getting started', 'windows', 'Diffuser on Windows', f'''
<p>Diffuser needs <b>no installer</b> and no admin rights. Unzip <i>Diffuser 1.0.0-beta.5 (Windows).zip</i> anywhere (for example in Documents) and double-click <b>Diffuser.exe</b>.</p>
{warn('The first time, Windows SmartScreen may say <i>Windows protected your PC</i>, because Diffuser is not code-signed. Click <b>More info → Run anyway</b>.')}
<ul><li><b>Start Menu:</b> Diffuser adds (and refreshes) its own Start Menu shortcut every time it starts, so Windows search finds "Diffuser".</li>
<li><b>Desktop shortcut and file types:</b> on first start the <i>Welcome to Diffuser</i> dialog offers a desktop shortcut and to open <code>.dfsr</code> projects and <code>.uitheme</code> themes with a double-click. Change both later in <a href="#preferences">Preferences ▸ This computer</a>.</li>
<li><b>Never copy Diffuser.exe alone</b> somewhere else: it needs the files next to it. Use the shortcut.</li>
<li><b>Your data</b> lives in <code>%APPDATA%\\Diffuser\\DiffuserData</code> (settings, recovery copies, plug-ins, the Claude token). Deleting the program folder never deletes it. <i>Preferences ▸ Files</i> has an <b>Open data folder</b> button.</li></ul>
''')
chapter('Getting started', 'interface', 'The interface', f'''
<ul><li><b>Top bar:</b> the File, Diffuser, View, Window and Workspace menus, the workspace tabs, <b>Customize Theme</b>, the project name (a dot means unsaved changes), <b>Save</b>, <b>Claude</b> and <b>Help</b>.</li>
<li><b>Docks:</b> left, centre, right and bottom. Each holds panels as tabs.</li>
<li><b>Status bar:</b> hints for the panel under the mouse on the left; the scene size and the playhead on the right.</li></ul>
<p>There is no browser behaviour anywhere: right-click always opens Diffuser's own menu for the thing under the mouse, and text fields get Cut, Copy, Paste and Select all.</p>
''')
chapter('Getting started', 'panels', 'Panels', f'''
<p>Every panel is a tab in a dock, like Adobe programs. <b>Drag a tab</b> onto another dock to move the panel there. Drag the thin line between docks to resize them; double-click it to hide that dock's panels. <b>Window ▾</b> shows or hides every panel.</p>
{table(['Panel', 'What it is for'], [
 ['Viewport', 'The 3D view. See <a href="#viewport">The viewport</a>.'],
 ['Scene', 'The node tree, like Godot\'s Scene dock. See <a href="#scene">The scene</a>.'],
 ['Assets', 'The files imported into the project. See <a href="#assets">Assets</a>.'],
 ['Inspector', 'Properties of the selected node, or of the selected keys.'],
 ['World', 'Background, ambient light and tone mapping (Godot\'s WorldEnvironment).'],
 ['Animation', 'The AnimationPlayer timeline.'],
])}
''')
chapter('Getting started', 'workspaces', 'Workspaces', f'''
<p>A workspace is a ready-made layout for one job, like in Blender. Switch with the tabs in the top bar.</p>
{table(['Workspace', 'What it sets up'], [
 ['Layout', 'Build the scene: import models, place nodes, light them and set keys.'],
 ['Animation', 'A tall timeline for keys, easing and Bezier curves.'],
 ['Effects', 'Particle effects: the node graph at the bottom, the effect in the viewport, its settings and the Bake panel on the right.'],
 ['Quick FX', 'One-click game effects: the effect gallery on the left, the Quick FX settings on the right, the sprite editor at the bottom. See <a href="#quickfx">Quick FX</a>.'],
 ['World', 'Light the scene and set its world in one place: the Lighting panel (every light, light rigs, global illumination), the World, Render and Bake panels, and the Material Library. See <a href="#world-authoring">World authoring</a>.'],
 ['Rendering', 'Path-traced preview and final pictures and videos, like Blender\'s Rendering workspace.'],
 ['Customize Theme', 'Colours, font, roundness and wallpaper of the whole interface. Always the last tab.'],
])}
<p>Change panels and sizes, then press <b>+</b> after the tabs (or <b>Workspace ▾ › Save workspace as…</b>) to keep that layout as your own tab. Right-click a tab to <b>Update</b> it with the current layout, rename, duplicate, export (<code>.diffuser-workspace.json</code>), reset or delete it. Diffuser reopens with the layout you closed it with (Preferences can turn this off).</p>
''')
chapter('Getting started', 'tour', 'The guided tour', f'''
<p>The first time Diffuser starts, a two-minute tour points at each part of the window. <b>OK</b> goes on, <b>Back</b> goes back, <b>Skip</b> (or {K('Esc')}) closes it. Start it again from the start window, <b>Workspace ▾ › Take the tour</b>, or the <b>?</b> menu.</p>
{fig('tour.jpg', 'A step of the tour.')}
''')
chapter('Getting started', 'projects', 'Projects: new, open, save', f'''
<p>The <b>start window</b> opens with Diffuser ({K('Ctrl', 'N')} shows it again): new project templates, <b>Open…</b>, recent projects, <b>Import…</b>, the tour and a drop zone. Untick <i>Show this window at startup</i> to start straight into the default scene.</p>
{fig('start.jpg', 'The start window.')}
{table(['Template', 'What you get'], [
 ['Default scene', 'A box, a sun and a camera, like Blender\'s start file.'],
 ['Empty scene', 'Only the scene root.'],
 ['Animation', 'A box with a looping <i>idle</i> animation, in the Animation workspace.'],
 ['From a Blender file', 'Asks for a .blend and converts it with your Blender.'],
])}
<h3>Saving</h3>
<p>{K('Ctrl', 'S')} asks for a name and a place the first time, then simply updates that file. {K('Ctrl', 'Shift', 'S')} is <b>Save As</b>. The project name in the top bar shows a dot, and the window title a <code>*</code>, while there are unsaved changes.</p>
<p>A <b>.dfsr</b> file holds everything: the scene, the animations, the world settings and a copy of every imported file, so you can send one file to a friend. See <a href="#dfsr-format">The .dfsr file</a>.</p>
<p>Opening another project, starting a new one or closing Diffuser with unsaved changes always asks <b>Save / Don't save / Cancel</b> first. You can also drop a <code>.dfsr</code> on the window, or double-click it in Explorer once the file association is on.</p>
''')
chapter('Getting started', 'recovery', 'Recovery copies', f'''
<p>While you have unsaved changes, Diffuser writes a <b>recovery copy</b> every 30 seconds (change it in <a href="#preferences">Preferences ▸ General</a>). A real save clears it. Choosing <b>Don't save</b> still writes one.</p>
<p>After a crash, or a <i>Don't save</i> by mistake, the start window shows <b>Recover last session</b> with the project name and time: it reopens the work exactly as it was. Press {K('Ctrl', 'S')} to save it. <b>File ▾ › Recover last session…</b> does the same.</p>
''')
chapter('Scene', 'scene', 'The scene', f'''
<p>A Diffuser scene is a tree of <b>nodes</b>, exactly like a Godot scene. Every node has a position, rotation and scale relative to its parent; moving a parent moves its children.</p>
{table(['Node', 'What it is'], [
 ['Node3D', 'An empty node to group and move others together (Blender\'s Empty).'],
 ['MeshInstance3D', 'A shape with a StandardMaterial3D: Box, Sphere, Cylinder, Capsule, Plane, Prism or Torus, with Godot\'s default sizes.'],
 ['Instanced scene', 'A model or scene imported from a file (.blend, .wsk, .glb…). Its inside is read-only, like an instanced scene in Godot with <i>Editable children</i> off.'],
 ['Camera3D', 'A camera. The <i>current</i> camera is used by the camera view (Numpad 0) and, later, by video renders.'],
 ['DirectionalLight3D, OmniLight3D, SpotLight3D', 'Sun, bulb and torch lights. Like in Godot, lights shine along their −Z axis.'],
 ['AreaLight3D', 'A glowing rectangle (soft box, window, screen) with a <b>Width</b> and <b>Height</b>: soft light and soft shadows from its front side (−Z). Shown in every shading and in the path tracer. Exports: <b>Unreal</b> Rect Light (made by <code>import_to_unreal.py</code> from the imported spot), <b>Blender</b> rectangle Area light, <b>Godot</b> (which has no area light) a SpotLight3D at 89° whose Light Size gives soft shadows, <b>glTF</b> a wide spot light (the size is in <code>manifest.json</code>). LuxCoreRender draws it as a wide spot; light maps bake it as a lamp lighting its front half.'],
])}
<p>In the <b>Scene</b> panel: click to select ({K('Ctrl')}+click adds, {K('Shift')}+click selects a range), double-click or {K('F2')} to rename, the eye to show or hide ({K('H')}, {K('Alt', 'H')} shows everything). <b>Drag a node onto another</b> to make it a child. A diamond next to a node means the current animation moves it.</p>
''', [
 ('scene-folders', 'Folders', f'<p>Keep big scenes tidy with folders. The folder button of the Scene panel, right-click › <b>Put in a new folder</b> or {K("Ctrl", "G")} puts the selected nodes in a new folder and lets you name it straight away (with nothing selected it makes an empty one). Drag nodes onto a folder to put them in, drag a folder into another to nest it, and drag above or below a row (a line shows where) to change the order; several selected nodes move together and keep their order. Click the arrow to fold a folder away. Folders, their names, order, nesting and folded state are saved in the <code>.dfsr</code>.</p><p>A folder is a plain <b>Node3D</b> at the origin, so nothing moves when you file things into it, and it exports like any group: a Node3D in Godot, an empty node in the glTF that Blender and Unreal import. Moving or hiding a folder moves or hides everything in it.</p>'),
])
chapter('Scene', 'scene-add', 'Adding nodes', f'''
<p><b>Add</b> in the Scene panel, <b>Add ▾</b> in the viewport header, {K('Shift', 'A')} over the viewport, or right-click an empty spot of the viewport. Right-click a node › <b>Add child</b> puts the new node under it.</p>
{fig('menu-add.png', 'The Add menu (Shift+A).', True)}
''')
chapter('Scene', 'editing', 'Editing commands', table(['Command', 'Keys'], [
 ['Undo / redo (about 80 steps)', K('Ctrl', 'Z') + ' / ' + K('Ctrl', 'Shift', 'Z') + ' or ' + K('Ctrl', 'Y')],
 ['Duplicate', K('Ctrl', 'D')], ['Delete', K('X') + ' or ' + K('Del')], ['Rename', K('F2')],
 ['Select all / nothing', K('A') + ' / ' + K('Alt', 'A')], ['Hide / show everything', K('H') + ' / ' + K('Alt', 'H')],
 ['Insert keys on the selection', K('I')],
]))
chapter('Scene', 'inspector', 'The Inspector', f'''
<p>The Inspector shows the properties of the selected node, grouped like Godot's. With several nodes selected, changes apply to all of them. With nothing selected it shows a summary of the project.</p>
<p><b>Number fields</b> work like Blender's: drag left or right to change the value ({K('Shift')} slow, {K('Ctrl')} in big steps), or click and type. You can type simple maths such as <code>90/4</code>. {K('Enter')} confirms.</p>
<p>The <b>key icon</b> next to a property inserts a key at the playhead, like in Godot. It is yellow when the property has a track, and filled when there is a key exactly at the playhead. See <a href="#keys">Keys</a>.</p>
''', [
 ('inspector-transform', 'Transform', '<p>Position (metres), Rotation (degrees, Godot\'s <code>rotation_degrees</code>, order YXZ) and Scale. Y is up and the front of a node faces −Z, like Godot.</p>'),
 ('inspector-mesh', 'Mesh', '<p>Which Godot primitive mesh the node shows, and its sizes. Changing the mesh type resets the sizes to Godot\'s defaults.</p>'),
 ('inspector-material', 'Material', '<p>A StandardMaterial3D, with Godot\'s names. The first rows (albedo colour, metallic, roughness, emission colour and emission energy) can be animated: a pulsing glow is an emission energy track. Below them come the texture maps and the rest of the material: see <a href="#materials">Materials</a>. A mesh that uses a material from the project\'s library says so at the top (<i>Shared by 3 nodes</i>): changes reach every mesh that uses it, and <b>Make unique</b> gives this mesh its own copy.</p>'),
 ('inspector-camera', 'Camera', '<p>Field of view, near and far planes, and <b>Current</b>. <b>Look through camera</b> shows the camera view (Numpad 0).</p>'),
 ('inspector-light', 'Light', '<p>Colour and energy; range for bulbs and torches; the cone angle for torches; shadows for the sun. Lights show in <b>Material</b> shading.</p>'),
 ('inspector-instance', 'Instanced scene', '<p>The imported file, its kind, the Whisk piece it shows, how many nodes use it, and <a href="#reimport">Reimport</a>.</p>'),
])
chapter('Scene', 'world', 'World', f'''
<p>The <b>World</b> panel is Godot's WorldEnvironment: the background (a colour, a sky gradient or an <a href="#world-hdri">HDRI</a>), the ambient light that keeps shadows from being black, and the tone mapping (Linear, Filmic, ACES, AgX) with exposure. They show in <b>Material</b> and <b>Rendered</b> shading. In the path tracer the background is what you see behind, and the ambient colour and energy are the light the sky gives.</p>
''', [
 ('world-hdri', 'HDRI', '<p>Set <b>Background</b> to <b>HDRI</b> to light the scene with a 360° photo of a real place: the light, its colour and every reflection come from it, and it shows behind the scene. Click the picture to open the HDRI browser: 15 built-in HDRIs (studio, indoor, daylight, overcast, sunset and night, 1K, CC0 from Poly Haven) and <b>Load .hdr / .exr…</b> for your own (also File › Import, or drop the file on the window). Your HDRIs are saved inside the <code>.dfsr</code> and listed in the Assets panel.</p><p><b>Energy</b> is how much light it gives, <b>Rotation</b> turns it (to move the sun or a window), <b>Show behind</b> off keeps its light but shows the background colour, <b>Blur</b> softens what you see behind (not the light) and <b>Backdrop</b> brightens or darkens only what you see. The HDRI is used by every engine (Material, Baked lighting, the path tracer and Cycles), by light-map baking, and by the exports: a PanoramaSkyMaterial in Godot, an Environment Texture in Blender, a Sky Light in Unreal, the file itself for Houdini.</p>' + fig('hdri.png', 'The HDRI browser.')),
 ('world-post', 'Screen effects', '<p>Four effects make the shaded view (Material shading) look like a finished game: they also show in Material and Baked lighting renders and videos, and they export to Godot\'s Environment with the same names. The path tracer and Cycles compute these things for real, so they don\'t need them.</p>' + table(['Effect', 'What it does'], [
   ['<a id="world-ao"></a>Ambient occlusion', 'Darkens creases, corners and the ground under objects. <b>Radius</b> is how far it reaches, <b>Intensity</b> how dark, <b>Falloff</b> how soft. Godot: SSAO.'],
   ['<a id="world-ssr"></a>Reflections', 'Shiny surfaces (floors, water, metal) reflect what is on screen; rough ones (roughness above 0.65) don\'t. <b>Strength</b>, <b>Max distance</b>, <b>Thickness</b>. Godot: SSR.'],
   ['<a id="world-fog"></a>Fog', 'Fog lit by the sun and the sky: <b>Density</b>, <b>Colour</b>, <b>Anisotropy</b> (positive glows towards the sun), a <b>Glow colour</b> and energy for magic mist, and <b>Height</b> with <b>Height falloff</b> for ground mist that thins out higher up. Godot: Volumetric Fog (height fog as a world FogVolume).'],
   ['Depth of field', 'On each Camera3D: see <a href="#camera-dof">Depth of field</a>.'],
 ]) + fig('post.jpg', 'Reflections, ambient occlusion and fog in Material shading.')),
 ('glow', 'Glow', '<p>Godot&#39;s Environment › Glow: pixels brighter than the <b>Threshold</b> bleed light around them. <b>Intensity</b> is how strong, <b>Radius</b> how far it spreads. Emissive materials with an energy above 1, fire and sparks glow. New projects start at Godot&#39;s threshold of 1.0, so lit surfaces (white walls, frosted glass) don&#39;t glow by themselves. It shows in Material and Rendered shading and in renders, and it exports to Godot&#39;s WorldEnvironment.</p>'),
])
chapter('Scene', 'world-authoring', 'World authoring', f"""
<p>The <b>World</b> workspace gathers everything that makes the scene&#39;s light and look: the <a href="#lighting">Lighting</a> panel on the left (every light, light rigs, global illumination), the <a href="#world">World</a> panel (background, HDRI, ambient light, tone mapping, glow, ambient occlusion, reflections, fog, <a href="#world-adjust">Adjustments</a> and <a href="#screen-shaders">Screen shaders</a>), the Render and Bake panels, and the Material Library for the materials of the set. What you set here exports to Godot 1:1 and to Unreal as its nearest equivalents (see <a href="#world-export">In Godot and Unreal</a>).</p>
{fig('world.jpg', 'The World workspace: Lighting on the left, the World panel with a screen shader on the right.')}
""", [
 ('lighting', 'Lighting', '<p>The <b>Lighting</b> panel lists every DirectionalLight3D, OmniLight3D and SpotLight3D of the scene: show or hide it, its colour, energy and (suns) shadows; click a name to select it. <b>Add a light</b> puts one near the scene; <b>Light rig</b> adds a ready set in one undo step: <b>Daylight</b>, <b>Sunset</b> and <b>Night</b> (a sun or moon, and, unless the World uses an HDRI, a matching sky gradient and ambient light) or <b>Studio</b> (key, fill and rim lights around the scene, at strengths that keep glass and shiny materials out of the glow).</p><p>When the scene already has lights, Diffuser asks first: <b>Override</b> deletes the current lights (and rig groups left empty) and puts the rig in their place; <b>Add on top</b> keeps them and adds the rig. Either way it is one undo step.</p>'),
 ('lighting-gi', 'Global illumination', table(['Mode', 'In Godot', 'In Unreal'], [
   ['None', 'No GI node: direct light and ambient light only.', 'Lumen off.'],
   ['Baked light map', '<b>Diffuser</b>: the light map baked in the <a href="#bake">Bake panel</a>, applied by a small script. <b>Godot</b>: a LightmapGI node (press Bake Lightmaps); Diffuser&#39;s primitives get UV2, imported models need Light Baking › Static Lightmaps in their import settings.', 'Lights set to Static; Build › Build Lighting Only.'],
   ['VoxelGI (Godot)', 'A VoxelGI node around the scene with your Subdivision: select it and press Bake.', 'Lumen.'],
   ['SDFGI (Godot)', 'Environment › SDFGI (cascades, min cell size, occlusion): computed as the game runs, Forward+ only.', 'Lumen.'],
 ]) + '<p>Diffuser itself shows bounce light in Rendered shading (path tracer, LuxCoreRender) and with Baked lighting. With <b>VoxelGI</b> or <b>SDFGI</b> chosen, Material shading shows an <b>approximate preview</b> too: the scene is captured from one point into a small light probe (light coming back from surfaces only), which lights everything with the GI <b>Energy</b>. For VoxelGI the probe sits in the middle of the VoxelGI box, drawn as a dashed green outline; for SDFGI it follows the view, and SDFGI&#39;s own darkening of creases and contacts shows as ambient occlusion even when World › Ambient occlusion is off (its radius and intensity are used when set). The viewport says <i>GI preview</i> while it is on. It is a preview of the choice, not Godot&#39;s exact result; exports are unchanged.</p>'),
 ('world-adjust', 'Adjustments', '<p>Godot&#39;s Environment › Adjustments: <b>Brightness</b>, <b>Contrast</b> and <b>Saturation</b> of the finished picture, after tone mapping. They show in Material shading and in renders; Godot gets them 1:1, Unreal as Colour Grading (Gain, Contrast, Saturation).</p>'),
 ('screen-shaders', 'Screen shaders', f"""<p>Godot post-processing shaders on the whole picture, in the order of the list: outlines, CRT, pixelation, colour grading, depth fog… <b>Add a shader…</b> takes one from <b>godotshaders.com</b> (desktop app), a <b>.gdshader file</b> or <b>pasted code</b>. Two kinds work, as in Godot:</p>
{table(['Kind', 'What it is', 'In Diffuser'], [
 ['2D', 'A <code>canvas_item</code> shader that reads <code>hint_screen_texture</code> (a full-screen ColorRect in Godot).', 'After tone mapping, on the picture as you see it.'],
 ['3D', 'A <code>spatial</code> shader on a full-screen quad (<code>POSITION = vec4(VERTEX.xy, 1.0, 1.0)</code>), often reading <code>hint_depth_texture</code>.', 'Before tone mapping, on the linear picture, with the depth in Godot 4.3&#39;s convention (reversed Z) and its <code>INV_PROJECTION_MATRIX</code>.'],
])}
<p>Each shader shows its parameters (the uniforms, with their ranges, colours and textures), its license and author, and any compile error with its line. Shaders written for Godot 3 are converted (renamed built-ins and hints): <b>I will convert it, but I can&#39;t assure it will work.</b> A <code>spatial</code> or <code>canvas_item</code> material shader goes on the selected meshes instead, and a <code>sky</code> shader becomes the Godot sky (Diffuser&#39;s own view keeps the World background). The normal-roughness buffer isn&#39;t available in the preview (it reads black).</p>"""),
 ('godotshaders', 'godotshaders.com', '<p>In the desktop app, <b>Add a shader › From godotshaders.com…</b> browses and searches the site page by page, with its pictures, and opens a shader to show its code, author and license. <b>Add…</b> brings it in with that information, which stays with the shader and is written above it and into <code>diffuser/shaders/CREDITS.txt</code> when you export. The site&#39;s licenses: <b>CC0</b> (no conditions), <b>MIT</b> (keep the notice), <b>GNU GPL v3</b> (a game that ships it must offer the shader&#39;s source under the GPL) and <b>Shadertoy port</b> (the original&#39;s license still applies: by default CC BY-NC-SA 3.0, which forbids commercial use). Diffuser warns about the last two. Pictures on the site are not under the shader&#39;s license: they are only shown, never saved.</p>'),
 ('world-export', 'In Godot and Unreal', table(['World setting', 'Godot', 'Unreal'], [
   ['Background, HDRI, ambient light', 'Environment and Sky, 1:1', 'HDRI: a Sky Light with the cube texture. Sky gradient: a Sky Atmosphere and a real-time Sky Light (Unreal&#39;s colours). Colour: a Sky Light giving the ambient colour from below (weaker from above).'],
   ['Tone mapping, exposure', '1:1', 'Manual exposure (no eye adaptation), Unreal&#39;s own filmic curve: Linear, Filmic and AgX look somewhat different.'],
   ['Glow', '1:1', 'Bloom intensity and threshold (not the radius).'],
   ['Ambient occlusion, reflections, fog', 'SSAO, SSR, volumetric fog', 'Post Process Volume AO and reflections; Exponential Height Fog with volumetric fog (units converted: check its thickness).'],
   ['Adjustments', '1:1', 'Colour Grading.'],
   ['Global illumination', 'SDFGI, VoxelGI, LightmapGI or Diffuser&#39;s light map', 'Lumen, or Static lights to build.'],
   ['Screen and sky shaders', '1:1, with credits', '<b>Left out</b>: Unreal can&#39;t run Godot shaders. Rebuild them as Post Process Materials if you need them.'],
 ])),
])

chapter('Materials', 'materials', 'Materials (PBR)', f"""
<p>Diffuser\'s materials are <b>physically based</b> (PBR), the model Godot, Blender, Unreal and glTF share: a surface is described by its colour, how metallic and how rough it is, and maps that add detail. One model is used everywhere in Diffuser (the viewport, the path tracer, the exports), with Godot\'s StandardMaterial3D names, so what you see is what Godot gets.</p>
<p>Every mesh has its own material in the <a href="#inspector">Inspector</a>. A project also has a <b>material library</b>: materials with a name that several meshes, imported models and liquids can share. Library materials come from <a href="#pbr-maker">PBR Maker</a>, from <b>Extract materials</b> on an imported model, from pictures, or from <code>.dmat</code> files.</p>
{table(['Setting', 'What it does', 'Blender (Principled BSDF)', 'Unreal'], [
 ['Base colour + texture', 'The colour of the surface (sRGB picture times the colour).', 'Base Color', 'Base Color'],
 ['Metallic (+ map)', 'Metal (1) or not (0).', 'Metallic', 'Metallic'],
 ['Roughness (+ map)', 'Mirror (0) to matte (1).', 'Roughness', 'Roughness'],
 ['Specular', 'Reflection of non-metals; 0.5 suits almost everything.', 'Specular IOR Level', 'Specular'],
 ['ORM map', 'One packed picture: R ambient occlusion, G roughness, B metallic.', 'split into its channels', 'ORM texture'],
 ['Normal map', 'Small bumps. OpenGL or DirectX convention (the green channel).', 'Normal Map node', 'Normal (green flipped from OpenGL)'],
 ['Height map', '<b>Bump</b> shades detail; <b>Displace</b> really moves the vertices (needs a detailed mesh).', 'Displacement node (bump or true displacement)', 'World Position Offset (Displace)'],
 ['AO map', 'Baked shadow in crevices.', 'kept by glTF', 'Ambient Occlusion'],
 ['Emission (+ texture)', 'Light the surface gives itself.', 'Emission Color / Strength', 'Emissive Color'],
 ['Transparency, opacity', 'Opaque, alpha blend, cut-out (leaves) or dithered.', 'Blend mode', 'Translucent / Masked'],
 ['Refraction, IOR', 'Glass and liquids: light passes through and bends.', 'Transmission, IOR', 'Translucent with refraction'],
 ['Clear coat', 'A varnish layer on top: car paint, lacquer, kintsugi.', 'Coat', 'Clear Coat shading model'],
 ['Tiling, offset', 'How often the maps repeat.', 'Mapping node', 'Texture coordinates'],
 ['Double sided', 'Show back faces too.', 'Backface culling off', 'Two Sided'],
])}
{tip("Drop a picture on a texture slot to load it, or click the slot to choose one of the project\'s pictures. Pictures are kept inside the .dfsr; the Assets panel lists them as <i>Texture</i> with the number of materials that use them.")}
""", [
 ('material-library', 'The material library', '<p>Library materials have a name and a category. Put one on a mesh by dragging it from PBR Maker onto the mesh in the viewport, or with <b>Put on selected</b>. A Diffuser mesh then keeps a <b>linked copy</b>: edit the material (in PBR Maker, or the mesh\'s Inspector) and every mesh that uses it changes. An <b>imported model</b> keeps its own materials; a library material dropped on one of its meshes replaces the material of that mesh only, and the Inspector\'s <i>Materials</i> section can put one on all of its meshes or take them away again. A <b>liquid</b> can use a library material for its surface (Inspector › <i>Surface material</i>, textures projected from above).</p>'),
 ('material-import', 'Materials from imported files', '<p><b>glTF, FBX, OBJ, .blend:</b> a model\'s materials, maps included, show as they are. Select the model and use Inspector › Materials › <b>Extract materials to the library</b> to make them editable library materials (their pictures become project textures). From a <code>.blend</code> Diffuser also reads what glTF can\'t carry: Blender\'s <b>displacement</b> (kept as a height map), specular level, coat and transmission.</p><p><b>Texture sets:</b> PBR Maker › ⋯ › <b>Material from pictures</b> takes a set of pictures and puts each one in its slot from its name, the way Blender, Unreal, Substance, Poly Haven and ambientCG name them (<code>_BaseColor</code>, <code>_Normal</code>, <code>_NormalDX</code>, <code>_ORM</code>, <code>_Roughness</code>, <code>_Height</code>, <code>T_..._D</code>…). It shows its guess before making the material; a DirectX normal map is recognised from its name. A separate <b>opacity mask</b> is written into the base colour\'s alpha (where Godot, Blender and Unreal read it) and the material becomes a cut-out.</p><p><b>.dmat</b> is Diffuser\'s material file: a ZIP with <code>material.json</code> (the settings) and the pictures.</p>'),
 ('material-export', 'Materials in the exports', '<ul><li><b>Godot:</b> a StandardMaterial3D per material with every map (ORM channels set, DirectX normal maps turned to OpenGL, height as heightmap parallax, glass as refraction). Shared library materials are written once.</li><li><b>Blender:</b> Principled BSDF materials with image textures (from glTF), then Diffuser adds what glTF can\'t carry: the Displacement node for height maps (bump, or true displacement for <i>Displace</i>), specular level and the blend mode.</li><li><b>Unreal:</b> a <code>M_&lt;name&gt;</code> Material asset per material, built from its maps by the import script (ORM channels, normal maps flipped for Unreal, emission, clear coat, translucency, world position offset for Displace), put on the imported meshes\' slots of the same name.</li><li><b>glTF:</b> the standard PBR material with its extensions (clear coat, transmission, IOR, specular, emission strength).</li></ul>' + warn('Godot\'s height maps are parallax (the surface looks deep but doesn\'t move) and Godot\'s refraction is screen-space. Unreal\'s materials are built by a script that needs the Python Editor Script Plugin; Unreal can only display them after compiling its shaders.')),
])
chapter('Materials', 'pbr-maker', 'PBR Maker', f"""
<p>PBR Maker is an <b>add-on</b>: turn it on in Preferences › <b>Add-ons</b> (it is off by default) and Diffuser reloads with a <b>Materials</b> workspace. It needs no internet.</p>
{fig('pbrmaker.jpg', 'The Materials workspace: the Material Library on the left, the Material Editor on the right.')}
<ul><li><b>Material Library</b> (left): three tabs. <b>Presets</b> come with Diffuser; <b>Project</b> holds this project\'s materials; <b>My library</b> holds the materials you saved for every project. Search by name, category or tag (try <i>gold</i>, <i>stone</i>, <i>liquid</i>) and filter by category.</li>
<li><b>Drag a material onto a mesh</b> in the viewport, as in Whisk: Diffuser meshes, a single mesh of an imported model, or a liquid. Double-click a preset to add it to the project; double-click a project material to put it on the selected nodes. Right-click a material for rename, duplicate, save to My library, export <code>.dmat</code> and delete.</li>
<li><b>Material Editor</b> (right): a studio preview on a sphere, cube or plane, the name and category, how many nodes use it, and every setting and map of <a href="#materials">the material</a>.</li></ul>
""", [
 ('pbr-presets', 'Presets', '<p>Metal: gold, silver, copper, brushed steel, rusty iron. Stone: Carrara and Nero Marquina marble, rough stone, concrete. Ceramic: kintsugi, glazed ceramic, terracotta. Organic: oak wood, leather. Synthetic: rubber, glossy plastic, car paint. Glass &amp; liquids: clear and frosted glass, water, honey, syrup, oil, molten metal and lava (marked as liquid surfaces).</p><p>Their maps are <b>made by Diffuser</b> (no downloads) and tile seamlessly; adding a preset to a project turns them into project textures, so you can edit them like any other material. Change a copy freely: the preset itself stays as it is.</p>'),
 ('my-library', 'My library', '<p><b>Save to My library</b> writes the material, its pictures and a preview as a <code>.dmat</code> file in the data folder\'s <code>materials</code> folder (⋯ › <i>Open My library folder</i>). Every project then lists it. Put <code>.dmat</code> files there by hand to share libraries between computers.</p>'),
])
chapter('Viewport', 'viewport', 'The viewport', f'''
{table(['Action', 'Mouse / keys'], [
 ['Orbit', 'Left-drag, or middle-drag'], ['Pan', 'Right-drag, or ' + K('Shift') + '+drag'], ['Zoom', 'Wheel (towards the mouse)'],
 ['Select', 'Click (' + K('Shift') + '+click adds)'], ['Context menu', 'Right-click without dragging'], ['Frame the selection', K('F') + ' or Numpad ' + K('.') + ', double-click a node'],
 ['Home view', K('Home') + ' or Numpad 9'],
])}
<p>Prefer Blender's mouse? <a href="#preferences">Preferences ▸ Viewport</a> switches to middle-drag orbit and {K('Shift')}+middle pan.</p>
<p><b>Drop files</b> on the window to import them (or to open a <code>.dfsr</code>).</p>
''', [
 ('viewport-nav', 'Views and the navigation gizmo', f'<p>The round gizmo at the top right shows where X (red), Y (green) and Z (blue) point. Click an axis to look straight along it in orthographic; the faded circles are the opposite sides. Click the middle for the perspective view; drag it to orbit.</p>' + table(['View', 'Numpad (or number row over the viewport)'], [['Front / right / top', K('1') + ' / ' + K('3') + ' / ' + K('7') + ' (' + K('Ctrl') + ' for back / left / bottom)'], ['Perspective / orthographic', K('5')], ['Through the current camera', K('0')]])),
 ('viewport-shading', 'Shading', f'<p><b>Solid</b> is grey clay with a studio light, to judge shapes. <b>Material preview</b> shows real materials, shaders, glow, your lights and the World. <b>Wireframe</b> shows polygon outlines. <b>Rendered</b> is the path tracer: real light bounces, reflections and soft shadows, cleaned by the denoiser (see <a href="#render-viewport">Rendered shading</a>). {K("Z")} goes Solid → Material → Rendered, {K("Shift", "Z")} wireframe.</p><p><b>Live</b> in the header keeps particle effects running like in Godot&#39;s editor; while the timeline plays or you scrub, they follow the playhead exactly. In Rendered shading, particles, liquids and gas keep playing too: while they move they are drawn over the traced picture (with its depth, so the scene still hides them), and the path tracer keeps refining the still parts instead of starting over every frame; stop the timeline (or pause the Sims) and they are traced with the rest, with real reflections and shadows. Rendered shading also uses a softer glow than Material preview (a third of the intensity, above twice the threshold), because traced lights make lit surfaces brighter: lit walls no longer bloom like lamps, fire and emissive materials still glow. Final renders use the World&#39;s glow as set.</p>' + fig('shading-solid.jpg', 'Solid shading.')),
 ('viewport-transform', 'Move, rotate, scale', f'<p>Like Blender: select, press {K("G")} (move), {K("R")} (rotate) or {K("S")} (scale) over the viewport and move the mouse. Then {K("X")} {K("Y")} {K("Z")} lock an axis (again to unlock), type a number for an exact value (<code>G X 2</code> moves 2 m on X, <code>R Z 90</code> turns 90°). Click or {K("Enter")} confirms, {K("Esc")} or right-click cancels.</p><p>The <b>gizmo</b> works too: choose Select, Move, Rotate or Scale in the viewport header ({K("T")} opens the tool menu). <b>Global / Local</b> chooses the gizmo axes.</p>'),
 ('viewport-snap', 'Snapping', f'<p>The magnet turns snapping on and off ({K("Shift", "Tab")}); the ▾ next to it sets the steps: move 6.25 cm to 2 m, rotate 5° to 90°, scale ×0.05 to ×0.5. Hold {K("Ctrl")} while moving to invert it.</p>'),
 ('viewport-domain', 'Resizing simulation boxes', f'<p>Select a <b>GasVolume3D</b> or a <b>FluidDomain3D</b>: small square handles appear in the middle of each face of its box. Drag one to move that face (the opposite face stays where it is); hold {K("Shift")} to grow or shrink both sides around the centre. Snapping uses the Move step ({K("Ctrl")} inverts it). It changes the box size and position exactly like the Inspector, in one undo step. The simulation&#39;s origin does not move with the box: a gas source and any child nodes keep their place in the scene while a face moves. Resizing a liquid box turns its <i>Auto size</i> off so your size is kept; a gas simulation restarts with the new box.</p>'),
 ('viewport-sims', 'Pausing simulations', f'<p>The <b>Sims</b> button in the viewport header ({K("Shift", "Alt", "P")}, or View › Pause simulations) stops every particle, gas and liquid simulation from evaluating, like TouchDesigner&#39;s cook switch: what is on screen stays, and the CPU and GPU are free for modelling, materials or other programs. Gas and liquid previews still being computed stop and start again when you resume; baked simulations and bakes in progress are kept. Renders, bakes and exports work while paused. The viewport says <i>Simulations paused</i>.</p>'),
 ('viewport-clean', 'Clean preview', f'<p>The eye button in the viewport header (or {K("Shift", "Alt", "Z")}, or View › Clean preview) hides everything that is only there to help you edit: the grid, simulation boxes and their handles, gizmos, light and camera icons, selection outlines, collider overlays, the overlay text and the navigation gizmo. Only the effect is left, to judge it or take a screenshot. Nodes can still be clicked; press it again to bring the helpers back. Nothing in the project changes.</p>'),
])
chapter('Effects', 'particles', 'Particle effects', f'''
<p>A <b>GPUParticles3D</b> node is a particle effect, made exactly like Godot's GPUParticles3D with a ParticleProcessMaterial, so it exports 1:1. Add one with {K('Shift', 'A')} › <b>Particles</b> and pick a preset: Sparks, Fire, Smoke, Explosion, Magic ring, Portal swirl, Fireflies, Rain, Snow, Fountain, or the refined ones: <b>Flame core</b> (hot, turbulent, white to red), <b>Soft smoke column</b>, <b>Floating embers</b>, <b>Water blobs</b> (refractive spheres; Godot gets the same roughness and refraction) and <b>Spray mist</b>. <b>Layered effects</b> add a Node3D with several particle systems that work together: <b>Campfire</b> (flame, smoke, embers), <b>Torch</b> and <b>Water burst</b> (blobs and mist); each layer is an ordinary GPUParticles3D you can tweak or delete. Everything is in the Inspector, in sections that are the same as the nodes of its graph.</p>
{fig('effects.jpg', 'The Effects workspace: a campfire, its node graph at the bottom and its settings on the right.')}
<p>The simulation is deterministic: scrub the timeline and the particles are exactly where they will be at that time, so they can be keyed and rendered frame by frame. With <b>Live</b> on, effects also run while the timeline is stopped. <b>Restart</b> in the Inspector starts an effect over.</p>
<p>Animate an effect like anything else: every setting with a key icon makes a track. That is <i>Emitting</i>, <i>Amount ratio</i> and <i>Speed scale</i>, and (new in update 6) every number, direction and colour of the modules: emission shape sizes, direction, spread, speeds, spin, gravity, accelerations, damping, turbulence, scale, angle, colour, hue variation and flip-book speed. An explosion is a one-shot effect with an Emitting key.</p>
<p><b>Example, rain that starts slowly:</b> at 0 s key <i>Amount ratio</i> at 0 and <i>Speed min</i> low; at 4 s key Amount ratio at 1 and the full speed. As in Godot, a particle only reads Amount ratio when it is born again, so the rain thickens over about one lifetime per step. Speeds, directions and emission sizes apply to particles born after the change; gravity, accelerations, damping, turbulence, scale and colour change the particles already flying. Renders, bakes and caches follow the keys exactly.</p>
<p><b>In the exports:</b> Godot gets the same tracks on its AnimationPlayer (<code>&lt;effect&gt;:process_material:gravity</code> and so on), 1:1. Blender, Houdini, glTF and FBX get the baked caches with the keys played in. In Unreal, an effect with keys stays a baked Geometry Cache instead of a Niagara system, so the keyed changes come over exactly.</p>
{tip('The badge on each section says how it exports to the engine you build for: <b>1:1</b> is identical, <b>convert</b> is translated, <b>bake</b> becomes baked frames. See <a href="#target">Build for</a>.')}
''', [
 ('particle-emitter', 'Emitter', '<p><i>Godot: GPUParticles3D.</i> How many particles live at once (Amount), how long each lives, One shot (a single burst), Explosiveness (0 = a steady stream, 1 = all at once), Randomness, Preprocess (start as if it had been running), Speed scale, Emitting and Amount ratio (both animatable).</p>'),
 ('particle-shape', 'Emission shape', '<p><i>Godot: Process › Emission Shape.</i> Where particles are born: a point, a sphere (or its surface), a box or a ring, with its sizes.</p>'),
 ('particle-velocity', 'Velocity', '<p><i>Godot: Process › Direction + Initial Velocity.</i> The direction particles start in, how much it spreads (degrees) and the speed range.</p>'),
 ('particle-forces', 'Gravity and accelerations', '<p><i>Godot: Process › Gravity + Accelerations.</i> Gravity (a vector; Godot&#39;s default is -9.8 on Y), linear, radial and tangential acceleration, and orbit velocity.</p>'),
 ('particle-drag', 'Drag', '<p><i>Godot: Process › Damping.</i> Slows particles down over their life.</p>'),
 ('particle-turbulence', 'Turbulence', '<p><i>Godot: Process › Turbulence.</i> Swirly curl noise like Godot&#39;s: strength, scale, speed and how much of it affects the speed. Smoke and magic need it.</p>'),
 ('particle-attractors', 'Attractors', '<p><i>Godot: Attractor interaction.</i> Whether attractor nodes in the scene pull this effect.</p>'),
 ('particle-collision', 'Collision', '<p><i>Godot: Process › Collision.</i> Rigid (bounce, with friction and bounce) or Hide on contact, against collision nodes in the scene.</p>'),
 ('particle-size', 'Size over life', '<p><i>Godot: Process › Scale + Scale Curve.</i> The size range and a curve of size over the particle&#39;s life (click the curve to add points, drag them, right-click to delete).</p>'),
 ('particle-color', 'Colour over life', '<p><i>Godot: Process › Color + Color Ramp.</i> The colour and a gradient over life: click the bar to add a stop, drag stops, double-click to change colour and alpha.</p>'),
 ('particle-render', 'Render', '<p><i>Godot: Draw Pass 1 + Material.</i> What each particle is: a sprite (spark, soft dot, flame, smoke, star, ring, square), a sphere or a box; billboard mode (face the camera, or stretch along the velocity for sparks and rain), additive or mixed blending, and the emission energy that makes it glow.</p><p><b>Merge into liquid</b> (spheres only) melts neighbouring drops into one smooth, slowly wobbling water surface, like metaballs: it is meshed every frame the way liquid simulations are, and shaded as clear water (the colour and Refraction of the material still apply). The Fountain and Water blobs presets have it on. It is a Diffuser look: Godot, which has no particle metaballs, gets the separate spheres.</p>'),
])
chapter('Effects', 'forces', 'Attractors and colliders', f'''
<p>Like Godot: <b>GPUParticlesAttractorSphere3D</b> and <b>Box3D</b> pull (or, with a negative strength, push) particles inside them; <i>Attenuation</i> softens the pull towards the edge and <i>Directionality</i> turns it into a wind along the node's -Z. <b>GPUParticlesCollisionSphere3D</b>, <b>Box3D</b> and <b>HeightField3D</b> (a floor) stop particles whose Collision mode is Rigid or Hide on contact. Add them with {K('Shift', 'A')} › <b>Forces and colliders</b>, move them like any node, and animate their strength.</p>
''')
chapter('Effects', 'nodes', 'Node graphs', f'''
<p>The <b>Nodes</b> panel shows the graph of the selected effect: <b>Emitter</b> → modules → <b>Render</b>, the same pieces as the Inspector sections. Drag a node's output to another node's input to reorder, click a wire to cut it, right-click the canvas or use <b>Add ▾</b> for new modules, and use the power button (or right-click › Bypass) to switch a module off: a module that is bypassed or not connected falls back to Godot's default for it.</p>
<p>Two looks, same graph. <b>Blender style</b> flows left to right like Blender's node editors. <b>Houdini style</b> flows top to bottom like a POP network, with Houdini's names (POP Source, POP Force, POP Wind…), a yellow <b>bypass</b> flag and a blue <b>display</b> flag on the output. Click a node to edit its parameters on the right, like Houdini's parameter pane.</p>
{fig('nodes-houdini.jpg', 'The same effect in Houdini style.')}
<p>On a mesh with a <b>Shader nodes</b> material the panel shows its shader graph instead (texture, UV, maths, colour, time and output nodes), named in the words of the engine you build for, with the generated <code>.gdshader</code> next to it.</p>
''')
chapter('Effects', 'shaders', 'Shaders', f'''
<p>The <b>Shader</b> section of a mesh chooses its material: <b>StandardMaterial3D</b> (colour, metallic, roughness, emission), <b>Godot shader</b> code, <b>Shader nodes</b>, or a ready effect (Scroll, Spritesheet, Glow flow, Hologram, Hologram sign, Pulse, Neon flicker, Colour cycle) with its own sliders. They preview live in Material shading.</p>
<p><b>Edit code</b> opens a Godot 4 spatial shader editor: <code>shader_type spatial;</code>, uniforms, <code>vertex()</code>, <code>fragment()</code>, <code>TIME</code>, <code>render_mode</code>. {K('Ctrl', 'Enter')} applies; a mistake is shown with its line number and the mesh keeps its plain material until it is fixed. <b>Show .gdshader</b> shows exactly what Godot will get. Shaders are translated by the same code as Whisk's.</p>
''')
chapter('Effects', 'target', 'Build for Godot, Unreal or Blender', f'''
<p>Choose the engine <b>before</b> you build, in the Start window or in the Inspector (nothing selected) › Project › <b>Build for</b>. Diffuser then marks every particle module and shader with how it will export (<b>1:1</b>, <b>convert</b>, <b>bake</b>), shader nodes use that engine's names, and the export (next version) writes native files without a conversion step.</p>
{table(['Build for', 'Particles', 'Shaders', 'Animations'], [
 ['Godot 4', 'GPUParticles3D + ParticleProcessMaterial, 1:1', '.gdshader, 1:1', 'AnimationPlayer, 1:1'],
 ['Unreal Engine 5', 'Live Niagara systems from the Diffuser template (sprites), with baked Geometry Caches (Alembic, written by Blender) or morph targets in the .glb as the fallback and for what the template can&#39;t do', 'PBR materials become Unreal materials; Godot shaders are translated to Unreal materials (HLSL Custom nodes), or keep their base colour and texture when they can&#39;t be', 'The current animation baked into the scene; characters with several clips as a Skeletal Mesh with every Anim Sequence'],
 ['Blender', 'Baked to a mesh cache (Alembic or shape keys)', 'Principled BSDF materials; Godot shader code becomes its base colour and texture', 'Actions: the current animation baked; characters keep every clip'],
])}
''', [
 ('target-switch', 'Exporting to another engine', '<p>Build for only changes the words and badges Diffuser shows you: <b>every project exports to every target</b>, whatever it was built for. A project started for Godot exports cleanly to Unreal, Blender, Houdini, glTF and FBX, and the other way round. Before anything is written, the export window lists what goes over 1:1, what is converted, baked or left out, so nothing is lost silently.</p>' + table(['Only in one engine', 'What the others get'], [
   ['Godot shaders (.gdshader), screen and sky shaders', 'Unreal: translated to Unreal materials where they can be; elsewhere, and for the rest, the base colour and texture of the material. Screen and sky shaders are listed as left out (Unreal and Blender can\'t run them)'],
   ['GPUParticles3D (live particles)', 'Unreal: live Niagara systems (template built once) or baked caches; elsewhere baked caches with the exact motion: Alembic (Unreal Geometry Cache, Houdini, Blender) or glTF shape keys; pixel sprites as PNGs in sprites/'],
   ['Quick FX pixel snap', 'Exact motion, sprites to filter as Nearest; positions are not snapped (a Godot shader)'],
   ['Gas (GasVolume3D)', 'Godot: ray-marched flipbook; Unreal, Blender, Houdini: OpenVDB sequences; glTF: left out'],
   ['Liquids', 'Godot: a mesh per frame; Blender: an Alembic Mesh Sequence Cache; Unreal and Houdini: Alembic and OpenVDB level sets'],
   ['Characters with several clips (Spatula, Mixamo, .blend actions)', 'Godot: every clip in models/; Unreal, Blender, Houdini: the scene has the current clip and characters/&lt;name&gt;.glb has every clip (Unreal imports it as a Skeletal Mesh with its Anim Sequences, Blender keeps them as actions)'],
   ['VoxelGI / SDFGI', 'Unreal: Lumen; Blender: Cycles computes bounce light itself (EEVEE needs an Irradiance Volume)'],
   ['Area lights', 'Godot: a wide SpotLight3D with soft shadows; glTF: a wide spot'],
 ]) + '<p>Blender (and through it Houdini) also gets the scene as <b>.usda</b>, for USD pipelines such as Houdini Solaris. Skinned models now keep their skin in every export (older versions wrote their joints empty).</p>'),
])
chapter('Rendering', 'render', 'Rendering', f'''
<p>Pictures and videos are made by one of five <b>engines</b> (Render panel › Engine): <b>Material</b> draws what Material shading shows, in real time; <b>Baked lighting</b> draws in real time with the light baked in the Bake panel; the <b>Path tracer</b> traces light for every picture on your graphics card; <b>LuxCoreRender</b>, built into Diffuser, is a production renderer for the cleanest light (caustics included); <b>Cycles</b> sends the scene to your Blender and lets Cycles render it.</p>
{table(['Engine', 'Speed', 'Needs', 'Best for'], [
 ['Material', 'real time', '-', 'game effects, previews, fast videos'],
 ['Baked lighting', 'real time', 'a light bake', 'fast videos with bounce light'],
 ['Path tracer', 'seconds', 'a graphics card (WebGL2)', 'stills and short videos, the Rendered viewport'],
 ['LuxCoreRender', 'tens of seconds', 'nothing (built in)', 'glass, liquids, caustics, final pictures; big scenes on the CPU'],
 ['Cycles', 'seconds to minutes', 'Blender 3.6+', 'Blender look, OptiX/CUDA/HIP/Metal GPUs'],
])}
<p>Diffuser's <b>path tracer</b> works like Blender's Cycles: light really bounces, so you get soft shadows, colour bleeding, reflections, glass, emissive light and depth of field. It runs on your graphics card and powers both the <b>Rendered</b> viewport shading and still renders. The <b>Rendering</b> workspace puts the Render settings, the World and the Render Result together and opens in Rendered shading.</p>
{fig('rendering.jpg', 'The Rendering workspace with Rendered shading.')}
<p>Everything that makes renders faster or cleaner is in <b>one</b> place, the Render panel: one Quality choice instead of six menus. The scene is kept loaded between renders and frames, and the denoiser does the rest.</p>
''', [
 ('render-engine', 'Engines and denoisers', '<p><b>Material (real-time)</b> is the fastest: Godot-like lighting, shadows, glow, particles and gas, a fraction of a second per frame. <b>Baked lighting</b> is just as fast and adds the bounce light and soft shadows of a light bake (Bake panel › Lighting). <b>Path tracer</b> is the accurate one, seconds per picture. <b>Cycles (in your Blender)</b> builds the scene in Blender 3.6 or newer, as the Blender export does, and renders with Cycles on your GPU when Blender finds one (OptiX, CUDA, HIP, Metal or oneAPI). Quality settings apply to the path tracer and Cycles.</p><p>The path tracer is three-gpu-pathtracer (BVH ray tracing on WebGL2). Noise is removed by <b>Intel Open Image Denoise</b> (the AI denoiser Blender and many studios use) when your graphics card supports WebGPU, or by <b>Diffuser&#39;s own GPU denoiser</b>, which uses the surface colours, normals and depth to smooth the light while keeping edges and textures sharp. Both read the colour, albedo and normal of the picture, so a few dozen samples look clean.</p>'),
 ('render-luxcore', 'LuxCoreRender', fig('luxcore.jpg', 'LuxCoreRender in the Rendering workspace: glass and honey with caustics.') + '<p><b>LuxCoreRender</b> 2.11 (Apache 2.0) comes with Diffuser: choose it as the Engine and render, no Blender and no internet needed. Diffuser sends it the same scene the path tracer sees: meshes and imported models, every PBR material and map (base colour, metallic, roughness, ORM, normal maps, bump and real <b>displacement</b> of height maps, emission, opacity cut-outs, clear coat, glass with its colour inside), Directional, Omni and Spot lights, the world (sky colours or HDRI, rotated), the camera with depth of field, and the animation frame by frame. Particle sprites and gas are drawn over the picture, as with the path tracer.</p><ul><li><b>Device:</b> the CPU (every feature, any computer) or the GPU through OpenCL, which NVIDIA, AMD and Intel drivers provide. The first GPU render compiles LuxCore&#39;s kernels (a few minutes, once; they are kept). If the GPU can&#39;t start, the CPU renders and Diffuser tells you. CUDA and OptiX are not included (they need NVIDIA&#39;s runtime compiler, a separate 100 MB download).</li><li><b>Light paths:</b> <i>Path tracing</i> (fast, general) or <i>Bidirectional</i> (also traces from the lights: the most accurate for caustics and light coming through small openings; CPU only).</li><li><b>Caustics:</b> bright patterns focused by glass and liquids (light under a glass of water). LuxCore traces photons from the lights before the picture and reads them back smoothly (its PhotonGI caustic cache); the picture takes longer (about three times on a simple scene). Bidirectional finds caustics on its own.</li><li><b>Firefly clamp</b> (Advanced): limits rare very bright samples. <b>Time limit:</b> stops each picture early; it is still denoised.</li></ul><p>Noise is removed by Intel Open Image Denoise inside LuxCore. Videos keep LuxCore loaded and send only what changed between frames. Quality (samples and bounces) is the same choice as for the path tracer. LuxCoreRender is slower than the path tracer for a quick look, but its light is unbiased: use it for final pictures, glass and liquids.</p>' + warn('Godot shader materials can&#39;t run in LuxCoreRender: they render with their main texture or grey, as in the path tracer. Area-light shapes and light linking are not translated.')),
 ('render-backends', 'Why LuxCoreRender', '<p>For 0.10 three open-source renderers were compared for Diffuser&#39;s built-in production engine. <b>LuxCoreRender</b> (Apache 2.0, active, release 2.11 in 2026) renders unbiased spectral light on CPU and GPU, caustics, volumes and displacement, ships ready-made binaries for Windows, Linux and macOS through its Python bindings, and needs no other program: it was chosen. <b>OSPRay</b> (Intel, Apache 2.0, active) is excellent for scientific visualisation but its GPU support is for Intel graphics only and it has no caustics or production materials. <b>Appleseed</b> (MIT) has had no release since 2019. Cycles stays available through your Blender.</p>'),
 ('render-viewport', 'Rendered shading and its speed', '<p>Press ' + K('Z') + ' until the viewport says <i>Rendered</i>, or the aperture button in the header. While you move the view it draws a quick low-resolution picture, then keeps adding samples and denoises at each step. <b>Fast</b> renders at half resolution with 4 bounces and denoises from the 2nd sample; <b>Balanced</b> is clean in about a second and refines to 192 samples; <b>Accurate</b> is full resolution with 8 bounces and keeps refining. Grid, gizmos and selection stay on top like Blender&#39;s overlays.</p>'),
 ('render-quality', 'Quality', '<p>One choice sets samples, bounces and denoising together: <b>Draft</b> (seconds), <b>Preview</b>, <b>Final</b> and <b>Maximum</b>, or <b>Custom</b> for your own numbers. <b>Time limit</b> stops a render early (it is still denoised). The <b>firefly filter</b> (Advanced) blurs glossy light a little on later bounces to remove bright specks.</p>'),
 ('render-output', 'Output', '<p>Size (with common presets, flipbook cells included), Scale (render at 25-50% to test), the camera (the current Camera3D, animated, or the viewport&#39;s view) and a <b>transparent</b> background for compositing. With a transparent background, glow over empty space becomes partly see-through, so effects keep their halo over other pictures.</p>'),
 ('render-camera', 'Camera lens', '<p>A Camera3D&#39;s <b>Depth of field</b> section blurs what is far from the focus, like a real lens. See <a href="#camera-dof">Depth of field</a>.</p>'),
 ('camera-dof', 'Depth of field', '<p>Select a Camera3D and turn on <b>Depth of field</b>. Set the <b>Focus distance</b> (animatable) and the <b>f-stop</b> (smaller numbers blur more: f/1.4 very blurry, f/16 almost sharp). <b>Pick focus point</b> lets you click the spot to focus on in the viewport; <b>Focus on</b> keeps an object in focus wherever it and the camera move. <b>Near transition</b> and <b>Far transition</b> fade the blur in over a distance in front of and behind the focus (0 = as a real lens). It shows when you look through the camera (Numpad 0) in Material and Rendered shading, and in every render; it exports to Godot as CameraAttributesPractical and to Blender as the camera\'s depth of field.</p>'),
 ('render-result', 'Render Result', '<p>' + K('F12') + ' renders a still at the playhead with the Render settings and shows it in <b>Render Result</b>, with progress and <b>Stop</b>; ' + K('Ctrl', 'F12') + ' renders the animation (see <a href="#video">Rendering videos</a>). <b>Save PNG…</b> writes it to disk; <b>Copy</b> puts it on the clipboard. Particle sprites are drawn over the traced picture; sphere and box particles are traced like any mesh.</p>'),
])
chapter('Rendering', 'video', 'Rendering videos', f'''
<p>{K('Ctrl', 'F12')} (or <b>Render animation</b> in the Render panel, or File › Render animation) renders every frame and writes a video or a set of pictures. Render Result shows each frame as it is made, with the time per frame, the time left and <b>Stop</b>; a stopped render still keeps the frames done so far. Then the video plays there in a loop, with <b>Show in folder</b>.</p>
{fig('video.jpg', 'A video render of the Particle effect template, with the Animation section of the Render panel.')}
''', [
 ('video-frames', 'Frames', '<p><b>Frame rate</b> and <b>Length</b> are shared with the Bake panel, so simulations, exports and videos line up frame by frame. Length 0 uses the animation&#39;s length (or 4 seconds without one). <b>Frames</b> picks a part: frame 0 is 0 s, an end of 0 goes to the end. Particles are replayed exactly from the start for every frame, gas frames come from the simulation (Diffuser waits if it is still running), and the camera follows its animation.</p>'),
 ('video-formats', 'Formats', table(['Format', 'Use it for'], [
   ['MP4 (H.264)', 'Plays everywhere: players, browsers, phones, social media, video editors. Encoded by your graphics card when it can.'],
   ['WebM (VP9)', 'Smaller files for web pages.'],
   ['PNG sequence', 'One lossless picture per frame (name_0000.png, …), with a see-through background if you want: for compositing and editing.'],
   ['Animated GIF', 'Chats, docs and READMEs. 256 colours (dithered), see-through background possible. Keep it small and short.'],
   ['Flipbook (sprite sheet)', 'Every frame in one texture grid for game engines, named with its grid (for example fire_flipbook_6x5.png). Godot: a particle material&#39;s Flipbook (H frames, V frames); Unreal: SubUV. Render small cells (128 or 256 px) with a transparent background.'],
 ]) + '<p><b>Video quality</b> (MP4, WebM) sets the bit rate: Standard, High or Maximum. MP4 and WebM can&#39;t keep transparency: use PNG, GIF or a flipbook for that.</p>'),
 ('video-engines', 'Which engine for videos', '<p><b>Material</b> and <b>Baked lighting</b> make frames in a fraction of a second, so a 10-second clip takes moments: use them for previews and most game effects. The <b>Path tracer</b> takes seconds per frame; Diffuser keeps the scene loaded between frames (<i>Persistent data</i> in Quality): the ray-tracing structure is built again only when geometry moves, while changing lights, materials and the camera are just updated. <b>Cycles</b> renders the whole sequence in your Blender, then Diffuser encodes it; Render Result shows Blender&#39;s progress.</p><p>The fastest high-quality route: bake the lighting once (Bake panel › Lighting), then render the video with <b>Baked lighting</b>.</p>'),
 ('video-blur', 'Motion blur', '<p>With Material or Baked lighting, <b>Motion blur</b> draws each frame several times inside the shutter and averages the light before glow and tone mapping, like a real camera: sparks become streaks. <b>Shutter</b> 0.5 is the classic 180° shutter; <b>Steps</b> sets how many pictures are averaged (8 is smooth).</p>'),
])

chapter('Rendering', 'game', 'Renders for game engines', f"""
<p>The <b>Game engine</b> section of the Render panel renders for <b>Godot 4</b> or <b>Unreal Engine 5</b>: it picks the formats that engine plays, the size, frame rate and transparency, and writes a folder that is ready to use there: for Godot a small project with the pictures under <code>diffuser_renders/</code> and a scene that shows them; for Unreal the media, a manifest and a Python script that makes the assets. Choose the engine, then what the render is for, then press <b>Render for Godot 4…</b> (or Unreal) and pick a folder. Frames and frame rate come from the Animation section, the picture from the Render engine you chose (Material is fastest; LuxCoreRender and the path tracer give real light).</p>
{fig('game.png', 'The Game engine section: a flipbook for Godot with a see-through background.')}
<p>Under the buttons Diffuser says what the render will be (frames, size, length) and, in orange, anything the engine can't do with these settings and what it uses instead, before anything is rendered.</p>
""", [
 ('game-uses', 'What to render', table(['Use', 'What you get'], [
   ['Cutscene', 'A video that plays full screen, or over the game with a see-through background. Godot: Ogg Theora in a <code>VideoStreamPlayer</code> that keeps the picture&#39;s shape (or, see-through, a PNG sequence in an <code>AnimatedSprite2D</code>). Unreal: MP4, HAP (with alpha), PNG or EXR sequences, as a Media Source, Media Player, Media Texture and an unlit material.'],
   ['Background', '<b>Picture</b>: the frame at the playhead as PNG or HDR EXR, filling the window (Godot <code>TextureRect</code>, Keep Aspect Covered) or as an Unreal texture and material. <b>Looping video</b>: the animation in the cutscene formats, playing in a loop.'],
   ['Flipbook texture', 'Every frame in one grid (power-of-two cells, 64 to 512 px), see-through by default. Godot: a particle material (<code>StandardMaterial3D</code>, Particle Billboard, H and V frames), a 2D <code>CanvasItemMaterial</code> and a preview scene. Unreal: the texture and a <code>ParticleSubUV</code> material; set Sub Image Size in Niagara.'],
   ['Environment (360°)', 'A 360° HDR panorama of the scene around the camera: six 90° views joined into one picture, without glow, at the playhead&#39;s time. Godot: EXR in a <code>PanoramaSkyMaterial</code> inside an <code>Environment</code> (.tres) that also lights and reflects. Unreal: a Radiance <code>.hdr</code> (imported as a cube texture) and a Sky Light.'],
 ])),
 ('game-formats', 'Formats', table(['Format', 'Engine', 'Notes'], [
   ['Ogg Theora (.ogv)', 'Godot', 'The only video format Godot plays. Decoded on the CPU: Godot recommends 1080p at most at 30 fps (720p on phones). Quality Standard = 6, High = 8, Maximum = 10. No alpha.'],
   ['MP4 (H.264)', 'Unreal', 'What Unreal recommends for compatibility. No alpha.'],
   ['HAP (.mov)', 'Unreal', 'Decoded on the GPU by the HAP Media plugin (Windows), up to 4K; HAP Alpha keeps transparency (HAP Q without). Big files; sizes are rounded to a multiple of 4.'],
   ['PNG sequence', 'both', 'Lossless with alpha. Godot: SpriteFrames for an AnimatedSprite2D (every frame stays in video memory: for short overlays). Unreal: Img Media.'],
   ['EXR (HDR)', 'Unreal sequences; stills for both', 'Linear half-float, ZIP compressed, with alpha: the full brightness range for lighting and post effects. Not with Cycles (it returns PNG pictures).'],
 ]) + '<p>Ogg Theora and HAP are written by <b>FFmpeg</b> (LGPL), which comes with the Windows app; MP4, PNG and EXR are written by Diffuser itself. No format here has sound: add music and sound in the engine.</p>'),
 ('game-godot', 'In Godot', '<p>Open the folder as a project (Godot 4.3 or newer, Project Manager › Import) and run it, or copy <code>diffuser_renders/</code> and the <code>.tscn</code> into your own project. The cutscene&#39;s <b>Video</b> node sends <code>finished</code> when it ends; a background video uses <code>loop</code> (Godot 4.3+). For particles, put the flipbook&#39;s particle material on a GPUParticles3D draw pass and set <b>Animation › Speed</b> to 1 in its process material, so each particle plays the sheet once over its lifetime. The sky&#39;s Environment turns the panorama by 90° so it lines up with the scene, as Diffuser&#39;s Godot export does.</p>'),
 ('game-unreal', 'In Unreal', '<p>In the Unreal Editor (5.1 or newer) enable <b>Python Editor Script Plugin</b> (and <b>HAP Media</b> for HAP), restart, then Tools › Execute Python Script… › <code>import_into_unreal.py</code>. It makes the assets in <code>/Game/Diffuser/Renders/&lt;name&gt;</code> and copies videos and sequences to <code>Content/Movies/Diffuser</code>, where Unreal packages media. Show a video through its material (on a plane or a UMG Image), or drop the Media Source in the level for a Media Plate; the player opens it in a Blueprint with <b>Open Source</b>. Without Python, drag the files into the Content Browser.</p>'),
 ('game-limits', 'What engines can&#39;t do', '<ul><li>Godot plays no video with transparency: see-through cutscenes become PNG sequences.</li><li>The panorama is a sky at infinity: objects close to the camera don&#39;t move with the player, and it is lit as at the playhead&#39;s time.</li><li>Godot shows an EXR picture in a TextureRect clipped to the screen&#39;s range (EXR is for HDR use).</li><li>Unreal&#39;s HAP player is Windows-only and tested up to 4K.</li><li>The Godot and Unreal files are written to each engine&#39;s documented formats and API but Diffuser can&#39;t open the engines to try them: report anything that doesn&#39;t load.</li></ul>'),
])

chapter('Effects', 'gas', 'Gas and fire', f'''
<p>A <b>GasVolume3D</b> simulates smoke or fire inside a box of cells, like Houdini's Pyro or Blender's smoke: hot gas rises, swirls and turns into smoke as it cools. Add one with {K('Shift', 'A')} › <b>Gas and fire</b>: Campfire, Smoke plume, Explosion, Steam or Torch flame.</p>
{fig('gas.jpg', 'A campfire: particle flames and sparks with simulated smoke.')}
<p>The simulation runs by itself while you work (in the background, so the editor stays smooth) and follows the timeline exactly: scrub, and you see that frame. Press <b>Bake</b> to keep the frames in the project, so they don't need simulating again and exports use them. The <i>Emitting</i> key icon animates when the source is on.</p>
<p>It is drawn by ray marching, with self-shadowing from the sun and flames that glow through the World's glow. Godot gets it as a flipbook volume, Blender, Unreal and Houdini as OpenVDB frames.</p>
''', [
 ('gas-domain', 'Domain', '<p><b>Kind</b> (fire or smoke), the <b>box size</b> the gas lives in (gas that leaves the top or sides disappears; the floor is closed), and the <b>resolution</b>: cells along the longest side. 40 previews live; 80 to 120 for final bakes. <b>Time scale</b> below 1 is slow motion.</p>'),
 ('gas-source', 'Source', '<p>Where the gas comes from: a sphere or box inside the domain, how much smoke and heat it adds each second, the speed it leaves with (<i>Push</i>) and <i>Flicker</i>, how unevenly it emits. <i>Emit for</i> stops it after a time: a short puff is an explosion. Collision nodes (GPUParticlesCollision sphere or box) inside the box block the gas.</p>'),
 ('gas-forces', 'Forces', '<p><b>Buoyancy</b> lifts hot gas, <b>Smoke weight</b> makes thick smoke sink, <b>Swirl</b> keeps the small curls alive (vorticity confinement), <b>Turbulence</b> stirs it with noise of a chosen size, <b>Wind</b> pushes it steadily.</p>'),
 ('gas-fade', 'Fade', '<p>How fast smoke thins out and heat cools down, and, for fire, how much smoke the flames make.</p>'),
 ('gas-look', 'Look', '<p>Smoke colour and thickness, flame colour and brightness (above about 1 it glows), and how much the smoke shades itself. These change only the picture: no new simulation is needed.</p>'),
])
chapter('Effects', 'liquids', 'Liquids', f'''
<p>Diffuser simulates liquids with <b>FLIP</b>, the method of Houdini and Blender's Mantaflow: thousands of particles carry the liquid and a grid keeps it from compressing, so it splashes, piles up, flows around objects and settles like the real thing. Add one with {K('Shift', 'A')} › <b>Liquid</b> and pick a preset: you get the liquid's box and an inflow already pouring, and it starts at once.</p>
{fig('liquid.jpg', 'Water pouring onto the gold sphere: the live preview while the scene is edited.')}
<p>Everything you change restarts the <b>live preview</b> in the background (the editor stays smooth): move the inflow, rotate a collider, change thickness or gravity, and you see the new flow within moments, frame by frame along the timeline. When it looks right, press <b>Bake</b>: the same simulation runs again at <i>Bake detail</i> and makes a smooth, steady surface with spray, foam and bubbles, kept inside the project.</p>
''', [
 ('liquid-presets', 'Presets', table(['Preset', 'Viscosity (Pa·s)', 'Density (kg/m³)', 'Surface tension (N/m)', 'Values for'], [
   ['Water', '0.001', '998', '0.073', 'water at 20 °C; clear with a blue depth colour, caustics'],
   ['Splash / waterfall', '0.001', '998', '0.073', 'water, with a fast inflow and white water'],
   ['Milk', '0.002', '1030', '0.045', 'whole milk at 20 °C; opaque white'],
   ['Oil (olive)', '0.084', '911', '0.032', 'olive oil at 20 °C; amber, IOR 1.47'],
   ['Syrup (maple)', '0.2', '1330', '0.07', 'maple syrup at room temperature (0.035-0.65 by grade)'],
   ['Honey', '10', '1420', '0.05', 'flower honey at 20 °C (7-14; warm honey is much thinner)'],
   ['Mud / sludge', '3', '1700', '0.07', 'an approximation: mud is not a simple liquid'],
   ['Molten metal (steel)', '0.006', '7000', '1.8', 'liquid steel at about 1600 °C; glowing'],
   ['Lava (basaltic)', '100', '2600', '0.35', 'fluid basaltic lava at about 1150 °C (30-1000); glowing'],
 ]) + '<p>A preset sets the physics, the splashiness and the look, not the box, the detail or the Scale. With <b>Presets bring their PBR material</b> ticked, real liquids also put the matching material of the <a href="#pbr-maker">PBR Maker</a> library on the surface (water, oil, syrup, honey, molten metal, lava): it is added to the project&#39;s material library once and used as the <i>Surface material</i>. Dropping such a material on a liquid in the viewport sets the liquid&#39;s physics too (one Ctrl+Z undoes both).</p><p><b>Your presets:</b> the ⋯ button next to the preset list saves the liquid (physics, look and surface material) as a preset of your own, kept in the data folder for every project (<code>liquid-presets.json</code>); there you can also update, rename and delete them, and export or import them as a file to share. A surface material made from your own textures is saved without its pictures.</p>'),
 ('liquid-objects', 'Inflow, outflow, domain', '<p><b>FluidInflow3D</b> is where liquid comes from. <i>Inflow</i> pours along its arrow (its -Y axis: rotate the node to aim it) at <i>Speed</i>, from a cylinder (a nozzle), a sphere or a box, between <i>Start</i> and <i>Stop</i>; <i>Fill</i> puts a block of liquid in its shape at the first frame (a full glass, a dam). <i>Emitting</i> can be keyed. <b>FluidOutflow3D</b> is a drain: liquid entering its shape disappears. <b>FluidDomain3D</b> is the box the liquid lives in: with <b>Auto size</b> it fits around the inflows and the colliders beneath them by itself. Inflows and drains act on every liquid whose box contains them; all of them can move.</p>'),
 ('liquid-domain', 'Domain', '<p><b>Walls</b>: <i>Floor only</i> (liquid leaving the sides is removed), <i>Closed tank</i> or <i>Open</i>. <b>Preview detail</b> is the number of cells along the longest side for the live preview (30-48 stays real-time); <b>Bake detail</b> is the same for the bake (64-100 for finished shots: time and memory grow with its cube).</p>'),
 ('liquid-physics', 'Liquid', '<p>Liquids are described as a lab would measure them. <b>Viscosity</b> is the dynamic viscosity in pascal-seconds (water 0.001, honey 10); <b>Density</b> in kg/m³; <b>Tension</b> is the surface tension in newtons per metre. Viscosity and density together give the kinematic viscosity the motion follows (ν = viscosity ÷ density); tension and density decide the size below which drops round off. Drag these fields to multiply them, or type a value (<code>1e-3</code> works).</p><p><b>Scale</b> says how many real metres one scene unit is. Real liquids only behave like themselves at their real size: honey in a 3 m box flows like heavy oil, the same honey in a 20 cm jar folds and coils. If you model a glass two units tall that is 20 cm in reality, set Scale to 0.1: gravity, viscosity and surface tension are converted for you (the box, inflow speeds and the timeline stay as they are). The line under the fields says what the numbers mean at this size: the kinematic viscosity, how the liquid will behave in this box, and the drop size.</p><p><b>Splashiness</b> (the FLIP ratio) and <b>Damping</b> are solver settings, not properties of the liquid: high splashiness keeps detail and splashes, lower smooths the motion of thick liquids; damping is an extra slowing (0 for real liquids). <b>Gravity</b> is in m/s² (Earth -9.81).</p>' + warn('Surface tension shows only on drops bigger than a cell of the simulation: at real size water&#39;s drops are millimetres, so a 3 m box of water looks the same with or without it. Projects from before 0.11 open with the same motion: their old numbers are converted to real units.')),
 ('liquid-quality', 'Quality', '<p><b>Min substeps</b>: steps per frame at least; more are added by themselves when the liquid is fast. <b>Surface detail</b> makes the baked surface finer than the simulation (2 is smooth), <b>Smoothing</b> rounds it, Surfaces are reconstructed with a kernel reaching 1.6 cells, so pours and thin sheets stay joined instead of breaking into beads. <b>Surface relax</b> evens out the triangles and the small bump every particle leaves (Taubin smoothing, which doesn&#39;t shrink the liquid; 6 by default, 0 for the raw mesh), <b>Steadiness</b> blends each frame with the previous one so it doesn\'t flicker. <b>Spray, foam, bubbles</b> bakes white water: spray flying off fast thin parts, foam on fast surfaces, bubbles inside stirred liquid.</p>'),
 ('liquid-look', 'Look', '<p>A real liquid material: colour, <b>See-through</b> (transmission), <b>IOR</b>, roughness, the <b>Depth colour</b> it takes when deep and the depth that takes, and a glow for lava. <b>Caustics</b> adds shimmering light under clear liquid in Material shading (an approximation); the path tracer and Cycles trace real refraction. <b>Show</b> switches between the surface and the simulation particles.</p>'),
 ('liquid-bake', 'Bake and export', '<p><b>Bake</b> keeps the smooth frames in the project (its size is shown; Clear bake removes them). The Bake panel lists liquids next to gas. Exports: Godot gets one mesh per frame shown in turn by a small script, with a refracting liquid shader; glTF one mesh per frame switched by a stepped animation; Blender a mesh cache (Alembic, Mesh Sequence Cache) with a Principled liquid material; Houdini and Unreal Alembic plus OpenVDB level sets (<i>surface</i>); FBX one mesh per frame. Exports use the bake, or the live preview when there is none.</p>'),
])
chapter('Effects', 'colliders', 'Colliders', f'''
<p>Liquids, gas and particles bump into the scene by themselves: every <b>visible mesh is a collider</b> (Inspector › Project › <i>Visible meshes collide</i>). Colliders show a thin cyan outline in the viewport while the scene has a simulation, and a shield in the Scene panel: click it to switch the mesh between <b>Auto</b>, <b>On</b> and <b>Off</b>. The Inspector's <b>Collisions</b> section has the same switch and <b>Friction</b>, <b>Stickiness</b> (liquid clings, like honey on a spoon) and <b>Thickness</b> (closes small gaps). Closed meshes are solid; open ones (a plane, a single wall) act as a thin shell. Moving and animated colliders push the liquid.</p>
<p>Liquid keeps a thin skin of air from colliders: particles stay a particle radius off the surface, a fast particle that would jump through a thin wall in one step is put back where it touched it, and the liquid surface is pushed just outside collider meshes after smoothing, so it neither sinks into boxes nor flickers against their faces. A very thin sheet running down a wall can still break into streaks at a low preview resolution; the bake (higher detail) keeps it whole.</p>
<p>For particles, collider meshes count when the effect's collision mode is on (Godot gets a GPUParticlesCollisionSDF3D to bake there). GPUParticlesCollision sphere and box nodes still work too.</p>
''', [
 ('prebake', 'The check before baking', '<p>Pressing <b>Bake</b> on a liquid or gas first checks the scene and warns when visible meshes inside the box are not colliders, an inflow sits inside a collider or outside the box, nothing would catch the liquid, the bake detail is lower than the preview or would take very long or too much memory, or the settings contradict each other (a thick liquid with lively splashes, a fast inflow with one substep). Choose <b>Enable all visible colliders &amp; bake</b> (or <b>Fix these &amp; bake</b>), <b>Bake anyway</b>, or Cancel.</p>' + fig('prebake.png', 'The check before baking.', True)),
])
chapter('Effects', 'quickfx', 'Quick FX', f'''
<p><b>Quick FX</b> makes finished game effects in one click, tuned for Godot. Open the <b>Quick FX</b> workspace tab: the effect gallery is on the left, the effect's few important settings on the right, and the sprite editor at the bottom.</p>
{fig('quickfx.jpg', 'The Quick FX workspace: a pixel-art healing aura, its colours and settings on the right, the sprite editor below.')}
<p>Pick a style at the top of the gallery, then click an effect. With nothing selected, the effect is added to the scene; with a Quick FX effect selected, the click swaps it for the new one (<i>Add as new instead</i> keeps both). Every effect is an ordinary <b>GPUParticles3D</b>, so the Inspector, the node graph, the timeline and every export work on it as on any other effect. {K('Shift', 'A')} › <b>Quick FX</b> adds them from any workspace too.</p>
''', [
 ('quickfx-styles', 'Pixel and Hi-bit', table(['Style', 'What it looks like'], [
   ['Pixel', 'Pixel-art sprites with sharp, square pixels, colours in hard steps (like a game palette), frame-by-frame sprite animation and <b>pixel snap</b>: particles land on a grid of pixels so the art never shimmers. For 2D-looking and retro 3D games.'],
   ['Hi-bit', 'Smooth sprites, soft colour fades, more particles and a glow: the modern "hi-bit" look.'],
 ]) + '<p>The effects: Healing aura, Explosion, Fire burst, Magic shield, Sparkles, Smoke puff, Hit impact, Poison cloud, Water splash, Level up, Coin burst and Landing dust. One-shot effects (explosion, hit, splash, coins, dust, smoke puff) fire once: the round arrow in the Quick FX panel plays them again.</p>'),
 ('quickfx-sims', 'Simulation starters', '<p>Under the effects, <b>Simulations</b> adds a real simulation in one click: <b>Campfire</b>, <b>Torch flame</b> and <b>Smoke column</b> (<a href="#gas">GasVolume3D</a>), <b>Water pour</b>, <b>Water block</b> and <b>Lava flow</b> (<a href="#liquids">FluidDomain3D</a> with its inflow). They use a low resolution so they preview in seconds; they are ordinary nodes, so everything in the Inspector and the Bake panel works on them. Raise <i>Resolution</i> (and for liquids <i>Bake resolution</i>) before the final bake.</p>'),
 ('quickfx-weather', 'Weather', '<p><b>Weather</b> adds <b>Rain</b>, <b>Snow</b> or <b>Hail</b> over a 10 m square, as a Node3D holding ordinary GPUParticles3D layers (so each exports 1:1 to Godot). The Pixel / Hi-bit switch picks the look.</p>' + table(['', 'Pixel', 'Hi-bit (realistic)'], [
   ['Rain', 'Pixel streak sprites and a 3-frame pixel splash on the ground', '1,800 thin motion streaks and splashes thrown up where drops land'],
   ['Snow', 'Pixel snowflakes drifting on curl noise', 'Large turning flakes and a layer of fine snow'],
   ['Hail', 'Pixel hailstones bouncing on a ground collision box', 'Real hailstones (sphere particles, icy material) bouncing off a GPUParticlesCollisionBox3D, with ice chips'],
 ]) + '<p>Pixel weather uses 2D pixel-art sprites only (no 3D meshes): the sprites are in the Sprite list (Rain streak, Snowflake, Hailstone, Splash) to edit like any other. Move or scale the Node3D to cover your level; the hail\'s ground box sits at the group\'s origin.</p>'),
 ('quickfx-tweak', 'Tweaking', '<p>The <b>Quick FX</b> panel shows what matters, in plain words: <b>Colours</b> (the colour ramp over each particle\'s life: click the bar to add a colour, drag, right-click to delete), <b>Particle count</b>, <b>Lifetime</b>, <b>Speed</b> (both ends of the random speed together), <b>Gravity</b> (negative pulls down, positive lifts like fire), <b>Spread</b>, <b>Scale</b>, <b>Emission shape</b> and its size, <b>One shot</b>, <b>Explosiveness</b> (0 a steady stream, 1 everything at once), <b>Blend</b> (Add glows, Mix keeps solid pixels), <b>Pixel snap</b> with its pixels per metre, and <b>Billboard</b> (face the camera, point where it flies, or lie flat). Everything else is in the Inspector.</p>'),
 ('quickfx-sprites', 'Sprites', '<p>The <b>Sprite</b> section shows the built-in pixel-art sprites (pixel, dot, heart, cross, skull, drop, spark, shard, hexagon, twinkle, disc, ring, bubble, flame, puff, coin: the animated ones have several frames), your own sprites (<i>Mine</i>) and the smooth sprites. Click one to use it: the particle size follows the sprite so its pixels stay square. Sprites are drawn in white and greys, so the effect\'s colours tint them.</p><p><b>Upload PNG…</b> adds your own image or sprite sheet: say how many frames are across and down (a strip of square frames is detected by itself). The frames play over each particle\'s life (Inspector › Render › <i>Sheet speed</i>: 1 plays them once). Your sprites are saved inside the <code>.dfsr</code>.</p>'),
 ('sprite-editor', 'The sprite editor', '<p><b>Draw / edit</b> opens the sprite in the <b>Sprite Editor</b> panel (a built-in sprite opens as a copy); <b>New</b> starts an empty one. It works like Whisk\'s pixel editor: <b>Pencil</b> (P), <b>Eraser</b> (E), <b>Fill</b> (F), <b>Eyedropper</b> (I), <b>Line</b> (L), <b>Rectangle</b> (R), <b>Circle</b> (C) and <b>Dither</b> (D), a brush size, <b>Mirror X</b> and <b>Mirror Y</b>, a grid, the 32-colour palette with a colour picker and <b>Transparent</b>, undo and redo (' + K('Ctrl', 'Z') + ', ' + K('Ctrl', 'Y') + '), canvas sizes from 8 to 64 pixels and <b>Import</b> of an image (scaled down to pixels).</p><p>On the right, <b>Frames</b> makes a sprite sheet: add, copy, delete and reorder frames; <b>Onion skin</b> shows the previous frame faintly; the preview plays them. Every stroke updates the particles in the viewport straight away.</p>' + fig('spriteeditor.png', 'The sprite editor with a 4-frame flame.')),
 ('quickfx-export', 'Export to Godot', '<p><b>Export to Godot (3D)…</b> writes one folder with a ready scene: <code>&lt;name&gt;.tscn</code> (a Node3D with the GPUParticles3D), <code>&lt;name&gt;_process.tres</code> (its ParticleProcessMaterial, reusable on other emitters), <code>&lt;name&gt;_sprite.png</code>, and with Pixel snap on <code>&lt;name&gt;_pixel.gdshader</code>, a small shader that keeps the pixels square and plays the sprite sheet. Without pixel snap the material is a StandardMaterial3D with Particles Anim. <b>Godot 2D…</b> writes a <b>GPUParticles2D</b> instead (with a CanvasItemMaterial for the sprite sheet and nearest filtering); Diffuser works in metres, so it asks how many pixels a metre is (32 suits 16×16 tile games). One-shot effects get a tiny script: they fire when the scene starts, and <code>play()</code> fires them again. Copy the folder anywhere into your Godot project (Godot 4.2 or newer) and drag the <code>.tscn</code> into a scene.</p><p>The whole-project Godot export carries Quick FX effects too, with the same sprites, sprite sheets and pixel snap.</p>'),
])
chapter('Effects', 'kits', 'Kits', f'''
<p><b>Kits</b> are your own reusable pieces, kept on this computer so <b>every project</b> sees them. Open the <b>Kits</b> panel (World and Rendering workspaces, or Window › Kits): three tabs, each a grid of small slots (a thumbnail and a name). Click a slot to use it; right-click to rename or delete it.</p>
{table(['Kit', 'What it keeps', 'Where'], [
 ['Effects', 'Effect setups you tuned: the selected nodes with all their layers, settings and the project sprites they use (not imported models)', 'Kits › Effects, and Quick FX › My effects (beside the ready-made effects)'],
 ['Scenes', 'The World: background, sky or HDRI with its exposure and rotation, ambient light, fog, ambient occlusion, reflections, global illumination, glow and tone mapping; the viewing camera\'s depth of field; optionally the floor (it collides)', 'Kits › Scenes'],
 ['Media', 'Every still, video, GIF, PNG sequence, flipbook and game-engine render Diffuser saved: size, frame rate, frames, the effects in the scene and when', 'Kits › Media'],
])}
<p><b>Save selection</b> (Effects) and <b>Save current scene</b> (Scenes) add to a kit; applying is one undo step. A scene that uses an HDRI file of the project keeps a copy beside the kit, so it works in other projects. In Media, click the picture to preview it, and use <b>Show the file</b> or <b>Open its folder</b> (desktop app); removing an entry never deletes the file.</p>
<p>The <b>⋯</b> menu exports a kit as a <code>.dfkit</code> file (JSON) and imports one, to move kits to another computer. Kits live in the DiffuserData folder: <code>kit-effects.json</code>, <code>kit-worlds.json</code>, <code>kit-media.json</code>.</p>
''')
chapter('Importing', 'import', 'Importing files', f'''
<p><b>File ▾ › Import…</b> ({K('Ctrl', 'I')}), the <b>Import</b> button of the Scene panel, or drop files on the window. Each import becomes an <i>Instanced scene</i> node and a copy of the file is stored in the project.</p>
{table(['File', 'How Diffuser reads it'], [
 ['.glb, .gltf', 'Directly. A .gltf brings the .bin and textures next to it.'],
 ['.obj', 'Directly, with its .mtl and textures from the same folder.'],
 ['.fbx, .stl, .ply', 'Directly.'],
 ['.blend', 'Through your own Blender, in the background. See <a href="#blender">Blender files</a>.'],
 ['.wsk', 'Whisk kits, directly. See <a href="#whisk">Whisk kits</a>.'],
 ['.spat', 'Spatula projects, directly: 3D characters with their skeletons and animations. See <a href="#import-spat">Spatula projects</a>.'],
 ['.abc, .dae (and .usd)', 'Through Blender. Alembic brings the first frame as a mesh for now.'],
 ['.vdb', 'OpenVDB volumes, directly: one file or a numbered sequence becomes a playable gas volume. See <a href="#import-vdb">Volumes</a>.'],
 ['.bgeo', 'Houdini\'s own format is not read: write .vdb (volumes) and .abc or .glb (geometry) from Houdini.'],
])}
<p>A <code>.uitheme</code> loads a theme and a <code>.diffuser-workspace.json</code> adds a workspace, wherever you drop or open them.</p>
''')
chapter('Importing', 'conversions', 'Conversion warnings', f'''
<p>Some imports cannot be perfect: a Blender shader made of procedural nodes has no exact twin in a game engine. Whenever a conversion can lose something, Diffuser stops and tells you exactly what, with the words <i>"I will convert it, but I can't assure it will work."</i> Nothing is converted until you press <b>Convert</b>.</p>
{fig('convert-warning.png', 'The warning before a .blend is converted.', True)}
''')
chapter('Importing', 'blender', 'Blender files', f'''
<p>Diffuser uses <b>your own Blender</b> (3.6 or newer) to read <code>.blend</code> files: it opens the file in the background, without a window, and exports a glTF copy that Diffuser shows. Diffuser looks for Blender in <i>Program Files\\Blender Foundation</i> and in Steam; if it is somewhere else, <a href="#preferences">Preferences ▸ Files &amp; Blender ▸ Choose blender.exe…</a></p>
<ul><li>Modifiers and Geometry Nodes are applied: you get the final mesh.</li>
<li>Materials keep base colour, metallic, roughness, normal and emission maps. Procedural shader nodes become plain colours.</li>
<li>Particles, simulations and Grease Pencil are not brought in (simulations come in at the current frame). Volumes: export them from Blender as .vdb and import that.</li></ul>
''', [
 ('import-spat', 'Spatula projects (.spat)', '<p>A Spatula project comes in as one Instance holding its 3D characters and nodes, with <b>every animation as a clip</b> (pick it in the Inspector, like any imported model). Diffuser rebuilds each character the way Spatula shows it: its file, Apply Transform, its rest pose, and its <b>auto-rig with Spatula\'s own skin weights</b> (the same code). Animations are sampled with Spatula\'s own evaluator (easing, cubic curves) at the project\'s frame rate, and <b>face planes</b> keep their expressions (one plane per expression, switched by a shape key), so they export to Godot, Blender and Unreal. Not imported, and listed after the import: 2D puppets and sprites, cameras, Whisk levels, sounds and method calls, and the Animation Tree (each animation is a clip).</p>'),
 ('import-animation', 'Animation from Blender', '<p>Blender reads the file\'s animation and Diffuser keeps its timing exactly (Diffuser works in seconds, so any frame rate is fine):</p><ul><li><b>Every action</b> comes in as a clip of its own: object movement, <b>armatures</b> with their bones and skinning, and shape-key animation.</li><li>When the file uses <b>NLA strips</b> or several objects move at once, the whole <b>scene timeline</b> also comes in as one clip, <i>Scene timeline</i>, that plays everything as Blender does. It plays on Diffuser\'s timeline straight away; pick another clip in the Inspector, or start clips at given times with an Animation Playback Track.</li><li>Constraints (IK, Child Of…) and drivers that move objects or bones are <b>baked</b> frame by frame.</li></ul><p>Nothing is dropped silently: after the import a report lists the clips (frames and seconds), the armatures, and what <b>can\'t come along</b>: animated materials, lights, cameras and world settings, simulations, and timeline markers (which Diffuser\'s timeline doesn\'t have yet). Right-click the file in Assets › <b>Animation report…</b> to see it again.</p>'),
])
chapter('Importing', 'whisk', 'Whisk kits', f'''
<p>Open or drop a <code>.wsk</code> file. Diffuser reads it first and tells you what is inside: the <b>kit library</b> (its pieces, textures, imported meshes and shaders), its <b>levels</b> and its <b>animations</b>. A file with no meshes is refused: <i>"This .wsk file doesn't have any meshes to import."</i> Then choose, independently:</p>
<ul><li><b>Import the kit library</b>: the pieces go to the <a href="#assets">Assets</a> panel, under the file's <i>Kit library</i>. <b>Drag a piece into the viewport</b> to place it on the ground (snapped to 25 cm), or double-click it, as in Whisk. Tick <i>Also place pieces in the scene</i> to place some straight away (in a row 6 m apart, or at the origin).</li>
<li><b>Load the level</b>: every tile of the level (choose which, if there are several) becomes a piece in the scene, where Whisk's grid put it, turned as in Whisk, under one node named after the level. Whisk doesn't save its grid's <b>cell size</b> in the file, so the dialog asks (2 m unless you changed it in Whisk). Animated tiles play their autoplay animation.</li></ul>
{fig('import-wsk.jpg', 'Importing a Whisk kit.')}
<p>Diffuser rebuilds kits with <b>Whisk's own code</b>, so they look exactly as in Whisk: shapes from their sliders, edited meshes, painted faces, the kit's textures and Whisk's built-in textures, Whisk shaders (presets, code and node shaders, animated live), and the pieces' <b>idle animations</b>, which play on the timeline (see <a href="#imported-animations">Imported animations</a>).</p>
<p>Whisk groups keep their parts together (a named group inside the piece), and part names and tags are kept.</p>
{warn("Whisk's pixel AO bake, autotile rules and variants are not applied in Diffuser, but the whole .wsk stays inside the project, so <a href='#export-whisk'>exporting back to Whisk</a> loses none of it.")}
''')
chapter('Importing', 'assets', 'Assets', f'''
<p>The <b>Assets</b> panel lists every imported file: its kind, size and how many nodes use it. Click one to select those nodes; double-click to add another copy to the scene. Right-click for reimport, <i>Show original file in folder</i> and <i>Remove from project</i> (which deletes the nodes that use it, after asking).</p>
{fig('assets.jpg', 'A Whisk kit and its pieces next to the effect.')}
''')
chapter('Importing', 'reimport', 'Reimport', '<p>Changed the model in Blender or Whisk? Select the node and press <b>Reimport</b> in the Inspector (or right-click the file in Assets). Diffuser reads the original file again from where it was imported, and every node that uses it updates. Undo brings the old version back.</p>')
chapter('Animation', 'timeline', 'The timeline', f'''
<p>The <b>Animation</b> panel is a copy of Godot's AnimationPlayer editor. A project can have many <b>animations</b> (like <i>idle</i>, <i>burst</i>, <i>fade_out</i>); each has a length, a loop mode and <b>tracks</b>; each track has <b>keys</b>.</p>
{fig('animation.jpg', 'The Animation workspace: tracks grouped by node on the left, keys on the right, the playhead in the accent colour.')}
{table(['Action', 'How'], [
 ['Move the playhead', 'Click or drag in the ruler (snaps to the step; ' + K('Shift') + ' for free), or type the time'],
 ['Step / go to the ends', K('←') + ' ' + K('→') + ' one step, ' + K('Shift') + '+arrows start / end'],
 ['Select keys', 'Click; ' + K('Shift') + '+click adds; drag on empty space for a box; ' + K('A') + ' all'],
 ['Move keys', 'Drag them (snaps to the step; ' + K('Shift') + ' for free)'],
 ['Insert a key on a track', 'Double-click the track, or right-click › Insert key here'],
 ['Copy, paste, duplicate keys', K('Ctrl', 'C') + ', ' + K('Ctrl', 'V') + ' (at the playhead), ' + K('Ctrl', 'D')],
 ['Delete keys', K('Del') + ' with the mouse over the timeline'],
 ['Zoom / scroll time', K('Ctrl') + '+wheel / ' + K('Shift') + '+wheel or middle-drag; ' + K('Home') + ' fits the animation'],
])}
<p>The <b>step</b> field next to the magnet sets the snapping (seconds, or frames per second with the <b>s / FPS</b> button). The shaded area after the accent line is past the end of the animation.</p>
''')
chapter('Animation', 'animations', 'Animations', f'''
<p><b>Animation ▾</b> makes a new animation, duplicates, renames or deletes the current one. The drop-down switches between animations.</p>
{table(['Setting', 'What it does (as in Godot)'], [
 ['Length', 'How long the animation is, in seconds.'],
 ['No loop / Loop / Ping-pong', 'Stop at the end, start again from the beginning, or go back and forth.'],
 ['Autoplay (lightning)', 'The animation Godot plays as soon as the scene starts. One per project.'],
])}
''')
chapter('Animation', 'playback', 'Playing', f'''
<p>The five buttons are Godot's: play backwards from the end, play backwards, stop (press again to go to the start), play, play from the start. {K('Space')} plays and pauses, {K('Shift', 'Space')} plays from the start. Playback follows the loop mode.</p>
''')
chapter('Animation', 'tracks', 'Tracks', f'''
{table(['Track', 'What it animates'], [
 ['3D Position Track', 'The node\'s position (Godot: position_3d).'],
 ['3D Rotation Track', 'The node\'s rotation, stored as a quaternion like Godot, shown in degrees.'],
 ['3D Scale Track', 'The node\'s scale.'],
 ['Property Track', 'Any other property: visibility, material colours, metallic, roughness, emission, light colour and energy, camera field of view…'],
 ['Bezier Curve Track', 'One number (for example Position Y) with curve handles. Advanced view.'],
])}
<p><b>+ Track</b> adds a track for the selected node. The eye turns a track off without deleting it; the ✕ deletes it. Right-click a track for more.</p>
''')
chapter('Animation', 'keys', 'Keys', f'''
<p>Three ways to make keys:</p>
<ol><li><b>The key icon</b> next to a property in the Inspector (like Godot): inserts a key for that property at the playhead, creating the track if needed.</li>
<li>{K('I')} over the viewport (like Blender): keys position, rotation and scale of the selected nodes.</li>
<li><b>Auto-key</b> (the button in the timeline): every move, rotation or property change writes a key at the playhead.</li></ol>
<p>Changing a property that is <i>already animated</i> also writes a key at the playhead, so your change is never lost when the playhead moves. Turn this off in <a href="#preferences">Preferences ▸ Animation</a> to get Godot's behaviour (the change lasts until the playhead moves).</p>
<p>If there is no animation yet, Diffuser creates one called <i>idle</i> for you.</p>
<p><b>Select a key</b> to edit it in the Inspector: its time, value and easing.</p>
{fig('key-inspector.png', 'A key in the Inspector, with its easing curve.', True)}
''')
chapter('Animation', 'easing', 'Easing', f'''
<p>Each key has an <b>easing</b> (Godot's <i>transition</i>) that shapes the move from that key to the next. Pick it in the Inspector or with right-click › Easing on the keys.</p>
{fig('menu-easing.png', 'Right-click › Easing.', True)}
{table(['Easing', 'Godot value', 'Feels like'], [
 ['Linear', '1', 'Constant speed.'], ['Ease in', '2', 'Starts slow, ends fast.'], ['Ease out', '0.5', 'Starts fast, settles gently.'],
 ['Ease in-out', '−2', 'Slow at both ends: the most natural for hovering and bobbing.'], ['Ease out-in', '−0.5', 'Fast at both ends.'],
 ['Constant (hold)', '0', 'Holds the value until the next key, then jumps.'],
])}
<p>In Advanced view you can type any curve value: above 1 eases in harder, between 0 and 1 eases out, below 0 eases in and out.</p>
''')
chapter('Animation', 'interpolation', 'Interpolation and update modes', f'''
{table(['Interpolation', 'What it does'], [
 ['Nearest', 'No blending: each key holds until the next.'], ['Linear', 'Straight blending between keys (the default).'],
 ['Cubic', 'Smooth blending through the keys, using the keys before and after.'],
 ['Linear angle / Cubic angle', 'Like Linear and Cubic, but rotations take the shortest way round.'],
])}
<p>In Advanced view a Property Track also has an <b>update mode</b>: <i>Continuous</i> blends, <i>Discrete</i> jumps at each key (on/off switches use it), <i>Capture</i> starts from the current value. <b>Loop wrap</b> (on by default) blends from the last key back to the first when the animation loops.</p>
''')
chapter('Animation', 'bezier', 'Bezier curves', f'''
<p>A <b>Bezier Curve Track</b> animates one number with handles, for full control of the speed (Advanced view: <b>+ Track › Bezier Curve Track</b>). The <b>Bezier</b> button turns the timeline into a curve editor: drag a key to change its time and value; select a key to show its handles and drag them. In the Inspector, the handle mode is <i>Balanced</i> (handles stay in line), <i>Mirrored</i> (in line and the same length) or <i>Free</i>.</p>
{fig('bezier.jpg', 'The Bezier curve editor.')}
''')
chapter('Importing', 'import-vdb', 'Volumes (.vdb)', f'''
<p>OpenVDB files from Houdini, Blender, EmberGen and others: select one file, or every file of a numbered sequence, and import. They become one gas volume that plays on the timeline (one file per frame, at the Bake panel's frame rate). The <i>density</i> grid is the smoke; <i>flame</i>, <i>fire</i> or a hot <i>temperature</i> grid makes it fire. Only its look can be changed.</p>
{warn("Files compressed with Blosc (Houdini's default for some caches) can't be read yet: save them with zip or no compression. Volumes from Blender are Z-up: rotate X by -90° if one lies on its side.")}
''')
chapter('Baking', 'bake', 'Baking', f'''
<p>The <b>Bake</b> panel (in the Effects and Rendering workspaces, or Window menu) freezes slow work into the project: gas simulations into frames, and the light of the scene into light maps. Baked data is saved inside the .dfsr and used by renders and exports. When something it depends on changes, it says so ("settings changed since") and you can bake again.</p>
{fig('bake.jpg', 'The Bake panel with baked lighting shown in the viewport.')}
''', [
 ('bake-frames', 'Frames', '<p>The frame rate (24 to 60) and length of baked simulations and exported caches. Length 0 follows the current animation (4 s when there is none).</p>'),
 ('bake-sims', 'Simulations', '<p>Every gas node with its state: simulating, ready, baked, or baked but out of date. Bake one or all of them. Particles are not listed: they are exact replays, Godot gets them 1:1 and they are baked into caches only when you export to Blender, Unreal or Houdini.</p>'),
 ('bake-lighting', 'Lighting (light maps)', '<p>Bakes the sun, lamps, sky and light bouncing between surfaces into a <b>light map</b>, with the same kind of rays as the path tracer. Diffuser first gives every mesh a second set of UVs (UV2) and packs them into one texture, then traces every texel on the GPU and cleans the result. <b>Draft</b> takes seconds, <b>Good</b> is clean, <b>High</b> sharpens shadows; <i>Texel density</i> sets light-map pixels per metre.</p><p>Then set <b>Render › Engine</b> to <b>Baked lighting</b>: the Rendered viewport and F12 draw the baked light at once, which is how to make renders fast ("bake before render"). Exports carry the light map: Godot draws it through a small script, Blender and Unreal get the UV2 and an .exr.</p>'),
])
chapter('Exporting', 'export', 'Exporting', f'''
<p><b>File ▾ › Export</b> writes the project for an engine or another program. {K('Ctrl', 'E')} exports to the engine the project is built for. Before anything is written, Diffuser shows the plan: what goes over <b>1:1</b>, what is <b>converted</b>, what is <b>baked</b> and what is <b>left out</b>. When anything is not 1:1 it says <i>"I will convert it, but I can't assure it will work."</i> and waits for you.</p>
{fig('export.png', 'The plan before exporting to Blender.', True)}
<p>Then you choose a folder; Diffuser makes a folder inside it named after the project, and offers <i>Show in folder</i> when done.</p>
''', [
 ('export-godot', 'Godot 4', '<p>A Godot project folder that opens as is (Godot 4.2+): <code>project.godot</code>, the scene as <code>.tscn</code> and a <code>diffuser</code> folder. Nodes are Godot\'s own: GPUParticles3D with ParticleProcessMaterial, lights, cameras, primitive meshes, StandardMaterial3D, <code>.gdshader</code> files, AnimationPlayer (every track type, easing and loop modes) and WorldEnvironment. Imported models go in as .glb (their clips play through Animation Playback tracks). Gas becomes a flipbook volume; baked lighting a light map on UV2.</p>'),
 ('export-unreal', 'Unreal Engine 5', '<p>A folder with <code>scene.glb</code> (meshes, lights, cameras, the animation sampled per frame), particle caches as Alembic for Geometry Cache (written by your Blender), gas as OpenVDB for Sparse Volume Textures (UE 5.3+), the light map, and <code>import_to_unreal.py</code>: in Unreal, enable the Python Editor Script Plugin and run it from Tools › Execute Python Script to import everything into /Game/Diffuser.</p><p>Two choices in the export window (new in 0.13 update 6, kept per project): <b>Particles</b> (Niagara or Baked caches only) and <b>Godot shaders</b> (Translate to Unreal materials or Base colour / texture only). See <a href="#unreal-shaders">Godot shaders as Unreal materials</a> and <a href="#unreal-niagara">Particles as Niagara systems</a>.</p>'),
 ('unreal-shaders', 'Godot shaders as Unreal materials', '<p>With <b>Godot shaders: Translate</b>, every mesh with a Godot shader (presets, code and node shaders) gets an Unreal material <code>M_&lt;slot&gt;</code> in <i>Shaders</i>, made by <code>import_to_unreal.py</code>: the shader is translated to HLSL in a <b>Custom node</b> for the pixel stage, and one more for <b>World Position Offset</b> when <code>vertex()</code> moves the vertices. Its uniforms become material parameters (Scalar, Vector, Texture Object; change them in a Material Instance) and its textures are imported with their sRGB, filter and repeat hints; the mesh&#39;s own texture goes to the first texture uniform, as in Godot.</p>' + table(['Godot', 'Unreal'], [
   ['ALBEDO, EMISSION, METALLIC, ROUGHNESS, SPECULAR, AO, NORMAL_MAP, ALPHA, alpha scissor', 'Base Colour, Emissive, Metallic, Roughness, Specular, Ambient Occlusion, Normal (green flipped for DirectX), Opacity, Opacity Mask'],
   ['render_mode unshaded / blend_add / blend_mul / cull_disabled', 'Unlit / Additive / Modulate / Two Sided'],
   ['UV, UV2, COLOR, TIME, VERTEX, NORMAL, VIEW, the world, camera and node positions, SCREEN_UV, FRONT_FACING', 'The matching material inputs, with Godot&#39;s metres and Y-up turned into Unreal&#39;s centimetres and Z-up'],
   ['Functions, structs, consts, varyings, loops', 'Translated (functions become methods of a small HLSL struct)'],
 ]) + '<p>A shader that can&#39;t be translated keeps its base colour and texture, and the report says why: screen and depth textures (<code>hint_screen_texture</code>, <code>hint_depth_texture</code>), uniform arrays, matrices other than the model matrix on a vertex, <code>skip_vertex_transform</code>, writing <code>POSITION</code>, <code>texelFetch</code> and similar, light() functions (ignored with a note). With <b>Base colour / texture only</b> every shader gets that.</p>' + warn('The HLSL is checked by a shader compiler when Diffuser is built, but Diffuser can&#39;t open Unreal to compile the materials there: report any shader whose material doesn&#39;t compile, with the .gdshader.')),
 ('unreal-niagara', 'Particles as Niagara systems', '<p>With <b>Particles: Niagara</b>, each GPUParticles3D that a sprite system can draw becomes a live <b>Niagara</b> actor named <i>&lt;effect&gt; (Niagara)</i>, at the node&#39;s place and rotation. All of them use one template, <code>/Game/Diffuser/Templates/NS_DiffuserParticles</code>, and get their own settings as the template&#39;s <b>User Parameters</b> (spawn rate, burst, lifetime, emission shape, direction, spread, velocity, gravity, accelerations, damping, rotation, size, scale curve, colour, hue, turbulence, flip-book), with a Material Instance holding the sprite and the colour ramp.</p><p>Unreal&#39;s Python can&#39;t build Niagara modules, so the template is made <b>once per Unreal project</b> by hand from <code>Diffuser_Niagara_Build_Sheet.md</code> in the export folder (about 15 minutes: the User Parameters, two Scratch Pad modules whose HLSL is in <code>niagara/</code>, and two sprite renderers). Until it exists the import script says so and uses the baked caches; once it does, run <code>reapply_niagara.py</code> (or the import script again). The sprite materials are made by the script.</p>' + table(['Effect', 'In Unreal'], [
   ['Sprites (quads) with any emission shape, motion, colour, ramp and flip-book', 'Niagara (live)'],
   ['Collisions, attractors, box or sphere particles, Merge into liquid, refraction', 'Baked Geometry Cache (the report says why)'],
   ['Pre-process, fixed FPS look, spawn randomness, pixel snap, lit sprites', 'Not carried: Niagara runs live at Unreal&#39;s frame rate, sprites are unlit and point-filtered for pixel art'],
   ['Turbulence', 'The template&#39;s own noise: the same strength and scale, a different pattern'],
 ]) + '<p>The baked caches are always exported too: the Geometry Cache (or the morph-target mesh in the scene) of an effect that became Niagara is hidden, not deleted. Choose <b>Baked caches only</b> for the exact frame-by-frame motion (cutscenes, effects that must match Diffuser&#39;s render).</p>' + warn('Diffuser can&#39;t open Unreal: the build sheet, the HLSL and the script follow Unreal 5.3–5.5 and were checked outside it. If an effect&#39;s settings ever reset when you reopen a level, run reapply_niagara.py again and save.')),
 ('export-blender', 'Blender', '<p>Your Blender (3.6+, found as for .blend imports) builds a real <code>.blend</code> in the background: the scene and its animation, lights in Blender\'s watts, cameras with depth of field, particles as mesh caches with glowing materials, gas as Volume objects (Principled Volume, blackbody fire), the World and Cycles settings from the Render panel. Without Blender the folder holds <code>scene.glb</code> and <code>build_in_blender.py</code> to finish it by hand.</p>'),
 ('export-houdini', 'Houdini', '<p>An Alembic file (<code>.abc</code>, written by your Blender) with geometry, the animation and particle caches, and OpenVDB sequences with <i>density</i> and <i>temperature</i> grids, one file per frame (<code>name_0001.vdb</code>, frame 1 = 0 s). <code>scene.glb</code> is there too.</p>'),
 ('export-gltf', 'glTF', '<p>One <code>.glb</code> with the node tree, meshes, lights, cameras, the animation sampled per frame, particle caches as morph targets and liquids as one mesh per frame. glTF has no volumes.</p>'),
 ('export-whisk', 'Whisk', '<p>A <code>.wsk</code> that Whisk opens, so kits travel both ways. Whisk pieces you imported go back <b>exactly as Whisk saved them</b> (parts, groups, textures, shaders, imported meshes, animations, autotile sets, variants), and levels you didn\'t load come back untouched. A level you loaded is <b>rebuilt from its tiles as they are now</b>: tiles you moved, added or deleted count, snapped to Whisk\'s grid and quarter turns. Other meshes (Diffuser primitives, glTF, FBX and .blend models) become Whisk pieces of imported meshes, one per node, centred on their own origin, with each material\'s colour or base texture; a node\'s own movement in the current animation becomes a Whisk animation (sampled at 30 fps). Particles, gas, liquids, lights, cameras, the world and the clips inside imported models have no place in a Whisk kit: the plan says so.</p>'),
 ('export-fbx', 'FBX', '<p>One <code>.fbx</code> written by your Blender: the scene, the animation, particle caches and liquids as one mesh per frame switched by stepped scale keys (FBX can\'t change a mesh\'s shape over time).</p>'),
])
chapter('Animation', 'imported-animations', 'Imported animations', f'''
<p>Animations inside imported files play on the timeline: the clips of <b>.glb</b>, <b>.gltf</b>, <b>.fbx</b> and <b>.blend</b> models (actions, armatures, shape keys) and the idle animations of <b>Whisk</b> pieces. When the first one arrives Diffuser picks its autoplay clip and, if the project has no animation yet, makes an <i>idle</i> animation long enough to play it.</p>
<p>The Inspector of the instanced scene chooses the <b>Animation</b>, whether it loops and its speed. To switch clips over time, like Godot's <b>Animation Playback Track</b>, use <b>+ Track › Animation Playback Track</b> on the node and key the clip names (a key with <i>[stop]</i> stops it).</p>
''')
chapter('Animation', 'godot-mapping', 'How it maps to Godot', f'''
<p>Diffuser's animation data is Godot's: the same track types, interpolation modes, update modes, loop wrap, easing values and Bezier handles. When Godot export arrives, an animation becomes an <code>Animation</code> resource in an <code>AnimationPlayer</code> with no changes. In Advanced view the Inspector shows each track's Godot path, for example <code>Sparks/Core:surface_material_override/0:emission_energy_multiplier</code>.</p>
''')
chapter('More', 'theme', 'Customize Theme', f'''
<p>The <b>Customize Theme</b> tab turns the right dock into a theme editor and the whole window into a live preview. It is the same in every Kitchen Suite program.</p>
{fig('theme.jpg', 'Customize Theme.')}
<ul><li><b>Ready themes:</b> Dark (Diffuser's own), Whisk Blue, Game Boy, Blender Classic, Midnight, Daylight, Lilac, Forest, Neon Kadıköy, High contrast.</li>
<li><b>Colours:</b> a picker for every colour, and the 3D viewport background.</li>
<li><b>Font:</b> bundled fonts (Inter, Space Grotesk, JetBrains Mono, Silkscreen, Press Start 2P, VT323), Windows fonts, <i>Installed font…</i>, or <i>Font file…</i> (stored inside the theme, up to 3 MB). Size 11–16 and roundness 0–12.</li>
<li><b>Wallpaper:</b> a picture (fill, fit, centre or tile) with opacity, darken, blur and see-through panels. Dialogs, menus and the viewport stay opaque.</li>
<li><b>Theme files:</b> <i>Save as my theme…</i>, <i>Export .uitheme</i> to share, <i>Load theme…</i> (or drop the file), <i>Reset</i>. Whisk and Pan read the same <code>.uitheme</code> files.</li></ul>
<p>Everything is saved automatically. <b>Done</b> goes back to your workspace.</p>
''')
chapter('More', 'preferences', 'Preferences', f'''
<p>{K('Ctrl', ',')} or <b>File ▾ › Preferences…</b></p>
{fig('prefs.jpg', 'Preferences.')}
{table(['Tab', 'What is there'], [
 ['General', 'Start window, reopen the last layout, Simple / Advanced view, how often the recovery copy is written.'],
 ['Viewport', 'Mouse style (Whisk or Blender), smooth edges.'],
 ['Animation', 'Auto-key, keying already-animated properties, snapping, seconds or FPS.'],
 ['Files &amp; Blender', 'Where Blender is; open the data folder.'],
 ['Windows', 'Desktop shortcut and the .dfsr / .uitheme file association (for your user only).'],
 ['Add-ons', 'Optional parts of Diffuser, off by default: <a href="#pbr-maker">PBR Maker</a> (materials). None of them goes online.'],
 ['Plug-ins', 'Turn plug-ins on and off, install a plug-in folder, open the plug-ins folder.'],
 ['Claude', 'The Claude Code command and the on/off switch.'],
])}
<p><b>Simple and Advanced views.</b> Simple shows what most people need. Advanced adds track update modes and loop wrap, Bezier tracks and the curve editor, exact easing values and Godot paths. Switch in the View menu too.</p>
''')
chapter('More', 'updates', 'Updates and the Manager', '''
<p>When a newer version of Diffuser is out on your release channel, the start window says <i>“Update to version … available. Would you like to install it right now?”</i>: <b>Install now</b> downloads it from GitHub and installs it (Windows installer, AppImage, .dmg or .deb), <b>Later</b> asks again next time, <b>Skip this version</b> waits for the one after. Diffuser checks once when it starts (at most every 6 hours) and does nothing offline. Your channel is <i>Stable</i>, <i>Release candidate</i> or <i>Beta</i>: a beta version is on Beta; the optional <b>Kitchen Suite Manager</b> can change it.</p><p><b>Kitchen Suite Manager</b> (optional) installs, updates and opens every Kitchen Suite program, manages their plug-ins, lists recent projects and applies one theme to the whole suite. Customize Theme in Diffuser lists every program's <i>Dark</i> and <i>Light</i> theme; a theme applied from the Manager arrives here when you come back to the window, and you can still change it here.</p>
''')
chapter('More', 'report-bug', 'Report a bug', '''
<p>Every Kitchen Suite program has the same three buttons in the top-right corner: <b>Claude Code</b> (the robot), <b>Report a bug</b> (the bug) and <b>Help</b> (the question mark). <b>Report a bug</b> opens a short form: write a title, what you did and what happened, and press <b>Open on GitHub</b>. Your browser opens a new issue on <i>github.com/notomm/kitchen-suite</i> with Diffuser, its version and your system already filled in (you need a free GitHub account). Nothing is sent until you press <i>Submit</i> on GitHub; <b>Copy report</b> puts the same text on the clipboard if you prefer to send it another way. Want to fix it yourself? Tick <i>I'd like to fix this myself</i>: the project's CONTRIBUTING page explains how to send the fix as a pull request.</p>
''')
chapter('More', 'claude', 'Claude Code (MCP)', f'''
<p>Diffuser can be driven by Claude Code: <i>"add three glowing spheres that orbit the box, with a two-second looping idle animation, and save it as sparks.dfsr"</i>. Click <b>Claude</b> in the top bar and run the command it shows once in a terminal; keep Diffuser open, then talk to <code>claude</code>.</p>
<p>Diffuser listens only on this computer (<code>http://127.0.0.1:47830/mcp</code>, or the next free port) and needs the secret token shown in the command (stored in <code>DiffuserData\\mcp.json</code>). Switch the connection off in the same dialog.</p>
<p>Claude can import with choices: <code>import_file</code> takes <code>wsk: {{kit, place, level, cell}}</code> for Whisk files and returns the animation report for .blend files; <code>export</code> with <code>target: whisk</code> writes a .wsk.</p>
<p>Claude can set up the world with <code>set_world</code>: the background (an HDRI from the built-in library or a file), ambient occlusion, reflections and fog; depth of field is a camera setting (<code>set_node</code>).</p>
<p>Claude can make game effects too: <code>quickfx_add</code> (a preset in Pixel or Hi-bit style, with your colours; also <code>rain</code>, <code>snow</code> and <code>hail</code>), <code>kits</code> (list, apply and save your Effect and Scene kits, list your rendered media), <code>sprite_create</code> (pixel art from rows of characters) and <code>quickfx_export</code> (the ready Godot scene).</p>
<p>Claude can also add liquids (<code>add_liquid</code>), set colliders (<code>set_collider</code>), bake with the safety check (<code>bake</code> returns the issues and accepts <i>fix</i> or <i>anyway</i>), render and export.</p>
<p>Claude can read the scene and the animations, add and change nodes, import files, create animations, insert keys (also on Bezier tracks), change tracks, move the playhead, play, undo, save, open, start new projects and take screenshots of the viewport.</p>
''')
chapter('More', 'command-line', 'Command line', f'''
{table(['Command', 'What it does'], [
 ['<code>Diffuser.exe file.dfsr</code>', 'Opens a project (or imports a model, or loads a .uitheme). If Diffuser is already open, the file goes to that window.'],
 ['<code>Diffuser.exe --theme my.uitheme</code>', 'Starts with a theme.'],
 ['<code>Diffuser.exe --version</code>', 'Prints the version and quits (for the Kitchen hub).'],
])}
''')
chapter('More', 'plugins', 'Plug-ins', f'''
<p>Plug-ins are JavaScript folders in <code>DiffuserData\\plugins\\&lt;id&gt;\\</code>: a <code>plugin.json</code> (<code>name</code>, <code>version</code>, <code>description</code>, <code>main</code>) and an ES module that exports <code>activate(diffuser)</code>. Turn them on in Preferences ▸ Plug-ins, then <b>Reload Diffuser</b>. The example <i>hello-diffuser</i> is in <code>examples\\plugins</code>.</p>
{table(['diffuser.…', 'What it does'], [
 ['addMenuItem(label, run, shortcutText)', 'Adds a command to the Plug-ins ▾ menu.'],
 ['addPanel({id, title, icon, dock, render(el)})', 'Adds a panel (Window ▾ shows it).'],
 ['addNode(type, {name, parent, pos, rot, scl, opts})', 'Adds a node and returns it.'],
 ['doc, node(id), selected(), select(ids)', 'The document and the selection.'],
 ['pushUndo(), changed()', 'Call pushUndo() before a change and changed() after it.'],
 ['on(event, fn)', 'Events: doc, sel, time, anim, saved, project-loaded.'],
 ['toast(html), ask(title, fields), confirm(msg), THREE, version', 'Helpers.'],
])}
{warn('A plug-in runs with the same rights as Diffuser. Only install plug-ins from people you trust.')}
''')
chapter('More', 'dfsr-format', 'The .dfsr file', f'''
<p>A <code>.dfsr</code> is a ZIP file (stored, not compressed) with:</p>
<ul><li><code>project.json</code>: <code>{{"format": "diffuser-project", "version": 1, "app": "Diffuser", "name", "saved", "scene": {{root, nodes}}, "assets", "animations", "player": {{autoplay, current}}, "world", "view"}}</code>, <code>target</code> (godot, unreal or blender), <code>render</code> (quality, size, samples, bounces, denoiser, camera, viewport speed), plus the sections the next versions fill: <code>graphs</code>, <code>particles</code>, <code>shaders</code>, <code>bake</code>, <code>export</code>, <code>interchange</code>. A GPUParticles3D keeps its Godot properties and its node graph in <code>props</code> (<code>process</code>, <code>draw</code>, <code>graph</code>); a mesh shader is <code>props.material.shader</code> (<code>kind</code> preset, code or nodes).</li>
<li><code>assets/&lt;id&gt;/&lt;file&gt;</code>: a copy of every imported file (a .blend is stored as the .glb Blender made), and the pictures of materials (assets of kind <code>image</code>, referred to as <code>img:&lt;id&gt;</code>).</li>
<li><code>project.json</code> › <code>materials</code>: the material library, <code>{{id: {{id, name, category, tags, source, spec}}}}</code>; a mesh\'s <code>material.link</code>, a model\'s <code>material_overrides</code> (<code>{{mesh path or "*": id}}</code>) and a liquid\'s <code>surface_material</code> point to it.</li>
<li><code>bake/gas/&lt;node id&gt;</code> and <code>bake/lightmap</code>: baked frames and light maps (deflate-compressed), described in <code>project.json</code> under <code>bake.items</code>.</li></ul>
<p>A node: <code>{{id, name, type, parent, children, pos, rot (degrees, YXZ), scl, visible, props}}</code>. A track: <code>{{id, type (position_3d | rotation_3d | scale_3d | value | bezier | animation), node, prop, interp, update, wrap, enabled, keys: [{{t, v, e}}]}}</code>; Bezier keys have <code>in</code>, <code>out</code> and <code>mode</code>. Files that are not Diffuser projects are refused with a friendly message.</p>
''')
chapter('More', 'roadmap', 'Roadmap', table(['Version', 'What it adds'], [
 ['0.1', 'App, .dfsr projects, viewport, .blend / .wsk / model import, AnimationPlayer timeline.'],
 ['0.2', 'GPUParticles3D 1:1 with attractors and colliders, Blender- and Houdini-style node graphs, .gdshader materials, Build for Godot / Unreal / Blender, the path tracer with AI denoising, Rendering workspace, imported animations.'],
 ['0.3', 'Gas and fire simulations, the Bake panel, light maps with bounce light and the Baked lighting engine, exports to Godot, Unreal, Blender, Houdini and glTF with a conversion plan, .vdb import.'],
 ['0.4', 'Video renders (MP4, WebM, GIF, PNG sequences, flipbooks) with the Material, Baked lighting, Path tracer and Cycles engines, persistent data between frames, motion blur.'],
 ['0.5', 'The Fluid Update: FLIP liquids with a live preview and smooth bakes, seven presets, inflows and drains, white water, liquid materials, exports (Godot, glTF, Blender, Houdini, Unreal, FBX, .vdb level sets); automatic colliders for liquids, gas and particles; the check before baking.'],
 ['0.6', 'Quick FX: a workspace of one-click game effects in Pixel and Hi-bit styles (healing aura, explosion, fire burst, magic shield, sparkles, smoke puff, hit impact, poison cloud, water splash, level up, coins, dust), live tweaks, built-in pixel sprites, sprite upload and a sprite editor with frames, one-click Godot 3D/2D export; sprite sheets and pixel snap for every particle effect.'],
 ['0.7', 'HDRI environments (15 built-in CC0 HDRIs and your own .hdr / .exr, with energy, rotation, blur and visibility) in every engine and export; ambient occlusion, screen-space reflections, height fog and depth of field (click-to-focus, focus target, f-stop, transitions) in Material shading, renders and videos, exported to Godot\'s Environment and CameraAttributes.'],
 ['0.8', 'Interoperability: smart .wsk import (kit library and level separately, refuses files without meshes), Whisk kits in Assets with drag-and-drop placement, export back to .wsk, animation import from .blend (every action, armatures, shape keys, the scene timeline, with a report of what is not carried).'],
 ['0.9', 'Materials: a full PBR material on every mesh (maps for colour, metal, roughness, ORM, normal, height, AO, emission; transparency, refraction, clear coat), a material library per project, Extract materials from models (Blender displacement included), texture-set import, .dmat files, materials exported to Godot, Blender and Unreal; the PBR Maker add-on with presets, My library and drag-and-drop onto meshes; library materials as liquid surfaces.'],
 ['0.10', 'Rendering: OSPRay, Appleseed and LuxCoreRender compared; LuxCoreRender built in as a fifth engine (CPU/GPU, bidirectional, caustics, displacement, OIDN), no Blender needed; Cycles kept.'],
 ['0.11', 'Simulation: liquids in real units (viscosity Pa·s, density, surface tension) with measured presets for water, milk, oil, syrup, honey, mud, molten steel and lava, a real-size Scale, your own saved presets, and the matching PBR materials.'],
 ['0.12', 'Game engine renders: cutscenes, backgrounds, flipbook textures and 360° HDR environment panoramas for Godot 4 and Unreal Engine 5 (Ogg Theora and HAP through a bundled FFmpeg, MP4, PNG and EXR sequences with alpha), each with a Godot scene or an Unreal import script.'],
 ['0.13 (this one)', 'World authoring: a World workspace with a Lighting panel (every light, light rigs, global illumination: VoxelGI, SDFGI, light maps), Adjustments, Godot post-processing shaders on the whole picture (godotshaders.com, files, pasted code; license and author kept), sky shaders; the world exported to Godot 1:1 and to Unreal as a Post Process Volume, height fog, Sky Light and Lumen, with what can\'t carry over flagged. Update 6: Godot shaders translated to Unreal materials (HLSL Custom nodes) and particles exported as live Niagara systems from a Diffuser template, each with the baked export as fallback or by choice.'],
]))
chapter('More', 'shortcuts', 'Keyboard shortcuts', table(['Shortcut', 'Action'], [
 [K('Ctrl', 'N') + ' / ' + K('Ctrl', 'O') + ' / ' + K('Ctrl', 'S') + ' / ' + K('Ctrl', 'Shift', 'S'), 'Start window / Open / Save / Save As'],
 [K('Ctrl', 'I'), 'Import'], [K('Ctrl', 'E'), 'Export to the engine the project is built for'], [K('Ctrl', 'Z') + ' / ' + K('Ctrl', 'Shift', 'Z') + ' / ' + K('Ctrl', 'Y'), 'Undo / redo'],
 [K('Ctrl', 'D') + ', ' + K('X') + ' / ' + K('Del') + ', ' + K('F2'), 'Duplicate, delete, rename'], [K('A') + ' / ' + K('Alt', 'A'), 'Select all / nothing'],
 [K('Shift', 'A'), 'Add menu'], [K('G') + ' ' + K('R') + ' ' + K('S') + ' then ' + K('X') + ' ' + K('Y') + ' ' + K('Z') + ', a number', 'Move, rotate, scale; lock an axis; exact value'],
 [K('T'), 'Tool menu (Select, Move, Rotate, Scale)'], [K('Shift', 'Tab'), 'Snapping on / off'],
 [K('Z') + ' / ' + K('Shift', 'Z'), 'Solid → Material → Rendered / wireframe'], [K('F') + ', ' + K('Home'), 'Frame selection, home view'],
 ['Numpad ' + K('1') + ' ' + K('3') + ' ' + K('7') + ' ' + K('5') + ' ' + K('0'), 'Front, right, top, persp/ortho, camera'],
 [K('H') + ' / ' + K('Alt', 'H'), 'Hide / show everything'], [K('I'), 'Insert keys'],
 [K('Space') + ' / ' + K('Shift', 'Space'), 'Play-pause / play from start'], [K('←') + ' ' + K('→'), 'Step the playhead'],
 [K('Ctrl', 'C') + ' / ' + K('Ctrl', 'V'), 'Copy / paste keys'], [K('Ctrl', ','), 'Preferences'], [K('F1'), 'Manual'], [K('F12'), 'Render a still'], [K('Ctrl', 'F12'), 'Render the animation (video)'], [K('Ctrl', 'Shift', 'I'), 'Developer tools'],
 [K('Esc'), 'Closes menus first, then dialogs'],
]))
chapter('More', 'troubleshooting', 'Troubleshooting', table(['Problem', 'Fix'], [
 ['Windows says "Windows protected your PC"', 'Diffuser is not code-signed: click More info → Run anyway.'],
 ['A .blend does not import: "Blender was not found"', 'Install Blender 3.6 or newer from blender.org, or Preferences ▸ Files &amp; Blender ▸ Choose blender.exe.'],
 ['A .blend imports but looks plain', 'Procedural shader nodes can\'t be converted; use image textures in Blender, or bake them there first.'],
 ['Rendered shading is grainy for a moment', 'That is the path tracer starting; it is denoised after a few samples. Pick Viewport › Fast in the Render panel for a smoother picture while you work.'],
 ['The Render panel says WebGPU is not available', 'The AI denoiser needs WebGPU (most graphics cards from 2016 on, with recent drivers). Diffuser&#39;s own GPU denoiser is used instead; renders still come out clean, slightly softer.'],
 ['A shader shows its plain material', 'Its code has an error: open Edit code, the line with the error is named under the code.'],
 ['My change jumps back when the playhead moves', 'The property is animated. Turn on Auto-key, press the key icon, or turn on Preferences ▸ Animation ▸ keying already-animated properties.'],
 ['Lights or the background don\'t show', 'Switch the viewport to Material shading (the palette button, or Z).'],
 ['Claude Code says Diffuser is not running', 'Open Diffuser first, check the connection is on (Claude button), then run the command again.'],
 ['The taskbar icon is the old one', 'Windows caches icons per folder: unzip a new version into a new folder, or run <code>ie4uinit.exe -show</code>.'],
 ['Where is my data?', '<code>%APPDATA%\\Diffuser\\DiffuserData</code>. Preferences ▸ Files has an Open data folder button.'],
]))
chapter('More', 'credits', 'Credits', '''<p>Diffuser is made by the Kitchen Suite contributors, free and open, for game makers. It is a beta: thank you for testing it.</p>
<p>Diffuser is free software under the GNU GPL v3.0 or later (<code>LICENSE.txt</code>, with a plug-in exception in <code>PLUGIN-EXCEPTION.txt</code>). Built with Electron (Chromium, Node.js), three.js (MIT), three-gpu-pathtracer and three-mesh-bvh (MIT, Garrett Johnson), oidn-web (MIT) with Intel Open Image Denoise weights (Apache 2.0), Whisk&#39;s geometry and shader code, Lucide icons (ISC) and the fonts Inter, Space Grotesk, JetBrains Mono, Silkscreen, Press Start 2P and VT323 (SIL Open Font License 1.1, via Fontsource). The full texts are in <i>THIRD-PARTY LICENSES.txt</i> next to Diffuser.exe.</p>''')

# ---------------------------------------------------------------- render
CSS = r'''
@font-face{font-family:Inter;src:url(../fonts/Inter-400.woff2) format("woff2");font-weight:400}
@font-face{font-family:Inter;src:url(../fonts/Inter-700.woff2) format("woff2");font-weight:600 700}
@font-face{font-family:"JetBrains Mono";src:url(../fonts/JetBrainsMono-400.woff2) format("woff2")}
:root{--acc:#b257bc;--ink:#1f2328;--muted:#5b6270;--line:#e3e5ea;--tip:#f3e9f5}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;font:15px/1.6 Inter,"Segoe UI",sans-serif;color:var(--ink);background:#fff}
nav{position:fixed;left:0;top:0;bottom:0;width:250px;overflow:auto;background:#f7f7f9;border-right:1px solid var(--line);padding:18px 14px;font-size:13.5px}
nav .brand{display:flex;gap:10px;align-items:center;margin-bottom:14px}nav .brand img{width:34px;height:34px}nav .brand b{font-size:17px}
nav h5{margin:14px 0 4px;font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted)}
nav a{display:block;color:var(--ink);text-decoration:none;padding:3px 8px;border-radius:5px}nav a:hover{background:#ece6ef}
main{margin-left:250px;max-width:880px;padding:28px 48px 80px}
h1{font-size:30px;margin:0 0 4px}h2{font-size:24px;margin:44px 0 10px;padding-top:6px}h3{font-size:17px;margin:22px 0 6px}
h2 .n{color:var(--muted);font-weight:600;margin-right:6px}
a{color:#8e3d99}code{font-family:"JetBrains Mono",Consolas,monospace;font-size:.86em;background:#f3f4f6;padding:1px 5px;border-radius:4px}
kbd{font:12px Inter,sans-serif;border:1px solid #c9ccd3;border-bottom-width:2px;border-radius:4px;padding:0 5px;background:#fff;white-space:nowrap}
table{border-collapse:collapse;width:100%;margin:10px 0 14px;font-size:14px}th,td{text-align:left;padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}th{background:#f6f7f9;font-weight:600}
figure{margin:14px 0 18px}figure img{max-width:100%;border:1px solid var(--line);border-radius:8px;display:block}figure.small img{max-width:440px}figcaption{color:var(--muted);font-size:13.5px;margin-top:6px}
.tip{background:var(--tip);border-left:4px solid var(--acc);padding:10px 14px;border-radius:0 8px 8px 0;margin:14px 0}
.warn{background:#fff6e0;border-left:4px solid #e3a008;padding:10px 14px;border-radius:0 8px 8px 0;margin:14px 0}
.sub{margin-top:18px}.cover,.toc{display:none}
@media print{
 @page{size:A4;margin:16mm 16mm 18mm}
 nav{display:none}main{margin:0;max-width:none;padding:0}body{font-size:11pt}
 .cover{display:flex;flex-direction:column;justify-content:center;height:250mm;page-break-after:always}
 .cover img{width:34mm;height:34mm}.cover h1{font-size:34pt;margin:9mm 0 3mm}.cover .s{font-size:14pt;color:var(--muted);line-height:1.5}.cover .q{margin-top:18mm;color:var(--muted)}
 .toc{display:block;page-break-after:always}.toc ol{columns:1;line-height:1.9}.toc a{color:var(--ink);text-decoration:none}
 h2{page-break-before:always;margin-top:0}h2.keep{page-break-before:auto;margin-top:12mm}
 figure,table,.tip,.warn{page-break-inside:avoid}h3{page-break-after:avoid}
 a{color:var(--ink);text-decoration:none}
}'''

def build():
    groups = []
    for g, *_ in CH:
        if g not in groups: groups.append(g)
    nav = ['<div class="brand"><img src="../icons/logo.svg" alt=""><div><b>Diffuser</b><br><span style="color:#5b6270">Manual · ' + VERSION + '</span></div></div>']
    for g in groups:
        nav.append(f'<h5>{g}</h5>')
        for gg, a, t, *_ in CH:
            if gg == g: nav.append(f'<a href="#{a}">{html.escape(t)}</a>')
    body = [f'''<section class="cover"><img src="../icons/logo.svg" alt=""><h1>Diffuser</h1><div class="s">Real-time VFX authoring for Godot<br>User manual · version {VERSION}</div><div class="q">“Houdini's tricks, without the magic words.”</div></section>''']
    body.append('<section class="toc"><h1>Contents</h1><ol>' + ''.join(f'<li><a href="#{a}">{html.escape(t)}</a></li>' for _, a, t, *_ in CH) + '</ol></section>')
    body.append(f'<h1 style="margin-top:0" class="screen-only">Diffuser manual</h1><p class="screen-only" style="color:#5b6270;margin-top:0">Version {VERSION} · Kitchen Suite</p>')
    for i, (g, a, t, b, subs) in enumerate(CH, 1):
        short = len(b) + sum(len(x[2]) for x in subs) < 900 and '<figure' not in b and i > 1   # short chapters flow on in print
        body.append(f'<h2 id="{a}" class="{"keep" if short else ""}"><span class="n">{i}.</span>{html.escape(t)}</h2>{b}')
        for sa, st, sb in subs:
            body.append(f'<div class="sub" id="{sa}"><h3>{html.escape(st)}</h3>{sb}</div>')
    doc = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Diffuser manual</title><link rel="stylesheet" href="/kitchen-ui/kitchen-docs.css"><script src="/kitchen-ui/kitchen-docs.js" data-app="diffuser" defer></script><style>{CSS}
@media print{{.screen-only{{display:none}}}}</style></head>
<body oncontextmenu="return false"><nav>{''.join(nav)}</nav><main>{''.join(body)}</main>
<script>/* links inside the manual stay inside it */document.addEventListener('click',e=>{{const a=e.target.closest('a[href^="http"]');if(a){{e.preventDefault();}}}});</script>
</body></html>'''
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, 'w', encoding='utf-8').write(doc)
    ids = re.findall(r'id="([a-z0-9-]+)"', doc)
    print(f'manual.html: {len(CH)} chapters, {len(ids)} anchors')

if __name__ == '__main__':
    build()
