// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// 2D auto-rig: a humanoid skeleton fitted to a 2D character (like the 3D auto-rig, without markers: the character's outline
// gives its height and middle, the proportions come from a template). Two templates: "side" (side-scroller, facing right:
// front/back arm and leg, F/B) and "front" (front view, left/right, L/R); "chibi" makes the head big (classic platformer heroes).
// A single picture is bent by the bones (puppet warp, weights automatic). A character made of parts (child pictures: head,
// arms…) gets each part attached to its bone (Godot: a Sprite2D under its Bone2D), by name first, else the nearest bone, and
// the root picture only follows the body bones. The bones can be moved afterwards like any 2D bone. Same bone names for every
// character, so the 2D starter packs fit them all.
import { P, children } from './core/doc.js';
import { addBone, makePuppet, bindWeights, imageToSkel } from './rig2d.js';

// [name, parent, head [x, y], tail [x, y]]: x across (+ = forward / the character's left), y from the top (0) to the soles (1),
// both in units of the character's height
const SIDE = (c) => { const sh = c ? 0.5 : 0.22, hip = c ? 0.7 : 0.52, el = c ? 0.6 : 0.37, wr = c ? 0.69 : 0.51, kn = c ? 0.84 : 0.75, an = 0.95, neck = c ? 0.47 : 0.18;
  const arm = (s, dx) => [[`UpperArm${s}`, 'Torso', [dx, sh], [dx, el]], [`ForeArm${s}`, `UpperArm${s}`, [dx, el], [dx + 0.01, wr]], [`Hand${s}`, `ForeArm${s}`, [dx + 0.01, wr], [dx + 0.02, wr + (c ? 0.05 : 0.06)]]];
  const leg = (s, dx) => [[`Thigh${s}`, 'Hips', [dx, hip], [dx, kn]], [`Shin${s}`, `Thigh${s}`, [dx, kn], [dx, an]], [`Foot${s}`, `Shin${s}`, [dx, an], [dx + (c ? 0.1 : 0.08), 0.985]]];
  return [['Hips', null, [0, hip], [0, hip - 0.06]], ['Torso', 'Hips', [0, hip - 0.06], [0, neck]], ['Head', 'Torso', [0, neck], [0.01, 0.02]], ...leg('B', -0.02), ...arm('B', -0.03), ...leg('F', 0.02), ...arm('F', 0.03)]; };
const FRONT = (c) => { const sh = c ? 0.5 : 0.22, hip = c ? 0.7 : 0.52, el = c ? 0.6 : 0.37, wr = c ? 0.69 : 0.51, kn = c ? 0.84 : 0.75, an = 0.95, neck = c ? 0.47 : 0.18, sx = c ? 0.13 : 0.11, lx = c ? 0.06 : 0.05;
  const arm = (s, k) => [[`UpperArm${s}`, 'Torso', [k * sx, sh], [k * (sx + 0.03), el]], [`ForeArm${s}`, `UpperArm${s}`, [k * (sx + 0.03), el], [k * (sx + 0.05), wr]], [`Hand${s}`, `ForeArm${s}`, [k * (sx + 0.05), wr], [k * (sx + 0.06), wr + 0.05]]];
  const leg = (s, k) => [[`Thigh${s}`, 'Hips', [k * lx, hip], [k * lx, kn]], [`Shin${s}`, `Thigh${s}`, [k * lx, kn], [k * lx, an]], [`Foot${s}`, `Shin${s}`, [k * lx, an], [k * (lx + 0.03), 0.985]]];
  return [['Hips', null, [0, hip], [0, hip - 0.06]], ['Torso', 'Hips', [0, hip - 0.06], [0, neck]], ['Head', 'Torso', [0, neck], [0, 0.02]], ...arm('R', -1), ...arm('L', 1), ...leg('R', -1), ...leg('L', 1)]; };
export const TEMPLATES = { side: SIDE, front: FRONT };

