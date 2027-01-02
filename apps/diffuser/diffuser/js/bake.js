// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The fast bake: gas simulations frozen into frames and light maps, kept inside the .dfsr
// (P.bakes, described in doc.bake.items) so exports and renders reuse them.
import { P, node, nodes, markDirty } from './doc.js';
import { bus } from './state.js';
import { toast, esc, choose } from './ui.js';
import * as THREE from 'three';
import { liquidCharacter } from './liquid.js';
import { liquidState, liquidJob, settleCloth, startSims, colliderNodes, colliderTris, isCollider, touchLiquid, gasState, gasJob, bakeSettings, lightmapTargets, setLightmap, getRenderer, currentLightmap, viewportApi, setExternalRender } from './viewport.js';
import { unwrap, bakeLightmap, packLightmap, unpackLightmap } from './lightmap.js';
import { packGas } from './gas.js';
import { packLiquid } from './liquid.js';
import { worldMatrix } from './export/common.js';
import { PL } from './player.js';
import { hdriTexture, hdriSettings, hdriHemispheres } from './hdri.js';

export const items = () => (P.doc.bake ||= { fps: 30, length: 0, items: {} }).items ||= {};
const mb = (n) => (n / 1048576).toFixed(n > 10485760 ? 0 : 1) + ' MB';

export function gasStatus(id) {
  const g = gasState(id); const n = node(id); const it = items()['gas/' + id];
  if (!g || !n) return { text: 'Starting…', state: 'run' };
  const job = gasJob(n);
  if (n.props.imported) return { text: `Imported volume · ${it?.frames || 0} frames · ${mb(it?.bytes || 0)}`, state: 'baked' };
  if (it && job && it.key === job.key && g.cache.baked) return { text: `Baked · ${it.frames} frames · ${mb(it.bytes || 0)}`, state: 'baked' };
  if (it && job && it.key !== job.key) return { text: `Baked, but settings changed since: simulating live (${Math.round(g.cache.progress() * 100)}%)`, state: 'stale' };
  if (!g.cache.done) return { text: `Simulating… ${Math.round(g.cache.progress() * 100)}% of ${g.cache.total} frames`, state: 'run' };
  return { text: `Simulated live (${g.cache.total} frames). Bake to keep it in the project.`, state: 'live' };
}
// waits for the live simulation to finish, then stores it
export async function bakeGas(id, { checked = false } = {}) {
  const g = gasState(id); const n = node(id); if (!g || !n) return false;
  if (!checked && !n.props.imported && !(await preBakeCheck([id]))) return false;
  if (!g.cache.done) await new Promise((res) => { const f = (i) => { if (i === -1 || g.cache.done) { g.cache.listeners.delete(f); res(); } }; g.cache.listeners.add(f); });
  const job = gasJob(n); const frames = g.cache.frames;
  if (frames.length < g.cache.total || frames.some((x) => !x)) { toast('The simulation was changed while baking: press Bake again.', 'warn'); return false; }
  const blob = await packGas(g.cache.meta, frames, job.key);
  P.bakes.set('gas/' + id, blob);
  items()['gas/' + id] = { kind: 'gas', node: id, key: job.key, frames: frames.length, fps: job.fps, grid: [g.cache.meta.nx, g.cache.meta.ny, g.cache.meta.nz], bytes: blob.length, at: new Date().toISOString() };
  g.cache.baked = true; markDirty(); bus.emit('bake');
  toast(`Baked "${esc(n.name)}": ${frames.length} frames (${mb(blob.length)}).`);
  return true;
}
export function clearBake(key) { delete items()[key]; P.bakes.delete(key); markDirty(); bus.emit('bake'); }
export async function bakeAll() {
  const gas = Object.values(nodes()).filter((n) => n.type === 'GasVolume3D');
  const liq = Object.values(nodes()).filter((n) => n.type === 'FluidDomain3D');
  if (liq.length && !(await preBakeCheck(liq.map((n) => n.id).concat(gas.map((n) => n.id))))) return 0;
  for (const n of gas) await bakeGas(n.id, { checked: true });
  for (const n of liq) await bakeLiquid(n.id, { checked: true });
  return gas.length + liq.length;
}

