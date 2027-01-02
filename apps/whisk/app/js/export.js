// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - exports: .glb (one piece / whole library), Godot MeshLibrary (+ gdshaders that keep shader materials and idle animations), Unreal package.
// Targets decide what happens to shader materials and animations:
//   godot  : shader parts keep their .gdshader, animated parts get a vertex-shader animation (works inside a GridMap / MeshLibrary item)
//   gltf   : (glb / gltf / Blender / FBX) convertible preset shaders keep their own surface + recipe in the material extras, other shaders are baked;
//            animated parts become their own nodes with a glTF animation clip
//   unreal : like gltf but static (no clip); a Python script rebuilds the materials inside Unreal
//   flat   : (obj) everything baked into the atlas, static
import * as THREE from '../vendor/three.module.js';
import { GLTFExporter } from '../vendor/addons/GLTFExporter.js';
import { bakePiece, blendMat } from './bake.js';
import { partMatrix } from './geom.js';
import { register as registerTex, TEX, texOrDefault } from './textures.js';
import { shaderById, effectiveShader, capShader, capPart, shaderCode, convertible, bakeShaderFrame, resolveRef, PRESETS, presetDefaults, guessBindings, graphBindings } from './fx.js';
import { mainAnim, animatedParts, animGdshader, injectAnim, atlasAnimShader, threeClip } from './anim.js';
import { ctx as edCtx } from './editor.js';
import { litMesh, godotTileShader, unrealCode } from './kits/pbr.js';

