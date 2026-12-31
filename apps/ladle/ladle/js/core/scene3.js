// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// 3D views (no DOM): a layer { type: 'view3d', scene } shows a small 3D scene, between the other layers. Units and axes are Godot's (metres, Y up, the camera looks along -Z).
// scene = { cam: { p: [x, y, z], r: [x, y, z] (radians, Godot's YXZ order), fov, ortho: 0 = perspective, else the height it sees }, amb: { c, e }, px: 1…8 (large pixels), out: false = only to design on (a game scene behind the HUD), objs }
// obj = { id, name, on, p, r, s, kind: 'mesh' | 'light', src, mat, clip }
//   src = { asset, parts: [names] | null = all, up } a .glb of the project · { shape: 'box'…, } · { path, depth, bevel, unit } a drawn shape with depth · { ref: 'res://…', size } a model that stays in the Godot project
//   light = { type: 'sun' | 'omni' | 'spot', c, e, range, angle }
//   bones = { bone: [x, y, z] } a turn on top of the model's own pose (or of its animation) · mat.pic = a picture of the project on the object
// Values that can have keys: '3d:<id>.b.<bone>', '3d:cam.p', '3d:cam.r', '3d:cam.fov', '3d:<id>.p' '.r' '.s', '3d:<id>.e' (a light's strength), '3d:<id>.v.<field>' (a look's field)
import { newId } from './anim.js';
import { lookValue, lookFields } from './looks3.js';
export const SHAPES3 = { box: 'box', sphere: 'circle', cylinder: 'cylinder', cone: 'cone', torus: 'torus', plane: 'square', capsule: 'pill', prism: 'triangle', gem: 'gem' };
export const newScene = () => ({ cam: { p: [0, 0.9, 4.2], r: [-0.2, 0, 0], fov: 45, ortho: 0 }, amb: { c: [0.75, 0.78, 1], e: 0.35 }, px: 1, out: true, objs: [newLight('sun', 'Sun')] });
export const newObj = (name, src, o = {}) => ({ id: newId('o'), name, on: true, kind: 'mesh', p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], src, mat: { look: src.asset || src.ref ? 'model' : 'std', v: {} }, ...o });
export const newLight = (type, name, o = {}) => ({ id: newId('o'), name, on: true, kind: 'light', p: type === 'sun' ? [2, 3, 2] : [1.5, 2, 1.5], r: [-0.9, 0.6, 0], s: [1, 1, 1], light: { type, c: [1, 0.97, 0.92], e: 1, range: 8, angle: 0.6 }, ...o });
export const objOf = (n, id) => n.scene?.objs.find((o) => o.id === id) || null;
export const parse3 = (prop) => { const s = prop.slice(3), i = s.indexOf('.'); return [s.slice(0, i), s.slice(i + 1)]; };
export const arity = (n, prop) => { const [id, k] = parse3(prop); return k === 'fov' || k === 'e' || k === 'ortho' ? 1 : k.startsWith('v.') ? lookValue(objOf(n, id)?.mat, k.slice(2)).length : 3; };
/** the value of a 3D property at rest */
export function get3(n, prop) { const [id, k] = parse3(prop), o = id === 'cam' ? n.scene?.cam : objOf(n, id); if (!o) return [0, 0, 0]; if (k === 'fov' || k === 'ortho') return [o[k]]; if (k === 'e') return [o.light?.e ?? 0]; if (k.startsWith('v.')) return lookValue(o.mat, k.slice(2)); if (k.startsWith('b.')) return o.bones?.[k.slice(2)] || [0, 0, 0]; return o[k]; }
export function set3(n, prop, v) { const [id, k] = parse3(prop), o = id === 'cam' ? n.scene?.cam : objOf(n, id); if (!o) return; if (k === 'fov' || k === 'ortho') o[k] = v[0]; else if (k === 'e') o.light.e = v[0]; else if (k.startsWith('v.')) (o.mat.v ||= {})[k.slice(2)] = v.length > 1 ? [...v] : v[0]; else if (k.startsWith('b.')) { const b = k.slice(2); if (v.some((q) => Math.abs(q) > 1e-5)) (o.bones ||= {})[b] = [...v]; else if (o.bones) { delete o.bones[b]; if (!Object.keys(o.bones).length) delete o.bones; } } else o[k] = [...v]; }
export const label3 = (n, prop, T) => { const [id, k] = parse3(prop), who = id === 'cam' ? T('v3.camera') : objOf(n, id)?.name || '?', f = k.startsWith('v.') ? lookFields(objOf(n, id)?.mat).find((x) => x.pk === k.slice(2))?.label || k.slice(2) : k.startsWith('b.') ? k.slice(2) : T('v3.k.' + k); return `${who} · ${f}`; };
/** the tracks of a view in an animation */
export const tracks3 = (n, a) => a.tracks.filter((t) => t.node === n.id && t.prop.startsWith('3d:') && t.keys.length);
export const alive3 = (n, p) => p.anims.some((a) => tracks3(n, a).length) || (n.scene?.objs || []).some((o) => o.on && (o.clip || (o.mat && o.kind === 'mesh' && /\bTIME\b/.test(o.mat.look === 'code' ? o.mat.code : o.mat.look === 'hologram' ? 'TIME' : ''))));
/** forgets keys of what is not there any more */
export function prune3(n, anims) { for (const a of anims) a.tracks = a.tracks.filter((t) => { if (t.node !== n.id || !t.prop.startsWith('3d:')) return true; const [id, k] = parse3(t.prop); if (id === 'cam') return true; const o = objOf(n, id); return !!o && (!k.startsWith('v.') || lookFields(o.mat).some((f) => f.pk === k.slice(2))); }); }

