// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The document: one plain JSON object (P.doc), the only source of truth.
// Serialisable, undoable by snapshot (guide §9). Asset bytes live beside it in
// P.blobs so snapshots stay small and undo never copies meshes.
import { uid } from './ui.js';
import { bus, S, APP } from './state.js';
import { defaultGasProps } from './gas.js';
import { defaultLiquidProps, INFLOW_DEFAULTS, OUTFLOW_DEFAULTS } from './liquid.js';
import { defaultParticleProps } from './particles.js';
import { defaultScatterProps } from './scatterprops.js';

export const FORMAT = 'diffuser-project', FORMAT_VERSION = 1;

// Node types follow Godot's names 1:1, so a scene reads the same in both programs.
export const NODE_TYPES = {
  Node3D: { label: 'Node3D', icon: 'move-3d', cls: 'ic-node', tip: 'An empty 3D node: use it to group and move other nodes together.' },
  MeshInstance3D: { label: 'MeshInstance3D', icon: 'box', cls: 'ic-mesh', tip: 'A 3D shape with a material.' },
  Instance: { label: 'Instanced scene', icon: 'package', cls: 'ic-scene', tip: 'A model or scene imported from a file (.blend, .wsk, .glb…).' },
  Camera3D: { label: 'Camera3D', icon: 'video', cls: 'ic-cam', tip: 'A camera. The current one is used for renders and the camera view (Numpad 0).' },
  DirectionalLight3D: { label: 'DirectionalLight3D', icon: 'sun', cls: 'ic-light', tip: 'Sunlight: parallel rays from one direction.' },
  OmniLight3D: { label: 'OmniLight3D', icon: 'lightbulb', cls: 'ic-light', tip: 'A light bulb that shines in every direction.' },
  SpotLight3D: { label: 'SpotLight3D', icon: 'flashlight', cls: 'ic-light', tip: 'A cone of light, like a torch.' },
  AreaLight3D: { label: 'AreaLight3D', icon: 'square', cls: 'ic-light', tip: 'A glowing rectangle (soft box, window, screen): soft light and soft shadows from one side. Unreal: Rect Light; Blender: Area light; Godot has none, so it becomes a soft SpotLight3D.' },
  GPUParticles3D: { label: 'GPUParticles3D', icon: 'sparkles', cls: 'ic-fx', tip: 'A particle effect, exactly like Godot\'s GPUParticles3D with a ParticleProcessMaterial.' },
  GasVolume3D: { label: 'GasVolume3D', icon: 'flame', cls: 'ic-fx', tip: 'Smoke or fire simulated in a box of cells (like Houdini Pyro or Blender smoke). Baked into frames for export.' },
  FluidDomain3D: { label: 'FluidDomain3D', icon: 'droplets', cls: 'ic-liquid', tip: 'A liquid simulation (FLIP, like Blender\'s Mantaflow or Houdini FLIP): the box the liquid lives in, its preset, physics and look. Previews live; bake it for smooth meshes.' },
  FluidInflow3D: { label: 'FluidInflow3D', icon: 'droplet', cls: 'ic-liquid', tip: 'Where liquid comes from: pours continuously along its arrow (Inflow) or fills its shape once at the start (Fill).' },
  FluidOutflow3D: { label: 'FluidOutflow3D', icon: 'circle-arrow-down', cls: 'ic-force', tip: 'A drain: liquid entering its shape is removed.' },
  GPUParticlesAttractorSphere3D: { label: 'GPUParticlesAttractorSphere3D', icon: 'magnet', cls: 'ic-force', tip: 'Pulls (or pushes, with negative strength) particles inside a sphere.' },
  GPUParticlesAttractorBox3D: { label: 'GPUParticlesAttractorBox3D', icon: 'magnet', cls: 'ic-force', tip: 'Pulls (or pushes) particles inside a box.' },
  GPUParticlesCollisionSphere3D: { label: 'GPUParticlesCollisionSphere3D', icon: 'shield', cls: 'ic-force', tip: 'Particles bounce off (or vanish on) a sphere.' },
  GPUParticlesCollisionBox3D: { label: 'GPUParticlesCollisionBox3D', icon: 'shield', cls: 'ic-force', tip: 'Particles bounce off (or vanish on) a box.' },
  GPUParticlesCollisionHeightField3D: { label: 'GPUParticlesCollisionHeightField3D', icon: 'shield', cls: 'ic-force', tip: 'A floor for particles: they bounce off its top (flat in this version).' },
  Scatter3D: { label: 'Scatter3D', icon: 'trees', cls: 'ic-scatter', tip: 'Grass, plants, trees, rocks or your own models spread over surfaces: everywhere, or where you paint them. Godot: MultiMeshInstance3D.' },
  Wind3D: { label: 'Wind3D', icon: 'wind', cls: 'ic-force', tip: 'Wind for liquids, cloth, hair and fur, blowing along its arrow (-Z), everywhere or inside a box. Godot: an Area3D with wind (soft bodies feel it); its effect on liquids, and on everything in Blender, Unreal, Houdini and glTF, is baked into the motion.' },
};
// the engine a project is built for (chosen on the start window and in the Inspector's Project section)
export const TARGETS = {
  godot: { label: 'Godot 4', short: 'Godot', tip: 'Particles, shaders and animations export 1:1 (GPUParticles3D, .gdshader, AnimationPlayer).' },
  unreal: { label: 'Unreal Engine 5', short: 'Unreal', tip: 'Particles come over as live Niagara systems (from a template you build once) or Geometry Caches (Alembic), Godot shaders as Unreal materials, gas as Sparse Volume Textures, materials as Unreal materials and the World as a Post Process Volume; anything without an equivalent is flagged as you build.' },
  blender: { label: 'Blender', short: 'Blender', tip: 'Particles and simulations are baked into caches and meshes; shaders become Principled BSDF node trees.' },
};
// Godot primitive meshes with Godot's own default sizes.
export const MESHES = {
  BoxMesh: { label: 'Box', icon: 'box', params: { size: [1, 1, 1] } },
  SphereMesh: { label: 'Sphere', icon: 'circle', params: { radius: 0.5, height: 1, radial_segments: 64, rings: 32 } },
  CylinderMesh: { label: 'Cylinder', icon: 'cylinder', params: { top_radius: 0.5, bottom_radius: 0.5, height: 2, radial_segments: 64 } },
  CapsuleMesh: { label: 'Capsule', icon: 'pill', params: { radius: 0.5, height: 2, radial_segments: 64 } },
  PlaneMesh: { label: 'Plane', icon: 'square', params: { size: [2, 2], subdivide_width: 0, subdivide_depth: 0 } },
  TextMesh: { label: 'Text', icon: 'type', params: { text: 'Text', font: 'Inter-700', size: 0.6, depth: 0.15, bevel: 0.01, align: 'center', letter_spacing: 0, line_spacing: 1, curve: 8 } },
  PrismMesh: { label: 'Prism', icon: 'triangle', params: { left_to_right: 0.5, size: [1, 1, 1] } },
  TorusMesh: { label: 'Torus', icon: 'torus', params: { inner_radius: 0.5, outer_radius: 1, rings: 64, ring_segments: 32 } },
};