// ---------- liquids ----------
export function liquidStatus(id) {
  const g = liquidState(id); const n = node(id); const it = items()['liquid/' + id];
  if (!g || !n) return { text: 'Starting…', state: 'run' };
  const pc = Math.round(g.cache.progress() * 100); const st = g.cache.stats;
  const info = st ? ` · ${(st.particles / 1000).toFixed(st.particles < 10000 ? 1 : 0)}k particles · ${st.ms} ms/frame` : '';
  if (g.cache.busyBake) return { text: `Baking… ${pc}% of ${g.cache.total} frames${info}`, state: 'run' };
  if (g.cache.error) return { text: 'The simulation stopped: ' + g.cache.error, state: 'stale' };
  if (it && g.cache.baked) return { text: `Baked · ${it.frames} frames at detail ${it.resolution} · ${mb(it.bytes || 0)}`, state: 'baked' };
  if (it) return { text: `Baked, but the scene or settings changed since: live preview (${pc}%)${info}`, state: 'stale' };
  if (g.waiting) return { text: 'Waiting for the cloth it touches to be computed…', state: 'run' };
  if (!g.cache.done) return { text: `Live preview… ${pc}% of ${g.cache.total} frames${info}`, state: 'run' };
  return { text: `Live preview ready (${g.cache.total} frames${info}).${g.cloth ? ' It touches cloth, so it follows the timeline: press Play.' : ''} Bake for the smooth surface and white water.`, state: 'live' };
}
export function stopLiquidBake(id) { const g = liquidState(id); if (g?.cache.busyBake) { g.cache.stop(); g.cache.busyBake = false; touchLiquid(); bus.emit('liquid-progress', id); } }
export async function bakeLiquid(id, { checked = false } = {}) {
  const n = node(id); const g = liquidState(id); if (!n || !g) return false;
  if (!checked && !(await preBakeCheck([id]))) return false;
  await settleCloth(); const job = liquidJob(n, { bake: true }); if (!job || job.waiting) return false;
  g.cache.busyBake = true; bus.emit('liquid-progress', id); const t0 = performance.now();
  let frames;
  try { frames = await g.cache.run(n.props, job, 'bake'); }
  catch (e) { g.cache.busyBake = false; touchLiquid(); bus.emit('liquid-progress', id); if (e.message !== 'stopped') toast('The liquid bake failed: ' + esc(e.message), 'warn'); return false; }
  g.cache.busyBake = false;
  const blob = await packLiquid(g.cache.meta, frames, job.key);
  P.bakes.set('liquid/' + id, blob);
  items()['liquid/' + id] = { kind: 'liquid', node: id, key: job.key, frames: frames.length, fps: job.fps, resolution: n.props.bake_resolution, grid: [g.cache.meta.nx, g.cache.meta.ny, g.cache.meta.nz], bytes: blob.length, seconds: Math.round((performance.now() - t0) / 1000), at: new Date().toISOString() };
  g.cache.baked = true; markDirty(); bus.emit('bake'); bus.emit('liquid-progress', id);
  toast(`Baked "${esc(n.name)}": ${frames.length} frames in ${Math.round((performance.now() - t0) / 1000)} s (${mb(blob.length)}).`);
  return true;
}
// frames for exporters: the bake, else the live preview (waits for it to finish)
export async function liquidFrames(id) {
  await settleCloth(); await startSims(() => liquidState(id)?.cache.key);
  const g = liquidState(id); if (!g) return null;
  if (!g.cache.done) await new Promise((res) => { const f = (i) => { if (i === -1 || g.cache.done) { g.cache.listeners.delete(f); res(); } }; g.cache.listeners.add(f); });
  return { meta: g.cache.meta, frames: g.cache.frames, fps: bakeSettings().fps, baked: !!g.cache.baked };
}

