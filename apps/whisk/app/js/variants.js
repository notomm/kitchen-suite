// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - "make the whole set from one piece": style-consistent variants of a base building piece.
import * as THREE from '../vendor/three.module.js';
import { partMatrix, buildFaces } from './geom.js';
import { TEX, mulberry } from './textures.js';
import { allPrefabs, prefabById } from './prefabs.js';
import { uid } from './editor.js';

const FAM = {
  wall: ['wall_ott', 'wall_brick', 'wall_teal', 'wall_mod', 'wall_mod2', 'scifi_wall', 'ruin_gray', 'ruin_brick', 'ruin_stone'],
  trim: ['stone_l', 'stone', 'marble_cafe', 'metal', 'steel'],
  roof: ['shingle', 'dome_metal', 'roof_deck'],
};
export const RULES = [
  ['walls', 'Wall material', 'swap the wall texture of the body for another wall texture'],
  ['trims', 'Trim material', 'swap stone/metal trims (cornices, sills, frames)'],
  ['windows', 'Window style', 'replace every window with another window prefab'],
  ['ground', 'Ground-floor shop', 'lowest windows become a door + shop window (+ awning)'],
  ['corner', 'Corner module', 'copy the front facade onto the right (+X) side'],
  ['extras', 'Extras on/off', 'randomly remove/add balconies, awnings, signs, AC units'],
  ['colors', 'Colour shift', 'small hue / saturation / brightness changes'],
  ['mirror', 'Mirror', 'mirror the piece left/right'],
];
const rad = THREE.MathUtils.degToRad, deg = THREE.MathUtils.radToDeg;
function instance(piece, pf, pos, rotY) { const gid = uid(); const A = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rad(rotY), 0)), new THREE.Vector3(1, 1, 1));
  for (const d of pf.parts) { const M = A.clone().multiply(partMatrix({ pos: d.pos, rot: d.rot })); const P = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); M.decompose(P, q, s);
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); const part = JSON.parse(JSON.stringify(d)); part.id = uid(); part.pos = [P.x, P.y, P.z]; part.rot = [deg(e.x), deg(e.y), deg(e.z)]; part.group = gid; piece.parts.push(part); }
  piece.groups[gid] = { prefab: pf.id, name: pf.name, cat: pf.cat, pos: pos.slice(), rotY, optional: !!pf.optional }; return gid; }
const removeGroup = (piece, gid) => { piece.parts = piece.parts.filter(p => p.group !== gid); delete piece.groups[gid]; };
function bodyBox(piece) { const b = new THREE.Box3(); const body = piece.parts.filter(p => p.tags?.includes('body')); const src = body.length ? body : piece.parts.filter(p => !p.group);
  for (const p of (src.length ? src : piece.parts)) { const M = partMatrix(p); for (const f of buildFaces(p.shape, p.p)) for (const v of f.v) b.expandByPoint(v.clone().applyMatrix4(M)); } return b; }
const yawOf = (g) => ((Math.round(g.rotY) % 360) + 360) % 360;
// ---- keeping prefabs inside the facade ----
const pfBox = (pf) => { const b = new THREE.Box3(); for (const d of pf.parts) { const M = partMatrix({ pos: d.pos, rot: d.rot || [0, 0, 0] }); for (const f of buildFaces(d.shape, d.p)) for (const v of f.v) b.expandByPoint(v.clone().applyMatrix4(M)); } return b; };
const tangent = (rotY) => new THREE.Vector3(Math.cos(rad(rotY)), 0, -Math.sin(rad(rotY)));
// width available for a group on its wall: up to the wall corners and half-way to the neighbours in the same row
function room(v, g, bb, margin = 0.2) { const t = tangent(g.rotY || 0); const at = new THREE.Vector3(...g.pos).dot(t);
  const corners = [[bb.min.x, bb.min.z], [bb.max.x, bb.min.z], [bb.min.x, bb.max.z], [bb.max.x, bb.max.z]].map(([x, z]) => x * t.x + z * t.z); const lo = Math.min(...corners), hi = Math.max(...corners);
  let half = Math.min(at - lo, hi - at) - margin;
  for (const o of Object.values(v.groups)) { if (o === g || yawOf(o) !== yawOf(g) || Math.abs(o.pos[1] - g.pos[1]) > 0.6 || !/Windows|Doors|Facade/.test(o.cat || '')) continue;
    const ot = new THREE.Vector3(...o.pos).dot(t); const d = Math.abs(ot - at); if (d > 1e-3) half = Math.min(half, d / 2 - margin / 2); }
  return Math.max(0.3, half * 2); }
