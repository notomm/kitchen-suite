// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Claude connection (MCP). The Electron main process serves MCP over HTTP on
// 127.0.0.1 with a bearer token (guide §4); every tool call is answered here,
// through the same functions the interface uses.
import * as K from '/kitchen-ui/kitchen-ui.js';
import { $, h, esc, icon, openDialog, toast } from './ui.js';
import { S, SET, bus, APP } from './state.js';
import { bridge } from './bridge.js';
import { P, node, nodes, addNode, deleteNodes, checkpoint, markDirty, undo, redo, NODE_TYPES, MESHES, nodePath, animById, currentAnim, setRendered } from './doc.js';
import { PROPS, TRACK_TYPES, LOOP, newAnimation, addTrack, findTrack, setKey, keyStoreValue, setRest, trackLabel, godotPath, keyDisplayValue } from './anim.js';
import { setTime, setAnim, play, stop } from './player.js';
import { insertKey, trackTypeFor } from './edit.js';
import { SCATTER_PRESETS, scatterLibrary, scatterReady, scatterView } from './scatter.js';
import { addScatter } from './scatterui.js';
import { select, screenshot, setShading, viewportApi, cameraFromView, scatterCtx } from './viewport.js';
import { PRESET_LIST } from './particles.js';
import { GAS_PRESET_LIST, GAS_PRESETS } from './gas.js';
import { LIQUID_PRESET_LIST, LIQUID_PRESETS } from './liquid.js';
import { QUICKFX_LIST, setSprite, WEATHER_LIST } from './quickfx.js';
import { addQuickFX, addWeather } from './quickfxui.js';
import { saveSprite, PIXEL_LIST } from './sprites.js';
import { renderStill } from './render.js';
import { renderVideo, renderImage, lastRender, renderGame } from './renderui.js';
import { gameSettings, gamePlan } from './gameout.js';
import { addShader, classifyShader, SHADER_LICENSES, ROLE_LABEL } from './screenfx.js';
import { videoSettings } from './video.js';
import { FX } from './whisk/fx.js';
import { importFiles, save, openPath, newProject, serialize, withImportOptions } from './files.js';