// ---------- pre-bake safety check ----------
// returns [{ text, fix? }] for simulations about to be baked
function meshesInBox(box) {
  const out = [];
  for (const n of Object.values(nodes())) {
    if (n.type !== 'MeshInstance3D' && n.type !== 'Instance') continue;
    const t = colliderTris(n); if (!t || !t.tris.length) continue;
    const m = worldMatrix(n.id, PL.ev); const b = new THREE.Box3(); const v = new THREE.Vector3();
    for (let i = 0; i < t.tris.length; i += 3) b.expandByPoint(v.set(t.tris[i], t.tris[i + 1], t.tris[i + 2]).applyMatrix4(m));
    if (b.intersectsBox(box)) out.push({ n, m, t, b });
  }
  return out;
}
const visible = (n) => { for (let x = n; x; x = node(x.parent)) if (x.visible === false) return false; return true; };
function insideMesh(p, m, t) {   // ray parity in the mesh's space (closed meshes only)
  if (!t.closed) return false; const q = p.clone().applyMatrix4(new THREE.Matrix4().copy(m).invert()); let c = 0; const T = t.tris;
  for (let i = 0; i < T.length; i += 9) {
    const ay = T[i + 1], az = T[i + 2], by = T[i + 4], bz = T[i + 5], cy = T[i + 7], cz = T[i + 8]; const det = (by - ay) * (cz - az) - (cy - ay) * (bz - az); if (Math.abs(det) < 1e-12) continue;
    const l1 = ((q.y - ay) * (cz - az) - (cy - ay) * (q.z - az)) / det, l2 = ((by - ay) * (q.z - az) - (q.y - ay) * (bz - az)) / det; if (l1 < 0 || l2 < 0 || l1 + l2 > 1) continue;
    const x = T[i] + (T[i + 3] - T[i]) * l1 + (T[i + 6] - T[i]) * l2; if (x > q.x) c++;
  }
  return c % 2 === 1;
}
export function preBakeIssues(ids) {
  const issues = [];
  for (const id of ids) {
    const n = node(id); if (!n || (n.type !== 'FluidDomain3D' && n.type !== 'GasVolume3D')) continue;
    const kind = n.type === 'FluidDomain3D' ? 'liquid' : 'gas'; const p = n.props;
    const dm = worldMatrix(n.id, PL.ev); const half = p.size.map((v) => v / 2);
    const dbox = new THREE.Box3(new THREE.Vector3(-half[0], -half[1], -half[2]), new THREE.Vector3(...half)).applyMatrix4(dm);
    const inBox = meshesInBox(dbox);
    const blocked = inBox.filter((x) => visible(x.n) && !isCollider(x.n));
    if (blocked.length) issues.push({ text: `${blocked.length === 1 ? `"${esc(blocked[0].n.name)}" is` : `${blocked.length} visible meshes (${blocked.slice(0, 3).map((x) => '"' + esc(x.n.name) + '"').join(', ')}${blocked.length > 3 ? '…' : ''}) are`} inside the ${kind}'s box but ${blocked.length === 1 ? 'is not a collider' : 'are not colliders'}: the ${kind} will pass through ${blocked.length === 1 ? 'it' : 'them'}.`, fix: () => blocked.forEach((x) => { x.n.props.collider = { ...(x.n.props.collider || {}), mode: 'on' }; }) });
    if (kind !== 'liquid') continue;
    const ins = Object.values(nodes()).filter((x) => x.type === 'FluidInflow3D' && visible(x));
    if (!ins.length) issues.push({ text: `"${esc(n.name)}" has no FluidInflow3D: nothing will flow. Add one with Add › Liquid › Inflow.` });
    for (const x of ins) {
      const c = new THREE.Vector3().setFromMatrixPosition(worldMatrix(x.id, PL.ev));
      if (!dbox.clone().expandByScalar(0.01).containsPoint(c)) issues.push({ text: `The inflow "${esc(x.name)}" is outside the liquid's box: it won't pour.${p.auto_size ? '' : ' Turn on Auto size or move it inside.'}`, fix: p.auto_size ? null : () => { n.props.auto_size = true; } });
      for (const m of inBox) if (isCollider(m.n) && insideMesh(c, m.m, m.t)) issues.push({ text: `The inflow "${esc(x.name)}" is inside the collider "${esc(m.n.name)}": its liquid is pushed out at once or never appears.` });
    }
    const st = liquidState(id)?.cache.stats; const ratio = (p.bake_resolution / Math.max(8, p.resolution)) ** 3;
    if (p.bake_resolution < p.resolution) issues.push({ text: `Bake detail (${p.bake_resolution}) is lower than the preview's (${p.resolution}): the bake will look coarser than what you see.` });
    if (st?.ms) { const { fps, length } = bakeSettings(); const est = st.ms * ratio * 1.6 * fps * length / 1000; if (est > 1800) issues.push({ text: `This bake could take about ${Math.round(est / 60)} minutes (detail ${p.bake_resolution}, ${Math.round(fps * length)} frames). Lower Bake detail or Length for a quicker one.` }); }
    const cells = p.bake_resolution ** 3 * (p.size[0] * p.size[1] * p.size[2]) / Math.max(...p.size) ** 3;
    if (cells > 4e6) issues.push({ text: `Bake detail ${p.bake_resolution} makes about ${(cells / 1e6).toFixed(1)} million cells: it may run out of memory. 120 or less is safer for this box.` });
    { const ch = liquidCharacter(p); if (ch.re < 50 && p.flip_ratio > 0.9) issues.push({ text: `The liquid is thick at this size (${(p.mu ?? 0)} Pa·s) but very splashy (Splashiness ${p.flip_ratio}): thick liquids look right around 0.7.`, fix: () => { n.props.flip_ratio = 0.7; } });
      if (ch.re < 0.05) issues.push({ text: `At this Scale the liquid is so thick it will hardly move in ${bakeSettings().length.toFixed(1)} s (${(p.mu ?? 0)} Pa·s over ${ch.L.toFixed(2)} m). Check Viscosity and Scale.` });
      if ((p.mu ?? 1) < 0.05 && (p.sigma ?? 0) > 0 && ch.cap * 4 < (Math.max(...p.size) * (p.unit_scale || 1)) / p.bake_resolution) issues.push({ text: `Surface tension acts on drops of about ${(ch.cap * 1000).toFixed(0)} mm, smaller than a bake cell: it won't show at this Scale (normal for real-size water).` }); }
    const fast = ins.filter((x) => (x.props.speed || 0) > 12); if (fast.length && (p.substeps || 1) < 2) issues.push({ text: `"${esc(fast[0].name)}" pours at ${fast[0].props.speed} m/s: raise Min substeps to 2-3 so it doesn't tunnel through thin colliders.`, fix: () => { n.props.substeps = 3; } });
    if (p.walls === 'open' && !inBox.some((x) => isCollider(x.n))) issues.push({ text: `Walls are "Open" and nothing below catches the liquid: it will fall out of the box.` });
  }
  return issues;
}
// shows the issues; resolves true to bake (after fixing, if chosen), false to cancel
export async function preBakeCheck(ids) {
  const issues = preBakeIssues(ids); if (!issues.length) return true;
  const fixable = issues.filter((i) => i.fix);
  const html = `<ul class="issues">${issues.map((i) => `<li>${i.text}</li>`).join('')}</ul><div class="muted">Bake anyway to keep things as they are.</div>`;
  const btns = [['cancel', 'Cancel'], ['anyway', 'Bake anyway']];
  if (fixable.length) btns.push(['fix', fixable.length === issues.length && issues.every((i) => /collider/.test(i.text)) ? 'Enable all visible colliders & bake' : 'Fix these & bake', true]);
  else btns[1].push(true);
  const r = await choose('Before baking', html, btns);
  if (r === 'fix') { fixable.forEach((i) => i.fix()); markDirty(); touchLiquid(); return true; }
  return r === 'anyway';
}
// frames for exporters: baked or live (waits for the live one to finish)
export async function gasFrames(id) {
  await startSims(() => gasState(id)?.cache.key);
  const g = gasState(id); if (!g) return null;
  if (!g.cache.done) await new Promise((res) => { const f = (i) => { if (i === -1 || g.cache.done) { g.cache.listeners.delete(f); res(); } }; g.cache.listeners.add(f); });
  return { meta: g.cache.meta, frames: g.cache.frames, fps: bakeSettings().fps };
}

