// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk kits (.wsk: gzip-compressed JSON, guide §6) rebuilt with Whisk's own code: shapes and
// edited polygons (whisk/geom.js), texture mapping (the same face UVs as Whisk), Whisk's built-in
// kit textures (vendor/whisk), textures and imported meshes stored in the kit, Whisk shaders
// (whisk/fx.js, the same gdshader translator) and the pieces' idle animations (whisk/anim.js -> clips).
import * as THREE from 'three';
import { gunzip, isGzip, isZip } from './zip.js';
import { buildFaces, newell, faceUV, partMatrix, faceShade, MESH_SOURCE } from './whisk/geom.js';
import { TEX, texOrDefault } from './whisk/textures.js';
import { setShaderLibrary, effectiveShader, capShader, capPart, makeFxMaterial, FX } from './whisk/fx.js';
import { threeClip } from './whisk/anim.js';

export async function parseWsk(u8) {
  let raw = u8;
  if (isGzip(u8)) raw = await gunzip(u8);
  else if (isZip(u8)) throw new Error('This looks like a ZIP file, not a Whisk project.');
  let o;
  try { o = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new Error('This is not a Whisk project: it could not be read.'); }
  const col = o && o.format === 'whisk' ? o.collection : o;           // a plain collection .json works too (like Whisk)
  if (!col || !Array.isArray(col.pieces)) throw new Error('This is not a Whisk project (no pieces inside).');
  return col;
}
export const wskPieces = (col) => col.pieces.map((p, i) => ({ id: String(p.id ?? i), name: p.name || `piece_${i + 1}`, anims: (p.anims || []).map((a) => a.name) }));

// ---------- what a .wsk holds, read before anything is built ----------
// a part makes a mesh if its shape gives faces, or if its imported mesh is stored in the kit
function partHasMesh(col, part) {
  if (part.shape === 'mesh') { const a = col.assets?.[part.p?.asset]; return !!(a && a.idx?.length); }
  try { return buildFaces(part.shape, part.p || {}).length > 0; } catch { return false; }
}
export function inspectWsk(col) {
  const pieces = col.pieces.map((p, i) => {
    const parts = p.parts || []; const meshParts = parts.filter((pt) => partHasMesh(col, pt)).length;
    const anims = (p.anims || []).filter((a) => a.tracks?.some((t) => t.keys?.length));
    return { id: String(p.id ?? i), name: p.name || `piece_${i + 1}`, parts: parts.length, meshParts, groups: Object.keys(p.groups || {}).length, hidden: parts.filter((pt) => pt.hidden).length,
      anims: anims.map((a) => ({ name: a.name, length: +a.length || 1, loop: a.loop !== false, autoplay: !!a.autoplay, tracks: a.tracks.length })), tags: [...new Set(parts.flatMap((pt) => pt.tags || []))] };
  });
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const levels = (col.levels || []).map((L, i) => {
    const cells = Object.entries(L.cells || {}); const used = new Map(); let missing = 0;
    for (const [, c] of cells) { const pc = byId.get(String(c.p)); if (!pc || !pc.meshParts) { missing++; continue; } used.set(pc.id, (used.get(pc.id) || 0) + 1); }
    return { id: String(L.id ?? i), name: L.name || `level_${i + 1}`, tiles: cells.length, placeable: cells.length - missing, missing, pieces: used.size, index: i };
  }).filter((L) => L.tiles > 0);
  const meshPieces = pieces.filter((p) => p.meshParts > 0);
  return {
    name: col.name || '', version: col.version ?? null, pieces, meshPieces: meshPieces.length, hasMeshes: meshPieces.length > 0,
    textures: (col.textures || []).length, meshAssets: Object.keys(col.assets || {}).length, shaders: (col.shaders || []).length, tileSets: (col.tileSets || []).length,
    levels, levelIdx: Math.min(col.levelIdx || 0, Math.max(0, (col.levels || []).length - 1)),
    animations: pieces.reduce((a, p) => a + p.anims.length, 0), animatedPieces: pieces.filter((p) => p.anims.length).length,
    export: col.export || null, variants: (col.variants || []).length,
  };
}
// Whisk levels sit on a grid like a Godot GridMap (cell_center_x/z on, cell_center_y off); the cell size is
// a Whisk workspace setting (2 x 1 x 2 m unless changed), so the importer asks for it.
export function levelCells(col, levelIndex, cell = [2, 1, 2]) {
  const L = (col.levels || [])[levelIndex]; if (!L) return [];
  return Object.entries(L.cells || {}).map(([k, c]) => { const [x, y, z] = k.split(',').map(Number); return { key: k, x, y, z, piece: String(c.p), r: ((c.r || 0) % 4 + 4) % 4, set: c.s || null, pos: [(x + 0.5) * cell[0], y * cell[1], (z + 0.5) * cell[2]], rotY: ((c.r || 0) % 4) * 90 }; });
}