// a copy of a prefab squeezed to a given width (keeps proportions in height/depth)
function fitPrefab(pf, maxW, maxH = Infinity) { const b = pfBox(pf); const w = b.max.x - b.min.x, h = b.max.y - b.min.y; const k = Math.min(1, maxW / Math.max(1e-3, w)), kh = Math.min(1, maxH / Math.max(1e-3, h));
  if (k > 0.999 && kh > 0.999) return pf; const parts = pf.parts.map(d => { const c = JSON.parse(JSON.stringify(d)); c.pos = [c.pos[0] * k, c.pos[1] * kh, c.pos[2]]; if ('w' in c.p) c.p.w = +(c.p.w * k).toFixed(3); if ('h' in c.p && kh < 1) c.p.h = +(c.p.h * kh).toFixed(3);
    if (c.shape === 'cyl' && k < 1) { c.p.r *= Math.max(0.5, k); c.p.rTop *= Math.max(0.5, k); } return c; }); return { ...pf, parts }; }
const widthOf = (pf) => { const b = pfBox(pf); return b.max.x - b.min.x; };

export function makeVariants(base, { count = 6, rules, seed = 1 }) {
  const rnd = mulberry(seed * 7919 + 17); const pick = (a) => a[Math.floor(rnd() * a.length)]; const on = RULES.map(r => r[0]).filter(k => rules[k]); const out = []; const seen = new Set();
  const winPf = allPrefabs().filter(p => p.cat === 'Windows' && !p.kit); const has = (id) => !!TEX[id];
  for (let n = 0, guard = 0; n < count && guard < count * 6; guard++) {
    const v = JSON.parse(JSON.stringify(base)); v.id = uid(); v.groups = v.groups || {}; const ids = {}; v.parts.forEach(p => { const o = p.group; p.id = uid(); if (o) { ids[o] = ids[o] || uid(); p.group = ids[o]; } });
    const g2 = {}; for (const [k, g] of Object.entries(v.groups)) g2[ids[k] || uid()] = g; v.groups = g2; delete v.thumb;
    const chosen = on.filter(() => rnd() < 0.55); if (!chosen.length && on.length) chosen.push(pick(on)); const tags = [];
    for (const r of chosen) {
      if (r === 'walls') { const fam = FAM.wall.filter(has); const body = v.parts.filter(p => p.tags?.includes('body')); const tgt = body.length ? body : v.parts.filter(p => fam.includes(p.mat.tex));
        if (!tgt.length) continue; const t = pick(fam.filter(x => x !== tgt[0].mat.tex)); tgt.forEach(p => { if (fam.includes(p.mat.tex) || p.tags?.includes('body')) p.mat.tex = t; }); tags.push(t.replace(/^wall_|^ruin_/, '')); }
      if (r === 'trims') { const fam = FAM.trim.filter(has); const from = pick(fam); const to = pick(fam.filter(x => x !== from)); let k = 0; v.parts.forEach(p => { if (p.mat.tex === from) { p.mat.tex = to; k++; } if (p.cap === from) p.cap = to; }); if (k) tags.push('trim'); }
      if (r === 'windows') { const wins = Object.entries(v.groups).filter(([, g]) => g.cat === 'Windows'); if (!wins.length) continue; const cur = wins[0][1].prefab; const bb = bodyBox(v);
        const slot = Math.min(...wins.map(([, g]) => room(v, g, bb))); const top = Math.min(...wins.map(([, g]) => bb.max.y - 0.2 - g.pos[1]));
        const fits = winPf.filter(p => p.id !== cur && widthOf(p) <= slot && pfBox(p).max.y <= top); const np = fits.length ? pick(fits) : null; if (!np) continue;
        for (const [gid, g] of wins) { removeGroup(v, gid); instance(v, np, g.pos, g.rotY); } tags.push(np.id.replace('win_', 'w')); }
      if (r === 'ground') { const bb = bodyBox(v); const wins = Object.entries(v.groups).filter(([, g]) => g.cat === 'Windows' && g.pos[1] < bb.min.y + 1.2); if (!wins.length) continue;
        const slots = wins.map(([, g]) => room(v, g, bb)); const maxH = bb.max.y - bb.min.y - 0.45;
        wins.forEach(([gid, g], i) => { removeGroup(v, gid); const pf = fitPrefab(prefabById(i === 0 ? pick(['door_wood', 'door_arch', 'door_scifi']) : 'shopfront'), slots[i], maxH); instance(v, pf, [g.pos[0], bb.min.y, g.pos[2]], g.rotY);
          if (i > 0 && rnd() < 0.8) { const top = bb.min.y + pfBox(pf).max.y + 0.18; if (top + 0.2 > bb.max.y) return; const aw = fitPrefab(prefabById(pick(['awning_red', 'awning_yellow', 'awning_blue'])), Math.min(slots[i], widthOf(pf) + 0.3)); instance(v, aw, [g.pos[0], top, g.pos[2]], g.rotY); } });
        tags.push('shop'); }
      if (r === 'corner') { const bb = bodyBox(v); const c = bb.getCenter(new THREE.Vector3()); const front = Object.entries(v.groups).filter(([, g]) => yawOf(g) === 0); if (!front.length) continue;
        Object.entries(v.groups).filter(([, g]) => yawOf(g) === 90).forEach(([gid]) => removeGroup(v, gid));
        // copy the real parts of every front group (so squeezed doors / shop windows stay squeezed), turned 90 degrees onto the +X wall
        const R = new THREE.Matrix4().makeTranslation(bb.max.x - (bb.max.z - c.z), 0, c.z).multiply(new THREE.Matrix4().makeRotationY(rad(90))).multiply(new THREE.Matrix4().makeTranslation(-c.x, 0, -c.z));
        const sideLen = bb.max.z - bb.min.z, frontLen = bb.max.x - bb.min.x;
        for (const [gid, g] of front) { const parts = v.parts.filter(p => p.group === gid); const ng = uid();
          const gb = new THREE.Box3(); for (const p of parts) { const M = partMatrix(p); for (const f of buildFaces(p.shape, p.p)) for (const q of f.v) gb.expandByPoint(q.clone().applyMatrix4(M)); }
          if (gb.max.x - gb.min.x > sideLen + 0.01 && frontLen > sideLen) continue; // does not fit on a shorter side wall
          for (const p of parts) { const N = R.clone().multiply(partMatrix(p)); const P = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); N.decompose(P, q, sc); const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
            const c2 = JSON.parse(JSON.stringify(p)); c2.id = uid(); c2.group = ng; c2.pos = [P.x, P.y, P.z]; c2.rot = [deg(e.x), deg(e.y), deg(e.z)]; v.parts.push(c2); }
          const gp = new THREE.Vector3(...g.pos).applyMatrix4(R); v.groups[ng] = { ...g, pos: [gp.x, gp.y, gp.z], rotY: (g.rotY || 0) + 90 }; }
        tags.push('corner'); }
      if (r === 'extras') { let k = 0; for (const [gid, g] of Object.entries(v.groups)) if (g.optional && rnd() < 0.5) { removeGroup(v, gid); k++; }
        const bb = bodyBox(v); const upper = Object.values(v.groups).filter(g => g.cat === 'Windows' && g.pos[1] > bb.min.y + 1.2 && yawOf(g) === 0);
        if (upper.length && rnd() < 0.5 && !Object.values(v.groups).some(g => g.prefab?.startsWith('balcony'))) { const g = upper[0]; instance(v, prefabById('balcony'), [bb.getCenter(new THREE.Vector3()).x, g.pos[1] - 0.14, g.pos[2]], 0); k++; }
        if (k) tags.push('extras'); }
      if (r === 'colors') { const dh = Math.round((rnd() - 0.5) * 50), ds = Math.round((rnd() - 0.5) * 30), dv = Math.round((rnd() - 0.5) * 16);
        v.parts.forEach(p => { if (p.tags?.includes('body') || FAM.wall.includes(p.mat.tex)) { p.mat.h = (p.mat.h || 0) + dh; p.mat.s = (p.mat.s || 0) + ds; p.mat.v = (p.mat.v || 0) + dv; } }); tags.push('tint'); }
      if (r === 'mirror') { v.parts.forEach(p => { p.pos[0] = -p.pos[0]; p.rot[1] = -p.rot[1]; p.rot[2] = -p.rot[2]; }); Object.values(v.groups).forEach(g => { g.pos[0] = -g.pos[0]; g.rotY = -g.rotY; }); tags.push('mirror'); }
    }
    const key = tags.join('_'); if (!tags.length || seen.has(key)) continue; seen.add(key); v.name = (base.name + '_' + key).slice(0, 60); out.push(v); n++;
  }
  return out;
}
