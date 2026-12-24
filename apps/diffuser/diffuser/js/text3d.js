// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// 3D text and booleans.
//   Text: a TextMesh (MeshInstance3D props.mesh) keeps its words and font; the shape is made here from the font's outlines
//   (opentype.js), overlapping strokes joined (Manifold), then extruded with an optional bevel.
//   Booleans: props.booleans = [{ id, op: 'subtract'|'union'|'intersect', hide }] on a MeshInstance3D: other nodes cut it, join
//   it or keep only the overlap, live and without changing the originals (Manifold, so results are always closed solids that
//   liquids, cloth and exports can use).
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { P, node, nodes, addAsset } from './doc.js';

export const TEXT_FONTS = [['Inter-700', 'Inter Bold'], ['Inter-400', 'Inter'], ['SpaceGrotesk-700', 'Space Grotesk Bold'], ['SpaceGrotesk-400', 'Space Grotesk'], ['JetBrainsMono-700', 'JetBrains Mono Bold'], ['Silkscreen-400', 'Silkscreen (pixel)'], ['VT323-400', 'VT323 (terminal)']];
export const isText = (n) => n?.type === 'MeshInstance3D' && n.props.mesh?.type === 'TextMesh';

// ---------- the two libraries, loaded the first time something needs them ----------
let M3 = null, OT = null, libs = null; export const readyListeners = new Set(); let version = 0;
const bump = () => { version++; for (const f of readyListeners) f(); };
const loadLibs = () => (libs ||= Promise.all([import('manifold-3d').then(async (m) => { const w = await m.default(); w.setup(); M3 = w; }), import('opentype').then((m) => { OT = m.parse ? m : m.default; })]).then(bump).catch((e) => { console.warn('text and booleans', e); libs = null; throw e; }));
const fonts = new Map();   // key -> { font, error, promise }
/** the parsed font, or null while it loads (then readyListeners are called) */
function fontOf(key) {
  if (!OT || !M3) { loadLibs().catch(() => {}); return null; }
  let f = fonts.get(key); if (f) return f.font || (f.error ? fallback(key) : null);
  f = { font: null, error: null }; fonts.set(key, f);
  f.promise = (async () => {
    try {
      let bytes; if (key.startsWith('asset:')) { const a = P.doc.assets[key.slice(6)]; bytes = a && P.blobs.get(a.id)?.get(a.main); if (!bytes) throw new Error('its file is not in the project'); bytes = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); }
      else { const r = await fetch(`fonts/3d/${TEXT_FONTS.some(([k]) => k === key) ? key : 'Inter-700'}.ttf`); bytes = await r.arrayBuffer(); }
      f.font = OT.parse(bytes);
    } catch (e) { f.error = e.message || String(e); fonts.set(key, f); }
    bump();
  })();
  return null;
}
const fallback = (key) => (key === 'Inter-700' ? null : fontOf('Inter-700'));
export const fontError = (key) => fonts.get(key)?.error || null;
export function forgetFont(key) { fonts.delete(key); glyphs.clear(); }
/** resolves when every text and boolean of the scene can be built (exports, renders) */
export async function shapesReady() {
  const all = Object.values(nodes()); if (!all.some((n) => isText(n) || n.props?.booleans?.length)) return false;
  await loadLibs(); for (const n of all) if (isText(n)) { fontOf(n.props.mesh.font); await fonts.get(n.props.mesh.font)?.promise; if (fonts.get(n.props.mesh.font)?.error) { fontOf('Inter-700'); await fonts.get('Inter-700')?.promise; } } return true;
}
/** changes whenever a font or library arrives, so that waiting shapes are built again */
export const shapesVersion = () => version;
/** checks a font file and puts it in the project: its 'asset:…' key */
export async function addFont(name, bytes) {
  await loadLibs(); let f; try { f = OT.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); } catch (e) { throw new Error(/woff2/i.test(name) ? 'WOFF2 fonts are not supported: use the .ttf or .otf file.' : `this font could not be read (${e.message || e})`); }
  const nm = f.names?.fullName?.en || f.names?.windows?.fullName?.en || f.names?.macintosh?.fullName?.en || name.replace(/\.\w+$/, ''); const main = name.replace(/[^\w.-]+/g, '_');
  const have = Object.values(P.doc.assets).find((a) => a.kind === 'font' && a.name === nm && P.blobs.get(a.id)?.get(a.main)?.length === bytes.length); if (have) return 'asset:' + have.id;
  return 'asset:' + addAsset({ name: nm, kind: 'font', files: new Map([[main, bytes]]), main }).id;
}