export const safeName = (s) => (s || 'piece').replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '') || 'piece';
function exportTex(canvas, flipY = true) { const t = new THREE.CanvasTexture(canvas); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; t.flipY = flipY;
  if (!flipY) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
// the model's own copy of an atlas is turned over (flipY): a copy that goes beside the model has to be turned over too
const upsideDown = (c) => { const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const x = o.getContext('2d'); x.translate(0, c.height); x.scale(1, -1); x.drawImage(c, 0, 0); return o; };
const pngBlob = (canvas) => new Promise(r => canvas.toBlob(r, 'image/png'));

// ---------------- baking for a target ----------------
function bakeFxTexture(sh, part) { const r = edCtx().renderer; if (!r) return null; const fr = bakeShaderFrame(r, sh, part, 0); if (!fr) return null;
  const base = texOrDefault(part.mat.tex); const id = '__fxb_' + part.id; registerTex({ id, name: 'baked ' + sh.name, category: 'Misc', tile: base.tile, mode: base.mode, builtin: true, scope: 'temp' }, fr.canvas, null); return id; }
// export window overrides for one export: { ao, shade, ground, bakeMaterials }
export const XO = { bake: null };
export async function bakeForExport(piece, settings, progress, target = 'gltf') {
  if (XO.bake) settings = { ...settings, ...XO.bake }; const flat = target === 'flat' || !!settings.bakeMaterials;
  if (settings.lit && !flat) return { lit: true, piece, anim: null, groups: [], baked: [], target }; // tiling materials with maps: nothing to bake
  const anim = target === 'godot' || target === 'gltf' ? mainAnim(piece) : null; const animIds = anim ? animatedParts(anim) : new Set(); const bakedTex = new Map(); const baked = [];
  for (const p of piece.parts) { const sh = effectiveShader(p); if (!sh) continue;
    if (flat || (target !== 'godot' && !convertible(sh))) { const id = bakeFxTexture(sh, p); if (id) { bakedTex.set(p.id, id); baked.push(sh.name); } } }
  const res = await bakePiece(piece, settings, progress, { noBlend: target === 'flat', fx: flat ? 'none' : 'live', split: animIds.size ? animIds : null, bakedTex });
  res.piece = piece; res.anim = anim; res.baked = [...new Set(baked)]; res.target = target; return res;
}

// ---------------- materials ----------------
function atlasMat(res, name, opts) {
  let mat;
  if (opts.unlit) mat = new THREE.MeshBasicMaterial({ map: exportTex(res.atlas), name });                 // KHR_materials_unlit -> Godot "Unshaded"
  else { mat = new THREE.MeshStandardMaterial({ map: exportTex(res.atlas), roughness: 1, metalness: 0, name }); if (res.emis) { mat.emissiveMap = exportTex(res.emis); mat.emissive = new THREE.Color(1, 1, 1); } }
  if (res.smooth) for (const t of [mat.map, mat.emissiveMap]) if (t) t.magFilter = t.minFilter = THREE.LinearFilter; // smooth AO looks are not pixel art
  if (res.hasAlpha) { mat.alphaTest = 0.5; mat.side = THREE.DoubleSide; } // glTF alphaMode MASK -> Godot alpha scissor
  return mat;
}
// bindings of a shader record: { uniform: texRef }
export function shaderBindings(sh) { if (!sh) return {}; if (sh.kind === 'preset') return { ...(PRESETS[sh.preset]?.bind || {}), ...(sh.bind || {}) }; if (sh.kind === 'nodes') return graphBindings(sh.graph); return guessBindings(sh.code || '', sh.bind); }
const fxKey = (sh, part) => safeName(sh.id) + '__' + safeName(part.mat.tex || 'none');
function fxMat(sh, part, name, res) {
  const bind = shaderBindings(sh); const refs = Object.values(bind); const prim = resolveRef(refs[0] || '@part', part), sec = refs[1] ? resolveRef(refs[1], part) : null;
  const m = new THREE.MeshStandardMaterial({ map: prim ? exportTex(prim.canvas, false) : null, roughness: 1, metalness: 0, name });
  if (sec) { m.emissiveMap = exportTex(sec.canvas, false); m.emissive = new THREE.Color(1, 1, 1); }
  if (sh.kind === 'preset') m.userData.whisk_fx = JSON.stringify({ preset: sh.preset, params: { ...presetDefaults(sh.preset), ...sh.params }, name: sh.name, size: prim ? [prim.canvas.width, prim.canvas.height] : [32, 32], second: sec ? 'emission' : null });
  return m;
}
// geometry with only some groups (and optionally moved by a matrix)
function subGeometry(geo, groups, M = null) { const out = new THREE.BufferGeometry(); const names = Object.keys(geo.attributes); const data = {}; names.forEach(n => data[n] = []); const ng = []; let at = 0;
  for (const gr of groups) { for (const n of names) { const a = geo.attributes[n]; for (const x of a.array.slice(gr.start * a.itemSize, (gr.start + gr.count) * a.itemSize)) data[n].push(x); } ng.push({ start: at, count: gr.count, mat: gr.mat }); at += gr.count; }
  for (const n of names) out.setAttribute(n, new THREE.Float32BufferAttribute(data[n], geo.attributes[n].itemSize));
  if (M) { out.applyMatrix4(M); } if (ng.length > 1) ng.forEach((g, i) => out.addGroup(g.start, g.count, i)); return { geo: out, mats: ng.map(g => g.mat) }; }

// baked piece -> Object3D. opts.mode 'single' (one mesh, one surface per material: MeshLibrary) | 'nodes' (animated parts are child nodes + clip)
// returns the object; object.whisk = { clip, surfaces: [{ name, kind, part, shader }] }
export function exportMesh(res, name, opts = {}) {
  if (res.lit) { const m = litMesh(res.piece, name, false); res.geometry = m.geometry; res.stats = m.stats; return m; }
  const piece = res.piece; const groups = res.groups && res.groups.length ? res.groups : [{ key: 'static', kind: 'static', start: 0, count: res.geometry.attributes.position.count }];
  const base = atlasMat(res, name + '_mat', opts); const surfaces = []; const fxCache = new Map(); const nodes = opts.mode === 'nodes' && res.anim;
  for (const gr of groups) { let part = gr.partId && piece ? piece.parts.find(p => p.id === gr.partId) : null; const sh = part && gr.kind === 'fx' ? (gr.sub === 'cap' ? capShader(part) : effectiveShader(part)) : null; if (part && gr.sub === 'cap') part = capPart(part);
    if (gr.tex) { gr.mat = blendMat(gr.tex); continue; }
    if (gr.kind === 'static' || !part) { gr.mat = base; continue; }
    if (gr.kind === 'anim') { if (nodes) { gr.mat = base; continue; } const nm = `whisk_anim__${safeName(name)}__${safeName(part.name || part.id)}_${part.id.slice(-4)}`; const m = base.clone(); m.name = nm; gr.mat = m; surfaces.push({ name: nm, kind: 'anim', part }); continue; }
    const animated = res.anim && animatedParts(res.anim).has(part.id) && !nodes; const nm = animated ? `whisk_fxa__${safeName(name)}__${safeName(part.name || part.id)}_${part.id.slice(-4)}${gr.sub ? '_' + gr.sub : ''}` : `whisk_fx__${fxKey(sh, part)}`;
    if (!fxCache.has(nm)) { fxCache.set(nm, fxMat(sh, part, nm, res)); surfaces.push({ name: nm, kind: 'fx', part, shader: sh, animated }); } gr.mat = fxCache.get(nm); }
  if (!nodes) { const { geo, mats } = subGeometry(res.geometry, groups); const m = new THREE.Mesh(geo, mats.length > 1 ? mats : mats[0]); m.name = name; m.whisk = { surfaces, clip: null }; return m; }
  // nodes: static groups in the main mesh, each animated part its own child node at its rest transform
  const animIds = animatedParts(res.anim); const root = new THREE.Group(); root.name = name; const stat = groups.filter(g => !g.partId || !animIds.has(g.partId));
  if (stat.length) { const { geo, mats } = subGeometry(res.geometry, stat); const m = new THREE.Mesh(geo, mats.length > 1 ? mats : mats[0]); m.name = name + '_static'; root.add(m); }
  const nodeMap = new Map(); const parts = [];
  for (const pid of animIds) { const part = piece.parts.find(p => p.id === pid); const gs = groups.filter(g => g.partId === pid); if (!part || !gs.length) continue; const R = partMatrix(part);
    const { geo, mats } = subGeometry(res.geometry, gs, R.clone().invert()); const m = new THREE.Mesh(geo, mats.length > 1 ? mats : mats[0]); m.name = `${name}__${safeName(part.name || 'part')}_${pid.slice(-4)}`;
    R.decompose(m.position, m.quaternion, m.scale); root.add(m); nodeMap.set(pid, m); parts.push(part); }
  root.whisk = { surfaces, clip: parts.length ? threeClip(res.anim, parts, nodeMap) : null }; return root;
}
async function toGLB(object, clips = []) { const ex = new GLTFExporter(); return ex.parseAsync(object, { binary: true, onlyVisible: true, animations: clips.filter(Boolean) }); }
/** gives every mesh of a .glb the name of its node: Unreal names its Static Meshes after the mesh, and three.js leaves that empty */
export function nameMeshes(glb) {
  const u = new Uint8Array(glb), v = new DataView(u.buffer, u.byteOffset, u.byteLength), n = v.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(u.subarray(20, 20 + n)));
  for (const q of j.nodes || []) if (q.mesh !== undefined && q.name) j.meshes[q.mesh].name ||= q.name;
  let t = new TextEncoder().encode(JSON.stringify(j)); const len = Math.ceil(t.length / 4) * 4, rest = u.subarray(20 + n), out = new Uint8Array(20 + len + rest.length).fill(0x20), w = new DataView(out.buffer);
  out.set(u.subarray(0, 20)); out.set(t, 20); out.set(rest, 20 + len); w.setUint32(8, out.length, true); w.setUint32(12, len, true); return out.buffer;
}
export async function exportPieceGLB(piece, bakeSettings, opts, progress) {
  const res = await bakeForExport(piece, bakeSettings, progress, 'gltf'); const sc = new THREE.Scene(); const o = exportMesh(res, safeName(piece.name), { ...opts, mode: 'nodes' }); sc.add(o);
  return { glb: await toGLB(sc, [o.whisk.clip]), res };
}