// ---------- textures (built-ins once, then the kit's own) ----------
const loadImage = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
function toCanvas(im) { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(im, 0, 0); return c; }
function rawTex(canvas) { const t = new THREE.CanvasTexture(canvas); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
function register(meta, canvas, ecanvas) {
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let hasAlpha = false; for (let i = 3; i < data.data.length; i += 4) if (data.data[i] < 128) { hasAlpha = true; break; }
  const e = { ...meta, img: canvas, emis: ecanvas, data, edata: ecanvas ? ecanvas.getContext('2d').getImageData(0, 0, ecanvas.width, ecanvas.height) : null, w: canvas.width, h: canvas.height, hasAlpha, tex: rawTex(canvas), etex: ecanvas ? rawTex(ecanvas) : null };
  // lit materials need sRGB copies (Whisk's own unlit look uses the raw bytes)
  e.srgb = rawTex(canvas); e.srgb.colorSpace = THREE.SRGBColorSpace; if (ecanvas) { e.esrgb = rawTex(ecanvas); e.esrgb.colorSpace = THREE.SRGBColorSpace; }
  TEX[meta.id] = e; return e;
}
let builtins = null;
export function loadWhiskBuiltins() {
  builtins ||= (async () => {
    const meta = await (await fetch('vendor/whisk/textures.json')).json();
    await Promise.all(meta.map(async (m) => {
      try { const im = await loadImage('vendor/whisk/textures/' + m.file); const em = m.emis ? await loadImage('vendor/whisk/textures/' + m.emis) : null; register({ ...m, scope: 'builtin' }, toCanvas(im), em ? toCanvas(em) : null); } catch { /* a missing picture only loses that texture */ }
    }));
  })();
  return builtins;
}
async function loadKitTextures(col) {
  for (const t of col.textures || []) {
    if (!t.png) continue;
    try { const im = await loadImage(t.png); const em = t.emisPng ? await loadImage(t.emisPng) : null; register({ id: t.id, name: t.name, category: t.category, tile: t.tile || 2, mode: t.mode || 'tile', scope: 'kit' }, toCanvas(im), em ? toCanvas(em) : null); } catch { /* skip */ }
  }
}
// imported .glb meshes stored inside the kit ('mesh' parts)
async function loadKitMeshes(col) {
  const out = new Map();
  for (const [id, rec] of Object.entries(col.assets || {})) {
    try {
      const im = await loadImage(rec.png); const c = toCanvas(im);
      const tex = rawTex(c); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
      out.set(id, { id, name: rec.name, pos: Float32Array.from(rec.pos), uv: Float32Array.from(rec.uv), idx: Uint32Array.from(rec.idx), w: c.width, h: c.height, canvas: c, tex });
    } catch { /* skip */ }
  }
  return out;
}

// ---------- materials ----------
// Whisk's mapping: which texture and UV mode a face uses (bake.js faceMaterial)
function faceMaterial(part, role, face = null) {
  const texId = (role === 'top' && part.cap) ? part.cap : part.mat.tex; let te = texOrDefault(texId);
  const ts = part.mat && part.mat.ts; if (ts && ts !== 1 && te) te = { ...te, tile: te.tile * ts };
  let mode = part.mat.map === 'auto' || !part.mat.map ? ((te.mode === 'decal' || (face && face.map === 'fit')) ? 'fit' : 'tile') : part.mat.map;
  if ((mode === 'beltx' || mode === 'beltz') && part.cap && role !== 'top') mode = 'tile';
  return { te, mode };
}
const HSV_GLSL = `vec3 _rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)); vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-10)),d/(q.x+1e-10),q.x); }
vec3 _hsv2rgb(vec3 c){ vec4 K=vec4(1.,2./3.,1./3.,3.); vec3 p=abs(fract(c.xxx+K.xyz)*6.-K.www); return c.z*mix(K.xxx,clamp(p-K.xxx,0.,1.),c.y); }`;
const matCache = new Map();
// a lit PBR material with the pixel texture, its glow map and Whisk's hue/saturation/value shift
function litMaterial(te, mat) {
  const key = te.id + '|' + (mat.h || 0) + '|' + (mat.s || 0) + '|' + (mat.v || 0);
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({ map: te.srgb, roughness: 0.9, metalness: 0, side: te.hasAlpha ? THREE.DoubleSide : THREE.FrontSide, alphaTest: te.hasAlpha ? 0.5 : 0 });
  if (te.esrgb) { m.emissiveMap = te.esrgb; m.emissive = new THREE.Color(0xffffff); m.emissiveIntensity = 1.4; }
  const hsv = new THREE.Vector3(mat.h || 0, mat.s || 0, mat.v || 0);
  if (hsv.lengthSq() > 0) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uHSV = { value: hsv };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uHSV;\n' + HSV_GLSL)
        .replace('#include <map_fragment>', '#include <map_fragment>\n{ vec3 hh = _rgb2hsv(diffuseColor.rgb); hh.x = fract(hh.x + uHSV.x / 360.); hh.y = clamp(hh.y * (1. + uHSV.y / 100.), 0., 1.); hh.z = clamp(hh.z * (1. + uHSV.z / 100.), 0., 1.); diffuseColor.rgb = _hsv2rgb(hh); }');
    };
    m.customProgramCacheKey = () => 'whiskhsv';
  }
  m.userData.whiskHSV = [mat.h || 0, mat.s || 0, mat.v || 0];
  matCache.set(key, m); return m;
}