// ---------- letters ----------
const glyphs = new Map();   // font key + character + detail -> shapes (in em units)
function flatten(path, steps) {
  const out = []; let c = [], x = 0, y = 0; const add = (a, b) => { x = a; y = b; const l = c[c.length - 1]; if (!l || Math.hypot(l[0] - a, l[1] - b) > 1e-5) c.push([a, b]); };
  const end = () => { if (c.length > 2) { const a = c[0], b = c[c.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5) c.pop(); if (c.length > 2) out.push(c); } c = []; };
  for (const s of path.commands) {
    if (s.type === 'M') { end(); add(s.x, -s.y); } else if (s.type === 'L') add(s.x, -s.y);
    else if (s.type === 'Q') { const x0 = x, y0 = y; for (let i = 1; i <= steps; i++) { const t = i / steps, u = 1 - t; add(u * u * x0 + 2 * u * t * s.x1 + t * t * s.x, u * u * y0 - 2 * u * t * s.y1 - t * t * s.y); } }
    else if (s.type === 'C') { const x0 = x, y0 = y; for (let i = 1; i <= steps; i++) { const t = i / steps, u = 1 - t; add(u ** 3 * x0 + 3 * u * u * t * s.x1 + 3 * u * t * t * s.x2 + t ** 3 * s.x, u ** 3 * y0 - 3 * u * u * t * s.y1 - 3 * u * t * t * s.y2 - t ** 3 * s.y); } }
    else if (s.type === 'Z') end();
  }
  end(); return out;
}
const area = (c) => { let a = 0; for (let i = 0, j = c.length - 1; i < c.length; j = i++) a += c[j][0] * c[i][1] - c[i][0] * c[j][1]; return a / 2; };
const inside = (p, c) => { let r = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) if ((c[i][1] > p[1]) !== (c[j][1] > p[1]) && p[0] < (c[j][0] - c[i][0]) * (p[1] - c[i][1]) / (c[j][1] - c[i][1]) + c[i][0]) r = !r; return r; };
function glyphShapes(key, font, g, steps) {
  const k = key + '|' + g.index + '|' + steps; let s = glyphs.get(k); if (s) return s;
  let polys = flatten(g.getPath(0, 0, 1), steps);
  // joined where strokes overlap, so the letter is one clean outline (Manifold fills what turns anticlockwise; TrueType turns the other way)
  if (polys.reduce((t, c) => t + area(c), 0) < 0) for (const c of polys) c.reverse();
  if (polys.length) { const cs = new M3.CrossSection(polys); const cl = cs.simplify(0.006 / steps); polys = cl.toPolygons().map((c) => c.map((p) => [p[0], p[1]])); cs.delete(); cl.delete(); }
  const outer = polys.filter((c) => area(c) > 0).map((c) => ({ c, a: area(c), holes: [] })).sort((a, b) => a.a - b.a);
  for (const h of polys) if (area(h) < 0) outer.find((o) => inside(h[0], o.c))?.holes.push(h);
  s = outer.map(({ c, holes }) => ({ c, holes })); glyphs.set(k, s); return s;
}
/** where every letter and every caret position goes, in the node's space (the block is centred on the origin) */
export function textLayout(m) {
  const font = fontOf(m.font); if (!font) return null; const S = m.size, em = font.unitsPerEm; const cap = (font.tables.os2?.sCapHeight || font.charToGlyph('H').getMetrics().yMax || em * 0.7) / em * S; const LH = S * 1.2 * (m.line_spacing ?? 1);
  const lines = String(m.text ?? '').split('\n'); const letters = [], carets = []; let widest = 0; const H = cap + (lines.length - 1) * LH; const rows = [];
  for (const line of lines) {
    let x = 0; const row = { l: [], c: [0], w: 0 }; const gs = [...line].map((ch) => [ch, font.charToGlyph(ch)]);
    gs.forEach(([ch, g], i) => { row.l.push([g, x]); x += (g.advanceWidth || em * 0.5) / em * S; if (i < gs.length - 1) { x += (font.getKerningValue(g, gs[i + 1][1]) || 0) / em * S + (m.letter_spacing || 0) * S; } for (let q = 0; q < ch.length; q++) row.c.push(x); });
    row.w = x; widest = Math.max(widest, x); rows.push(row);
  }
  rows.forEach((r, i) => { const x0 = m.align === 'left' ? -widest / 2 : m.align === 'right' ? widest / 2 - r.w : -r.w / 2, y = H / 2 - cap - i * LH; for (const [g, x] of r.l) letters.push({ g, x: x0 + x, y }); for (const c of r.c) carets.push([x0 + c, y, i]); });
  return { font, letters, carets, cap, lineHeight: LH, width: widest, height: H };
}
export function textGeometry(m) {
  const L = textLayout(m); const empty = () => { const g = new THREE.BoxGeometry(1e-3, 1e-3, 1e-3); g.userData.empty = true; return g; }; if (!L) return empty();
  const steps = Math.max(1, Math.min(24, m.curve | 0 || 8)), S = m.size, depth = Math.max(1e-4, m.depth); const bevel = Math.max(0, Math.min(m.bevel || 0, S * 0.045, depth * 0.45)); const shapes = [];
  for (const { g, x, y } of L.letters) for (const { c, holes } of glyphShapes(m.font, L.font, g, steps)) { const v = (p) => new THREE.Vector2(p[0] * S + x, p[1] * S + y); const s = new THREE.Shape(c.map(v)); s.holes = holes.map((h) => new THREE.Path(h.map(v))); shapes.push(s); }
  if (!shapes.length) return empty();
  let g = new THREE.ExtrudeGeometry(shapes, { depth: depth - 2 * bevel, curveSegments: 1, steps: 1, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3 }); g.translate(0, 0, -depth / 2 + bevel); g.clearGroups();
  g = toCreasedNormals(g, 0.7); g.userData.closed = true; return g;
}