// ---------------- Godot: library .glb + gdshaders + textures + MeshLibrary script ----------------
// collection -> { glb, each, count, files: [{ name, data }] (shaders/, textures/), surfaces: { matName: info }, baked: [] }
export async function exportLibraryGLB(col, opts, progress) {
  const sc = new THREE.Scene(); const used = new Set(); const pieces = col.pieces.filter(p => p.parts.length); const each = []; const SURF = {}; const files = []; const written = new Set(); const texFiles = new Map();
  const texFile = (r) => { if (!r) return null; const nm = `textures/${safeName(r.texId)}${r.emis ? '__glow' : ''}.png`; if (!texFiles.has(nm)) texFiles.set(nm, r.canvas); return nm; };
  const addFile = (name, data) => { if (written.has(name)) return; written.add(name); files.push({ name, data }); };
  for (let i = 0; i < pieces.length; i++) { const p = pieces[i]; let nm = safeName(p.name); while (used.has(nm)) nm += '_'; used.add(nm);
    const res = await bakeForExport(p, { ...col.bake, ...(p.bake || {}) }, (f) => progress((i + f) / pieces.length, p.name), 'godot'); const m = exportMesh(res, nm, { ...opts, mode: 'single' }); sc.add(m);
    for (const s of m.whisk.surfaces) { if (SURF[s.name]) continue;
      if (s.kind === 'pbr') { const r = s.recipe, file = `shaders/whisk_lit${r.leaf ? '_leaf' : r.cut ? '_cut' : ''}.gdshader`; addFile(file, godotTileShader(r.cut, r.leaf)); for (const [f, c] of Object.entries(r.files)) if (!texFiles.has('textures/' + f)) texFiles.set('textures/' + f, c);
        SURF[s.name] = { shader: file, textures: Object.fromEntries([['albedo_tex', r.albedo], ['normal_tex', r.normal], ['orm_tex', r.orm], ['emission_tex', r.emission]].filter(x => x[1]).map(([u, f]) => [u, 'textures/' + f])), values: { cell_size: r.cell, variation: r.vary * 0.34, ...(r.panes ? { pane_grid: r.panes } : {}) }, atlas: false }; continue; }
      if (s.kind === 'anim') { const file = `shaders/${s.name}.gdshader`; addFile(file, atlasAnimShader(res.anim, s.part, opts.unlit)); SURF[s.name] = { shader: file, textures: {}, atlas: true }; continue; }
      let code = shaderCode(s.shader, { unlit: opts.unlit }); if (s.animated) code = injectAnim(code, animGdshader(res.anim, s.part));
      const file = `shaders/${s.animated ? s.name : safeName(s.shader.name) + '_' + safeName(s.shader.id).slice(-5)}.gdshader`; addFile(file, code);
      const textures = {}; for (const [u, ref] of Object.entries(shaderBindings(s.shader))) { const f = texFile(resolveRef(ref, s.part)); if (f) textures[u] = f; }
      SURF[s.name] = { shader: file, textures, atlas: false }; }
    if (opts.separate) { const s1 = new THREE.Scene(); s1.add(exportMesh(res, nm, { ...opts, mode: 'single' })); each.push({ name: nm + '.glb', data: await toGLB(s1) }); } }
  for (const [nm, cv] of texFiles) files.push({ name: nm, data: await pngBlob(cv) });
  return { glb: await toGLB(sc), each, count: pieces.length, files, surfaces: SURF };
}
const gdStr = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
export function godotScript(libName, collision, surfaces = {}) {
  const n = safeName(libName); const keys = Object.keys(surfaces);
  const dict = keys.length ? '{\n' + keys.map(k => { const s = surfaces[k]; return `\t${gdStr(k)}: {"shader": ${gdStr(s.shader)}, "textures": {${Object.entries(s.textures).map(([u, f]) => `${gdStr(u)}: ${gdStr(f)}`).join(', ')}}, "values": {${Object.entries(s.values || {}).map(([u, v]) => `${gdStr(u)}: ${Array.isArray(v) ? `Vector2(${v.join(', ')})` : Number(v).toFixed(3)}`).join(', ')}}, "atlas": ${s.atlas ? 'true' : 'false'}},`; }).join('\n') + '\n}' : '{}';
  return `@tool
extends EditorScript
# Whisk -> Godot 4 MeshLibrary.
# 1. Copy the whole export folder into your project as res://whisk/ (the .glb, this script, shaders/ and textures/) and let Godot import it.
# 2. Open this script in the Script editor and run it with File > Run (Ctrl+Shift+X).
# 3. Assign the generated .meshlib to your GridMap (Inspector > Mesh Library).
# Shader materials and idle animations made in Whisk are put back on the meshes as ShaderMaterials (they keep moving inside the GridMap).
const SOURCE := "res://whisk/${n}.glb"
const TARGET := "res://whisk/${n}.meshlib"
const ADD_COLLISION := ${collision ? 'true' : 'false'}   # trimesh collision per item (good for walkable tiles)
# glTF material name -> gdshader + textures (paths relative to SOURCE's folder). "atlas" = use the baked atlas of the imported material.
const SURFACES := ${dict}

func _whisk_material(src: Material, info: Dictionary, base: String) -> Material:
	var shader: Shader = load(base.path_join(info["shader"]))
	if shader == null:
		push_warning("Whisk: missing " + info["shader"])
		return src
	var sm := ShaderMaterial.new()
	sm.shader = shader
	var tex: Dictionary = info["textures"]
	for u in tex:
		var t = load(base.path_join(tex[u]))
		if t != null:
			sm.set_shader_parameter(u, t)
	for u in info["values"]:
		sm.set_shader_parameter(u, info["values"][u])
	var bm := src as BaseMaterial3D
	if info["atlas"] and bm != null:
		sm.set_shader_parameter("albedo_tex", bm.albedo_texture)
		if bm.emission_enabled:
			sm.set_shader_parameter("emission_tex", bm.emission_texture)
	return sm

# Godot's importer makes simpler meshes for the distance (LODs) and throws leaf cards away in them: trees keep their full mesh
func _whisk_mesh(src: ArrayMesh) -> ArrayMesh:
	var leafy := false
	for s in src.get_surface_count():
		var m := src.surface_get_material(s)
		if m != null and SURFACES.has(m.resource_name) and SURFACES[m.resource_name].get("shader", "").ends_with("_leaf.gdshader"):
			leafy = true
	if not leafy:
		return src.duplicate() as ArrayMesh
	var out := ArrayMesh.new()
	for s in src.get_surface_count():
		out.add_surface_from_arrays(src.surface_get_primitive_type(s), src.surface_get_arrays(s))
		out.surface_set_material(s, src.surface_get_material(s))
	return out

func _run() -> void:
	var packed: PackedScene = load(SOURCE)
	if packed == null:
		push_error("Whisk: cannot load " + SOURCE + " (check the path at the top of this script)")
		return
	var base := SOURCE.get_base_dir()
	var root := packed.instantiate()
	var lib := MeshLibrary.new()
	var meshes: Array[Mesh] = []
	var id := 0
	for node in root.find_children("*", "MeshInstance3D", true, false):
		var mi := node as MeshInstance3D
		var mesh: Mesh = mi.mesh
		if mi.mesh is ArrayMesh and not SURFACES.is_empty():
			var am := _whisk_mesh(mi.mesh as ArrayMesh)
			for s in am.get_surface_count():
				var m := am.surface_get_material(s)
				if m != null and SURFACES.has(m.resource_name):
					am.surface_set_material(s, _whisk_material(m, SURFACES[m.resource_name], base))
			mesh = am
		lib.create_item(id)
		lib.set_item_name(id, mi.name)
		lib.set_item_mesh(id, mesh)
		lib.set_item_mesh_transform(id, Transform3D.IDENTITY)
		if ADD_COLLISION:
			lib.set_item_shapes(id, [mesh.create_trimesh_shape(), Transform3D.IDENTITY])
		meshes.append(mesh)
		id += 1
	var previews := EditorInterface.make_mesh_previews(meshes, 96)
	for i in previews.size():
		lib.set_item_preview(i, previews[i])
	var err := ResourceSaver.save(lib, TARGET)
	root.free()
	print("Whisk: saved ", id, " items to ", TARGET, " (error code ", err, ")")
`;
}
export const exportReadme = (libName, surfaces = {}) => { const n = Object.keys(surfaces).length; return `Whisk export - ${libName}
=====================================
${safeName(libName)}.glb         all pieces of the collection, one MeshInstance3D per piece (named like the piece), all at the origin.
make_meshlibrary.gd   Godot 4 EditorScript that turns the .glb into a .meshlib for GridMap (instructions inside).
${n ? `shaders/              ${n} .gdshader file(s): the shader materials and idle animations you made in Whisk.
textures/             the textures those shaders read (pixel art, keep them next to the shaders).
` : ''}
Godot import tips
- Copy the whole folder into your project as res://whisk/ (or change SOURCE at the top of the script).
- Textures are pixel art: in Project Settings > Rendering > Textures set Default Texture Filter = Nearest (the shaders already use nearest filtering).
- "Unshaded" export uses KHR_materials_unlit, so the baked shading / pixel AO is shown exactly as in Whisk.
- Shader materials and idle animations only appear after running make_meshlibrary.gd (the .glb on its own has plain textures and no movement).
- Idle animations are done in the vertex shader, so every GridMap cell plays them for free - no AnimationPlayer needed.
- GridMap: the grid size you used in Whisk (default cell 2 x 1 x 2 m, cell centred) should match GridMap.cell_size.
`; };