const obj = (props, req = []) => ({ type: 'object', properties: props, required: req });
const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
export const TOOLS = [
  { name: 'diffuser_status', description: 'Diffuser version, open project, unsaved state, node and animation counts, playhead.', inputSchema: obj({}) },
  { name: 'get_scene', description: 'The node tree (ids, Godot-style paths, types, transforms with rotation in degrees, properties) and the imported files.', inputSchema: obj({}) },
  { name: 'add_node', description: `Add a node. type: ${Object.keys(NODE_TYPES).filter((t) => t !== 'Instance').join(', ')}. For MeshInstance3D give mesh: ${Object.keys(MESHES).join(', ')}.`, inputSchema: obj({ type: { type: 'string' }, name: { type: 'string' }, parent: { type: 'string', description: 'id or path, default the scene root' }, mesh: { type: 'string' }, position: vec3, rotation: vec3, scale: vec3, props: { type: 'object', description: 'merged into the node properties, e.g. {"material":{"albedo":"#ff0000"}} or {"energy":2}' } }, ['type']) },
  { name: 'set_node', description: 'Change a node (rest values, not keys): name, position, rotation (degrees), scale, visible, render (false: kept in the viewport and in simulations but left out of renders), props (merged).', inputSchema: obj({ node: { type: 'string', description: 'id or path' }, name: { type: 'string' }, position: vec3, rotation: vec3, scale: vec3, visible: { type: 'boolean' }, render: { type: 'boolean' }, props: { type: 'object' } }, ['node']) },
  { name: 'delete_nodes', description: 'Delete nodes (and their children) by id or path.', inputSchema: obj({ nodes: { type: 'array', items: { type: 'string' } } }, ['nodes']) },
  { name: 'select_nodes', description: 'Select nodes in the editor.', inputSchema: obj({ nodes: { type: 'array', items: { type: 'string' } } }, ['nodes']) },
  { name: 'import_file', description: 'Import a model or scene by absolute path: .glb .gltf .obj .fbx .stl .ply .wsk, .hdr/.exr (HDRI), or .blend/.abc/.dae through the user\'s Blender (animations: every action as a clip, plus the scene timeline; the result lists what was not carried). Calling this accepts lossy conversions. For .wsk: wsk = {kit: import the kit library (default true), place: [piece names to place], level: a level name or false (default: the file\'s current level), cell: grid cell in metres (default 2)}; a .wsk without meshes is refused.', inputSchema: obj({ path: { type: 'string' }, wsk: { type: 'object' } }, ['path']) },
  { name: 'list_animations', description: 'Animations with their tracks (Godot paths) and keys.', inputSchema: obj({}) },
  { name: 'create_animation', description: 'Create an animation (Godot Animation resource).', inputSchema: obj({ name: { type: 'string' }, length: { type: 'number' }, loop: { type: 'string', enum: Object.keys(LOOP) }, autoplay: { type: 'boolean' } }, ['name']) },
  { name: 'set_animation', description: 'Change an animation and/or make it current.', inputSchema: obj({ animation: { type: 'string', description: 'id or name' }, name: { type: 'string' }, length: { type: 'number' }, loop: { type: 'string', enum: Object.keys(LOOP) }, step: { type: 'number' }, autoplay: { type: 'boolean' }, current: { type: 'boolean' } }, ['animation']) },
  { name: 'insert_key', description: `Insert a key in the current (or given) animation; the track is created when needed. property: ${Object.keys(PROPS).filter((k) => !k.startsWith('pm:')).join(', ')}, and for GPUParticles3D pm:<field> for every number, vector and colour of the process material (Godot: process_material:<field>), e.g. pm:gravity, pm:initial_velocity_min, pm:scale_max, pm:color, pm:turbulence_noise_strength. value in display units (rotation in degrees, colours "#rrggbb"); omit value to key the current value. easing = Godot transition (1 linear, 2 ease in, 0.5 ease out, -2 in-out, 0 hold).`, inputSchema: obj({ node: { type: 'string' }, property: { type: 'string' }, time: { type: 'number' }, value: {}, easing: { type: 'number' }, animation: { type: 'string' } }, ['node', 'property', 'time']) },
  { name: 'insert_bezier_key', description: 'Insert a key on a Bezier curve track. property: position:x|y|z, rotation:x|y|z, scale:x|y|z, or a float property. Handles are [time offset, value offset].', inputSchema: obj({ node: { type: 'string' }, property: { type: 'string' }, time: { type: 'number' }, value: { type: 'number' }, in_handle: { type: 'array', items: { type: 'number' } }, out_handle: { type: 'array', items: { type: 'number' } }, animation: { type: 'string' } }, ['node', 'property', 'time', 'value']) },
  { name: 'set_track', description: 'Change a track: interpolation (nearest, linear, cubic, linear_angle, cubic_angle), update (continuous, discrete, capture), loop_wrap, enabled; or delete it.', inputSchema: obj({ track: { type: 'string' }, animation: { type: 'string' }, interpolation: { type: 'string' }, update: { type: 'string' }, loop_wrap: { type: 'boolean' }, enabled: { type: 'boolean' }, delete: { type: 'boolean' } }, ['track']) },
  { name: 'set_time', description: 'Move the playhead (seconds).', inputSchema: obj({ time: { type: 'number' } }, ['time']) },
  { name: 'play', description: 'Play the current animation (direction 1 or -1), or stop with stop=true.', inputSchema: obj({ direction: { type: 'number' }, from_start: { type: 'boolean' }, stop: { type: 'boolean' } }) },
  { name: 'undo', description: 'Undo the last change (redo=true to redo).', inputSchema: obj({ redo: { type: 'boolean' } }) },
  { name: 'save_dfsr', description: 'Save the project. Give an absolute path ending in .dfsr to save as; without a path it saves to the current file.', inputSchema: obj({ path: { type: 'string' } }) },
  { name: 'open_file', description: 'Open a .dfsr project (asks the user about unsaved changes first).', inputSchema: obj({ path: { type: 'string' } }, ['path']) },
  { name: 'new_project', description: 'Start a new project from a template: default, empty, animation, vfx, render.', inputSchema: obj({ template: { type: 'string' } }) },
  { name: 'screenshot', description: 'A PNG of the 3D viewport.', inputSchema: obj({}) },
  { name: 'add_particles', description: `Add a GPUParticles3D effect from a preset (${PRESET_LIST.map((p) => p[0]).join(', ')}). Its props follow Godot 1:1: amount, lifetime, one_shot, explosiveness, randomness, process.{emission_shape, direction, spread, initial_velocity_min/max, gravity, damping_min/max, scale_min/max, color, turbulence_*...}, draw.{kind, sprite, billboard, blend}. Change them with set_node props.`, inputSchema: obj({ preset: { type: 'string' }, name: { type: 'string' }, position: vec3, parent: { type: 'string' } }, ['preset']) },
  { name: 'scatter', description: `Spread grass, plants, trees and rocks over surfaces (level design). preset: ${Object.entries(SCATTER_PRESETS).map(([k, x]) => `${k} (${x[0]}, ${x[1]}-poly)`).join(', ')}: makes one Scatter3D per layer. Or items: things to scatter, each a library id (call with list: true to see them), "asset:<imported file id>" or "node:<node id>" (an object of the scene). surfaces: nodes to grow on (default: the selected meshes, else the widest). settings: props for every layer made: density (per m²), spacing, seed, scale_min, scale_max, turn, tilt, align (0 upright, 1 with the slope), sink, slope (steepest, degrees), patches (0-1), patch_size, clear (stay clear of other objects), color_random, wind, collision (solid in Godot). paint: circles [x, y, z, radius] where it grows (only there); erase: circles to keep free (paths, clearings). To change an existing one use set_node with props.`, inputSchema: obj({ preset: { type: 'string' }, items: { type: 'array', items: { type: 'string' } }, surfaces: { type: 'array', items: { type: 'string' } }, settings: { type: 'object' }, paint: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, erase: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, list: { type: 'boolean' } }) },
  { name: 'set_shading', description: 'Viewport shading: solid, material, wire or rendered (path tracer). viewport_quality: fast, balanced, accurate.', inputSchema: obj({ shading: { type: 'string', enum: ['solid', 'material', 'wire', 'rendered'] }, viewport_quality: { type: 'string', enum: ['fast', 'balanced', 'accurate'] } }) },
  { name: 'render_image', description: 'Render a still at the playhead with the Render settings (engine material|baked|path|luxcore|cycles; for luxcore also lux_device cpu|gpu, lux_light path|bidir, lux_caustics true|false, lux_clamp, quality draft/preview/final/max/custom, width, height, scale, camera "current"|"view", transparent) and return it as a PNG. Settings given here are stored in the project.', inputSchema: obj({ engine: { type: 'string', enum: ['material', 'baked', 'path', 'luxcore', 'cycles'] }, lux_device: { type: 'string', enum: ['cpu', 'gpu'] }, lux_light: { type: 'string', enum: ['path', 'bidir'] }, lux_caustics: { type: 'boolean' }, lux_clamp: { type: 'number' }, time_limit: { type: 'number' }, quality: { type: 'string', enum: ['draft', 'preview', 'final', 'max', 'custom'] }, width: { type: 'number' }, height: { type: 'number' }, scale: { type: 'number' }, samples: { type: 'number' }, camera: { type: 'string' }, transparent: { type: 'boolean' } }) },
  { name: 'render_video', description: 'Render the animation to a file. format: mp4 (H.264), webm (VP9), png (sequence; path is a folder), gif, flipbook (sprite sheet PNG for game engines). engine: material (real time, fastest), baked (light maps), path (GPU path tracer), luxcore (LuxCoreRender, built in: CPU or GPU, caustics), cycles (Blender). fps and length (s, 0 = animation length) are shared with the Bake panel; start/end are frame numbers (end 0 = to the end). Returns the file, frame count, size and time. Settings given here are stored in the project.', inputSchema: obj({ path: { type: 'string' }, format: { type: 'string', enum: ['mp4', 'webm', 'png', 'gif', 'flipbook'] }, engine: { type: 'string', enum: ['material', 'baked', 'path', 'luxcore', 'cycles'] }, lux_device: { type: 'string', enum: ['cpu', 'gpu'] }, lux_light: { type: 'string', enum: ['path', 'bidir'] }, lux_caustics: { type: 'boolean' }, lux_clamp: { type: 'number' }, time_limit: { type: 'number' }, fps: { type: 'number' }, length: { type: 'number' }, start: { type: 'number' }, end: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, scale: { type: 'number' }, quality: { type: 'string', enum: ['draft', 'preview', 'final', 'max', 'custom'] }, video_quality: { type: 'string', enum: ['standard', 'high', 'max'] }, motion_blur: { type: 'boolean' }, transparent: { type: 'boolean' }, camera: { type: 'string' } }, ['path']) },
  { name: 'shader_add', description: 'Add a Godot shader (0.13). It goes where its kind belongs: a canvas_item shader that reads hint_screen_texture, or a spatial full-screen quad shader (POSITION = vec4(VERTEX.xy, 1.0, 1.0)), becomes a screen effect of the World (previewed in Material shading and renders, exported to Godot; Unreal can\'t use Godot shaders); a sky shader becomes the Godot sky; a spatial / canvas_item material shader goes on the MeshInstance3D nodes in ids. target forces one: screen | sky | mesh. Godot 3 code is converted (renamed built-ins and hints) unless godot3: "keep". Give the source for attribution: title, author, license (cc0 | mit | gpl3 | shadertoy | other), url. Returns where it went and what was converted, plus any compile error.', inputSchema: obj({ code: { type: 'string' }, name: { type: 'string' }, target: { type: 'string', enum: ['auto', 'screen', 'sky', 'mesh'] }, ids: { type: 'array', items: { type: 'string' } }, godot3: { type: 'string', enum: ['convert', 'keep'] }, source: { type: 'object', properties: { title: { type: 'string' }, author: { type: 'string' }, license: { type: 'string', enum: Object.keys(SHADER_LICENSES) }, url: { type: 'string' } } } }, ['code']) },
  { name: 'godotshaders_search', description: 'Browse or search godotshaders.com (desktop app only; one page per call). type: canvas_item | spatial | sky | particles | fog (empty = all); query: search words; page from 1. Returns shaders (title, url, author, type).', inputSchema: obj({ query: { type: 'string' }, type: { type: 'string' }, page: { type: 'number' } }) },
  { name: 'godotshaders_shader', description: 'Read one godotshaders.com shader page (url https://godotshaders.com/shader/<slug>/): title, author, license (cc0 | mit | gpl3 | shadertoy | other) and its sentence, the code and what kind it is. add: true also adds it like shader_add, with the author, license and page kept for attribution (target / ids as in shader_add). Tell the user the license: GPL v3 and Shadertoy ports (CC BY-NC-SA 3.0 by default: non-commercial) have conditions.', inputSchema: obj({ url: { type: 'string' }, add: { type: 'boolean' }, target: { type: 'string', enum: ['auto', 'screen', 'sky', 'mesh'] }, ids: { type: 'array', items: { type: 'string' } } }, ['url']) },
  { name: 'screen_shaders', description: 'List the World\'s screen effects (id, name, kind, enabled, parameters with their values and defaults, source and license, compile error) and the Adjustments; or change one: id with enabled, params {uniform: value} (numbers, booleans, arrays for vectors and colours 0-1, "img:<id>" for textures), name, move (-1 / +1 in the stack) or remove: true. adjust: {enabled, brightness, contrast, saturation} (Godot Environment Adjustments).', inputSchema: obj({ id: { type: 'string' }, enabled: { type: 'boolean' }, params: { type: 'object' }, name: { type: 'string' }, move: { type: 'number' }, remove: { type: 'boolean' }, adjust: { type: 'object' } }) },
  { name: 'render_for_engine', description: 'Render for a game engine and write the files that use it (0.12). engine: godot (Godot 4) or unreal (Unreal Engine 5). use: cutscene (video; Godot: Ogg Theora .ogv, or a PNG sequence + SpriteFrames when transparent; Unreal: mp4, hap (HAP Media, alpha), png or exr sequences for Img Media), background (still: true = one picture at the playhead, png or exr; still: false = a looping video in the cutscene formats), flipbook (sprite sheet + Godot particle materials or an Unreal SubUV material; cell = pixels per frame), environment (360° HDR panorama from the camera: Godot EXR + Environment .tres, Unreal .hdr + Sky Light). Frames, fps and the render engine come from the Render settings (render_video sets them). path: the folder to write into (a subfolder <name>_<use>_<engine> is made). Returns the folder, the main file, frames, size and notes about what the engine cannot do. plan_only: true returns the plan without rendering.', inputSchema: obj({ path: { type: 'string' }, engine: { type: 'string', enum: ['godot', 'unreal'] }, use: { type: 'string', enum: ['cutscene', 'background', 'flipbook', 'environment'] }, format: { type: 'string', enum: ['ogv', 'mp4', 'hap', 'png', 'exr'] }, still: { type: 'boolean' }, still_format: { type: 'string', enum: ['png', 'exr'] }, width: { type: 'number' }, height: { type: 'number' }, quality: { type: 'string', enum: ['standard', 'high', 'max'] }, transparent: { type: 'boolean' }, cell: { type: 'number' }, pano: { type: 'number' }, plan_only: { type: 'boolean' } }) },
  { name: 'add_gas', description: `Add a GasVolume3D (smoke or fire simulated on a grid) from a preset (${GAS_PRESET_LIST.map((p) => p[0]).join(', ')}). Props: mode, size, resolution, source.{shape, radius, offset, density, temperature, velocity, noise}, buoyancy, vorticity, turbulence, wind, dissipation, cooling, smoke_color, smoke_density, fire_color, fire_intensity.`, inputSchema: obj({ preset: { type: 'string' }, name: { type: 'string' }, position: vec3 }, ['preset']) },
  { name: 'add_liquid', description: `Add a liquid (FluidDomain3D, FLIP simulation) from a preset (${LIQUID_PRESET_LIST.map((p) => p[0]).join(', ')}) with a FluidInflow3D pouring at inflow_position (default [0,2,0]) at inflow_speed m/s along its -Y axis (rotate it with inflow_rotation, degrees). The domain auto-sizes around the inflow and the colliders under it. fill: true makes the inflow a block of liquid at frame 0 (fill_size). Props of the domain (real units): mu (dynamic viscosity, Pa·s), density (kg/m³), sigma (surface tension, N/m), unit_scale (real metres per scene unit; 0.1 for a glass modelled 10× too big), gravity (m/s²), flip_ratio, damping, resolution (preview), bake_resolution, walls (floor|box|open), color, transmission, ior, roughness, absorption_color, absorption_distance, emission_color, emission_strength, spray (white water when baked), mesh_relax (surface relax passes on the baked mesh, default 6). Use set_property with prop "props.<name>".`, inputSchema: obj({ preset: { type: 'string' }, name: { type: 'string' }, inflow_position: vec3, inflow_rotation: vec3, inflow_speed: { type: 'number' }, fill: { type: 'boolean' }, fill_size: vec3 }, ['preset']) },
  { name: 'set_collider', description: 'Set whether meshes block liquids, gas and particles. mode: auto (a collider while visible, when the project\'s auto colliders are on), on, off. friction 0-1, stickiness 0-5, thickness (m). auto_colliders (project-wide): true = visible meshes collide unless set Off.', inputSchema: obj({ node: { type: 'string' }, mode: { type: 'string', enum: ['auto', 'on', 'off'] }, friction: { type: 'number' }, stickiness: { type: 'number' }, thickness: { type: 'number' }, auto_colliders: { type: 'boolean' } }) },
  { name: 'bake', description: 'Bake simulations (gas, liquids) and/or the lighting (light maps). what: gas, liquid, lighting or all. Lighting quality: draft, good, high. Before baking simulations a safety check runs (colliders, inflows, extreme settings): when it finds issues nothing is baked and the issues are returned; call again with fix: true to apply the suggested fixes and bake, or anyway: true to bake as is.', inputSchema: obj({ what: { type: 'string', enum: ['gas', 'liquid', 'lighting', 'all'] }, quality: { type: 'string', enum: ['draft', 'good', 'high'] }, fps: { type: 'number' }, length: { type: 'number', description: 'seconds to simulate (0 = the animation length)' }, fix: { type: 'boolean' }, anyway: { type: 'boolean' } }, ['what']) },
  { name: 'export', description: 'Export the project. target: godot (project folder), unreal, blender (.blend, uses the user\'s Blender), houdini (.abc + .vdb), gltf, fbx (via Blender), whisk (.wsk kit for Whisk: Whisk pieces and levels back as they were, other meshes as pieces). folder: where the export folder is created (for gltf, the .glb path). Unreal only: particles niagara (live Niagara systems from the Diffuser template, baked caches as fallback; the default) or baked; shaders translate (Godot shaders become Unreal materials with HLSL Custom nodes; the default) or basic (base colour / texture). Returns the files written and what was converted.', inputSchema: obj({ target: { type: 'string', enum: ['godot', 'unreal', 'blender', 'houdini', 'gltf', 'fbx', 'whisk'] }, folder: { type: 'string' }, particles: { type: 'string', enum: ['niagara', 'baked'] }, shaders: { type: 'string', enum: ['translate', 'basic'] } }, ['target', 'folder']) },
  { name: 'kits', description: 'The user\'s kits (kept on this computer, for every project). action: list (kind effects | worlds | media), apply (kind effects | worlds, id), save_effect (nodes: names or ids, name), save_world (name, floor: bool).', inputSchema: obj({ action: { type: 'string', enum: ['list', 'apply', 'save_effect', 'save_world'] }, kind: { type: 'string', enum: ['effects', 'worlds', 'media'] }, id: { type: 'string' }, nodes: { type: 'array', items: { type: 'string' } }, name: { type: 'string' }, floor: { type: 'boolean' } }, ['action']) },
  { name: 'quickfx_add', description: `Add a Quick FX game effect (a GPUParticles3D tuned for Godot) from a preset (${QUICKFX_LIST.map((p) => p[0]).join(', ')}), or weather (${WEATHER_LIST.map((p) => p[0]).join(', ')}: a Node3D of layers over a 10 m square; pixel = pixel-art GPU particles, hibit = realistic with splashes / bouncing hailstones). style: pixel (pixel-art sprites, pixel snap, stepped colours) or hibit (smooth sprites, glow). colors: optional list of 2-6 hex colours for the colour ramp (bright to dark). position [x,y,z]. Tweak it afterwards with set_props (amount, lifetime, process.*, material.*).`, inputSchema: obj({ preset: { type: 'string' }, style: { type: 'string', enum: ['pixel', 'hibit'] }, colors: { type: 'array', items: { type: 'string' } }, position: { type: 'array', items: { type: 'number' } }, name: { type: 'string' } }, ['preset']) },
  { name: 'quickfx_export', description: 'Export one particle effect as a ready Godot 4 scene: .tscn with a GPUParticles3D (mode 3d) or GPUParticles2D (mode 2d, ppu pixels per metre), its ParticleProcessMaterial .tres, the sprite PNG, and a pixel-snap .gdshader when Pixel snap is on. folder: where the effect folder is made.', inputSchema: obj({ node: { type: 'string' }, folder: { type: 'string' }, mode: { type: 'string', enum: ['3d', '2d'] }, ppu: { type: 'number' } }, ['node', 'folder']) },
  { name: 'sprite_create', description: `Create a pixel-art particle sprite and (optionally) give it to a particle node. pixels: rows of characters, one per pixel, '.' transparent, other characters looked up in palette (e.g. {"#":"#ffffff","o":"#ffd23a"}). frames: a list of such row lists for an animated sheet (frames side by side). Built-in sprites to use directly with set_props material.texture: ${PIXEL_LIST.map((p) => p[0]).join(', ')}.`, inputSchema: obj({ name: { type: 'string' }, pixels: { type: 'array', items: { type: 'string' } }, frames: { type: 'array', items: { type: 'array', items: { type: 'string' } } }, palette: { type: 'object' }, node: { type: 'string' } }, ['palette']) },
  { name: 'set_world', description: 'Change the WorldEnvironment (deep-merged patch of doc.world) and/or list the HDRIs. gi (0.13): {mode: none | lightmap | voxelgi | sdfgi, lightmap_engine: diffuser | godot, voxel_subdiv: 64 | 128 | 256 | 512, sdfgi_cascades, sdfgi_min_cell, sdfgi_occlusion, energy}; adjust: {enabled, brightness, contrast, saturation}; screen shaders go through shader_add / screen_shaders. background: color | sky | hdri; bg, sky_top, sky_horizon, ambient (hex), ambient_energy, glow, glow_intensity, glow_threshold, tonemap (linear|reinhard|filmic|aces|agx), exposure. hdri: {key (lib:<id> from list, or asset:<id>), energy, rotation (degrees), blur 0-1, visible, bg_energy}. Material-shading post (Godot names): ao {enabled, radius, intensity 0-1, falloff 0-1}, ssr {enabled, intensity, max_distance, thickness}, fog {enabled, density, albedo, anisotropy, emission, emission_energy, height, height_falloff, length}. Depth of field is per Camera3D: set_node props dof, f_stop, focus_distance, focus_node, dof_near_transition, dof_far_transition. Returns the world and, with list_hdris, the built-in HDRI library.', inputSchema: obj({ patch: { type: 'object' }, list_hdris: { type: 'boolean' }, hdri_file: { type: 'string', description: 'Path of a .hdr / .exr to load into the project and use.' } }) },
  { name: 'material_list', description: 'List PBR materials: the project\'s material library (id, name, category, spec, which nodes use it) and the PBR Maker presets (id, name, category; liquid surfaces marked).', inputSchema: obj({}) },
  { name: 'material_create', description: 'Add a PBR material to the project\'s library. Either preset (an id from material_list, e.g. gold, marble_white, kintsugi, rough_stone, glass_clear, honey, lava: its maps are generated) or name + spec (Godot StandardMaterial3D names: albedo hex, metallic, roughness, specular, emission, emission_energy, opacity, transparency disabled|alpha|alpha_scissor|alpha_hash, refraction, ior, clearcoat, clearcoat_roughness, normal_scale, normal_convention opengl|directx, height_scale, height_mode bump|displace, uv_scale [u,v], double_sided). Returns its id.', inputSchema: obj({ preset: { type: 'string' }, name: { type: 'string' }, category: { type: 'string' }, spec: { type: 'object' } }) },
  { name: 'material_set', description: 'Change a library material (deep patch of its spec, same keys as material_create); every node that uses it follows. Also name and category.', inputSchema: obj({ id: { type: 'string' }, spec: { type: 'object' }, name: { type: 'string' }, category: { type: 'string' } }, ['id']) },
  { name: 'material_assign', description: 'Put a library material on nodes: a MeshInstance3D (linked copy), an Instance (all its meshes, or mesh: the path of one mesh inside the model) or a FluidDomain3D (its surface). material null/empty removes it (Instances and liquids).', inputSchema: obj({ material: { type: 'string' }, nodes: { type: 'array', items: { type: 'string' } }, mesh: { type: 'string' } }, ['nodes']) },
  { name: 'liquid_presets', description: 'List the liquid presets: the built-in real liquids with their measured viscosity mu (Pa·s), density (kg/m³), surface tension sigma (N/m) and where the numbers come from, and the user\'s own presets (kept for every project).', inputSchema: obj({}) },
  { name: 'liquid_preset_apply', description: 'Apply a liquid preset to FluidDomain3D nodes: a built-in id (water, splash, milk, oil, syrup, honey, mud, molten_metal, lava) or "u:<id>" for a user preset. with_material: also put the preset\'s PBR material on the surface (default: the user\'s setting).', inputSchema: obj({ preset: { type: 'string' }, nodes: { type: 'array', items: { type: 'string' } }, with_material: { type: 'boolean' } }, ['preset', 'nodes']) },
  { name: 'liquid_preset_save', description: 'Save a liquid\'s physics, look and surface material as a user preset (replaces a preset of the same name).', inputSchema: obj({ node: { type: 'string' }, name: { type: 'string' } }, ['node', 'name']) },
  { name: 'set_target', description: 'The engine the project is built for: godot, unreal or blender.', inputSchema: obj({ target: { type: 'string', enum: ['godot', 'unreal', 'blender'] } }, ['target']) },
];