export function defaultProps(type, opts = {}) {
  switch (type) {
    case 'MeshInstance3D': {
      const m = opts.mesh || 'BoxMesh';
      return { mesh: { type: m, ...JSON.parse(JSON.stringify(MESHES[m].params)) }, material: { albedo: '#ffffff', metallic: 0, roughness: 1, emission: '#000000', emission_energy: 1 } };
    }
    case 'Instance': return { asset: opts.asset, piece: opts.piece ?? null, clip: '__auto', clip_speed: 1, clip_loop: true };
    case 'Camera3D': return { fov: 75, near: 0.05, far: 4000, current: true, dof: false, focus_distance: 5, f_stop: 2.8, focus_node: null, dof_near_transition: 0, dof_far_transition: 0 };
    case 'DirectionalLight3D': return { color: '#ffffff', energy: 1, shadow: false };
    case 'OmniLight3D': return { color: '#ffffff', energy: 1, range: 5 };
    case 'SpotLight3D': return { color: '#ffffff', energy: 1, range: 5, angle: 45 };
    case 'AreaLight3D': return { color: '#ffffff', energy: 1, width: 1, height: 1 };
    case 'GPUParticles3D': { const p = defaultParticleProps(opts.preset || 'sparks'); p.graph = defaultParticleGraph(p); return p; }
    case 'GasVolume3D': return defaultGasProps(opts.preset || 'campfire');
    case 'FluidDomain3D': return defaultLiquidProps(opts.preset || 'water');
    case 'FluidInflow3D': return { ...JSON.parse(JSON.stringify(INFLOW_DEFAULTS)), ...(opts.inflow || {}) };
    case 'FluidOutflow3D': return JSON.parse(JSON.stringify(OUTFLOW_DEFAULTS));
    case 'GPUParticlesAttractorSphere3D': return { strength: 1, attenuation: 1, directionality: 0, radius: 1 };
    case 'GPUParticlesAttractorBox3D': return { strength: 1, attenuation: 1, directionality: 0, size: [2, 2, 2] };
    case 'GPUParticlesCollisionSphere3D': return { radius: 1 };
    case 'GPUParticlesCollisionBox3D': return { size: [2, 2, 2] };
    case 'GPUParticlesCollisionHeightField3D': return { size: [10, 2, 10] };
    case 'Scatter3D': return defaultScatterProps(opts.scatter);
    case 'Wind3D': return { strength: 5, turbulence: 0.5, shape: 'everywhere', size: [6, 6, 6] };
    default: return {};
  }
}

