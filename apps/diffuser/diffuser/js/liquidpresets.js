// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Liquid presets (0.11): the built-in ones (liquid.js LIQUID_PRESETS: measured viscosity, density
// and surface tension) and your own, saved in DiffuserData/liquid-presets.json for every project.
// A preset carries the physics, the Look settings and, optionally, a surface material from the
// material library (a PBR Maker preset, or the material's values).
import { bridge } from './bridge.js';
import { P, node, checkpoint, markDirty } from './doc.js';
import { bus, SET, setSetting } from './state.js';
import { LIQUID_PRESETS, LIQUID_PHYS_KEYS, LIQUID_LOOK_KEYS } from './liquid.js';

const FILE = 'liquid-presets.json';
let cache = null;
export async function userPresets(force = false) {
  if (!cache || force) { const d = await bridge.readJSON(FILE, { format: 'diffuser-liquid-presets', version: 1, presets: [] }); cache = Array.isArray(d?.presets) ? d.presets : []; }
  return cache;
}
async function store() { await bridge.writeJSON(FILE, { format: 'diffuser-liquid-presets', version: 1, presets: cache }); bus.emit('liquid-presets'); }
const uid = () => 'lp' + Math.random().toString(36).slice(2, 9);
export const usePresetMaterial = () => SET.liquidPresetMaterial !== false;
export const setUsePresetMaterial = (on) => setSetting('liquidPresetMaterial', !!on);

// what a preset keeps from a FluidDomain3D
export function presetFromProps(p) {
  const out = { phys: {}, look: {}, spray: !!p.spray };
  for (const k of LIQUID_PHYS_KEYS) out.phys[k] = p[k];
  for (const k of LIQUID_LOOK_KEYS) out.look[k] = p[k];
  const m = p.surface_material && P.doc.materials?.[p.surface_material];
  if (m) {
    const pre = /^preset:(.+)$/.exec(m.source || '')?.[1];
    if (pre) out.material = { preset: pre, name: m.name };
    else { const spec = { ...m.spec }; let dropped = 0; for (const [k, v] of Object.entries(spec)) if (typeof v === 'string' && v.startsWith('img:')) { spec[k] = null; dropped++; } out.material = { name: m.name, spec, dropped }; }
  }
  return out;
}
export async function savePreset(name, p) {
  await userPresets(); const e = { id: uid(), name: name.trim() || 'My liquid', saved: new Date().toISOString(), ...presetFromProps(p) };
  const same = cache.findIndex((x) => x.name.toLowerCase() === e.name.toLowerCase()); if (same >= 0) { e.id = cache[same].id; cache[same] = e; } else cache.push(e);
  await store(); return e;
}
export async function renamePreset(id, name) { await userPresets(); const e = cache.find((x) => x.id === id); if (e && name.trim()) { e.name = name.trim(); await store(); } }
export async function deletePreset(id) { await userPresets(); cache = cache.filter((x) => x.id !== id); await store(); }
export async function importPresets(list) { await userPresets(); let n = 0; for (const e of list || []) { if (!e?.phys || !e.name) continue; cache.push({ ...e, id: uid() }); n++; } await store(); return n; }

// a built-in preset ('water') or yours ('u:<id>') onto liquids; returns a short description
export async function applyPreset(ids, key, { withMaterial = usePresetMaterial() } = {}) {
  let phys, look, spray, material = null, label, inflow = null;
  if (key.startsWith('u:')) { const e = (await userPresets()).find((x) => 'u:' + x.id === key); if (!e) throw new Error('That preset is gone.'); ({ phys, look } = e); spray = e.spray; material = e.material || null; label = e.name; }
  else { const b = LIQUID_PRESETS[key]; if (!b) throw new Error('No liquid preset ' + key); phys = { mu: b.mu, density: b.density, sigma: b.sigma, flip_ratio: b.flip_ratio, damping: b.damping }; look = b.look; spray = b.foam; label = b.label; inflow = b.inflow_speed || null; if (b.material) material = { preset: b.material }; }
  checkpoint();
  // the surface material: the preset's PBR material (added to the library once), or the Look settings
  let matId = null;
  if (withMaterial && material) {
    if (material.preset) { const { addPresetToProject } = await import('./matpresets.js'); matId = await addPresetToProject(material.preset); }
    else if (material.spec) { const { addLibraryMaterial, library, MAT_DEFAULTS } = await import('./pbr.js'); matId = Object.values(library()).find((m) => m.name === material.name && JSON.stringify(m.spec) === JSON.stringify({ ...MAT_DEFAULTS, ...material.spec }))?.id || addLibraryMaterial(material.name, { ...MAT_DEFAULTS, ...material.spec }, { category: 'Liquids', liquid: { preset: key } }); }
  }
  for (const id of ids) {
    const x = node(id); if (x?.type !== 'FluidDomain3D') continue;
    Object.assign(x.props, JSON.parse(JSON.stringify(phys)), JSON.parse(JSON.stringify(look)), { spray, preset: key });
    const cur = x.props.surface_material && P.doc.materials?.[x.props.surface_material];
    if (matId) x.props.surface_material = matId;
    else if (cur?.liquid) delete x.props.surface_material;   // a material that came with the previous liquid preset
  }
  if (inflow) for (const x of Object.values(P.doc.scene.nodes)) if (x.type === 'FluidInflow3D') x.props.speed = inflow;
  markDirty(); return { label, matId };
}