function partGeometry(part, faces) {
  const NM = new THREE.Matrix3().getNormalMatrix(partMatrix(part));   // Whisk's face shading in vertex colours (its shaders read COLOR)
  const groups = [[], []];
  faces.forEach((f, fi) => { if (f.hid) return; groups[(f.role === 'top' && part.cap) ? 1 : 0].push(f); });
  const pos = [], nor = [], uv = [], col = []; const geo = new THREE.BufferGeometry(); let start = 0; const teOf = [];
  groups.forEach((list, gi) => {
    for (const f of list) {
      const n = newell(f.v).normalize(); const fm = faceMaterial(part, f.role, f); teOf[gi] = fm.te;
      const uvs = faceUV(f.v, n, fm.mode, fm.te.tile);
      const sh = fm.te.edata ? 1 : faceShade(n.clone().applyMatrix3(NM).normalize());
      for (let k = 1; k < f.v.length - 1; k++) for (const idx of [0, k, k + 1]) { const v = f.v[idx]; pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); uv.push(...uvs[idx]); col.push(sh, sh, sh); }
    }
    const cnt = pos.length / 3 - start; if (cnt) geo.addGroup(start, cnt, gi); start = pos.length / 3;
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}
function meshPart(part, meshes) {
  const a = meshes.get(part.p.asset); if (!a) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(a.pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2)); geo.setIndex(new THREE.BufferAttribute(a.idx, 1));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: a.tex, roughness: 0.9, side: THREE.DoubleSide }));
}

