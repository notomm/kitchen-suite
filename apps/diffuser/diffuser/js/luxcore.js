// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// LuxCoreRender backend (0.10): turns the path tracing scene (render.js buildTraceScene: the same
// meshes, materials, lights and world the built-in path tracer sees) into LuxCore's scene language
// (SDL) plus binary PLY meshes, PNG textures and an equirect .hdr for the world light. The desktop
// app writes the files and its bundled LuxCore (app/luxcore/diffuser_luxcore.py) renders them.
// Conventions checked against LuxCore 2.11: transformations are column-major like three's
// Matrix4.elements; image maps put v = 0 at the image's top row; PLY UVs are named s/t; the field of
// view covers the longer side of the picture; film rows come bottom first; the world light maps
// +Z to the top of the picture and +X to u = 0, turning towards +Y. Light units: sharpdistant gain =
// irradiance, point gain = 4π × intensity, spot gain = intensity, emission and infinite = radiance.
import * as THREE from 'three';
import { ORTHO_SKY_TAN } from './clouds.js';

const f = (x) => (Number.isFinite(x) ? +x.toFixed(6) : 0);
const v3 = (a) => a.map(f).join(' ');
const col = (c, k = 1) => v3([c.r * k, c.g * k, c.b * k]);
const q = (s) => `"${String(s).replace(/"/g, "'")}"`;
const DIR = '$DIR/';   // the desktop app puts the job's folder here

