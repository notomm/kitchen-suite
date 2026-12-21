// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Mirror posing: with Mirror on (viewport bar), turning a bone also turns its partner on the other side the mirrored way
// (LeftArm ↔ RightArm, UpperArmL ↔ UpperArmR, hand.L ↔ hand.R…), and keys it too when the edit made a key. 3D: the bone's turn
// relative to its parent, taken in the character's own space, is mirrored across its middle plane (X = 0) and given to the
// partner relative to the partner's parent, so it works whatever the bones' axes are, if the rest pose is symmetric.
// 2D: the partner turns by the same amount the other way (the same way when one of the two is drawn mirrored).
import * as THREE from '../vendor/three.module.js';
import { P, obj, children } from './core/doc.js';
import { MIRROR, REST, writeValue, effectiveValue } from './edit.js';
import { M2, worldMats, bonePath } from './rig2d.js';

export const MIRRORED = { on: false };
export function mirrorName(n) {
  if (/^Left/.test(n)) return 'Right' + n.slice(4); if (/^Right/.test(n)) return 'Left' + n.slice(5);
  if (/^left/.test(n)) return 'right' + n.slice(4); if (/^right/.test(n)) return 'left' + n.slice(5);
  const m = /^(.+?)([._ -]?)([LlRr])(\d*)$/.exec(n); if (m) return m[1] + m[2] + { L: 'R', R: 'L', l: 'r', r: 'l' }[m[3]] + m[4];
  return null;
}
let busy = false;
MIRROR.fn = (t, prop, value, how) => {
  if (!MIRRORED.on || busy || !t.inner) return; const r = REST.get(t.obj, t.inner); if (!r) return;
  busy = true; try { if (r.kind === 'bone' && prop === 'quaternion') mirror3D(t, r, value, how); else if (r.kind === 'bone2d' && prop === 'rotation') mirror2D(t, r, value, how); } catch (e) { console.warn('mirror', e); } finally { busy = false; }
};
let INST = null; export const setInstanceGetter = (f) => { INST = f; };   // o -> its loaded instance { index, root }
function mirror3D(t, r, value, how) {
  const inst = INST?.(t.obj), index = inst?.index; if (!index) return; const node = r.node, mn = mirrorName(node.name); if (!mn) return;
  let keyC = null, entC = null; for (const [k, x] of index) if (x.kind === 'bone' && x.node?.name === mn) { keyC = k; entC = x; break; } if (!entC) return;
  const restW = (n) => { const k = index.byNode.get(n), x = k && index.get(k); const q = new THREE.Quaternion().fromArray(x?.rest?.quaternion || n.quaternion.toArray());
    return n.parent?.isBone ? restW(n.parent).multiply(q) : n.parent.getWorldQuaternion(new THREE.Quaternion()).multiply(q); };
  const wq = (n) => n.getWorldQuaternion(new THREE.Quaternion());
  node.quaternion.fromArray(value); node.updateMatrixWorld(true);
  const delta = (n) => { const Pd = n.parent ? wq(n.parent).multiply(restW(n.parent).invert()) : new THREE.Quaternion(); return Pd.invert().multiply(wq(n)).multiply(restW(n).invert()); };
  // the turn in the character's space, mirrored across X = 0: (x, y, z, w) -> (x, -y, -z, w)
  const Qr = wq(inst.root);
  const d = delta(node), dm = Qr.clone().invert().multiply(d).multiply(Qr); dm.y = -dm.y; dm.z = -dm.z; const dC = Qr.clone().multiply(dm).multiply(Qr.clone().invert());
  const nC = entC.node, PdC = nC.parent ? wq(nC.parent).multiply(restW(nC.parent).invert()) : new THREE.Quaternion();
  const WC = PdC.multiply(dC).multiply(restW(nC)), local = wq(nC.parent).invert().multiply(WC).normalize();
  nC.quaternion.copy(local); writeValue({ obj: t.obj, inner: keyC }, 'quaternion', local.toArray(), { forceKey: how === 'key' });
}
const topOf = (o) => { let c = o; while (c.parent && obj(c.parent)) c = obj(c.parent); return c; };
const rigsOf = (o) => { const out = [], walk = (x) => { if (x.type === 'sprite' && x.rig?.bones?.length) out.push(x); children(x.id).forEach(walk); }; walk(o); return out; };
const lin = (x) => { let m = [1, 0, 0, 1, 0, 0]; const chain = []; for (let c = x; c; c = c.parent && obj(c.parent)) chain.unshift(c); for (const c of chain) m = M2.mul(m, M2.trs([0, 0], c.props.rotation || 0, c.props.scale || [1, 1])); return m; };
function mirror2D(t, r, value, how) {
  const s = t.obj, b = s.rig.bones.find(x => x.id === r.boneId) || s.rig.bones.find(x => bonePath(s.rig, x) === t.inner); if (!b) return; const mn = mirrorName(b.name); if (!mn) return;
  let sC = null, bC = null; for (const x of rigsOf(topOf(s))) { const y = x.rig.bones.find(z => z.name === mn); if (y) { sC = x; bC = y; break; } } if (!bC) return;
  const det = (x, bone) => { const par = bone.parent && x.rig.bones.find(z => z.id === bone.parent), m = M2.mul(lin(x), par ? worldMats(x.rig).get(par.id) : [1, 0, 0, 1, 0, 0]), M = M2.mul(m, M2.trs([0, 0], 0, bone.scale || [1, 1])); return M[0] * M[3] - M[1] * M[2]; };
  const same = det(s, b) * det(sC, bC) < 0, v = bC.rotation + (same ? 1 : -1) * (value - b.rotation);
  writeValue({ obj: sC, inner: bonePath(sC.rig, bC) }, 'rotation', +v.toFixed(5), { forceKey: how === 'key' });
}