function findNode(ref) {
  if (!ref) return null; if (node(ref)) return node(ref);
  const all = Object.values(nodes()); return all.find((n) => nodePath(n.id) === ref) || all.find((n) => n.name === ref) || null;
}
function needNode(ref) { const n = findNode(ref); if (!n) throw new Error(`No node "${ref}". Use get_scene to see the ids and paths.`); return n; }
function findAnim(ref) { if (!ref) return currentAnim(); return animById(ref) || P.doc.animations.find((a) => a.name === ref) || null; }
function merge(dst, src) { for (const [k, v] of Object.entries(src || {})) { if (v && typeof v === 'object' && !Array.isArray(v) && dst[k] && typeof dst[k] === 'object') merge(dst[k], v); else dst[k] = v; } }
const nodeInfo = (n) => ({ id: n.id, path: nodePath(n.id), name: n.name, type: n.type, parent: n.parent, position: n.pos, rotation_degrees: n.rot, scale: n.scl, visible: n.visible, render: n.render !== false, props: n.props, children: n.children });

async function call(name, a = {}) {
  switch (name) {
    case 'diffuser_status': return { app: APP.name, version: bridge.version, project: P.doc.name, file: P.file, unsaved: P.dirty, nodes: Object.keys(nodes()).length - 1, animations: P.doc.animations.map((x) => x.name), current_animation: currentAnim()?.name || null, time: S.time, selected: S.sel };
    case 'get_scene': return { root: P.doc.scene.root, nodes: Object.values(nodes()).map(nodeInfo), assets: Object.values(P.doc.assets).map((x) => ({ id: x.id, name: x.name, kind: x.kind, source: x.src })), world: P.doc.world };
    case 'add_node': {
      if (!NODE_TYPES[a.type] || a.type === 'Instance') throw new Error(`Unknown type "${a.type}". Use one of ${Object.keys(NODE_TYPES).filter((t) => t !== 'Instance').join(', ')}; import files with import_file.`);
      if (a.mesh && !MESHES[a.mesh]) throw new Error(`Unknown mesh "${a.mesh}".`);
      checkpoint();
      const n = addNode(a.type, { name: a.name, parent: a.parent ? needNode(a.parent).id : undefined, pos: a.position, rot: a.rotation, scl: a.scale, opts: { mesh: a.mesh } });
      if (a.type === 'Camera3D' && !a.position && !a.rotation) { const v = cameraFromView(n.parent); n.pos = v.pos; n.rot = v.rot; n.props.fov = v.fov; }   // as from the Add menu: what the viewport shows
      if (a.props) merge(n.props, a.props);
      markDirty(); select([n.id]); return nodeInfo(n);
    }
    case 'set_node': {
      const n = needNode(a.node); checkpoint();
      if (a.name) n.name = String(a.name).replace(/[/:]/g, '_');
      if (a.position) setRest(n, 'position', a.position); if (a.rotation) setRest(n, 'rotation', a.rotation); if (a.scale) setRest(n, 'scale', a.scale);
      if (a.visible !== undefined) n.visible = !!a.visible; if (a.render !== undefined) setRendered([n.id], !!a.render); if (a.props) merge(n.props, a.props);
      markDirty(); return nodeInfo(n);
    }
    case 'scatter': {
      if (a.list || (!a.preset && !a.items?.length)) return { presets: Object.fromEntries(Object.entries(SCATTER_PRESETS).map(([k, x]) => [k, `${x[0]} (${x[1]}-poly)`])), library: (await scatterLibrary()).map((x) => ({ id: x.id, name: x.name, set: x.set, kind: x.kind, height_m: x.height, triangles: x.tris })) };
      if (a.preset && !SCATTER_PRESETS[a.preset]) throw new Error(`Unknown preset "${a.preset}". Use one of ${Object.keys(SCATTER_PRESETS).join(', ')}.`);
      const lib = await scatterLibrary(); const srcs = (a.items || []).map((s) => { if (/^(asset|node):/.test(s)) return s; if (!lib.some((x) => x.id === s)) throw new Error(`Unknown thing to scatter "${s}": call scatter with list: true.`); return 'lib:' + s; });
      const ids = addScatter(a.preset || null, a.surfaces?.map((r) => needNode(r).id) || null, { painted: !!a.paint?.length });
      for (const id of ids) { const p = node(id).props; if (srcs.length) p.items = srcs.map((src) => ({ src, weight: 1, scale: 1 })); merge(p, a.settings || {}); for (const c of a.paint || []) p.strokes.push([...c.slice(0, 4), 1]); for (const c of a.erase || []) p.strokes.push([...c.slice(0, 4), 0]); }
      markDirty(); await scatterReady(scatterCtx); return { nodes: ids.map((id) => ({ ...nodeInfo(node(id)), copies: scatterView(id)?.total ?? 0 })) };
    }
    case 'delete_nodes': { checkpoint(); const c = deleteNodes(a.nodes.map((r) => needNode(r).id)); markDirty(); bus.emit('sel'); return { deleted: c }; }
    case 'select_nodes': { select(a.nodes.map((r) => needNode(r).id)); return { selected: S.sel }; }
    case 'import_file': {
      const data = await bridge.readFile(a.path);
      const added = await withImportOptions({ accept: true, wsk: a.wsk || {} }, () => importFiles([{ path: a.path, name: a.path.split(/[\\/]/).pop(), data }]));
      const assetsNow = Object.values(P.doc.assets).slice(-1)[0];
      return { added: (added || []).map(nodeInfo), ...(assetsNow?.meta?.anim ? { animation: assetsNow.meta.anim } : {}), ...(assetsNow?.kind === 'wsk' ? { whisk: assetsNow.meta } : {}) };
    }
    case 'list_animations': return { current: currentAnim()?.id || null, autoplay: P.doc.player.autoplay, animations: P.doc.animations.map((x) => ({ id: x.id, name: x.name, length: x.length, loop: x.loop, step: x.step, tracks: x.tracks.map((t) => ({ id: t.id, type: t.type, label: trackLabel(t), godot_path: godotPath(t), node: t.node, interpolation: t.interp, update: t.update, loop_wrap: t.wrap, enabled: t.enabled, keys: t.keys.map((k) => ({ time: k.t, value: keyDisplayValue(t, k.v), easing: k.e, in: k.in, out: k.out })) })) })) };
    case 'create_animation': {
      checkpoint(); const x = newAnimation(String(a.name).replace(/[/:]/g, '_')); if (a.length > 0) x.length = a.length; if (a.loop && LOOP[a.loop]) x.loop = a.loop; if (a.autoplay) P.doc.player.autoplay = x.id;
      markDirty(); setAnim(x.id); return { id: x.id, name: x.name };
    }
    case 'set_animation': {
      const x = findAnim(a.animation); if (!x) throw new Error(`No animation "${a.animation}".`);
      checkpoint(); if (a.name) x.name = a.name; if (a.length > 0) x.length = a.length; if (a.loop && LOOP[a.loop]) x.loop = a.loop; if (a.step > 0) x.step = a.step;
      if (a.autoplay !== undefined) P.doc.player.autoplay = a.autoplay ? x.id : (P.doc.player.autoplay === x.id ? null : P.doc.player.autoplay);
      markDirty(); if (a.current) setAnim(x.id); return { id: x.id, name: x.name, length: x.length, loop: x.loop };
    }
    case 'insert_key': {
      const n = needNode(a.node); if (!PROPS[a.property]) throw new Error(`Unknown property "${a.property}". Use one of ${Object.keys(PROPS).join(', ')}.`);
      if (a.animation) { const x = findAnim(a.animation); if (!x) throw new Error(`No animation "${a.animation}".`); setAnim(x.id); }
      checkpoint(); const prev = S.time; S.time = Math.max(0, +a.time || 0);
      const tr = insertKey(n.id, a.property, a.value === undefined ? undefined : a.value, a.easing);
      S.time = prev; markDirty(); setTime(+a.time || 0);
      return { track: tr.id, type: tr.type, godot_path: godotPath(tr), keys: tr.keys.length };
    }
    case 'insert_bezier_key': {
      const n = needNode(a.node); const x = findAnim(a.animation) || (() => { const y = newAnimation('idle'); setAnim(y.id); return y; })();
      checkpoint(); let t = findTrack(x, n.id, 'bezier', a.property); if (!t) t = addTrack(x, n.id, 'bezier', a.property);
      setKey(t, +a.time, +a.value, { ...(a.in_handle ? { in: a.in_handle } : {}), ...(a.out_handle ? { out: a.out_handle } : {}) });
      if (a.time > x.length) x.length = a.time; markDirty(); return { track: t.id, keys: t.keys.length };
    }
    case 'set_track': {
      const x = findAnim(a.animation); const t = x?.tracks.find((q) => q.id === a.track); if (!t) throw new Error(`No track "${a.track}" (use list_animations).`);
      checkpoint();
      if (a.delete) x.tracks = x.tracks.filter((q) => q !== t);
      else { if (a.interpolation) t.interp = a.interpolation; if (a.update) t.update = a.update; if (a.loop_wrap !== undefined) t.wrap = !!a.loop_wrap; if (a.enabled !== undefined) t.enabled = !!a.enabled; }
      markDirty(); return { ok: true };
    }
    case 'set_time': setTime(+a.time); return { time: S.time };
    case 'play': if (a.stop) stop(); else play(a.direction < 0 ? -1 : 1, !!a.from_start); return { playing: S.playing };
    case 'undo': return { done: a.redo ? redo() : undo() };
    case 'save_dfsr': {
      if (a.path) { const { saveTo } = await import('./files.js'); return { saved: await saveTo(a.path), file: P.file }; }
      if (!P.file) throw new Error('This project has never been saved: give a path ending in .dfsr.');
      return { saved: await save(), file: P.file };
    }
    case 'open_file': await openPath(a.path); return { project: P.doc.name, file: P.file };
    case 'new_project': return { created: await newProject(a.template || 'default') };
    case 'screenshot': return { __image: screenshot('image/png') };
    case 'add_particles': {
      if (!PRESET_LIST.some((p) => p[0] === a.preset)) throw new Error(`Unknown preset "${a.preset}". Use one of ${PRESET_LIST.map((p) => p[0]).join(', ')}.`);
      checkpoint(); const n = addNode('GPUParticles3D', { name: a.name || PRESET_LIST.find((p) => p[0] === a.preset)[1].split(/[ (]/)[0], parent: a.parent ? needNode(a.parent).id : undefined, pos: a.position, opts: { preset: a.preset } });
      markDirty(); select([n.id]); return nodeInfo(n);
    }
    case 'set_shading': { if (a.viewport_quality) { P.doc.render.viewport = a.viewport_quality; markDirty(); } if (a.shading) setShading(a.shading); return { shading: a.shading, viewport_quality: P.doc.render.viewport }; }
    case 'add_gas': {
      if (!GAS_PRESET_LIST.some((p) => p[0] === a.preset)) throw new Error(`Unknown preset "${a.preset}".`);
      checkpoint(); const n = addNode('GasVolume3D', { name: a.name || a.preset, pos: a.position || [0, (GAS_PRESETS[a.preset].size[1]) / 2, 0], opts: { preset: a.preset } }); markDirty(); select([n.id]); return nodeInfo(n);
    }
    case 'set_world': {
      const W = P.doc.world;
      if (a.hdri_file) { const r = await bridge.readFile(a.hdri_file); if (!r) throw new Error('Cannot read ' + a.hdri_file); const { loadHdriFile } = await import('./worldui.js'); await loadHdriFile(a.hdri_file.split(/[\\/]/).pop(), new Uint8Array(r)); }
      if (a.patch) { checkpoint(); for (const [k, v] of Object.entries(a.patch)) W[k] = v && typeof v === 'object' && !Array.isArray(v) && W[k] && typeof W[k] === 'object' ? { ...W[k], ...v } : v; markDirty(); }
      const { loadLibrary } = await import('./hdri.js');
      return { world: W, ...(a.list_hdris ? { hdris: (await loadLibrary()).map((e) => ({ key: 'lib:' + e.id, label: e.label, category: e.category })) } : {}) };
    }
    case 'kits': {
      const K = await import('./kits.js');
      if (a.action === 'list') { const L = await K.kitList(a.kind || 'effects'); return L.map(({ id, name, saved, time, path, kind, width, height, fps, frames, effects, types }) => ({ id, name, saved, time, path, kind, width, height, fps, frames, effects, types })); }
      if (a.action === 'apply') { const L = await K.kitList(a.kind || 'effects'); const it = L.find((x) => x.id === a.id || x.name === a.id); if (!it) throw new Error('No kit item ' + a.id);
        if ((a.kind || 'effects') === 'effects') return K.applyEffect(it).map(nodeInfo); if (a.kind === 'worlds') return { applied: it.name, notes: await K.applyWorld(it, { camera: viewportApi.currentCameraNode() }) }; throw new Error('Media items are files: list them instead.'); }
      if (a.action === 'save_effect') { const ids = (a.nodes || []).map((x) => needNode(x).id); const r = await K.saveEffect(ids, a.name); return { id: r.item.id, name: r.item.name, skipped: r.skipped }; }
      if (a.action === 'save_world') { const it = await K.saveWorld(a.name, { floor: !!a.floor, camera: viewportApi.currentCameraNode() }); return { id: it.id, name: it.name }; }
      throw new Error('Unknown action');
    }
    case 'quickfx_add': {
      if (WEATHER_LIST.some((p) => p[0] === a.preset)) { S.sel = []; const g = addWeather(a.preset, a.style || 'pixel'); if (a.position) g.pos = a.position; if (a.name) g.name = a.name; markDirty(); return nodeInfo(g); }
      if (!QUICKFX_LIST.some((p) => p[0] === a.preset)) throw new Error(`Unknown preset "${a.preset}". Presets: ${QUICKFX_LIST.map((p) => p[0]).join(', ')}.`);
      S.sel = []; const n = addQuickFX(a.preset, a.style || 'pixel', { replace: false, pos: a.position });
      if (a.colors?.length >= 2) { const { buildQuickFX } = await import('./quickfx.js'); const b = buildQuickFX(a.preset, a.style || 'pixel', { colors: a.colors }); n.props.process.color_ramp = b.process.color_ramp; }
      if (a.name) n.name = a.name; markDirty(); return nodeInfo(n);
    }
    case 'quickfx_export': {
      const n = needNode(a.node); const { exportQuickFX } = await import('./export/quickfx.js');
      return exportQuickFX(n.id, { folder: a.folder, mode: a.mode || '3d', ppu: a.ppu || 32 });
    }
    case 'sprite_create': {
      const frames = a.frames?.length ? a.frames : [a.pixels || []]; const fh = Math.max(...frames.map((f) => f.length)), fw = Math.max(...frames.map((f) => Math.max(0, ...f.map((r) => r.length))));
      if (!fw || !fh || fw > 128 || fh > 128) throw new Error('Give pixels (rows of characters) up to 128×128.');
      const W = fw * frames.length; const rgba = new Uint8ClampedArray(W * fh * 4);
      frames.forEach((f, i) => f.forEach((row, y) => [...row].forEach((ch, x) => { const c = a.palette[ch]; if (!c || ch === '.') return; const hx = c.replace('#', ''); const o = (y * W + i * fw + x) * 4; rgba[o] = parseInt(hx.slice(0, 2), 16); rgba[o + 1] = parseInt(hx.slice(2, 4), 16); rgba[o + 2] = parseInt(hx.slice(4, 6), 16); rgba[o + 3] = 255; })));
      const key = await saveSprite({ name: a.name || 'sprite', w: W, h: fh, hframes: frames.length, vframes: 1, rgba });
      if (a.node) { const n = needNode(a.node); checkpoint(); setSprite(n.props, key); }
      markDirty(); return { sprite: key, size: [fw, fh], frames: frames.length };
    }
    case 'add_liquid': {
      if (!LIQUID_PRESET_LIST.some((p) => p[0] === a.preset)) throw new Error(`Unknown preset "${a.preset}".`);
      checkpoint(); const L = LIQUID_PRESETS[a.preset];
      const d = addNode('FluidDomain3D', { name: a.name || L.label.split(/[ /]/)[0], pos: [0, 1, 0], opts: { preset: a.preset } });
      const i = addNode('FluidInflow3D', { name: (a.name || L.label.split(/[ /]/)[0]) + 'Inflow', pos: a.inflow_position || [0, a.fill ? 0.6 : 2, 0], rot: a.inflow_rotation || [0, 0, 0], opts: { inflow: a.fill ? { mode: 'fill', shape: 'box', size: a.fill_size || [0.8, 0.6, 0.8] } : { speed: a.inflow_speed ?? L.inflow_speed ?? 2.5 } } });
      markDirty(); select([d.id]); return { domain: nodeInfo(d), inflow: nodeInfo(i) };
    }
    case 'set_collider': {
      checkpoint();
      if (a.auto_colliders !== undefined) (P.doc.physics ||= {}).auto_colliders = !!a.auto_colliders;
      if (a.node) { const n = needNode(a.node); if (n.type !== 'MeshInstance3D' && n.type !== 'Instance') throw new Error('Only meshes and instanced models can be colliders.');
        n.props.collider = { ...(n.props.collider || {}), ...(a.mode ? { mode: a.mode } : {}), ...(a.friction !== undefined ? { friction: a.friction } : {}), ...(a.stickiness !== undefined ? { stickiness: a.stickiness } : {}), ...(a.thickness !== undefined ? { thickness: a.thickness } : {}) }; }
      markDirty(); const V = await import('./viewport.js');
      return { auto_colliders: P.doc.physics?.auto_colliders !== false, colliders: V.colliderNodes().map((x) => x.name) };
    }
    case 'bake': {
      const B = await import('./bake.js'); const out = {};
      if (a.fps || a.length !== undefined) { checkpoint(); P.doc.bake ||= { fps: 30, length: 0, items: {} }; if (a.fps) P.doc.bake.fps = a.fps; if (a.length !== undefined) P.doc.bake.length = a.length; markDirty(); (await import('./viewport.js')).touchLiquid(); await new Promise((r) => setTimeout(r, 300)); }
      const sims = Object.values(P.doc.scene.nodes).filter((n) => (a.what === 'gas' || a.what === 'all') && n.type === 'GasVolume3D' && !n.props.imported || (a.what === 'liquid' || a.what === 'all') && n.type === 'FluidDomain3D');
      if (sims.length) {
        const issues = B.preBakeIssues(sims.map((n) => n.id)); const plain = (t) => t.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'");
        if (issues.length && !a.fix && !a.anyway) return { baked: false, issues: issues.map((i) => ({ issue: plain(i.text), fixable: !!i.fix })), hint: 'Call bake again with fix: true to apply the fixes and bake, or anyway: true to bake as is.' };
        if (a.fix) { issues.forEach((i) => i.fix?.()); markDirty(); (await import('./viewport.js')).touchLiquid(); await new Promise((r) => setTimeout(r, 300)); }
        for (const n of sims) out[n.name] = n.type === 'GasVolume3D' ? await B.bakeGas(n.id, { checked: true }) : await B.bakeLiquid(n.id, { checked: true });
      }
      if (a.what === 'lighting' || a.what === 'all') { if (a.quality) { (P.doc.bake.lighting ||= {}).quality = a.quality; } out.lighting = await B.bakeLighting(); }
      return { ...out, items: P.doc.bake.items };
    }
    case 'export': {
      const { runExport, planExport } = await import('./export/index.js');
      if (a.target === 'unreal' && (a.particles || a.shaders)) { const { unrealOptions } = await import('./export/index.js'); P.doc.export = { ...(P.doc.export || {}), unreal: { ...unrealOptions(), ...(a.particles ? { particles: a.particles } : {}), ...(a.shaders ? { shaders: a.shaders } : {}) } }; }
      const plan = planExport(a.target);
      const r = a.target === 'gltf' ? await (async () => { const { sceneGLB } = await import('./export/scene3.js'); const g = await sceneGLB({}); await bridge.writeFile(a.folder, g.data); return { dir: a.folder, files: 1, bytes: g.data.length, report: [] }; })() : await runExport(a.target, a.folder, { quiet: true });
      if (!r) throw new Error('The export failed (see the Diffuser window).');
      return { plan: plan.map(([fate, what, note]) => ({ fate, what, note })), written: r, warning: plan.some((x) => x[0] !== 'native') ? "I will convert it, but I can't assure it will work." : undefined };
    }
    case 'material_list': {
      const { PRESETS } = await import('./matpresets.js'); const { library, materialUsers } = await import('./pbr.js');
      return { project: Object.values(library()).map((m) => ({ id: m.id, name: m.name, category: m.category, source: m.source, spec: m.spec, used_by: materialUsers(m.id).map((n) => n.id) })), presets: PRESETS.map((p) => ({ id: p.id, name: p.name, category: p.category, liquid: !!p.liquid })) };
    }
    case 'material_create': {
      const { addLibraryMaterial, library, MAT_DEFAULTS } = await import('./pbr.js'); checkpoint(); let id;
      if (a.preset) { const { addPresetToProject } = await import('./matpresets.js'); id = await addPresetToProject(a.preset, { fresh: true }); if (a.spec) Object.assign(library()[id].spec, a.spec); if (a.name) library()[id].name = a.name; }
      else id = addLibraryMaterial(a.name || 'Material', { ...MAT_DEFAULTS, ...(a.spec || {}) }, { category: a.category || 'Project' });
      if (a.category) library()[id].category = a.category; markDirty(); return { id, name: library()[id].name };
    }
    case 'material_set': {
      const { library, updateLibraryMaterial } = await import('./pbr.js'); const L = library()[a.id]; if (!L) throw new Error(`No material "${a.id}". Use material_list.`);
      checkpoint(); if (a.spec) updateLibraryMaterial(a.id, a.spec); if (a.name) L.name = a.name; if (a.category) L.category = a.category; markDirty(); return { id: a.id, spec: L.spec };
    }
    case 'material_assign': {
      const { library, assignMaterial } = await import('./pbr.js'); if (a.material && !library()[a.material]) throw new Error(`No material "${a.material}". Use material_list.`);
      checkpoint(); const done = [];
      for (const ref of a.nodes) { const n = needNode(ref);
        if (!a.material) { if (n.type === 'Instance') delete n.props.material_overrides; else if (n.type === 'FluidDomain3D') delete n.props.surface_material; else if (n.props.material) delete n.props.material.link; done.push(n.id); continue; }
        if (assignMaterial(n.id, a.material, { meshPath: a.mesh || '*' })) done.push(n.id); else throw new Error(`${n.name} (${n.type}) can't take a material.`); }
      markDirty(); return { assigned: done };
    }
    case 'liquid_presets': {
      const { LIQUID_PRESETS } = await import('./liquid.js'); const LP = await import('./liquidpresets.js');
      return { builtin: Object.entries(LIQUID_PRESETS).map(([id, p]) => ({ id, label: p.label, mu: p.mu, density: p.density, sigma: p.sigma, flip_ratio: p.flip_ratio, material: p.material || null, values: p.src })), yours: (await LP.userPresets(true)).map((e) => ({ id: 'u:' + e.id, name: e.name, ...e.phys, material: e.material?.name || null })) };
    }
    case 'liquid_preset_apply': {
      const LP = await import('./liquidpresets.js'); const ids = a.nodes.map((r) => needNode(r)).filter((n) => n.type === 'FluidDomain3D').map((n) => n.id); if (!ids.length) throw new Error('Give FluidDomain3D nodes.');
      const r = await LP.applyPreset(ids, a.preset, a.with_material === undefined ? {} : { withMaterial: a.with_material }); return { applied: r.label, surface_material: r.matId, nodes: ids };
    }
    case 'liquid_preset_save': {
      const n = needNode(a.node); if (n.type !== 'FluidDomain3D') throw new Error(`${n.name} is not a FluidDomain3D.`); const LP = await import('./liquidpresets.js'); const e = await LP.savePreset(a.name, n.props); return { id: 'u:' + e.id, name: e.name };
    }
    case 'set_target': { checkpoint(); P.doc.target = a.target; FX.lang = a.target; markDirty(); return { target: a.target }; }
    case 'render_image': {
      checkpoint(); for (const k of ['engine', 'quality', 'width', 'height', 'scale', 'samples', 'camera', 'transparent', 'lux_device', 'lux_light', 'lux_caustics', 'lux_clamp', 'time_limit']) if (a[k] !== undefined) P.doc.render[k] = a[k]; markDirty();
      if (P.doc.render.engine === 'cycles') { await renderImage(); const l = lastRender(); if (!l) throw new Error('The Cycles render failed (is Blender installed?).'); return { __image: l.canvas.toDataURL('image/png'), info: `${l.width}x${l.height}, Cycles, ${l.seconds.toFixed(1)} s` }; }
      const r = await renderStill(viewportApi, {}); return { __image: r.canvas.toDataURL('image/png'), info: `${r.width}x${r.height}, ${r.engine}, ${r.samples} samples, ${r.seconds.toFixed(1)} s, denoised: ${r.denoiser}${r.notes?.length ? '. Notes: ' + r.notes.join(' ') : ''}` };
    }
    case 'shader_add': {
      const r = addShader(a.code, { name: a.name || null, source: a.source || null, target: a.target || 'auto', ids: a.ids || S.sel.slice(), godot3: a.godot3 || 'convert' });
      const out = { kind: r.kind, converted: r.converted, risky_depth_maths: r.risky || undefined };
      if (r.kind === 'screen') { out.id = r.effect.id; out.role = ROLE_LABEL[r.effect.role]; await new Promise((res) => setTimeout(res, 50)); const { screenFxErrors } = await import('./viewport.js'); out.error = screenFxErrors(r.effect); }
      if (r.kind === 'mesh') out.nodes = r.nodes;
      return out;
    }
    case 'godotshaders_search': { const { gsSearch } = await import('./gsbrowser.js'); const r = await gsSearch({ query: a.query || '', type: a.type || '', page: a.page || 1 }); return { shaders: r.items.map(({ title, url, author, type }) => ({ title, url, author, type })), next_page: r.next }; }
    case 'godotshaders_shader': {
      const { gsShader } = await import('./gsbrowser.js'); const sh = await gsShader(a.url);
      const k = sh.code ? classifyShader(sh.code) : null;
      const out = { title: sh.title, author: sh.author, license: sh.license, license_label: SHADER_LICENSES[sh.license].label, license_text: sh.licenseText, license_warning: SHADER_LICENSES[sh.license].warn || null, kind: k ? ROLE_LABEL[k.role] : null, godot3: k?.godot3 || false, code: sh.code || null };
      if (!sh.code) throw new Error('No shader code found on that page.');
      if (a.add) { const r = addShader(sh.code, { name: sh.title, source: { title: sh.title, author: sh.author, license: sh.license, url: a.url }, target: a.target || 'auto', ids: a.ids || S.sel.slice() }); out.added = { kind: r.kind, id: r.effect?.id, nodes: r.nodes, converted: r.converted }; delete out.code; }
      return out;
    }
    case 'screen_shaders': {
      const W = P.doc.world; const list = W.screen_fx || [];
      if (a.adjust) { checkpoint(); W.adjust = { enabled: true, brightness: 1, contrast: 1, saturation: 1, ...(W.adjust || {}), ...a.adjust }; markDirty(); }
      if (a.id) {
        const i = list.findIndex((e) => e.id === a.id); if (i < 0) throw new Error('No screen effect ' + a.id);
        checkpoint(); const e = list[i];
        if (a.remove) list.splice(i, 1);
        else {
          if (a.enabled !== undefined) e.enabled = !!a.enabled; if (a.name) e.name = a.name; if (a.params) e.params = { ...(e.params || {}), ...a.params };
          if (a.move) { const j = Math.max(0, Math.min(list.length - 1, i + Math.sign(a.move))); list.splice(i, 1); list.splice(j, 0, e); }
        }
        W.screen_fx = [...list]; markDirty();
      }
      const { screenFxErrors } = await import('./viewport.js');
      return { adjust: W.adjust || null, sky_shader: W.sky_shader ? { name: W.sky_shader.name, source: W.sky_shader.source } : null, effects: (W.screen_fx || []).map((e) => ({ id: e.id, name: e.name, kind: ROLE_LABEL[e.role], enabled: e.enabled !== false, depth: !!e.depth, source: e.source, error: screenFxErrors(e),
        params: classifyShader(e.code).uniforms.filter((u) => !/hint_(screen|depth|normal_roughness)_texture/.test(u.hints.join(','))).map((u) => ({ name: u.name, type: u.type, hints: u.hints, default: u.def, value: e.params?.[u.name] ?? u.def })) })) };
    }
    case 'render_for_engine': {
      checkpoint(); const g = gameSettings();
      for (const k of ['engine', 'use', 'format', 'still', 'still_format', 'width', 'height', 'quality', 'cell', 'pano']) if (a[k] !== undefined) g[k] = a[k];
      if (a.transparent !== undefined) g[g.use === 'flipbook' ? 'flip_alpha' : 'transparent'] = a.transparent;
      markDirty();
      const pl = gamePlan(g); const planOut = { engine: pl.engine, use: pl.use, kind: pl.kind, format: pl.fmt, size: `${pl.w}x${pl.h}`, frames: pl.frames, transparent: pl.transparent, notes: pl.notes.map((n) => `${n[0]}: ${n[1]}`) };
      if (a.plan_only) return planOut;
      if (!a.path) throw new Error('path (a folder) is needed to render.');
      const res = await renderGame({ dest: a.path, quiet: true });
      if (!res) throw new Error('Nothing was rendered.');
      return { folder: res.dir, main: res.main, kind: res.kind, format: res.format, renderer: res.renderer, frames: res.frames, fps: res.fps, size: `${res.width}x${res.height}`, files: res.files, bytes: res.bytes, seconds: +res.seconds.toFixed(1), encoder: res.encoder, grid: res.grid, cancelled: !!res.cancelled, notes: planOut.notes };
    }
    case 'render_video': {
      checkpoint(); const v = videoSettings(); const r = P.doc.render; P.doc.bake ||= { fps: 30, length: 0, items: {} };
      for (const k of ['engine', 'quality', 'width', 'height', 'scale', 'camera', 'transparent', 'lux_device', 'lux_light', 'lux_caustics', 'lux_clamp', 'time_limit']) if (a[k] !== undefined) r[k] = a[k];
      if (!a.format && a.path) { const ext = /\.(\w+)$/.exec(a.path)?.[1]?.toLowerCase(); a.format = ext === 'mp4' || ext === 'webm' || ext === 'gif' ? ext : ext === 'png' ? 'flipbook' : 'png'; }
      if (a.format) v.format = a.format; if (a.video_quality) v.quality = a.video_quality; if (a.motion_blur !== undefined) v.motion_blur = a.motion_blur;
      if (a.start !== undefined) v.start = a.start; if (a.end !== undefined) v.end = a.end; if (a.fps) P.doc.bake.fps = a.fps; if (a.length !== undefined) P.doc.bake.length = a.length;
      markDirty();
      const res = await renderVideo({ dest: a.path, quiet: true });
      if (!res) throw new Error('Nothing was rendered.');
      return { path: res.path, format: res.format, engine: res.engine, frames: res.frames, fps: res.fps, size: `${res.width}x${res.height}`, bytes: res.bytes, seconds: +res.seconds.toFixed(1), encoder: res.encoder, cancelled: !!res.cancelled, bvh_builds: res.rebuilds || undefined, grid: res.grid };
    }
  }
  throw new Error(`Unknown tool ${name}`);
}

export function initMcp() {
  if (!bridge.native) return;
  window.diffuser.mcpTools(TOOLS);
  bridge.onMcpCall(async ({ id, name, args }) => {
    try {
      const r = await call(name, args || {});
      if (r && r.__image) bridge.mcpReply(id, { content: [{ type: 'image', data: r.__image.split(',')[1], mimeType: 'image/png' }, ...(r.info ? [{ type: 'text', text: r.info }] : [])] });
      else bridge.mcpReply(id, { content: [{ type: 'text', text: JSON.stringify(r, null, 1) }] });
    } catch (e) { bridge.mcpReply(id, { isError: true, content: [{ type: 'text', text: String(e.message || e) }] }); }
  });
}

export async function claudeBody() {
  const info = await bridge.mcpInfo();
  const box = h('<div data-doc="claude"></div>');
  if (!info) { box.innerHTML = '<p>The Claude connection works in the Diffuser desktop app.</p>'; return box; }
  const cmd = `claude mcp add --transport http --scope user diffuser ${info.url} --header "Authorization: Bearer ${info.token}"`;
  box.innerHTML = `<p>Claude Code can drive Diffuser: "add a spinning box with a bounce animation and save it as test.dfsr". Run this command <b>once</b> in a terminal, keep Diffuser open, then talk to <b>claude</b>.</p>
    <pre class="codebox">${esc(cmd)}</pre>
    <div class="row" style="margin:8px 0"><button data-a="copy">${icon('copy')}Copy command</button><span class="grow"></span><label><input type="checkbox" data-a="on" ${info.enabled ? 'checked' : ''}>Connection on</label></div>
    <p class="muted">Diffuser only listens on this computer (127.0.0.1, port ${info.port}) and needs the secret token above. ${info.running ? '<span class="acc">● Listening.</span>' : '<span class="warn-t">● Not listening.</span>'} ${TOOLS.length} tools: ${TOOLS.map((t) => t.name).join(', ')}.</p>`;
  K.claudeChat(box);
  $('[data-a=copy]', box).onclick = async () => { try { await navigator.clipboard.writeText(cmd); toast('Command copied.'); } catch { toast('Select the command and press Ctrl+C.', 'warn'); } };
  $('[data-a=on]', box).onchange = async (e) => { await bridge.mcpEnable(e.target.checked); toast(e.target.checked ? 'Claude connection on.' : 'Claude connection off.'); };
  return box;
}
export async function showClaude() {
  const body = await claudeBody();
  const d = openDialog(h('<div></div>'), { onKey: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d.close(); } } });
  d.card.innerHTML = '<h3>Claude Code</h3>'; d.card.appendChild(body);
  const b = h('<div class="btns"><button class="primary">Close</button></div>'); b.firstChild.onclick = () => d.close(); d.card.appendChild(b);
}
export { call as mcpCall };   // tests and plug-ins: the same tools Claude uses