// ---------------- Unreal Engine package ----------------
// files: <name>.glb (static), <piece>_atlas.png (+ _glow.png), fx textures, whisk_unreal.json (material recipes), whisk_unreal_import.py
export async function exportUnreal(pieces, col, opts, progress, folder = '') {
  const sc = new THREE.Scene(); const used = new Set(); const files = []; const mats = []; const texFiles = new Map(); const baked = new Set(); const name = safeName(opts.name || col.name); const names = [];
  const texFile = (r, prefix = '') => { if (!r) return null; const nm = `${prefix}${safeName(r.texId)}${r.emis ? '_glow' : ''}.png`; if (!texFiles.has(nm)) texFiles.set(nm, r.canvas); return nm; };
  for (let i = 0; i < pieces.length; i++) { const p = pieces[i]; let nm = safeName(p.name); while (used.has(nm)) nm += '_'; used.add(nm); names.push(nm);
    const res = await bakeForExport(p, { ...col.bake, ...(p.bake || {}) }, (f) => progress((i + f) / pieces.length, p.name), 'unreal'); res.baked.forEach(b => baked.add(b));
    const m = exportMesh(res, nm, { ...opts, mode: 'single' }); sc.add(m);
    if (res.lit) { for (const { recipe: r } of m.whisk.surfaces) { if (mats.some(x => x.slot === r.name)) continue; for (const [f, c] of Object.entries(r.files)) texFiles.set(f, c); const { files: _, name: slot, ...rest } = r; mats.push({ slot, kind: 'lit', tex: r.albedo, ...rest }); } continue; }
    const atlasName = `${nm}_atlas.png`; texFiles.set(atlasName, upsideDown(res.atlas)); let glowName = null; if (res.emis && !opts.unlit) { glowName = `${nm}_glow.png`; texFiles.set(glowName, upsideDown(res.emis)); }
    mats.push({ slot: nm + '_mat', kind: 'atlas', tex: atlasName, glow: glowName, ...(res.smooth ? { smooth: true } : {}) });
    for (const s of m.whisk.surfaces) { if (s.kind !== 'fx' || mats.some(x => x.slot === s.name)) continue; const bind = shaderBindings(s.shader); const refs = Object.values(bind);
      mats.push({ slot: s.name, kind: 'fx', preset: s.shader.preset, params: { ...presetDefaults(s.shader.preset), ...s.shader.params }, name: s.shader.name, tex: texFile(resolveRef(refs[0] || '@part', s.part), 'fx_'), tex2: refs[1] ? texFile(resolveRef(refs[1], s.part), 'fx_') : null }); } }
  files.push({ name: name + '.glb', data: nameMeshes(await toGLB(sc)) });
  for (const [nm, cv] of texFiles) files.push({ name: nm, data: await pngBlob(cv) });
  files.push({ name: 'whisk_unreal.json', data: JSON.stringify({ name, unlit: !!opts.unlit && !mats.some(x => x.kind === 'lit'), materials: mats, ...(mats.some(x => x.kind === 'lit') ? { code: unrealCode() } : {}) }, null, 1) });
  files.push({ name: 'whisk_unreal_import.py', data: unrealScript(name, folder) });
  files.push({ name: 'README_UNREAL.txt', data: unrealReadme(name, [...baked]) });
  return { files, baked: [...baked], names };
}
const unrealReadme = (name, baked) => `Whisk -> Unreal Engine 5 - ${name}
=====================================
1. In Unreal: Edit > Plugins, make sure "Python Editor Script Plugin" (and "Editor Scripting Utilities") are on, restart if asked.
2. Tools > Execute Python Script... and pick whisk_unreal_import.py from this folder.
   It imports ${name}.glb into /Game/Whisk/${name}, imports the textures with pixel-art settings (Nearest filter, no mipmaps)
   and builds one Unreal material per Whisk material:
   - the baked atlas (colours + pixel AO), unlit or lit like in Whisk
   - lit materials (high-poly kit): tiling colour, normal, occlusion / roughness / metallic and glow maps, with the Voronoi scrambler as Custom nodes in world space
   - Whisk shader presets rebuilt with Unreal nodes: Scroll -> panner, Spritesheet -> flipbook maths, Glow flow / Pulse / Flicker / Colour cycle -> emissive maths, Hologram -> additive material
3. Drag the static meshes from /Game/Whisk/${name} into your level.
${baked.length ? `\nBaked (Unreal can't run these, they show their first frame): ${baked.join(', ')}\n` : ''}
Notes
- Idle animations are not carried over to Unreal: the parts come in their rest pose.
- Unreal works in centimetres and Z-up: the glTF importer converts Whisk's metres / Y-up for you.
`;
function unrealScript(name, folder) { return `# Whisk -> Unreal Engine 5: imports ${name}.glb, its textures and rebuilds the Whisk materials.
# Run inside Unreal: Tools > Execute Python Script... (needs the Python Editor Script Plugin).
import json, os
import unreal

FOLDER = r"""${folder.replace(/"/g, '')}"""
HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else FOLDER
if not os.path.exists(os.path.join(HERE, "whisk_unreal.json")):
    HERE = FOLDER
SPEC = json.load(open(os.path.join(HERE, "whisk_unreal.json"), encoding="utf-8"))
DEST = globals().get("KITCHEN_DEST") or "/Game/Whisk/" + SPEC["name"]   # Kitchen Easy Import chooses the folder
AT = unreal.AssetToolsHelpers.get_asset_tools()
MEL = unreal.MaterialEditingLibrary
EAL = unreal.EditorAssetLibrary
UNLIT = SPEC["unlit"]


def import_file(filename, dest):
    task = unreal.AssetImportTask()
    task.filename = os.path.join(HERE, filename)
    task.destination_path = dest
    task.automated = True
    task.replace_existing = True
    task.save = True
    AT.import_asset_tasks([task])
    return list(task.get_editor_property("imported_object_paths"))


TEXTURES = {}
SMOOTH = {f for m in SPEC["materials"] if m.get("smooth") for f in (m["tex"], m["glow"])}  # smooth AO looks: bilinear
def texture(filename, data=None):
    if not filename:
        return None
    if filename in TEXTURES:
        return TEXTURES[filename]
    paths = import_file(filename, DEST + "/Textures")
    tex = EAL.load_asset(paths[0]) if paths else None
    if tex:
        if data:  # maps of a lit material: mipmaps and smooth filtering; normal and orm maps are plain numbers, not colours
            if data != "color":
                tex.set_editor_property("srgb", False)
                tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP if data == "normal" else unreal.TextureCompressionSettings.TC_MASKS)
                tex.set_editor_property("flip_green_channel", data == "normal")
            EAL.save_loaded_asset(tex)
            TEXTURES[filename] = tex
            return tex
        tex.set_editor_property("filter", unreal.TextureFilter.TF_BILINEAR if filename in SMOOTH else unreal.TextureFilter.TF_NEAREST)
        tex.set_editor_property("mip_gen_settings", unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
        tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_EDITOR_ICON)  # every pixel keeps its colour
        tex.set_editor_property("lod_group", unreal.TextureGroup.TEXTUREGROUP_PIXELS2D)
        EAL.save_loaded_asset(tex)
    TEXTURES[filename] = tex
    return tex