// ---------- files ----------
// binary little-endian PLY: x y z [nx ny nz] [s t] [red green blue] + triangles
function plyOf(g, group) {
  const P = g.attributes.position, N = g.attributes.normal, UV = g.attributes.uv, C = g.attributes.color;
  let idx = g.index ? g.index.array : null; const count = idx ? idx.length : P.count;
  const start = group ? group.start : 0, end = group ? Math.min(count, group.start + group.count) : count;
  // only the vertices this group uses
  const map = new Map(); const order = [];
  const vi = (k) => (idx ? idx[k] : k);
  for (let k = start; k < end; k++) { const v = vi(k); if (!map.has(v)) { map.set(v, order.length); order.push(v); } }
  const tris = Math.floor((end - start) / 3);
  const props = ['x', 'y', 'z']; if (N) props.push('nx', 'ny', 'nz'); if (UV) props.push('s', 't'); if (C) props.push('red', 'green', 'blue');
  const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${order.length}\n${props.map((p) => `property float ${p}`).join('\n')}\nelement face ${tris}\nproperty list uchar uint vertex_indices\nend_header\n`;
  const hb = new TextEncoder().encode(head); const vs = props.length * 4;
  const buf = new ArrayBuffer(hb.length + order.length * vs + tris * 13); const u8 = new Uint8Array(buf); u8.set(hb); const dv = new DataView(buf);
  let o = hb.length;
  for (const v of order) {
    dv.setFloat32(o, P.getX(v), true); dv.setFloat32(o + 4, P.getY(v), true); dv.setFloat32(o + 8, P.getZ(v), true); o += 12;
    if (N) { dv.setFloat32(o, N.getX(v), true); dv.setFloat32(o + 4, N.getY(v), true); dv.setFloat32(o + 8, N.getZ(v), true); o += 12; }
    if (UV) { dv.setFloat32(o, UV.getX(v), true); dv.setFloat32(o + 4, UV.getY(v), true); o += 8; }
    if (C) { dv.setFloat32(o, C.getX(v), true); dv.setFloat32(o + 4, C.getY(v), true); dv.setFloat32(o + 8, C.getZ(v), true); o += 12; }
  }
  for (let t = 0; t < tris; t++) { dv.setUint8(o, 3); o += 1; for (let j = 0; j < 3; j++) { dv.setUint32(o, map.get(vi(start + t * 3 + j)), true); o += 4; } }
  return { bytes: u8, tris, uv: !!UV, color: !!C };
}
// a texture's picture as PNG, the way three samples it (v = 0 at the drawn picture's top unless
// three flips it on upload); 'flipGreen' turns a DirectX normal map into OpenGL
async function pngOf(tex, { flipGreen = false } = {}) {
  const img = tex.image; if (!img) return null;
  const w = img.width || img.videoWidth, h = img.height || img.videoHeight; if (!w || !h) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: flipGreen });
  if (img.data && !(img instanceof ImageBitmap)) {   // DataTexture (8-bit RGBA only)
    if (!(img.data instanceof Uint8Array || img.data instanceof Uint8ClampedArray) || img.data.length !== w * h * 4) return null;
    g.putImageData(new ImageData(new Uint8ClampedArray(img.data), w, h), 0, 0);
  } else g.drawImage(img, 0, 0, w, h);
  let out = c;
  if (tex.flipY) { const c2 = document.createElement('canvas'); c2.width = w; c2.height = h; const g2 = c2.getContext('2d'); g2.translate(0, h); g2.scale(1, -1); g2.drawImage(c, 0, 0); out = c2; }
  if (flipGreen) { const g3 = out.getContext('2d', { willReadFrequently: true }); const d = g3.getImageData(0, 0, w, h); for (let i = 1; i < d.data.length; i += 4) d.data[i] = 255 - d.data[i]; g3.putImageData(d, 0, 0); }
  const blob = await new Promise((r) => out.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
// Radiance .hdr (flat RGBE scanlines)
export function rgbeFile(w, h, rgb) {
  const head = new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`);
  const out = new Uint8Array(head.length + w * h * 4); out.set(head); let o = head.length;
  for (let i = 0; i < w * h; i++) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]; const m = Math.max(r, g, b);
    if (!(m > 1e-32)) { o += 4; continue; }
    const e = Math.floor(Math.log2(m)) + 1; const s = 256 / 2 ** e;   // frexp: m = mantissa (0.5..1) × 2^e
    out[o] = Math.min(255, r * s); out[o + 1] = Math.min(255, g * s); out[o + 2] = Math.min(255, b * s); out[o + 3] = e + 128; o += 4;
  }
  return out;
}
// three's equirect texture (any rotation) baked into LuxCore's world-light layout
export function envToLux(tex, rotY = 0, W = 512) {
  const img = tex.image; const Ws = img.width, Hs = img.height, d = img.data; const half = tex.type === THREE.HalfFloatType;
  const ch = d.length / (Ws * Hs); const get = (i) => (half ? THREE.DataUtils.fromHalfFloat(d[i]) : d[i]);
  const H = W / 2; const out = new Float32Array(W * H * 3); const c = Math.cos(rotY), s = Math.sin(rotY);
  for (let row = 0; row < H; row++) {
    const th = ((row + 0.5) / H) * Math.PI; const st = Math.sin(th), ct = Math.cos(th);
    for (let x = 0; x < W; x++) {
      const ph = ((x + 0.5) / W) * Math.PI * 2;
      let X = st * Math.cos(ph), Y = st * Math.sin(ph); const Z = ct;   // LuxCore's direction = Diffuser's world direction
      // three turns the environment by environmentRotation: look up the un-turned direction
      const dx = c * X - s * Z, dz = s * X + c * Z; X = dx;
      const u = Math.atan2(dz, X) / (2 * Math.PI) + 0.5, v = Math.asin(Math.max(-1, Math.min(1, Y))) / Math.PI + 0.5;
      const sx = Math.min(Ws - 1, Math.floor(u * Ws)), sv = tex.flipY ? 1 - v : v; const sy = Math.min(Hs - 1, Math.max(0, Math.floor(sv * Hs)));
      const i = (sy * Ws + sx) * ch, o = (row * W + x) * 3; out[o] = get(i); out[o + 1] = get(i + 1); out[o + 2] = get(i + 2);
    }
  }
  return rgbeFile(W, H, out);
}