// ---------- booleans ----------
export const BOOL_OPS = [['subtract', 'Cut out'], ['union', 'Join'], ['intersect', 'Keep the overlap']];
/** the nodes that only shape others: shown as an outline, not rendered, exported or collided with */
export function hiddenCutters() { const s = new Set(); for (const n of Object.values(nodes())) if (n.type === 'MeshInstance3D' && n.props.booleans?.length) for (const b of n.props.booleans) if (b.hide !== false && b.id !== n.id && node(b.id)) s.add(b.id); return s; }
export const isCutter = (n) => !!n && hiddenCutters().has(n.id);
const meshesIn = (c) => { const l = []; c?.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !o.userData.pick && !o.userData.glyph && (!o.userData.helper || o.userData.cutter) && o.geometry?.attributes.position) l.push(o); }); return l; };
function solid(list, mats) {   // meshes as one Manifold: position, room for normals, uv
  const parts = []; let nv = 0, ni = 0; for (const [i, o] of list.entries()) { const g = o.geometry; const cnt = g.attributes.position.count; const ix = g.index ? g.index.array : null; parts.push([g, mats[i], cnt, ix]); nv += cnt; ni += ix ? ix.length : cnt; }
  const V = new Float32Array(nv * 8), I = new Uint32Array(ni); let a = 0, b = 0; const v = new THREE.Vector3();
  for (const [g, m, cnt, ix] of parts) { const p = g.attributes.position, uv = g.attributes.uv; const flip = m.determinant() < 0; for (let i = 0; i < cnt; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); const q = (a + i) * 8; V[q] = v.x; V[q + 1] = v.y; V[q + 2] = v.z; if (uv) { V[q + 6] = uv.getX(i); V[q + 7] = uv.getY(i); } } const n = ix ? ix.length : cnt; for (let i = 0; i < n; i += 3) { const t = [0, 1, 2].map((q) => a + (ix ? ix[i + q] : i + q)); I[b++] = t[0]; I[b++] = flip ? t[2] : t[1]; I[b++] = flip ? t[1] : t[2]; } a += cnt; }
  return new M3.Manifold(new M3.Mesh({ numProp: 8, vertProperties: V, triVerts: I }).merge());
}
const state = new Map();   // nodeId -> { sig, error, tris }
export const boolState = (id) => state.get(id) || null;
let cost = 0, last = 0;
/** brings every boolean up to date with where its nodes are now; returns the ids whose shape changed */
export function updateBooleans(contentOf, { force = false } = {}) {
  const out = []; const list = Object.values(nodes()).filter((n) => n.type === 'MeshInstance3D' && (n.props.booleans?.length || state.has(n.id))); if (!list.length) return out;
  const now = performance.now(); if (!force && now - last < cost * 3) return out;   // dragging a cutter through a heavy mesh: as often as the machine manages
  const seen = new Set(), busy = new Set(); let t0 = 0;
  const visit = (n) => {
    if (seen.has(n.id) || busy.has(n.id)) return; busy.add(n.id); const bs = (n.props.booleans || []).filter((b) => b.id !== n.id && node(b.id) && !busy.has(b.id));
    for (const b of bs) if (node(b.id).props?.booleans?.length) visit(node(b.id)); busy.delete(n.id); seen.add(n.id);
    const mesh = meshesIn(contentOf(n.id))[0]; if (!mesh) return; const base = mesh.userData.base || mesh.geometry;
    if (!bs.length) { if (mesh.userData.base) { mesh.geometry.dispose(); mesh.geometry = base; mesh.userData.base = null; out.push(n.id); } state.delete(n.id); return; }
    if (!M3) { loadLibs().catch(() => state.set(n.id, { sig: '', error: 'The boolean library could not be loaded.' })); return; }
    mesh.updateWorldMatrix(true, false); const inv = new THREE.Matrix4().copy(mesh.matrixWorld).invert(); const cuts = [];
    for (const b of bs) { const l = meshesIn(contentOf(b.id)); if (!l.length || l.every((o) => o.geometry.userData.empty)) continue; cuts.push([b, l, l.map((o) => { o.updateWorldMatrix(true, false); return new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld); })]); }
    const sig = base.uuid + cuts.map(([b, l, ms]) => b.op + l.map((o) => o.geometry.uuid).join() + ms.map((m) => m.elements.map((e) => e.toFixed(5)).join()).join()).join('|'); const st = state.get(n.id); if (st?.sig === sig && mesh.userData.base) return; if (st?.sig === sig && st.error) return;
    t0 ||= performance.now(); const trash = []; const keep = (m) => { trash.push(m); return m; }; let error = null, g = null;
    const name = (id) => `"${node(id)?.name}"`; const closedMsg = (id) => `${name(id)} is not a closed solid: booleans need shapes with an inside (a box, a text, a closed model), not a plane or an open mesh.`;
    try {
      let r; try { r = keep(solid([{ geometry: base }], [new THREE.Matrix4()])); } catch { throw new Error(closedMsg(n.id)); }
      for (const [b, l, ms] of cuts) {
        // each part of a model on its own first, so that one open part doesn't lose the rest
        const ps = []; for (let i = 0; i < l.length; i++) { try { ps.push(keep(solid([l[i]], [ms[i]]))); } catch { /* not closed */ } } if (!ps.length) { error = closedMsg(b.id); continue; }
        const c = ps.length > 1 ? keep(M3.Manifold.union(ps)) : ps[0]; r = keep(b.op === 'union' ? r.add(c) : b.op === 'intersect' ? r.intersect(c) : r.subtract(c));
      }
      r = keep(r.calculateNormals(35)); if (r.numTri()) {
        const m = r.getMesh(), k = m.numProp, V = m.vertProperties, c = V.length / k; const p = new Float32Array(c * 3), nn = new Float32Array(c * 3), uv = new Float32Array(c * 2);
        for (let i = 0; i < c; i++) { const q = i * k; p.set([V[q], V[q + 1], V[q + 2]], i * 3); nn.set([V[q + 3], V[q + 4], V[q + 5]], i * 3); uv.set([V[q + 6], V[q + 7]], i * 2); }
        g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(m.triVerts), 1)); g.userData.closed = true;
      } else error = 'Nothing is left: the shapes cancel each other out.';
    } catch (e) { error = e.message || String(e); }
    for (const m of trash) m.delete?.();
    if (mesh.userData.base) mesh.geometry.dispose(); mesh.userData.base = base; mesh.geometry = g || base.clone();
    state.set(n.id, { sig, error, tris: (g || base).index ? (g || base).index.count / 3 : base.attributes.position.count / 3 }); out.push(n.id);
  };
  for (const n of list) visit(n);
  for (const id of [...state.keys()]) if (!node(id)) state.delete(id);
  if (t0) { last = performance.now(); cost = last - t0; } return out;
}
/** a mesh the exporters can't describe as a Godot primitive */
export const customShape = (n) => isText(n) || !!n?.props.booleans?.length || (n?.type === 'MeshInstance3D' && !!n.props.inflate?.enabled);
/** Wavefront OBJ of a node's own shape: Godot imports it as a Mesh, so materials, cloth and scripts keep working on it */
export function shapeOBJ(content, name) {
  const o = meshesIn(content)[0]; if (!o) return null; const g = o.geometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv; const f = (v) => +v.toFixed(6); const L = [`o ${name}`];
  for (let i = 0; i < p.count; i++) L.push(`v ${f(p.getX(i))} ${f(p.getY(i))} ${f(p.getZ(i))}`); for (let i = 0; i < p.count; i++) L.push(`vt ${uv ? f(uv.getX(i)) : 0} ${uv ? f(uv.getY(i)) : 0}`); for (let i = 0; i < p.count; i++) L.push(`vn ${f(n.getX(i))} ${f(n.getY(i))} ${f(n.getZ(i))}`);
  const ix = g.index ? g.index.array : null, c = ix ? ix.length : p.count; for (let i = 0; i < c; i += 3) L.push('f ' + [0, 1, 2].map((q) => { const k = (ix ? ix[i + q] : i + q) + 1; return `${k}/${k}/${k}`; }).join(' ')); return L.join('\n') + '\n';
}