export function emptyDoc(name = 'untitled') {
  return {
    format: FORMAT, version: FORMAT_VERSION, app: APP.name, name,
    scene: { root: 'root', nodes: { root: { id: 'root', name: 'Scene', type: 'Node3D', parent: null, children: [], pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1], visible: true, props: {} } } },
    assets: {},
    animations: [],
    player: { autoplay: null, current: null },
    target: 'godot',
    world: { glow: true, glow_intensity: 0.8, glow_threshold: 1.0, glow_radius: 0.4, background: 'color', bg: '#3a3a3a', sky_top: '#5b7fae', sky_horizon: '#b9c6d6', ambient: '#ffffff', ambient_energy: 0.4, tonemap: 'aces', exposure: 1 },
    // Reserved for later milestones (node graphs, particles, shaders, bake, export,
    // Houdini interchange, video render). Kept empty now so older readers keep them.
    graphs: [], particles: [], shaders: [], bake: { fps: 30, length: 0, items: {} }, export: {}, interchange: {},
    // colliders: visible meshes block liquids and gas unless their Collider is Off
    physics: { auto_colliders: true }, sprites: {},
    render: { engine: 'path', quality: 'preview', width: 1920, height: 1080, scale: 100, samples: 64, bounces: 5, transmissive: 6, denoise: 'ai', transparent: false, camera: 'current', time_limit: 0, persistent: true, filter_glossy: 0.5, viewport: 'balanced' },
    view: null,
  };
}

export const P = { doc: emptyDoc(), blobs: new Map(), bakes: new Map(), file: null, dirty: false, savedAt: 0 };
export const nodes = () => P.doc.scene.nodes;
export const node = (id) => P.doc.scene.nodes[id];
export const root = () => node(P.doc.scene.root);
export const animById = (id) => P.doc.animations.find((a) => a.id === id);
export const currentAnim = () => animById(S.anim) || null;

// ---------- undo / redo (about 80 steps) ----------
const undoStack = [], redoStack = [];
const MAX_UNDO = 80;
const snap = () => JSON.stringify(P.doc);
export function checkpoint() {
  undoStack.push(snap()); if (undoStack.length > MAX_UNDO) undoStack.shift();
  redoStack.length = 0;
}
export function markDirty(what = 'doc') { P.dirty = true; bus.emit('dirty'); bus.emit(what === 'doc' ? 'doc' : what); if (what !== 'doc') bus.emit('doc-soft'); }
function restore(s) {
  P.doc = JSON.parse(s);
  S.sel = S.sel.filter((id) => node(id));
  if (!animById(S.anim)) S.anim = P.doc.animations[0]?.id || null;
  S.keySel = [];
  P.dirty = true; bus.emit('dirty'); bus.emit('doc'); bus.emit('sel');
}
export function undo() { if (!undoStack.length) return false; redoStack.push(snap()); restore(undoStack.pop()); return true; }
export function redo() { if (!redoStack.length) return false; undoStack.push(snap()); restore(redoStack.pop()); return true; }
export function clearUndo() { undoStack.length = 0; redoStack.length = 0; }
export const canUndo = () => undoStack.length > 0, canRedo = () => redoStack.length > 0;

