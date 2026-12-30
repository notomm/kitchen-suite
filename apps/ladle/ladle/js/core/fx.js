// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// A layer's shader as data (no DOM): which shader it uses, the values at a time, and the area of the picture that the shader needs.
import { P, value, local, walk, isShown, setFxLookup } from './doc.js';
import { inner, animIn } from './comp.js';
import { apply, boundsOf } from './geom.js';
import { maskOf, hasLook, lookPad } from './extras.js';
import { hasPins, meshOf, bend, poseOf } from './puppet.js';
import { alive3 } from './scene3.js';
import { loops } from './sheet.js';
import { bends } from './gdshader.js';
import { exposed, defaultOf, reach, compile } from './shader.js';
/** where a shader with vertex() paints (render.js asks the graphics card) */
export const BEND = { box: null };
export const shaderOf = (n, doc = P.doc) => (n?.fx && doc?.shaders?.find((s) => s.id === n.fx.shader)) || null;
export const active = (n) => !!n.fx?.on && !!shaderOf(n);
const pack = (v) => (Array.isArray(v) ? v : [v]);
/** 'fx:g1.amount' → the layer's own value, else the shader's */
const lookup = { get: (n, prop) => { const pk = prop.slice(3), sh = shaderOf(n); return pack(n.fx?.v?.[pk] ?? (sh ? defaultOf(sh, pk) : 0) ?? 0); }, set: (n, prop, v) => { if (!n.fx) return; (n.fx.v ||= {})[prop.slice(3)] = v.length > 1 ? [...v] : v[0]; }, info: (n, prop) => { const sh = shaderOf(n), pk = prop.slice(3), e = sh && exposed(sh).find((x) => x.pk === pk); return e ? { n: e.f.t === 'c' ? 3 : 1, label: e.label, pk } : null; } };
setFxLookup(lookup); export const fxInfo = lookup.info;
export const fxValue = (n, sh, pk, an, t) => (exposed(sh).some((e) => e.pk === pk) ? value(n, 'fx:' + pk, an, t) : pack(defaultOf(sh, pk)));
/** all the values of the shader's fields at a time: Map pk → [numbers] */
export function fxValues(n, sh, ir, an, t) { const ex = new Set(exposed(sh).map((e) => e.pk)); return new Map([...ir.params.keys()].map((pk) => [pk, ex.has(pk) && shaderOf(n) ? value(n, 'fx:' + pk, an, t) : pack(defaultOf(sh, pk))])); }
/** the box of what a layer draws, children included, in its own pixels. grow: true = also where its shader, shadow and glow can paint, 'fx' = only the shader, false = neither */
export function drawnBox(n, an, t, grow = true) {
  const pad = n.type === 'path' && n.style.stroke ? n.style.strokeW / 2 : n.type === 'text' && n.style.stroke ? n.style.strokeW + (n.along ? n.style.size * 1.3 : 0) : n.along ? n.style.size * 1.3 : 0, in_ = animIn(n, an), pts = n.type === 'group' || n.type === 'use' ? [] : [[-pad, -pad], [n.w + pad, n.h + pad]], mk = maskOf(n);
  for (const k of mk ? [mk] : inner(n)) { if (!isShown(k)) continue; const b = drawnBox(k, in_, t), m = local(k, in_, t); if (b) for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) pts.push(apply(m, b.x + x * b.w, b.y + y * b.h)); }
  if (!pts.length) return null; let b = hasPins(n) ? boundsOf(((m) => bend(m, poseOf(n, an, t)))(meshOf(n))) : boundsOf(pts); const sh = grow && active(n) ? shaderOf(n) : null; if (sh) { const r = reach(sh, (pk) => fxValue(n, sh, pk, an, t), [n.w, n.h]); b = { x: b.x - r, y: b.y - r, w: b.w + 2 * r, h: b.h + 2 * r }; if (grow === true && BEND.box && bends(sh)) b = BEND.box(n, an, t, b) || b; } if (grow === true && hasLook(n)) { const [l, u, r, d] = lookPad(n); b = { x: b.x - l, y: b.y - u, w: b.w + l + r, h: b.h + u + d }; } return b;
}
export const wholePx = (b) => { const x = Math.floor(b.x), y = Math.floor(b.y); return { x, y, w: Math.max(1, Math.ceil(b.x + b.w) - x), h: Math.max(1, Math.ceil(b.y + b.h) - y) }; };
/** the box that is large enough at every moment of every animation */
export function wholeBox(n, anims, grow = 'fx') { const L = [drawnBox(n, null, 0, grow)]; for (const a of anims) if (a.tracks.length) for (let i = 0, k = Math.ceil(a.length * 30); i <= k; i++) L.push(drawnBox(n, a, a.length * i / k, grow)); const B = L.filter(Boolean); return wholePx(B.length ? boundsOf(B.flatMap((b) => [[b.x, b.y], [b.x + b.w, b.y + b.h]])) : { x: 0, y: 0, w: n.w, h: n.h }); }
/** after a shader changed: forgets values and keys of fields that are not there any more */
export function prune(doc = P.doc) { for (const p of doc.pieces) walk(p.nodes, (n) => { const sh = shaderOf(n, doc), ok = new Set(sh ? exposed(sh).map((e) => e.pk) : []); if (!sh) delete n.fx; for (const k of Object.keys(n.fx?.v || {})) if (!ok.has(k)) delete n.fx.v[k]; for (const a of p.anims) a.tracks = a.tracks.filter((t) => t.node !== n.id || !t.prop.startsWith('fx:') || ok.has(t.prop.slice(3))); }); }
/** gives a layer a shader (or takes it away: null) */
export function setShader(n, id) { if (n.fx?.shader === id) return; if (!id) delete n.fx; else n.fx = { shader: id, on: true, res: n.fx?.res || 1, v: {} }; prune(); }
export const usersOf = (sh, doc = P.doc) => { const L = []; for (const p of doc.pieces) walk(p.nodes, (n) => { if (n.fx?.shader === sh.id) L.push(n); }); return L; };
/** does anything on this piece move by itself (a shader with a clock)? */
export function hasClock(p) { let r = false; const seen = new Map(); const go = (n) => { if (n.type === 'use') walk(inner(n), go); if (n.visible && (loops(n) || (n.type === 'view3d' && alive3(n, { anims: [] })))) r = true; if (n.visible && active(n)) { const s = shaderOf(n); if (!seen.has(s)) seen.set(s, compile(s).time); r ||= seen.get(s); } }; walk(p.nodes, go); return r; }
