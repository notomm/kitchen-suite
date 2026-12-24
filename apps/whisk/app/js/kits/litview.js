// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - lights for the "Lit preview": sun with shadows, a sky that also lights and reflects, filmic tone mapping. Roughly what a game engine shows.
import * as THREE from '../../vendor/three.module.js';
export const SKIES = { day: { top: '#3f78b4', mid: '#a9c6da', low: '#e4e2d8', ground: '#5b574f', sun: '#fff1da', power: 4.2, dir: [0.55, 0.75, 0.5], env: 1, glow: 0.35 }, dusk: { top: '#1c2f5e', mid: '#5d6fa3', low: '#d9a184', ground: '#2b2a30', sun: '#ffb27a', power: 1.1, dir: [-0.7, 0.28, 0.45], env: 0.7, glow: 1.6 } };
const skyMat = (s) => new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new THREE.Color(s.top) }, b: { value: new THREE.Color(s.mid) }, c: { value: new THREE.Color(s.low) }, d: { value: new THREE.Color(s.ground) } },
  vertexShader: 'varying vec3 p; void main() { p = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww; }',
  fragmentShader: `uniform vec3 a, b, c, d; varying vec3 p; float h(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5); } float n(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    void main() { vec3 v = normalize(p); float y = v.y; vec3 k = y < 0.0 ? mix(c, d, smoothstep(0.0, -0.08, y)) : y < 0.25 ? mix(c, b, y / 0.25) : mix(b, a, (y - 0.25) / 0.75);
      if (y > 0.02) { vec2 q = v.xz / (y + 0.18) * 1.6; float f = n(q) * 0.5 + n(q * 2.1) * 0.25 + n(q * 4.3) * 0.13 + n(q * 8.7) * 0.07; k = mix(k, mix(c, vec3(1.0), 0.55), smoothstep(0.47, 0.75, f) * smoothstep(0.02, 0.2, y) * 0.85); }
      gl_FragColor = vec4(k * 0.8, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
// adds the lights to a scene and returns { fit(box), off() }
export function lightRig(scene, renderer, sky = 'day', { shadow = 2048 } = {}) { const s = SKIES[sky], keep = { env: scene.environment, ei: scene.environmentIntensity, out: renderer.outputColorSpace, tm: renderer.toneMapping, ex: renderer.toneMappingExposure, sh: renderer.shadowMap.enabled };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), skyMat(s)); dome.renderOrder = -10; dome.frustumCulled = false; const es = new THREE.Scene(), ed = dome.clone(); es.add(ed); const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(es, 0, 0.1, 100); pm.dispose();
  scene.add(dome); scene.environment = rt.texture; scene.environmentIntensity = s.env;
  const sun = new THREE.DirectionalLight(s.sun, s.power); sun.castShadow = true; sun.shadow.mapSize.set(shadow, shadow); sun.shadow.normalBias = 0.05; sun.shadow.bias = -0.0002; sun.shadow.radius = 3; scene.add(sun, sun.target);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return { sun, dome, glow: s.glow, fit(box) { const c = box.getCenter(new THREE.Vector3()), r = Math.max(4, box.getSize(new THREE.Vector3()).length() / 2); sun.target.position.copy(c); sun.position.copy(c).addScaledVector(new THREE.Vector3(...s.dir).normalize(), r * 1.5); Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: r * 3 }); sun.shadow.camera.updateProjectionMatrix(); },
    off() { scene.remove(dome, sun, sun.target); sun.dispose(); rt.dispose(); scene.environment = keep.env; scene.environmentIntensity = keep.ei; renderer.outputColorSpace = keep.out; renderer.toneMapping = keep.tm; renderer.toneMappingExposure = keep.ex; renderer.shadowMap.enabled = keep.sh; } }; }