// collection -> Group with one child Group per piece (userData.pieceId), clips per piece in userData.clips
export async function buildWsk(col) {
  await loadWhiskBuiltins(); await loadKitTextures(col);
  const meshes = await loadKitMeshes(col);
  const report = { parts: 0, shaders: 0, shaderFail: 0, paint: 0, missingTex: new Set(), anims: 0 };
  const root = new THREE.Group(); root.name = col.name || 'Whisk kit'; root.userData.clips = [];
  for (const [i, piece] of col.pieces.entries()) {
    // Whisk keeps one shader library per collection; build this kit's pieces with its own
    setShaderLibrary(col.shaders || [], col.texFx || {});
    MESH_SOURCE.get = (id) => meshes.get(id);
    const g = new THREE.Group(); g.name = piece.name || `piece_${i + 1}`; g.userData.pieceId = String(piece.id ?? i); g.userData.clips = [];
    const nodes = new Map(); const groupsOf = new Map();
    for (const part of piece.parts || []) {
      report.parts++;
      // files written by hand or by other tools may leave out what Whisk always saves
      part.pos ||= [0, 0, 0]; part.rot ||= [0, 0, 0]; part.mat ||= { tex: 'stone_l' }; part.p ||= {};
      let mesh;
      if (part.shape === 'mesh') mesh = meshPart(part, meshes);
      else {
        let faces; try { faces = buildFaces(part.shape, part.p || {}); } catch { faces = []; }
        if (!faces.length) continue;
        for (const id of [part.mat?.tex, part.cap]) if (id && !TEX[id]) report.missingTex.add(id);
        const geo = partGeometry(part, faces);
        const teMain = faceMaterial(part, 'side').te, teCap = part.cap ? texOrDefault(part.cap) : teMain;
        let mats = [litMaterial(teMain, part.mat || {}), litMaterial(teCap, part.mat || {})];
        const sh = effectiveShader(part), csh = part.cap ? capShader(part) : sh;
        if (sh || csh) {
          report.shaders++;
          const fm = sh ? makeFxMaterial(sh, part) : null; const fc = !part.cap ? fm : csh ? makeFxMaterial(csh, capPart(part)) : null;
          if ((sh && !fm) || (csh && !fc)) report.shaderFail++;
          mats = [fm || mats[0], fc || mats[1]];
          for (const m of mats) if (m.isShaderMaterial) m.userData.liveShader = true;
        }
        mesh = new THREE.Mesh(geo, mats);
        if (part.paint) report.paint++;
      }
      if (!mesh) continue;
      mesh.name = 'part_' + part.id;
      const M = partMatrix(part); M.decompose(mesh.position, mesh.quaternion, mesh.scale);
      if (part.hidden) mesh.visible = false;
      mesh.castShadow = mesh.receiveShadow = true;
      if (part.name) mesh.userData.whiskName = part.name;
      if (part.tags?.length) mesh.userData.tags = [...part.tags];
      // Whisk groups keep their parts together: a named child group (parts are already in piece space)
      const grp = part.group && piece.groups?.[part.group];
      if (grp) { let gg = groupsOf.get(part.group); if (!gg) { gg = new THREE.Group(); gg.name = (grp.name || 'group') + '_' + String(part.group).slice(0, 4); gg.userData.whiskGroup = { id: part.group, prefab: grp.prefab || null, cat: grp.cat || null }; groupsOf.set(part.group, gg); g.add(gg); } gg.add(mesh); }
      else g.add(mesh);
      nodes.set(part.id, mesh);
    }
    // idle animations -> clips (the same matrices Whisk exports to glTF)
    for (const a of piece.anims || []) {
      if (!a.tracks?.some((t) => t.keys?.length)) continue;
      const clip = threeClip(a, piece.parts || [], nodes, 30); clip.name = a.name; clip.userData = { loop: a.loop !== false, autoplay: !!a.autoplay };
      g.userData.clips.push(clip); report.anims++;
    }
    root.add(g);
  }
  root.userData.report = { ...report, missingTex: [...report.missingTex] };
  return root;
}
export const whiskFxTime = FX.time;
