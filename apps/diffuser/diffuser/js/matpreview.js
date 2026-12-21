// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Material previews (PBR Maker, 0.9): one small offscreen renderer, a studio light set (soft boxes,
// like a product photo), and a sphere, cube or plane. Thumbnails are cached per material and its values.
import * as THREE from 'three';
import { newThreeMaterial, applySpec, spec as fullSpec } from './pbr.js';
import { buildPreset } from './matpresets.js';

let R = null, scene, cam, meshes, envTex;
function init() {
  // Chromium drops the oldest WebGL context when too many are open (viewport, path tracer jobs, bakers):
  // a lost preview context drew empty thumbnails forever, so it is rebuilt here
  if (R && R.getContext().isContextLost()) { try { R.dispose(); } catch { /* lost already */ } R = null; for (const k of [...thumbs.keys()]) thumbs.delete(k); }
  if (R) return;
  R = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  R.toneMapping = THREE.ACESFilmicToneMapping; R.outputColorSpace = THREE.SRGBColorSpace; R.setPixelRatio(1);
  // studio: dim room, a big soft box above-left, a strip right, a floor bounce
  const studio = new THREE.Scene(); studio.background = new THREE.Color(0x2a2c30);
  const room = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({ color: 0x3a3d42, side: THREE.BackSide })); studio.add(room);
  const box = (w, hgt, pos, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); studio.add(m); };
  box(6, 4, [-4, 5, 3], 9); box(1.2, 6, [6, 1, -1], 5); box(8, 8, [0, -6, 0], 0.6); box(3, 3, [1, 2, 7], 2.5);
  const pm = new THREE.PMREMGenerator(R); envTex = pm.fromScene(studio, 0.03).texture; pm.dispose();
  scene = new THREE.Scene(); scene.environment = envTex; scene.background = null;
  cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50); cam.position.set(0, 0.35, 4.2); cam.lookAt(0, 0, 0);
  const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(-3, 4, 3); scene.add(sun);
  const sph = new THREE.SphereGeometry(1, 96, 64); const cube = new THREE.BoxGeometry(1.35, 1.35, 1.35, 64, 64, 64); const plane = new THREE.PlaneGeometry(2.6, 2.6, 128, 128);
  for (const g of [sph, cube, plane]) g.setAttribute('uv1', g.attributes.uv);
  meshes = { sphere: new THREE.Mesh(sph), cube: new THREE.Mesh(cube), plane: new THREE.Mesh(plane) };
  meshes.cube.rotation.set(0.45, 0.6, 0); meshes.plane.rotation.x = -0.9;
  // a checker floor-card behind glass, so transparency reads
  const ck = document.createElement('canvas'); ck.width = ck.height = 64; const g = ck.getContext('2d'); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#55585e' : '#7a7e86'; g.fillRect(x * 8, y * 8, 8, 8); }
  const ct = new THREE.CanvasTexture(ck); ct.colorSpace = THREE.SRGBColorSpace; ct.magFilter = THREE.NearestFilter;
  meshes.backdrop = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ map: ct })); meshes.backdrop.position.z = -2.5;
}
// a three material for a preset (its canvases as textures) or a spec (project images)
const presetMats = new Map();
export function presetMaterial(id) {
  if (presetMats.has(id)) return presetMats.get(id);
  const b = buildPreset(id); const m = applySpec(newThreeMaterial(), b.spec);
  const T = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  const mp = b.maps;
  if (mp.albedo_texture) m.map = T(mp.albedo_texture, true);
  if (mp.orm_texture) { const t = T(mp.orm_texture); m.roughnessMap = m.metalnessMap = m.aoMap = t; }
  if (mp.roughness_texture) m.roughnessMap = T(mp.roughness_texture); if (mp.metallic_texture) m.metalnessMap = T(mp.metallic_texture);
  if (mp.normal_texture) m.normalMap = T(mp.normal_texture); if (mp.emission_texture) { m.emissiveMap = T(mp.emission_texture, true); m.emissive.set('#ffffff'); }
  if (mp.height_texture && b.spec.height_mode === 'bump') { m.bumpMap = T(mp.height_texture); m.bumpScale = b.spec.height_scale * 40; }
  for (const t of [m.map, m.roughnessMap, m.metalnessMap, m.normalMap, m.emissiveMap, m.bumpMap]) if (t) t.flipY = true;   // canvases are top-down like images
  m.needsUpdate = true; presetMats.set(id, m); return m;
}
const thumbs = new Map();   // key -> data URL
// draw a material into a 2D canvas (the editor's live preview) or return a data URL (thumbnails)
export function renderPreview(material, { size = 128, shape = 'sphere', canvas = null } = {}) {
  init(); R.setSize(size, size, false);
  for (const k of ['sphere', 'cube', 'plane']) { meshes[k].material = material; if (meshes[k].parent) scene.remove(meshes[k]); }
  scene.add(meshes[shape] || meshes.sphere);
  const glassy = material.transmission > 0 || material.transparent || material.opacity < 1; if (glassy) scene.add(meshes.backdrop); else scene.remove(meshes.backdrop);
  R.render(scene, cam);
  if (canvas) { canvas.width = size; canvas.height = size; const g = canvas.getContext('2d'); g.clearRect(0, 0, size, size); g.drawImage(R.domElement, 0, 0); return canvas; }
  return R.domElement.toDataURL('image/png');
}
export function presetThumb(id, size = 96) { const k = 'p:' + id + ':' + size; if (!thumbs.has(k)) thumbs.set(k, renderPreview(presetMaterial(id), { size })); return thumbs.get(k); }
// a project material: re-rendered when its values change (textures still loading are drawn later: 'tex-ready')
const specMats = new Map();
export function specMaterial(key, sp) { let m = specMats.get(key); if (!m) { m = newThreeMaterial(); specMats.set(key, m); } return applySpec(m, fullSpec(sp)); }
export function specThumb(id, sp, size = 96) {
  const k = 'm:' + id + ':' + size + ':' + JSON.stringify(sp); if (thumbs.has(k)) return thumbs.get(k);
  const m = specMaterial('thumb:' + id, sp); const url = renderPreview(m, { size });
  // only cache once every texture has its picture
  const ready = [m.map, m.roughnessMap, m.metalnessMap, m.normalMap, m.emissiveMap, m.aoMap, m.bumpMap].every((t) => !t || t.image);
  if (ready) thumbs.set(k, url); return url;
}
export function forgetThumbs() { for (const k of [...thumbs.keys()]) if (k.startsWith('m:')) thumbs.delete(k); }

