// From Spatula 1.35 beta (io/models.js): the Godot-style node index of a model instance, used by
// rig3d.js and by Diffuser's .spat import (js/spat.js). Only the pure helpers are kept here.
import * as THREE from 'three';
export const godotName = (s) => String(s || 'Node').replace(/[.:@/"%]/g, '_') || 'Node';
/**
 * The node index of one instance: key (Godot path inside the model) -> { node, kind, rest, label, parent, depth }.
 * kind: 'node' | 'mesh' | 'skeleton' | 'bone'. rest = the node's own position/quaternion/scale when loaded.
 */
export function buildIndex(root) {
  const idx = new Map(), path = new Map(); const bones = new Set(); root.traverse(n => { if (n.isBone) bones.add(n); });
  // one Skeleton3D per armature (the parent of the root bones), as Godot's glTF importer makes it
  const skelOf = new Map();       // armature object -> skeleton key
  const rest = (n) => ({ position: n.position.toArray(), quaternion: n.quaternion.toArray(), scale: n.scale.toArray() });
  const add = (key, e) => { let k = key, i = 2; while (idx.has(k)) k = key + i++; idx.set(k, e); return k; };
  const walk = (n, parentKey, depth) => {
    for (const c of n.children) {
      if (c.isBone && !c.parent.isBone) {
        // a root bone: its parent is the armature; make the Skeleton3D entry once
        const arm = c.parent; let sk = skelOf.get(arm);
        if (!sk) { sk = add((parentKey ? parentKey + '/' : '') + 'Skeleton3D', { node: null, kind: 'skeleton', label: 'Skeleton3D', parent: parentKey || null, depth, rest: null }); skelOf.set(arm, sk); }
        walkBones(c, sk, null, depth + 1); continue;
      }
      if (c.isBone) continue;
      const sk = skelOf.get(n); const base = sk || parentKey;
      const key = add((base ? base + '/' : '') + godotName(c.name || (c.isMesh ? 'Mesh' : 'Node')), { node: c, kind: c.isMesh || c.isSkinnedMesh ? 'mesh' : 'node', label: godotName(c.name || 'Node'), parent: base || null, depth: sk ? depth + 1 : depth, rest: rest(c) });
      path.set(c, key); walk(c, key, (sk ? depth + 1 : depth) + 1);
    }
  };
  const walkBones = (b, skKey, parentBone, depth) => {
    const key = add(skKey + ':' + godotName(b.name || 'Bone'), { node: b, kind: 'bone', label: godotName(b.name || 'Bone'), parent: parentBone || skKey, depth, rest: rest(b), skeleton: skKey });
    path.set(b, key);
    for (const c of b.children) { if (c.isBone) walkBones(c, skKey, key, depth + 1); else { const k = add(skKey + '/' + godotName(c.name || 'Node'), { node: c, kind: c.isMesh ? 'mesh' : 'node', label: godotName(c.name || 'Node'), parent: key, depth: depth + 1, rest: rest(c) }); path.set(c, k); walk(c, k, depth + 2); } }
  };
  // skinned meshes whose bones sit elsewhere in the tree: make sure every bone is found once
  walk(root, '', 0);
  for (const b of bones) if (!path.has(b)) { const k = add('Skeleton3D:' + godotName(b.name), { node: b, kind: 'bone', label: godotName(b.name), parent: null, depth: 0, rest: rest(b), skeleton: 'Skeleton3D' }); path.set(b, k); }
  idx.byNode = path; return idx;
}
