// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk .wsk files (gzip-compressed JSON, see the Kitchen Suite guide): each piece becomes one model in Spatula,
// each part of the piece one node you can animate (a hologram that spins, a door that opens…).
// The shapes are built with Whisk's own geometry code (whiskgeom.js) and Whisk's built-in pixel textures.
import * as THREE from '../../vendor/three.module.js';
import { buildFaces, newell, faceUV, faceShade, partMatrix, MESH_SOURCE, SHAPES } from './whiskgeom.js';
import { godotName } from './models.js';

async function gunzip(b) { const s = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip')); return new Uint8Array(await new Response(s).arrayBuffer()); }
export async function decodeWsk(bytes) {
  let b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); if (b[0] === 0x1f && b[1] === 0x8b) b = await gunzip(b);
  let doc; try { doc = JSON.parse(new TextDecoder().decode(b)); } catch { throw new Error('This is not a Whisk file'); }
  const col = doc && doc.format === 'whisk' ? doc.collection : doc;          // a plain collection .json works too
  if (!col || !Array.isArray(col.pieces)) throw new Error('This is not a Whisk file');
  return col;
}
// ---------------------------------------------------------------- textures (built-in Whisk textures + the collection's own)
let builtins = null; const TEXCACHE = new Map();
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('picture')); i.src = src; });
async function builtinMeta() { if (!builtins) builtins = fetch('assets/whisk-textures/textures.json').then(r => r.json()).then(list => Object.fromEntries(list.map(m => [m.id, m]))).catch(() => ({})); return builtins; }
function makeTex(canvas) { const t = new THREE.CanvasTexture(canvas); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; }
function toCanvas(img) { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0); return c; }
async function texture(col, id) {
  const key = (col.name || '') + '|' + id; if (TEXCACHE.has(key)) return TEXCACHE.get(key);
  const p = (async () => {
    const own = (col.textures || []).find(t => t.id === id);
    if (own) return { canvas: toCanvas(await loadImg(own.png)), tile: own.tile || 2, mode: own.mode || 'tile' };
    const meta = await builtinMeta(); const m = meta[id] || meta.stone_l || Object.values(meta)[0]; if (!m) return null;
    return { canvas: toCanvas(await loadImg('assets/whisk-textures/' + m.file)), tile: m.tile || 2, mode: m.mode || 'tile' };
  })().catch(() => null);
  TEXCACHE.set(key, p); return p;
}
// hue / saturation / brightness of a part (the same maths as Whisk: baked into a copy of the texture)
function hsvCanvas(src, h, s, v) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const x = c.getContext('2d'); x.drawImage(src, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), A = d.data;
  for (let i = 0; i < A.length; i += 4) {
    const r = A[i] / 255, g = A[i + 1] / 255, b = A[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), dd = mx - mn; let hh = 0;
    if (dd) hh = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4; hh = (hh / 6 + 1) % 1;
    let ss = mx ? dd / mx : 0, vv = mx; hh = (hh + h / 360 + 1) % 1; ss = Math.max(0, Math.min(1, ss * (1 + s / 100))); vv = Math.max(0, Math.min(1, vv * (1 + v / 100)));
    const k = Math.floor(hh * 6), f = hh * 6 - k, p = vv * (1 - ss), q = vv * (1 - f * ss), t = vv * (1 - (1 - f) * ss);
    const [R, G, B] = [[vv, t, p], [q, vv, p], [p, vv, t], [p, q, vv], [t, p, vv], [vv, p, q]][k % 6]; A[i] = R * 255; A[i + 1] = G * 255; A[i + 2] = B * 255;
  }
  x.putImageData(d, 0, 0); return c;
}
function material(te, part) {
  if (!te) return new THREE.MeshBasicMaterial({ color: 0x888888, vertexColors: true });
  const m = part.mat || {}; const cv = (m.h || m.s || m.v) ? hsvCanvas(te.canvas, m.h || 0, m.s || 0, m.v || 0) : te.canvas;
  const mat = new THREE.MeshBasicMaterial({ map: makeTex(cv), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }); return mat;
}
// ---------------------------------------------------------------- one piece -> a three.js group with one mesh per part
export async function buildWskPiece(col, pieceId) {
  const piece = col.pieces.find(p => p.id === pieceId) || col.pieces[0]; const root = new THREE.Group(); root.name = godotName(piece?.name || 'Piece');
  if (!piece) return root;
  // imported meshes inside the collection (Whisk 'mesh' parts)
  const assets = col.assets || {}; const meshTex = new Map();
  MESH_SOURCE.get = (id) => { const a = assets[id]; return a ? { pos: a.pos, uv: a.uv, idx: a.idx } : null; };
  let n = 0;
  for (const part of piece.parts || []) {
    n++; let faces; try { faces = buildFaces(part.shape, part.p); } catch { continue; } if (!faces.length) continue;
    const mesh = part.shape === 'mesh' ? await meshPart(part, faces, assets, meshTex) : await shapePart(col, part, faces);
    mesh.name = godotName(part.name || (SHAPES[part.shape]?.label || part.shape) + ' ' + n);
    const M = partMatrix(part); M.decompose(mesh.position, mesh.quaternion, mesh.scale); root.add(mesh);
  }
  return root;
}
async function shapePart(col, part, faces) {
  const mm = part.mat || {}; const teMain = await texture(col, mm.tex), teCap = part.cap ? await texture(col, part.cap) : teMain;
  const ts = mm.ts || 1; const pos = [], uv = [], colr = [], groups = [[], []];
  faces.forEach(f => groups[(f.role === 'top' && part.cap) ? 1 : 0].push(f));
  const geo = new THREE.BufferGeometry(); let start = 0; const M = partMatrix(part), NM = new THREE.Matrix3().getNormalMatrix(M);
  groups.forEach((list, gi) => {
    const te = gi ? teCap : teMain;
    for (const f of list) {
      const nrm = newell(f.v).normalize(); const mode = mm.map && mm.map !== 'auto' && !String(mm.map).startsWith('belt') ? mm.map : ((te?.mode === 'decal' || f.map === 'fit') ? 'fit' : 'tile');
      const uvs = faceUV(f.v, nrm, mode, (te?.tile || 2) * ts); const s = faceShade(nrm.clone().applyMatrix3(NM).normalize());
      for (let k = 1; k < f.v.length - 1; k++) for (const i of [0, k, k + 1]) { const v = f.v[i]; pos.push(v.x, v.y, v.z); uv.push(uvs[i][0], uvs[i][1]); colr.push(s, s, s); }
    }
    const cnt = pos.length / 3 - start; if (cnt) geo.addGroup(start, cnt, gi); start = pos.length / 3;
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  return new THREE.Mesh(geo, [material(teMain, part), material(teCap, part)]);
}
async function meshPart(part, faces, assets, meshTex) {
  const pos = [], uv = [], colr = []; for (const f of faces) for (let k = 0; k < 3; k++) { pos.push(f.v[k].x, f.v[k].y, f.v[k].z); uv.push(...f.uvs[k]); colr.push(1, 1, 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); geo.computeVertexNormals();
  const a = assets[part.p.asset]; let te = null;
  if (a?.png) { if (!meshTex.has(a.png)) meshTex.set(a.png, loadImg(a.png).then(i => ({ canvas: toCanvas(i), tile: 1, mode: 'fit' })).catch(() => null)); te = await meshTex.get(a.png); }
  const mat = material(te, part); if (mat.map) mat.map.flipY = false; return new THREE.Mesh(geo, mat);
}