// a .dmat from My library that has no thumb.png (made elsewhere, or by an older version): its preview is
// drawn with the same studio as the Material Editor, from the file's own values and textures
export async function dmatThumb(u8, size = 96) {
  const { zipRead, text } = await import('./zip.js'); const z = await zipRead(u8);
  const get = (n) => z.find?.((f) => f.name === n)?.data ?? z.get?.(n) ?? z[n];
  const j = JSON.parse(text(get('material.json'))); const sp = { ...(j.spec || {}) }; const files = {};
  for (const k of Object.keys(sp)) if (/_texture$/.test(k)) { if (typeof sp[k] === 'string' && sp[k].startsWith('textures/')) files[k] = get(sp[k]); sp[k] = null; }
  const m = applySpec(newThreeMaterial(), fullSpec(sp)); const made = [];
  const T = async (k, srgb) => { const b = files[k]; if (!b) return null; const bmp = await createImageBitmap(new Blob([b]), { imageOrientation: 'flipY' }); const t = new THREE.Texture(bmp); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.needsUpdate = true; made.push(t); return t; };
  try {
    m.map = await T('albedo_texture', true); const orm = await T('orm_texture');
    m.roughnessMap = (await T('roughness_texture')) || orm; m.metalnessMap = (await T('metallic_texture')) || orm; m.aoMap = (await T('ao_texture')) || orm;
    m.normalMap = await T('normal_texture'); m.emissiveMap = await T('emission_texture', true); if (m.emissiveMap && m.emissive.getHex() === 0) m.emissive.set('#ffffff');
  } catch { /* a broken picture: the preview shows the values only */ }
  m.needsUpdate = true; const url = renderPreview(m, { size });
  for (const t of made) t.dispose(); m.dispose(); return url;
}