// ---------- what the camera sees of a background (CPU, rows bottom first, linear RGBA) ----------
// o: { color: THREE.Color } or { tex: equirect DataTexture, rot: Euler, k: intensity, blur: 0..1 }
export function backgroundPixels(o, cam, W, H) {
  const out = new Float32Array(W * H * 4);
  if (!o) return out;
  if (o.color) { const c = o.color, k = o.k ?? 1; for (let i = 0; i < W * H; i++) { out[i * 4] = c.r * k; out[i * 4 + 1] = c.g * k; out[i * 4 + 2] = c.b * k; out[i * 4 + 3] = 1; } return out; }
  const tex = o.tex; const img = tex?.image; if (!img?.data) return out;
  const half = tex.type === THREE.HalfFloatType; let Ws = img.width, Hs = img.height; const ch = img.data.length / (Ws * Hs);
  let src = new Float32Array(Ws * Hs * 3); for (let i = 0, n = Ws * Hs; i < n; i++) for (let c = 0; c < 3; c++) { const v = img.data[i * ch + c]; src[i * 3 + c] = half ? THREE.DataUtils.fromHalfFloat(v) : v; }
  // blurred backgrounds: a smaller picture, read smoothly (like three's blurriness)
  const blur = Math.max(0, Math.min(1, o.blur || 0));
  if (blur > 0.02) { const s = Math.max(1, Math.round(1 / (1 - blur * 0.97) ** 2)); for (let pass = 0; pass < 2 && s > 1; pass++) { const nw = Math.max(8, Math.round(Ws / s)), nh = Math.max(4, Math.round(Hs / s)); const d = new Float32Array(nw * nh * 3);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { let r = 0, g = 0, b = 0, n = 0; const x0 = Math.floor((x * Ws) / nw), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * Ws) / nw)), y0 = Math.floor((y * Hs) / nh), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * Hs) / nh));
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * Ws + xx) * 3; r += src[i]; g += src[i + 1]; b += src[i + 2]; n++; } const o3 = (y * nw + x) * 3; d[o3] = r / n; d[o3 + 1] = g / n; d[o3 + 2] = b / n; }
    src = d; Ws = nw; Hs = nh; break; } }
  const k = o.k ?? 1; const e = o.rot || { y: 0 }; const c = Math.cos(e.y || 0), sn = Math.sin(e.y || 0);
  const samp = (u, v, res, ro) => {   // bilinear, wrapping in u
    const x = u * Ws - 0.5, y = v * Hs - 0.5; const x0 = Math.floor(x), y0 = Math.max(0, Math.min(Hs - 1, Math.floor(y))), y1 = Math.min(Hs - 1, y0 + 1); const fx = x - x0, fy = Math.max(0, Math.min(1, y - Math.floor(y)));
    const xa = ((x0 % Ws) + Ws) % Ws, xb = (xa + 1) % Ws;
    for (let ci = 0; ci < 3; ci++) { const a = src[(y0 * Ws + xa) * 3 + ci], b = src[(y0 * Ws + xb) * 3 + ci], cc = src[(y1 * Ws + xa) * 3 + ci], d = src[(y1 * Ws + xb) * 3 + ci]; res[ro + ci] = ((a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy) * k; }
  };
  // camera rays: the four corners, blended across the picture (exact for a pinhole camera)
  const P0 = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld); const corner = (x, y) => (cam.isOrthographicCamera ? new THREE.Vector3(x * ORTHO_SKY_TAN * (W / H), y * ORTHO_SKY_TAN, -1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(cam.matrixWorld)) : new THREE.Vector3(x, y, 0.5).unproject(cam).sub(P0));
  const c00 = corner(-1, -1), c10 = corner(1, -1), c01 = corner(-1, 1), c11 = corner(1, 1); const d = new THREE.Vector3();
  for (let y = 0; y < H; y++) { const ty = (y + 0.5) / H;
    for (let x = 0; x < W; x++) { const tx = (x + 0.5) / W;
      d.set(0, 0, 0).addScaledVector(c00, (1 - tx) * (1 - ty)).addScaledVector(c10, tx * (1 - ty)).addScaledVector(c01, (1 - tx) * ty).addScaledVector(c11, tx * ty).normalize();
      const X = c * d.x - sn * d.z, Z = sn * d.x + c * d.z;   // three turns backgrounds by the negated rotation
      const u = Math.atan2(Z, X) / (2 * Math.PI) + 0.5, v = Math.asin(Math.max(-1, Math.min(1, d.y))) / Math.PI + 0.5;
      samp(u, tex.flipY ? 1 - v : v, out, (y * W + x) * 4); out[(y * W + x) * 4 + 3] = 1;
    } }
  return out;
}