// ---------- light maps ----------
export const LIGHT_Q = {
  draft: { label: 'Draft', samples: 64, density: 12, tip: 'A quick look: a few seconds.' },
  good: { label: 'Good', samples: 256, density: 24, tip: 'Clean light for previews and most exports.' },
  high: { label: 'High', samples: 1024, density: 40, tip: 'Sharp shadows and smooth bounce light. Slower.' },
};
export function lightSettings() { const l = (P.doc.bake ||= {}).lighting ||= { quality: 'good', density: 0, max_size: 2048, bounces: true }; return { ...l, ...LIGHT_Q[l.quality || 'good'], density: l.density > 0 ? l.density : LIGHT_Q[l.quality || 'good'].density }; }
// what the light map depends on: baked meshes, their transforms and materials, lights, world
export function lightingKey() {
  const ns = Object.values(nodes()).filter((n) => ['MeshInstance3D', 'Instance', 'DirectionalLight3D', 'OmniLight3D', 'SpotLight3D', 'AreaLight3D'].includes(n.type));
  const ls = lightSettings();
  return JSON.stringify([ns.map((n) => [n.id, n.parent, n.pos, n.rot, n.scl, n.visible, n.props]), (({ ao, ssr, fog, ...lit }) => lit)(P.doc.world), ls.samples, ls.density, ls.max_size, ls.bounces]);
}
export function lightmapStatus() {
  const it = items().lightmap;
  if (!it) return { text: 'No baked lighting yet.', state: 'none' };
  const stale = it.key !== lightingKey();
  return { text: `${stale ? 'Baked, but the scene changed since' : 'Baked'} · ${it.size}×${it.size} · ${it.samples} samples · ${it.meshes} meshes · ${mb(it.bytes)}`, state: stale ? 'stale' : 'baked' };
}
export async function bakeLighting({ onProgress, signal } = {}) {
  const ls = lightSettings();
  const targets = lightmapTargets(); if (!targets.length) { toast('There is nothing to bake light onto: add a mesh.', 'warn'); return false; }
  const entries = targets.map((t) => { let g = t.mesh.geometry.index ? t.mesh.geometry.toNonIndexed() : t.mesh.geometry.clone(); if (!g.attributes.normal) g.computeVertexNormals(); return { key: t.key, geometry: g, matrixWorld: t.mesh.matrixWorld.clone(), mesh: t.mesh }; });
  const un = unwrap(entries, { texelsPerUnit: ls.density, maxSize: ls.max_size || 2048 });
  // materials and lights, in the path tracer's units
  const meshes = entries.map((e) => { const m = Array.isArray(e.mesh.material) ? e.mesh.material[0] : e.mesh.material; const std = m.userData?.stdFor || m;
    return { geometry: e.geometry, matrixWorld: e.matrixWorld, albedo: (std.color ? std.color.clone() : new THREE.Color(0.8, 0.8, 0.8)).multiplyScalar(std.metalness > 0.5 ? 0.3 : 1), emission: std.emissive ? std.emissive.clone().multiplyScalar(std.emissiveIntensity ?? 1) : new THREE.Color(0, 0, 0) }; });
  const dirLights = [], pointLights = []; const W = new THREE.Vector3(), Q = new THREE.Quaternion(), Sc = new THREE.Vector3();
  viewportApi.scene.traverseVisible((o) => {
    if (!o.isLight || o.isAmbientLight || o.isHemisphereLight) return; o.updateMatrixWorld(); o.matrixWorld.decompose(W, Q, Sc);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(Q); const col = o.color.clone().multiplyScalar(o.intensity * (o.isDirectionalLight ? 1.1 : 4));
    if (o.isDirectionalLight) dirLights.push({ dir: fwd, color: col, soft: 0.04 });
    // an area light bakes as a lamp at its centre that lights only its front half (a soft box seen from afar)
    else pointLights.push({ pos: W.clone(), color: o.isRectAreaLight ? col.multiplyScalar(o.width * o.height * 0.5) : col, range: o.distance || 50, axis: o.isSpotLight || o.isRectAreaLight ? fwd : null, cosOuter: o.isSpotLight ? Math.cos(o.angle) : o.isRectAreaLight ? 0 : null });
  });
  const w = P.doc.world; const amb = new THREE.Color(w.ambient || '#ffffff'); const ae = Math.max(0.02, (w.ambient_energy ?? 0.4) * 1.6);
  let top, bottom; const hdr = w.background === 'hdri' ? await hdriTexture(hdriSettings().key).catch(() => null) : null;
  if (hdr) { const hs = hdr.userData.hemis ||= hdriHemispheres(hdr); const e = hdriSettings().energy / ae; top = hs.top.clone().multiplyScalar(e); bottom = hs.bottom.clone().multiplyScalar(e); }
  else if (w.background === 'sky') { top = new THREE.Color(w.sky_top).lerp(amb, 0.25); bottom = new THREE.Color(w.sky_horizon || '#b9c6d6').multiplyScalar(0.6); } else { top = amb.clone(); bottom = amb.clone().multiplyScalar(0.55); }
  setExternalRender(() => true);   // the viewport waits: it shares the GPU context
  let res; try { res = await bakeLightmap(getRenderer(), { meshes, dirLights, pointLights, skyTop: top.multiplyScalar(ae), skyBottom: bottom.multiplyScalar(ae) }, { size: un.size, samples: ls.samples, bounces: ls.bounces !== false, onProgress, signal }); } finally { setExternalRender(null); }
  if (res.cancelled) { toast('Light bake stopped.'); return false; }
  const uvs = {}; for (const e of entries) uvs[e.key] = e.geometry.attributes.uv1.array;
  const key = lightingKey();
  const blob = await packLightmap({ size: res.size, data: res.data, uvs, key, meta: { samples: res.samples, density: un.texelsPerUnit } });
  P.bakes.set('lightmap', blob);
  items().lightmap = { kind: 'lightmap', key, size: res.size, samples: res.samples, meshes: entries.length, density: un.texelsPerUnit, bytes: blob.length, seconds: res.seconds, at: new Date().toISOString() };
  setLightmap(await unpackLightmap(blob)); markDirty(); bus.emit('bake');
  toast(`Lighting baked in ${res.seconds.toFixed(1)} s: ${res.size}×${res.size} light map for ${entries.length} mesh(es).`);
  entries.forEach((e) => e.geometry.dispose());
  return true;
}
export function clearLighting() { clearBake('lightmap'); setLightmap(null); }
// on load: show the project's baked lighting
bus.on('project-loaded', async () => { const b = P.bakes.get('lightmap'); setLightmap(b && items().lightmap ? await unpackLightmap(b) : null); });