// ---------------------------------------------------------------- matrices, as three.js and Godot have them (columns)
/** rotation YXZ: 3 × 3, row by row */
export function basis([x, y, z]) { const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z), ce = c * e, cf = c * f, de = d * e, df = d * f; return [[ce + df * b, de * b - cf, a * d], [a * f, a * e, -b], [cf * b - de, df + ce * b, a * c]]; }
/** the angles of a rotation (rows), YXZ */
export function euler(m) { const x = Math.asin(Math.max(-1, Math.min(1, -m[1][2]))); return Math.abs(m[1][2]) < 0.9999999 ? [x, Math.atan2(m[0][2], m[2][2]), Math.atan2(m[1][0], m[1][1])] : [x, Math.atan2(-m[2][0], m[0][0]), 0]; }
/** the angles of a camera at p that looks at q */
export function lookAt(p, q) { const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(...d) || 1; return [Math.asin(Math.max(-1, Math.min(1, d[1] / l))), Math.atan2(-d[0], -d[2]), 0]; }
export const turn = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
export const unturn = (m, v) => [0, 1, 2].map((i) => m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]);
/** a point → where it is in the layer: [x, y, distance], or null behind the camera. cam = { p, r, fov, ortho } */
export function project(cam, w, h, q) { const v = unturn(basis(cam.r), [q[0] - cam.p[0], q[1] - cam.p[1], q[2] - cam.p[2]]), k = cam.ortho ? h / cam.ortho : h / 2 / Math.tan(cam.fov * Math.PI / 360) / Math.max(1e-4, -v[2]); if (!cam.ortho && v[2] > -0.01) return null; return [w / 2 + v[0] * k, h / 2 - v[1] * k, -v[2]]; }
/** the ray under a point of the layer: { o, d } */
export function ray(cam, w, h, x, y) { const m = basis(cam.r); if (cam.ortho) { const k = cam.ortho / h, a = turn(m, [(x - w / 2) * k, (h / 2 - y) * k, 0]); return { o: cam.p.map((v, i) => v + a[i]), d: turn(m, [0, 0, -1]) }; } const k = Math.tan(cam.fov * Math.PI / 360) * 2 / h, d = turn(m, [(x - w / 2) * k, (h / 2 - y) * k, -1]), l = Math.hypot(...d); return { o: [...cam.p], d: d.map((v) => v / l) }; }