// ---------- scene helpers ----------
export function uniqueName(base, parentId) {
  const sib = new Set((node(parentId)?.children || []).map((c) => node(c)?.name));
  if (!sib.has(base)) return base;
  let i = 2; while (sib.has(base + i)) i++; return base + i;
}
export function addNode(type, { parent = P.doc.scene.root, name, pos, rot, scl, props, opts } = {}) {
  const id = uid('n');
  const n = { id, name: uniqueName(name || (type === 'MeshInstance3D' ? MESHES[opts?.mesh || 'BoxMesh'].label : NODE_TYPES[type].label), parent), type, parent, children: [], pos: pos || [0, 0, 0], rot: rot || [0, 0, 0], scl: scl || [1, 1, 1], visible: true, props: props || defaultProps(type, opts) };
  P.doc.scene.nodes[id] = n;
  node(parent).children.push(id);
  return n;
}
export function isAncestor(a, b) { for (let n = node(b); n; n = node(n.parent)) if (n.id === a) return true; return false; }
export function deleteNodes(ids) {
  const kill = new Set();
  const walk = (id) => { if (kill.has(id) || id === P.doc.scene.root) return; kill.add(id); node(id)?.children.forEach(walk); };
  ids.forEach(walk);
  for (const id of kill) {
    const n = node(id); if (!n) continue;
    const p = node(n.parent); if (p && !kill.has(p.id)) p.children = p.children.filter((c) => c !== id);
    delete P.doc.scene.nodes[id];
  }
  // tracks that pointed at deleted nodes go too (Godot would show them red; we keep the file clean)
  for (const a of P.doc.animations) a.tracks = a.tracks.filter((t) => !kill.has(t.node));
  S.sel = S.sel.filter((id) => !kill.has(id));
  return kill.size;
}
export function reparent(id, newParent, index = -1) {
  const n = node(id); if (!n || id === newParent || isAncestor(id, newParent)) return false;
  const old = node(n.parent); old.children = old.children.filter((c) => c !== id);
  const p = node(newParent); n.parent = newParent;
  if (index < 0 || index > p.children.length) p.children.push(id); else p.children.splice(index, 0, id);
  return true;
}
export function duplicateNodes(ids) {
  const out = [], map = new Map();
  const copy = (id, parent) => {
    const src = node(id);
    const n = JSON.parse(JSON.stringify(src)); n.id = uid('n'); n.parent = parent; n.children = [];
    if (parent === src.parent) n.name = uniqueName(src.name.replace(/\d+$/, '') || src.name, parent);
    P.doc.scene.nodes[n.id] = n; node(parent).children.push(n.id); map.set(id, n.id);
    src.children.forEach((c) => copy(c, n.id));
    return n.id;
  };
  for (const id of ids) if (id !== P.doc.scene.root && !ids.some((o) => o !== id && isAncestor(o, id))) out.push(copy(id, node(id).parent));
  for (const id of map.values()) for (const b of node(id).props?.booleans || []) if (map.has(b.id)) b.id = map.get(b.id);   // a carving copied with its surface cuts the copy
  for (const id of map.values()) { const p = node(id); if (p.type === 'Scatter3D') { p.props.surfaces = p.props.surfaces.map((s) => map.get(s) || s); for (const it of p.props.items) if (it.src.startsWith('node:') && map.has(it.src.slice(5))) it.src = 'node:' + map.get(it.src.slice(5)); } }
  return out;
}
// Godot-style path relative to the scene root: "Building/Window"
export function nodePath(id) {
  const parts = []; for (let n = node(id); n && n.id !== P.doc.scene.root; n = node(n.parent)) parts.unshift(n.name);
  return parts.join('/') || '.';
}
export function walkNodes(fn, id = P.doc.scene.root, depth = 0) { const n = node(id); if (!n) return; fn(n, depth); n.children.forEach((c) => walkNodes(fn, c, depth + 1)); }

/** "Show in renders" for nodes (a Node3D: everything in it). Off keeps them in the viewport and in the simulations. */
export function setRendered(ids, on) {
  const set = (n) => { if (!n) return; if (on) delete n.render; else if (n.id !== P.doc.scene.root) n.render = false; };
  for (const id of ids) { if (node(id)?.type === 'Node3D') walkNodes(set, id); else set(node(id)); }
}

// ---------- assets ----------
export function addAsset({ name, kind, files, main, src = '', meta = {} }) {
  const id = uid('a');
  P.doc.assets[id] = { id, name, kind, main, files: [...files.keys()], src, meta, added: new Date().toISOString() };
  P.blobs.set(id, files);
  return P.doc.assets[id];
}
export function assetUsers(id) { return Object.values(nodes()).filter((n) => n.type === 'Instance' && n.props.asset === id); }

// The node graph of a particle system: which modules are active, in what order (Houdini-style
// bypass included). The values stay in the node's properties; see graph.js.
export function defaultParticleGraph(p) {
  const mods = ['emitter', 'shape', 'velocity', 'forces', 'drag', ...(p.process.turbulence_enabled ? ['turbulence'] : []), 'attractors', ...(p.process.collision_mode !== 'disabled' ? ['collision'] : []), 'size', 'color', 'render'];
  return { kind: 'particles', nodes: mods.map((m, i) => ({ id: i + 1, type: m, x: 40 + i * 190, y: 80 + (i % 2) * 34, bypass: false })), links: mods.slice(1).map((_, i) => ({ from: [i + 1, 0], to: [i + 2, 0] })) };
}