def new_material(name):
    path = DEST + "/Materials/M_" + name
    if EAL.does_asset_exist(path):  # the same asset with new contents: what already uses it keeps working
        mat = EAL.load_asset(path)
        MEL.delete_all_material_expressions(mat)
        for key, value in (("shading_model", unreal.MaterialShadingModel.MSM_DEFAULT_LIT), ("blend_mode", unreal.BlendMode.BLEND_OPAQUE), ("two_sided", False)):
            mat.set_editor_property(key, value)
        return mat
    return AT.create_asset("M_" + name, DEST + "/Materials", unreal.Material, unreal.MaterialFactoryNew())


def node(mat, cls, x, y):
    return MEL.create_material_expression(mat, cls, x, y)


def sample(mat, tex, x, y, uv=None):
    s = node(mat, unreal.MaterialExpressionTextureSample, x, y)
    if tex is not None:
        s.set_editor_property("texture", tex)
    if uv is not None:
        MEL.connect_material_expressions(uv, "", s, "UVs")
    return s


def custom(mat, code, inputs, out_type, x, y):
    c = node(mat, unreal.MaterialExpressionCustom, x, y)
    c.set_editor_property("code", code)
    c.set_editor_property("output_type", out_type)
    ins = []
    for n in inputs:
        ci = unreal.CustomInput()
        ci.set_editor_property("input_name", n)
        ins.append(ci)
    c.set_editor_property("inputs", ins)
    return c