const pics = (o) => children(o.id).filter(c => c.type === 'sprite' && c.asset && P.doc.assets[c.asset]);
/** the character's box in the root's own space (pixels, Y down): its picture and its child pictures */
function extent(o) {
  const box = [Infinity, Infinity, -Infinity, -Infinity], add = (x0, y0, x1, y1) => { box[0] = Math.min(box[0], x0); box[1] = Math.min(box[1], y0); box[2] = Math.max(box[2], x1); box[3] = Math.max(box[3], y1); };
  const a = P.doc.assets[o.asset]?.meta; if (a) { const [x, y] = imageToSkel(o, a.w, a.h); add(x, y, x + a.w, y + a.h); }
  for (const c of pics(o)) { const b = P.doc.assets[c.asset].meta, p = c.props.position || [0, 0], s = c.props.scale || [1, 1], hw = b.w * Math.abs(s[0]) / 2, hh = b.h * Math.abs(s[1]) / 2; add(p[0] - hw, p[1] - hh, p[0] + hw, p[1] + hh); }
  return box;
}
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
/**
 * Fit the template to a 2D picture o (the caller makes the undo step). img: o's picture (an Image/canvas), for the warp mesh.
 * Returns { bones, parts } (parts = child pictures attached to bones).
 */
/** a layered character (a group of pictures, as from a .psd/.ora): the body picture takes the others as its children (same place
 * on screen, and the ones drawn behind it stay behind), so it can carry the skeleton. Returns the body. */
export function adoptParts(g) {
  const kids = pics(g); if (!kids.length) throw new Error('this group has no pictures');
  const area = (c) => { const m = P.doc.assets[c.asset].meta; return m.w * m.h * Math.abs((c.props.scale || [1, 1])[0] * (c.props.scale || [1, 1])[1]); };
  const body = kids.find(c => /^(body|torso|chest|trunk|corpo|busto)$/i.test(c.name.trim())) || kids.reduce((a, c) => area(c) > area(a) ? c : a);
  const bp = body.props.position || [0, 0], bs = body.props.scale || [1, 1], order = P.doc.objects.filter(c => c.parent === g.id), bi = order.indexOf(body);
  for (const c of kids) if (c !== body) { const p = c.props.position || [0, 0]; c.parent = body.id; c.props.position = [+((p[0] - bp[0]) / bs[0]).toFixed(2), +((p[1] - bp[1]) / bs[1]).toFixed(2)];
    if (order.indexOf(c) < bi) c.props.z_index = (c.props.z_index || 0) - 1; }
  return body;
}
export function autoRig2D(o, img, { view = 'side', chibi = false } = {}) {
  if (o.type !== 'sprite' || !o.asset) throw new Error('select a 2D picture (the character, or its body when it is made of parts)');
  if (o.rig?.bones?.length) throw new Error(`${o.name} already has bones: remove them first`);
  const box = extent(o), H = box[3] - box[1], cx = (box[0] + box[2]) / 2; if (!(H > 4)) throw new Error('the picture is empty');
  makePuppet(o, img); o.rig.auto = true;
  const at = ([x, y]) => [+(cx + x * H).toFixed(2), +(box[1] + y * H).toFixed(2)], ids = {};
  for (const [n, par, h, t] of TEMPLATES[view](chibi)) ids[n] = addBone(o, at(h), at(t), par ? ids[par].id : null, n);
  // the parts follow their bones: by name ("ForeArmF", "head", "UpperArmB"), else the bone nearest to the part's middle
  const parts = []; const bones = o.rig.bones, byName = new Map(bones.map(b => [b.name.toLowerCase(), b.name]));
  const world = new Map(); for (const [n, par, h, t] of TEMPLATES[view](chibi)) world.set(n, [at(h), at(t)]);
  for (const c of pics(o)) { const key = c.name.toLowerCase().replace(/[^a-z0-9]/g, ''); let name = [...byName.keys()].find(k => k === key) ? byName.get(key) : null;
    if (!name) { const p = c.props.position || [0, 0]; let best = Infinity; for (const [n, [h, t]] of world) { const d = segDist(p, h, t); if (d < best) { best = d; name = n; } } }
    c.follow = name; parts.push([c.name, name]); }
  // the root picture: automatic weights; when the limbs are separate parts, it only follows the bones nobody else follows
  bindWeights(o);
  if (parts.length) { const followed = new Set(parts.map(p => p[1])), keep = bones.map(b => !followed.has(b.name) || ['Hips', 'Torso'].includes(b.name));
    o.rig.weights = o.rig.weights.map(w => { const out = []; let t = 0; for (let i = 0; i < w.length; i += 2) if (keep[w[i]]) { out.push(w[i], w[i + 1]); t += w[i + 1]; }
      if (!t) return [bones.findIndex(b => b.name === 'Torso'), 1]; return out.map((x, i) => i % 2 ? +(x / t).toFixed(4) : x); }); o.rig.auto = false; }
  return { bones: bones.length, parts };
}