// ---------- the scene ----------
// sc: the path tracing scene; cam: its camera (PhysicalCamera / OrthographicCamera)
// opts: { width, height, samples, bounces, transmissive, denoise, timeLimit, device, light ('path'|'bidir'), caustics, sent (Set of file names already written for this job) }
export async function luxScene(sc, cam, o) {
  const files = []; const sent = o.sent || new Set(); const L = []; const C = [];
  const add = (name, bytes) => { if (!sent.has(name)) { files.push({ name, bytes }); sent.add(name); } return DIR + name; };
  sc.updateMatrixWorld(true);
  // textures (by texture and how it is read)
  const texNames = new Map(); let nT = 0;
  const texFile = async (t, opts = {}) => {
    const k = t.uuid + (opts.flipGreen ? ':g' : '') + ':' + (t.image?.width || 0) + ':' + t.version;
    if (texNames.has(k)) return texNames.get(k);
    const name = `tex_${t.uuid.slice(0, 8)}_${t.version}${opts.flipGreen ? 'g' : ''}.png`;
    let file = null;
    if (sent.has(name)) file = DIR + name; else { const png = await pngOf(t, opts); if (png) file = add(name, png); }
    texNames.set(k, file); return file;
  };
  const imgTex = async (t, { gamma = 1, channel = null, flipGreen = false } = {}) => {
    const file = await texFile(t, { flipGreen }); if (!file) return null;
    const id = `t${nT++}`;
    L.push(`scene.textures.${id}.type = "imagemap"`, `scene.textures.${id}.file = ${q(file)}`, `scene.textures.${id}.gamma = ${gamma}`);
    if (channel) L.push(`scene.textures.${id}.channel = "${channel}"`);
    if (t.wrapS === THREE.ClampToEdgeWrapping) L.push(`scene.textures.${id}.wrap = "clamp"`);
    t.updateMatrix?.(); const r = t.repeat, of = t.offset;
    if (r && (r.x !== 1 || r.y !== 1 || of.x || of.y)) L.push(`scene.textures.${id}.mapping.type = "uvmapping2d"`, `scene.textures.${id}.mapping.uvscale = ${f(r.x)} ${f(r.y)}`, `scene.textures.${id}.mapping.uvdelta = ${f(of.x)} ${f(of.y)}`);
    return id;
  };
  const scaleTex = (a, b) => { const id = `t${nT++}`; L.push(`scene.textures.${id}.type = "scale"`, `scene.textures.${id}.texture1 = ${a}`, `scene.textures.${id}.texture2 = ${b}`); return id; };
  // materials
  const matNames = new Map(); let nM = 0, nV = 0; const notes = new Set();
  const material = async (m, hasColor) => {
    const key = m.uuid + (hasColor ? ':c' : ''); if (matNames.has(key)) return matNames.get(key);
    const id = `m${nM++}`; matNames.set(key, id);
    const S = (k, v) => L.push(`scene.materials.${id}.${k} = ${v}`);
    // base colour: colour × picture × vertex colour
    let base = `"${col(m.color || new THREE.Color(1, 1, 1))}"`;
    if (m.map) { const t = await imgTex(m.map, { gamma: 2.2 }); if (t) base = scaleTex(t, base); }
    if (hasColor && m.vertexColors) { const hc = `t${nT++}`; L.push(`scene.textures.${hc}.type = "hitpointcolor"`); base = scaleTex(hc, base); }
    const rough = async () => { let r = `${f(m.roughness ?? 0.5)}`; if (m.roughnessMap) { const t = await imgTex(m.roughnessMap, { channel: 'green' }); if (t) r = scaleTex(t, r); } return r; };
    const metal = async () => { let r = `${f(m.metalness ?? 0)}`; if (m.metalnessMap) { const t = await imgTex(m.metalnessMap, { channel: 'blue' }); if (t) r = scaleTex(t, r); } return r; };
    const tr = m.transmission || 0;
    const disney = async (did) => {
      const D = (k, v) => L.push(`scene.materials.${did}.${k} = ${v}`);
      D('type', '"disney"'); D('basecolor', base); D('roughness', await rough()); D('metallic', await metal());
      D('specular', f(0.5 * (m.specularIntensity ?? 1)));
      if (m.clearcoat > 0) { D('clearcoat', f(m.clearcoat)); D('clearcoatgloss', f(1 - (m.clearcoatRoughness ?? 0))); }
      if (m.sheen > 0) { D('sheen', f(m.sheen)); }
    };
    const glass = async (gid) => {
      const G = (k, v) => L.push(`scene.materials.${gid}.${k} = ${v}`);
      const r = m.roughness ?? 0; const rough = r > 0.04;
      G('type', rough ? '"roughglass"' : '"glass"'); G('kr', '"1 1 1"'); G('kt', base); G('interiorior', f(m.ior ?? 1.5)); G('exteriorior', 1);
      if (rough) { G('uroughness', f(r * r)); G('vroughness', f(r * r)); }
      // the colour inside (liquids, tinted glass): absorption over distance, like three's attenuation
      if (m.attenuationDistance && Number.isFinite(m.attenuationDistance) && m.attenuationColor && m.attenuationColor.getHex() !== 0xffffff) {
        const vid = `v${nV++}`; const a = m.attenuationColor; const dist = Math.max(1e-3, m.attenuationDistance);
        const ab = [a.r, a.g, a.b].map((x) => -Math.log(Math.max(1e-4, x)) / dist);
        C.push(`scene.volumes.${vid}.type = "clear"`, `scene.volumes.${vid}.absorption = ${v3(ab)}`, `scene.volumes.${vid}.ior = ${f(m.ior ?? 1.5)}`);
        G('volume.interior', vid);
      }
    };
    if (tr >= 0.999) await glass(id);
    else if (tr > 0.001) { const a = `${id}_d`, b = `${id}_g`; await disney(a); await glass(b); S('type', '"mix"'); S('material1', a); S('material2', b); S('amount', f(tr)); }
    else await disney(id);
    // light the surface gives
    const ei = m.emissiveIntensity ?? 1; const em = m.emissive;
    if (em && ei > 0 && (em.r + em.g + em.b > 0)) {
      let e = `"${col(em, ei)}"`; if (m.emissiveMap) { const t = await imgTex(m.emissiveMap, { gamma: 2.2 }); if (t) e = scaleTex(t, e); }
      S('emission', e); S('emission.gain', '1 1 1'); S('emission.power', 0); S('emission.efficency', 0);
    }
    // bumps
    // (LuxCore 2.11 takes normal maps through bumptex; green up = +v, as in three and Godot)
    if (m.normalMap) { const t = await imgTex(m.normalMap, { flipGreen: m.normalScale && m.normalScale.y < 0 }); if (t) { const n = `t${nT++}`; L.push(`scene.textures.${n}.type = "normalmap"`, `scene.textures.${n}.texture = ${t}`, `scene.textures.${n}.scale = ${f(Math.abs(m.normalScale?.x ?? 1))}`); S('bumptex', n); } }
    else if (m.bumpMap) { const t = await imgTex(m.bumpMap); const h = m.userData?.spec?.height_scale ?? (m.bumpScale || 1) / 40; if (t) S('bumptex', scaleTex(t, f(h))); }
    // see-through: opacity and the colour picture's alpha (cut-outs)
    if (m.transparent && m.opacity < 1 && tr < 0.001) S('transparency', f(m.opacity));
    else if ((m.alphaTest > 0 || m.transparent) && m.map && m.map.format !== THREE.RGBFormat) { const t = await imgTex(m.map, { channel: 'alpha' }); if (t) S('transparency', t); }
    if (m.alphaMap) notes.add('Alpha maps are not used by LuxCoreRender (the base colour\'s alpha is).');
    return id;
  };
  // meshes: one shape per geometry (and material group), placed by its matrix; displacement maps
  // tessellate the mesh and move it
  const shapes = new Map(); let nS = 0, nO = 0, tris = 0;
  const meshes = []; sc.traverseVisible((x) => { if (x.isMesh && x.geometry?.attributes?.position) meshes.push(x); });
  for (const me of meshes) {
    const g = me.geometry; const mats = Array.isArray(me.material) ? me.material : [me.material];
    const groups = Array.isArray(me.material) && g.groups.length ? g.groups : [null];
    for (const gr of groups) {
      const m = mats[gr ? gr.materialIndex : 0]; if (!m || m.visible === false) continue;
      const sk = `${g.uuid}:${g.attributes.position.version}:${gr ? gr.start : 'all'}`;
      let sh = shapes.get(sk);
      if (!sh) {
        const name = `mesh_${g.uuid.slice(0, 8)}_${g.attributes.position.version}_${gr ? gr.start : 'a'}.ply`;
        const ply = sent.has(name) ? null : plyOf(g, gr); if (ply && !ply.tris) continue;
        const file = ply ? add(name, ply.bytes) : DIR + name;
        sh = `s${nS++}`; L.push(`scene.shapes.${sh}.type = "mesh"`, `scene.shapes.${sh}.ply = ${q(file)}`); shapes.set(sk, sh); tris += ply?.tris || 0;
      }
      let shape = sh;
      if (m.displacementMap && m.displacementScale) {
        const t = await imgTex(m.displacementMap);
        if (t) { const sub = `s${nS++}`, dis = `s${nS++}`; L.push(`scene.shapes.${sub}.type = "subdiv"`, `scene.shapes.${sub}.source = ${sh}`, `scene.shapes.${sub}.maxlevel = 3`,
          `scene.shapes.${dis}.type = "displacement"`, `scene.shapes.${dis}.source = ${sub}`, `scene.shapes.${dis}.map = ${t}`, `scene.shapes.${dis}.scale = ${f(m.displacementScale)}`, `scene.shapes.${dis}.offset = ${f(m.displacementBias || 0)}`, `scene.shapes.${dis}.normalsmooth = 1`); shape = dis; }
      }
      const mid = await material(m, !!g.attributes.color);
      const oid = `o${nO++}`; L.push(`scene.objects.${oid}.shape = ${shape}`, `scene.objects.${oid}.material = ${mid}`, `scene.objects.${oid}.transformation = ${me.matrixWorld.elements.map(f).join(' ')}`);
      if (m.matte) L.push(`scene.objects.${oid}.camerainvisible = 1`);   // fur strands: in reflections and shadows only (the fur itself is drawn over the picture)
    }
  }
  // lights
  let nL = 0; const p = new THREE.Vector3(), t = new THREE.Vector3();
  sc.traverseVisible((x) => {
    if (!x.isLight || x.intensity <= 0) return; const id = `l${nL++}`; const c = x.color;
    p.setFromMatrixPosition(x.matrixWorld);
    if (x.isDirectionalLight) { t.setFromMatrixPosition(x.target.matrixWorld); const d = t.clone().sub(p).normalize(); L.push(`scene.lights.${id}.type = "sharpdistant"`, `scene.lights.${id}.direction = ${v3([d.x, d.y, d.z])}`, `scene.lights.${id}.gain = ${col(c, x.intensity)}`); }
    else if (x.isSpotLight) { t.setFromMatrixPosition(x.target.matrixWorld); const deg = (x.angle * 180) / Math.PI;
      L.push(`scene.lights.${id}.type = "spot"`, `scene.lights.${id}.position = ${v3([p.x, p.y, p.z])}`, `scene.lights.${id}.target = ${v3([t.x, t.y, t.z])}`, `scene.lights.${id}.coneangle = ${f(deg)}`, `scene.lights.${id}.conedeltaangle = ${f(deg * (x.penumbra || 0))}`, `scene.lights.${id}.gain = ${col(c, x.intensity)}`); }
    else if (x.isRectAreaLight) {   // approximated by a hemisphere spot at its centre (same power, harder shadows): noted
      t.set(0, 0, -1).transformDirection(x.matrixWorld).add(p);
      L.push(`scene.lights.${id}.type = "spot"`, `scene.lights.${id}.position = ${v3([p.x, p.y, p.z])}`, `scene.lights.${id}.target = ${v3([t.x, t.y, t.z])}`, `scene.lights.${id}.coneangle = 89`, `scene.lights.${id}.conedeltaangle = 60`, `scene.lights.${id}.gain = ${col(c, x.intensity * x.width * x.height)}`);
      notes.add('Area lights are drawn by LuxCoreRender as soft-edged wide spots (same power, sharper shadows).');
    }
    else if (x.isPointLight) L.push(`scene.lights.${id}.type = "point"`, `scene.lights.${id}.position = ${v3([p.x, p.y, p.z])}`, `scene.lights.${id}.gain = ${col(c, x.intensity * 4 * Math.PI)}`);
    else { nL--; notes.add(`${x.type} lights are not used by LuxCoreRender.`); }
  });
  // world light: the same environment the built-in path tracer uses (gradient or HDRI), baked to .hdr
  const env = sc.environment;
  if (env && env.image?.data && (sc.environmentIntensity ?? 1) > 0) {
    const rot = sc.environmentRotation?.y || 0; const W = Math.min(2048, Math.max(256, env.image.width));
    const name = `world_${env.uuid.slice(0, 8)}_${env.version}_${Math.round(rot * 1000)}_${W}.hdr`;
    const file = sent.has(name) ? DIR + name : add(name, envToLux(env, rot, W));
    L.push(`scene.lights.world.type = "infinite"`, `scene.lights.world.file = ${q(file)}`, `scene.lights.world.gamma = 1`, `scene.lights.world.gain = ${v3([1, 1, 1].map(() => sc.environmentIntensity ?? 1))}`);
    nL++;
  }
  if (!nL) notes.add('The scene has no light: LuxCoreRender\'s picture is black except for glowing materials.');
  // camera
  const W = o.width, H = o.height; const cp = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld); if (cam.near < 0) cp.addScaledVector(new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld), cam.near);   // orthographic: start behind, as the viewport does
  const fwd = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld); const up = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld); const tgt = cp.clone().add(fwd);
  if (cam.isOrthographicCamera) {
    const hw = (cam.right - cam.left) / 2 / cam.zoom, hh = (cam.top - cam.bottom) / 2 / cam.zoom;
    L.push('scene.camera.type = "orthographic"', `scene.camera.screenwindow = ${v3([-hw, hw, -hh, hh])}`);
  } else {
    const vfov = cam.fov; const fov = W >= H ? (2 * Math.atan(Math.tan((vfov * Math.PI) / 360) * (W / H)) * 180) / Math.PI : vfov;
    L.push('scene.camera.type = "perspective"', `scene.camera.fieldofview = ${f(fov)}`);
    if (cam.fStop && cam.fStop < 1e5 && cam.focusDistance) { const fl = cam.getFocalLength() / 1000; L.push(`scene.camera.lensradius = ${f(fl / (2 * cam.fStop))}`, `scene.camera.focaldistance = ${f(cam.focusDistance)}`); }
  }
  L.push(`scene.camera.lookat.orig = ${v3([cp.x, cp.y, cp.z])}`, `scene.camera.lookat.target = ${v3([tgt.x, tgt.y, tgt.z])}`, `scene.camera.up = ${v3([up.x, up.y, up.z])}`);
  if (cam.near > 0) L.push('scene.camera.cliphither = ' + f(cam.near)); if (cam.far) L.push('scene.camera.clipyon = ' + f(cam.far));
  // render settings
  const eng = o.device === 'gpu' ? 'PATHOCL' : o.light === 'bidir' ? 'BIDIRCPU' : 'PATHCPU';
  const R = [`renderengine.type = "${eng}"`, `sampler.type = "${eng === 'BIDIRCPU' ? 'METROPOLIS' : 'SOBOL'}"`, `film.width = ${W}`, `film.height = ${H}`,
    `film.filter.type = "BLACKMANHARRIS"`, `film.filter.width = 1.5`,
    `path.pathdepth.total = ${o.bounces + 1}`, `path.pathdepth.diffuse = ${o.bounces}`, `path.pathdepth.glossy = ${o.bounces}`, `path.pathdepth.specular = ${Math.max(o.bounces, o.transmissive)}`,
    `light.maxdepth = ${o.bounces + 1}`, `path.maxdepth = ${o.bounces + 1}`,
    `batch.haltspp = ${o.samples}`, `batch.halttime = ${o.timeLimit || 0}`,
    // a firefly clamp keeps rare bright paths (caustics, small lights) from speckling the picture
    `path.clamping.variance.maxvalue = ${o.clamp ?? 0}`];
  // caustics: LuxCore's PhotonGI caustic cache (photons traced from the lights once, then looked up):
  // smooth and denoiser-friendly; its lookup radius follows the size of the scene
  if (o.caustics && eng !== 'BIDIRCPU') {
    const box = new THREE.Box3(); for (const me of meshes) box.expandByObject(me); const diag = box.isEmpty() ? 10 : box.getSize(new THREE.Vector3()).length();
    const big = o.samples >= 512;
    R.push('path.photongi.sampler.type = "METROPOLIS"', `path.photongi.photon.maxcount = ${big ? 3000000 : 1000000}`, 'path.photongi.caustic.enabled = 1', `path.photongi.caustic.maxsize = ${big ? 1500000 : 500000}`,
      `path.photongi.caustic.lookup.radius = ${f(Math.max(0.005, Math.min(0.08, diag * 0.0015)))}`, 'path.photongi.caustic.updatespp = 0', `path.photongi.photon.maxdepth = ${Math.max(4, o.transmissive)}`);
  }
  if (eng === 'PATHOCL') R.push('opencl.gpu.use = 1', 'opencl.cpu.use = 0', 'opencl.native.threads.count = 0');
  let pi = 0;
  if (o.denoise) R.push(`film.imagepipelines.0.${pi++}.type = "INTEL_OIDN"`);
  R.push(`film.imagepipelines.0.${pi++}.type = "TONEMAP_LINEAR"`, `film.imagepipelines.0.${pi - 1}.scale = 1`);
  const outs = ['RGB_IMAGEPIPELINE', 'ALPHA']; if (o.denoise) outs.push('ALBEDO', 'AVG_SHADING_NORMAL');
  outs.forEach((k, i) => R.push(`film.outputs.${i}.type = "${k}"`, `film.outputs.${i}.filename = "out${i}.${k === 'RGB_IMAGEPIPELINE' ? 'exr' : 'exr'}"`));
  return { cfg: R.join('\n') + '\n', scn: [...L, ...C].join('\n') + '\n', files, stats: { meshes: meshes.length, objects: nO, shapes: nS, tris, lights: nL, materials: nM }, notes: [...notes], engine: eng };
}