def out(mat, expr, pin, emissive_too=False):
    if UNLIT:
        MEL.connect_material_property(expr, pin, unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    else:
        MEL.connect_material_property(expr, pin, unreal.MaterialProperty.MP_BASE_COLOR)
        if emissive_too:
            MEL.connect_material_property(expr, pin, unreal.MaterialProperty.MP_EMISSIVE_COLOR)


def f(v):
    return "%.6f" % float(v)


def build_lit(mat, m):
    P = unreal.MaterialProperty
    F1, F3, F4 = unreal.CustomMaterialOutputType.CMOT_FLOAT1, unreal.CustomMaterialOutputType.CMOT_FLOAT3, unreal.CustomMaterialOutputType.CMOT_FLOAT4
    uv = node(mat, unreal.MaterialExpressionTextureCoordinate, -1500, 0)
    wp = node(mat, unreal.MaterialExpressionWorldPosition, -1700, 300)
    cell, w, uvs = float(m["cell"]), None, [uv]
    if cell > 0:
        size = node(mat, unreal.MaterialExpressionScalarParameter, -1700, 450)
        size.set_editor_property("parameter_name", "CellSize")
        size.set_editor_property("default_value", cell)
        off = custom(mat, SPEC["code"]["cells"], ["P", "Cell"], F4, -1450, 300)
        w = custom(mat, SPEC["code"]["weight"], ["P", "Cell"], F1, -1450, 500)
        for n in (off, w):
            MEL.connect_material_expressions(wp, "", n, "P"); MEL.connect_material_expressions(size, "", n, "Cell")
        uvs = []
        for part in ("xy", "zw"):
            a = custom(mat, "return UV + O.%s;" % part, ["UV", "O"], unreal.CustomMaterialOutputType.CMOT_FLOAT2, -1150, 0 if part == "xy" else 150)
            MEL.connect_material_expressions(uv, "", a, "UV"); MEL.connect_material_expressions(off, "", a, "O")
            uvs.append(a)
    if m.get("panes"):  # curtain wall: every floor shifted by whole panes
        a = custom(mat, SPEC["code"]["panes"].replace("N)", "float2(%d, %d))" % tuple(m["panes"])), ["UV", "P"], unreal.CustomMaterialOutputType.CMOT_FLOAT2, -1150, 0)
        MEL.connect_material_expressions(uv, "", a, "UV"); MEL.connect_material_expressions(node(mat, unreal.MaterialExpressionObjectPositionWS, -1700, 600), "", a, "P")
        uvs = [a]
    ddx, ddy = node(mat, unreal.MaterialExpressionDDX, -1150, 600), node(mat, unreal.MaterialExpressionDDY, -1150, 700)
    MEL.connect_material_expressions(uv, "", ddx, ""); MEL.connect_material_expressions(uv, "", ddy, "")

    def tap(filename, data, y):
        tex, taps = texture(filename, data), []
        for i, c in enumerate(uvs):
            s = sample(mat, tex, -800, y + i * 120, c)
            s.set_editor_property("sampler_type", {"color": unreal.MaterialSamplerType.SAMPLERTYPE_COLOR, "normal": unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL, "orm": unreal.MaterialSamplerType.SAMPLERTYPE_MASKS}[data])
            if w is not None or m.get("panes"):  # the shifted UVs jump at cell borders: use the slope of the plain UVs, or thin lines show up
                s.set_editor_property("mip_value_mode", unreal.TextureMipValueMode.TMVM_DERIVATIVE)
                MEL.connect_material_expressions(ddx, "", s, "DDX(UVs)"); MEL.connect_material_expressions(ddy, "", s, "DDY(UVs)")
            taps.append(s)
        if w is None:
            return taps[0], "RGB"
        l = node(mat, unreal.MaterialExpressionLinearInterpolate, -450, y)
        MEL.connect_material_expressions(taps[1], "RGB", l, "A"); MEL.connect_material_expressions(taps[0], "RGB", l, "B"); MEL.connect_material_expressions(w, "", l, "Alpha")
        return l, ""

    col, col_pin = tap(m["albedo"], "color", -300)
    orm, orm_pin = tap(m["orm"], "orm", 300)
    nor, nor_pin = tap(m["normal"], "normal", 0)
    MEL.connect_material_property(nor, nor_pin, P.MP_NORMAL)
    v = None
    if m["vary"]:
        v = custom(mat, SPEC["code"]["vary"], ["P"], F1, -450, 800)
        MEL.connect_material_expressions(wp, "", v, "P")
    c = custom(mat, "return C * (1.0 + V * 0.34);" if v else "return C;", ["C"] + (["V"] if v else []), F3, -150, -300)
    MEL.connect_material_expressions(col, col_pin, c, "C")
    MEL.connect_material_property(c, "", P.MP_BASE_COLOR)
    for i, (code, prop) in enumerate((("return M.r;", P.MP_AMBIENT_OCCLUSION), ("return clamp(M.g + V * 0.17, 0.04, 1.0);" if v else "return M.g;", P.MP_ROUGHNESS), ("return M.b;", P.MP_METALLIC))):
        use_v = v is not None and i == 1
        s = custom(mat, code, ["M"] + (["V"] if use_v else []), F1, -150, 200 + i * 120)
        MEL.connect_material_expressions(orm, orm_pin, s, "M")
        if use_v:
            MEL.connect_material_expressions(v, "", s, "V")
        MEL.connect_material_property(s, "", prop)
    if v is not None:
        MEL.connect_material_expressions(v, "", c, "V")
    if m["emission"]:
        MEL.connect_material_property(sample(mat, texture(m["emission"], "color"), -450, 1000, uvs[0]), "RGB", P.MP_EMISSIVE_COLOR)
    if m["cut"]:
        mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
        mat.set_editor_property("two_sided", not m.get("leaf"))
        MEL.connect_material_property(sample(mat, texture(m["albedo"], "color"), -450, 1200, uv), "A", P.MP_OPACITY_MASK)
    MEL.recompile_material(mat)
    EAL.save_loaded_asset(mat)
    return mat


def build(m):
    mat = new_material(m["slot"])
    if m["kind"] == "lit":
        return build_lit(mat, m)
    if UNLIT:
        mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    uv = node(mat, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    time = node(mat, unreal.MaterialExpressionTime, -1100, 200)
    base = texture(m.get("tex"))
    second = texture(m.get("tex2") or m.get("glow"))
    p = m.get("params", {})
    kind = m.get("preset") if m["kind"] == "fx" else "atlas"
    if kind == "atlas":
        s = sample(mat, base, -400, 0)
        out(mat, s, "RGB")
        if second is not None and not UNLIT:
            g = sample(mat, second, -400, 300)
            MEL.connect_material_property(g, "RGB", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    elif kind == "scroll":
        d = {"up": (0, -1), "down": (0, 1), "left": (1, 0), "right": (-1, 0)}[p.get("dir", "up")]
        size = 32.0
        code = "float2 o = float2(%s, %s) * %s * Time; %s return UV + o;" % (f(d[0]), f(d[1]), f(p.get("speed", 0.5)), "o = floor(o * %s) / %s;" % (f(size), f(size)) if p.get("pixel", True) else "")
        c = custom(mat, code, ["UV", "Time"], unreal.CustomMaterialOutputType.CMOT_FLOAT2, -700, 0)
        MEL.connect_material_expressions(uv, "", c, "UV"); MEL.connect_material_expressions(time, "", c, "Time")
        s = sample(mat, base, -400, 0, c)
        out(mat, s, "RGB")
        if second is not None:
            g = sample(mat, second, -400, 300, c)
            MEL.connect_material_property(g, "RGB", unreal.MaterialProperty.MP_EMISSIVE_COLOR) if not UNLIT else None
    elif kind == "spritesheet":
        cols, rows, frames = int(p.get("cols", 4)), int(p.get("rows", 1)), int(p.get("frames", 0))
        count = frames if frames > 0 else cols * rows
        code = ("float c = %d; float fr = floor(Time * %s);" % (count, f(p.get("fps", 8))) +
                ("float c2 = c * 2 - 2; fr = fmod(fr, max(c2, 1)); fr = fr >= c ? c2 - fr : fr;" if p.get("pingpong") else "fr = fmod(fr, c);") +
                " float cx = fmod(fr, %d); float cy = floor(fr / %d); return (frac(UV) + float2(cx, cy)) * float2(1.0 / %d, 1.0 / %d);" % (cols, cols, cols, rows))
        c = custom(mat, code, ["UV", "Time"], unreal.CustomMaterialOutputType.CMOT_FLOAT2, -700, 0)
        MEL.connect_material_expressions(uv, "", c, "UV"); MEL.connect_material_expressions(time, "", c, "Time")
        s = sample(mat, base, -400, 0, c)
        out(mat, s, "RGB")
    elif kind in ("glowflow", "pulse", "flicker", "huecycle"):
        wp = node(mat, unreal.MaterialExpressionWorldPosition, -1100, 400)
        if kind == "glowflow":
            dirs = {"up": (0, 1, 0), "down": (0, -1, 0), "x": (1, 0, 0), "z": (0, 0, 1), "diag": (0.5, 1, 0.3)}
            dx, dy, dz = dirs[p.get("dir", "up")]
            steps = int(p.get("steps", 3))
            code = ("float3 q = float3(WP.x, WP.z, -WP.y) / 100.0; q = floor(q / 0.0625) * 0.0625;"   # Unreal cm / Z-up -> Whisk metres / Y-up
                    " float d = dot(q, normalize(float3(%s, %s, %s))) - Time * %s;" % (f(dx), f(dy), f(dz), f(p.get("speed", 1.2))) +
                    " float k = abs(frac(d / %s) - 0.5) * %s; float w = 1.0 - smoothstep(0.0, %s, k);" % (f(p.get("spacing", 3)), f(p.get("spacing", 3)), f(p.get("width", 0.6))) +
                    (" w = floor(w * %d + 0.5) / %d;" % (steps, steps) if steps > 0 else "") +
                    " float fl = 1.0 - %s * frac(sin(floor(Time * 14.0) * 12.9898) * 43758.5453);" % f(p.get("flicker", 0.1)) +
                    " return (%s + %s * w) * fl;" % (f(p.get("base", 0.55)), f(p.get("wave", 1.4))))
        elif kind == "pulse":
            steps = int(p.get("steps", 4))
            code = ("float s = 0.5 + 0.5 * sin(Time * 6.2831853 / %s);" % f(p.get("period", 2)) + (" s = floor(s * %d + 0.5) / %d;" % (steps, steps) if steps > 0 else "") +
                    " return lerp(%s, %s, s);" % (f(p.get("min", 0.35)), f(p.get("max", 1.4))))
        elif kind == "flicker":
            code = "float on = step(%s, frac(sin(floor(Time * %s) * 12.9898) * 43758.5453)); return lerp(%s, 1.0, on);" % (f(p.get("chance", 0.12)), f(p.get("rate", 9)), f(p.get("off", 0.15)))
        else:
            code = "return frac(Time / %s);" % f(p.get("period", 6))
        c = custom(mat, code, ["WP", "Time"], unreal.CustomMaterialOutputType.CMOT_FLOAT1, -700, 300)
        MEL.connect_material_expressions(wp, "", c, "WP"); MEL.connect_material_expressions(time, "", c, "Time")
        s = sample(mat, base, -400, 0)
        g = sample(mat, second, -400, 250) if second is not None else None
        if kind == "huecycle":
            hc = custom(mat, "float3 k = float3(0.57735, 0.57735, 0.57735); float a = H * 6.2831853; float ca = cos(a);"
                        " float3 r = saturate(C * ca + cross(k, C) * sin(a) + k * dot(k, C) * (1.0 - ca));"
                        " float m = %s ? 1.0 : (max(G.r, max(G.g, G.b)) > 0.02 ? 1.0 : 0.0); return lerp(C, r, m);" % ("true" if p.get("whole") else "false"),
                        ["C", "H", "G"], unreal.CustomMaterialOutputType.CMOT_FLOAT3, -150, 0)
            MEL.connect_material_expressions(s, "RGB", hc, "C"); MEL.connect_material_expressions(c, "", hc, "H")
            if g is not None:
                MEL.connect_material_expressions(g, "RGB", hc, "G")
            out(mat, hc, "")
        else:
            col = p.get("color", "#40f0ff") if kind == "glowflow" else None
            glow = g
            if col and p.get("tint", True):
                cc = node(mat, unreal.MaterialExpressionConstant3Vector, -400, 500)
                cc.set_editor_property("constant", unreal.LinearColor(int(col[1:3], 16) / 255.0, int(col[3:5], 16) / 255.0, int(col[5:7], 16) / 255.0, 1.0))
                mask = node(mat, unreal.MaterialExpressionComponentMask, -250, 250); mask.set_editor_property("r", True)
                MEL.connect_material_expressions(g, "RGB", mask, "") if g is not None else None
                glow = node(mat, unreal.MaterialExpressionMultiply, -150, 400)
                MEL.connect_material_expressions(cc, "", glow, "A"); MEL.connect_material_expressions(mask, "", glow, "B")
            lit = node(mat, unreal.MaterialExpressionMultiply, 0, 300)
            if glow is not None:
                MEL.connect_material_expressions(glow, "RGB" if glow is g else "", lit, "A")
            MEL.connect_material_expressions(c, "", lit, "B")
            add = node(mat, unreal.MaterialExpressionAdd, 150, 100)
            MEL.connect_material_expressions(s, "RGB", add, "A"); MEL.connect_material_expressions(lit, "", add, "B")
            if UNLIT:
                MEL.connect_material_property(add, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
            else:
                MEL.connect_material_property(s, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
                MEL.connect_material_property(lit, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    elif kind == "hologram":
        mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
        mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
        mat.set_editor_property("two_sided", True)
        col = p.get("color", "#3ee8ff")
        wp = node(mat, unreal.MaterialExpressionWorldPosition, -1100, 400)
        fr = node(mat, unreal.MaterialExpressionFresnel, -700, 500)
        code = ("float line = %s > 0 ? step(0.5, frac(WP.z / 100.0 * %s - Time * %s)) : 1.0;" % (f(p.get("lines", 8)), f(p.get("lines", 8)), f(p.get("speed", 0.6))) +
                " float3 c = float3(%s, %s, %s); float3 t = lerp(c, Tex * c * 1.6, %s);" % (f(int(col[1:3], 16) / 255.0), f(int(col[3:5], 16) / 255.0), f(int(col[5:7], 16) / 255.0), f(p.get("texmix", 0.7))) +
                " return (t * (0.55 + 0.45 * line) + c * Rim * %s) * %s;" % (f(p.get("rim", 1.2)), f(p.get("opacity", 0.6))))
        s = sample(mat, base, -700, 0)
        c = custom(mat, code, ["WP", "Time", "Tex", "Rim"], unreal.CustomMaterialOutputType.CMOT_FLOAT3, -350, 200)
        MEL.connect_material_expressions(wp, "", c, "WP"); MEL.connect_material_expressions(time, "", c, "Time")
        MEL.connect_material_expressions(s, "RGB", c, "Tex"); MEL.connect_material_expressions(fr, "", c, "Rim")
        MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(mat)
    EAL.save_loaded_asset(mat)
    return mat


def main():
    with unreal.ScopedSlowTask(3, "Whisk import") as task:
        task.make_dialog(True)
        task.enter_progress_frame(1, "Importing meshes")
        meshes = [p for p in import_file(SPEC["name"] + ".glb", DEST) if p]
        task.enter_progress_frame(1, "Building materials")
        built = {m["slot"]: build(m) for m in SPEC["materials"]}
        task.enter_progress_frame(1, "Assigning materials")
        for path in EAL.list_assets(DEST, recursive=True, include_folder=False):
            asset = EAL.load_asset(path)
            if not isinstance(asset, unreal.StaticMesh):
                continue
            slots = asset.get_editor_property("static_materials")
            for i, sm in enumerate(slots):
                names = [str(sm.get_editor_property("material_slot_name")), str(sm.get_editor_property("imported_material_slot_name"))]
                mi = sm.get_editor_property("material_interface")
                if mi:
                    names.append(mi.get_name())
                fits = [s for s in built if s in names] or sorted((s for s in built if any(s in n for n in names)), key=len, reverse=True)  # "big_door_mat" is not "door_mat"
                if fits:
                    asset.set_material(i, built[fits[0]])
            EAL.save_loaded_asset(asset)
    unreal.log("Whisk: imported %s into %s" % (SPEC["name"], DEST))


main()
`; }

// Level Tester -> one .glb: every used piece is baked once, every cell is an instance of it (glTF shares the mesh data)
export async function exportLevelGLB(col, L, cell, progress = () => {}) {
  const all = Object.entries(L.cells).flatMap(([k, c]) => (c.u ? [[k, c.u], [k, c]] : [[k, c]])), used = [...new Set(all.map(([, c]) => c.p).filter(Boolean))].map(id => col.pieces.find(p => p.id === id)).filter(p => p && p.parts.length); if (!used.length) throw new Error('The level is empty');
  const meshes = new Map(); const names = new Set();
  for (let i = 0; i < used.length; i++) { const p = used[i]; let nm = safeName(p.name); while (names.has(nm)) nm += '_'; names.add(nm);
    const res = await bakeForExport(p, { ...col.bake, ...(p.bake || {}) }, (f) => progress((i + f) / used.length, p.name), 'gltf'); meshes.set(p.id, exportMesh(res, nm, { mode: 'single', unlit: true })); }
  const sc = new THREE.Scene(); const root = new THREE.Group(); root.name = safeName(L.name || 'level'); sc.add(root); let n = 0;
  for (const [k, c] of all) { const m = meshes.get(c.p); if (!m) continue; const [x, y, z] = k.split(',').map(Number); const o = m.clone(); o.name = `${m.name}_${x}_${y}_${z}`;
    o.position.set((x + 0.5) * cell[0], y * cell[1], (z + 0.5) * cell[2]); o.rotation.y = (c.r || 0) * Math.PI / 2; root.add(o); n++; }
  return { glb: await toGLB(sc), count: n, pieces: used.length };
}
