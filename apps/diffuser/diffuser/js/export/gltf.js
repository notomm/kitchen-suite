// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// glTF (.glb) export of three.js objects: used for imported models, light-mapped meshes,
// particle caches and the whole-scene file that Blender, Unreal and Houdini receive.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export async function glb(object, { animations = [], onlyVisible = false } = {}) {
  const { prepareForGLTF } = await import('../pbrio.js'); await prepareForGLTF(object);   // library textures: pictures, orientation, OpenGL normals
  const ex = new GLTFExporter();
  const ab = await ex.parseAsync(object, { binary: true, animations, onlyVisible, trs: true, includeCustomExtensions: false });
  return new Uint8Array(ab);
}
// a copy fit for export: plain standard materials (shader materials and Whisk's tricks become their colour)
export function exportable(obj) {
  // SkeletonUtils.clone, not clone(true): a plain clone leaves skinned meshes bound to the original bones, which are not in
  // the exported tree, so every skin's joints came out empty (Blender refused the file, Godot/Unreal lost the skinning)
  const o = SkeletonUtils.clone(obj);
  o.traverse((x) => {
    if (!x.isMesh) return;
    const fix = (m) => {
      if (!m) return new THREE.MeshStandardMaterial();
      const src = m.userData?.stdFor || m;
      if (src.isMeshStandardMaterial || src.isMeshBasicMaterial || src.isMeshPhysicalMaterial) { const c = src.clone(); c.onBeforeCompile = () => {}; return c; }
      const c = new THREE.MeshStandardMaterial({ color: src.color || 0xcccccc, map: src.map || src.uniforms?.albedo_tex?.value || null, name: src.name });
      return c;
    };
    x.material = Array.isArray(x.material) ? x.material.map(fix) : fix(x.material);
  });
  return o;
}
