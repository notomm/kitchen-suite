// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The 3D viewport: draws the document, lets people orbit, select and transform.
// It reads the document and the evaluated animation (PL.ev); it changes the
// document only through edit.js, so Auto-key rules are the same everywhere.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { $, h, icon, esc, menu, toast, status } from './ui.js';
import { bus, S, SET, setSetting } from './state.js';
import { P, node, nodes, NODE_TYPES, MESHES, checkpoint, markDirty, walkNodes } from './doc.js';
import { PL, setAnim, setTime } from './player.js';
import { CLIPS, newAnimation } from './anim.js';
import { setProp, warnAnimated } from './edit.js';
import { instantiate, statsOf, takeReport, clipsOf } from './importers.js';
import { ParticleSim, ParticleView } from './particles.js';
import { effectiveProps } from './graph.js';
import { sampleTrack, processTracks, processAtFn, processFromEv } from './anim.js';
import { currentAnim } from './doc.js';
import { whiskFxTime } from './wsk.js';
import { makeFxMaterial, LAST_ERRORS, checkCompile } from './whisk/fx.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { ViewportTracer, safeBloom } from './render.js';
import { GasCache, VolumeView, gasGlyph, simKey, unpackGas } from './gas.js';
import { LiquidCache, LiquidView, domainGlyph, inflowGlyph, outflowGlyph, liquidSimKey, unpackLiquid } from './liquid.js';
import { evalAt, worldMatrix } from './export/common.js';
import { meshSDF } from './liquidsolver.js';
import { lightmapTexture } from './lightmap.js';
import { GradientEquirectTexture } from 'three-gpu-pathtracer';
import { PostFX, postActive, previewWorld } from './post.js';
import { ScreenFX, screenActive } from './screenfx.js';
import { FX as WFX } from './whisk/fx.js';
import { newThreeMaterial, applySpec, applyOverrides } from './pbr.js';
import { hdriSettings, hdriNow, hdriHemispheres } from './hdri.js';
import { giSettings, sceneBounds } from './lightingui.js';
import { updateCloudDome, orthoSky } from './clouds.js';
import { windsAt, updateSoft, dropStaleSoft, softNodes, softViewList, softFrames, touchSoft, clothOn, clothMotion, clothShape } from './softbody.js';
import { customShape, textGeometry, isText, isCutter, hiddenCutters, updateBooleans, shapesVersion, shapesReady, readyListeners, textLayout } from './text3d.js';
import { deflateForBooleans, updateInflate, inflateOn, inflateReady, inflateListeners, inflateBoxed, inflateBox, setInflateBox } from './inflate.js';
import { updateScatter, swayScatter, scatterNodes, scatterReady } from './scatter.js';
import { fur, furOn, updateFur, furNodes, furViewList, setFurSmooth } from './fur.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
let rectLib = false;   // the LTC tables area lights need in raster shading, loaded with the first one

const D2R = Math.PI / 180;
export const VP = {
  shading: 'material', gizmo: 'move', space: 'global', snap: false, moveStep: 0.25, rotStep: 15, scaleStep: 0.1,
  grid: true, ortho: false, viewName: 'User Perspective', liveParticles: true,
  pilot: false,   // orbiting moves the Camera3D you look through
  clean: false,   // Clean preview: only the effect (no grid, bounds, gizmos, icons, overlay text)
  simPaused: false,   // Simulations off (TouchDesigner-style cook switch): particles, gas and liquids stop evaluating
};
let renderer, scene, camP, camO, cam, controls, tc, container, canvas, overlay, navCanvas, modalEl, composer, renderPass, bloomPass, traceComposer, tracePass, traceBloom, tracer = null;
class TracePass extends Pass {
  constructor() { super(); this.needsSwap = false; this.refining = false; }
  render(r, writeBuffer, readBuffer) {
    if (r.getContext().isContextLost()) return;   // GPU reset in progress: draw nothing until the context is back
    if (!tracer) tracer = new ViewportTracer(vpApi);
    r.setRenderTarget(readBuffer); r.setClearColor(0x000000, 1); r.clear();
    this.refining = tracer.frame(readBuffer); tracer.compositeParticles(readBuffer);
  }
}
const wrappers = new Map();   // nodeId -> Group
// a node's own content group (not a child node's: getObjectByName searches the children too)
const ownContent = (w) => w?.children.find((x) => x.name === '__content') || null;
export const contentOf = (id) => ownContent(wrappers.get(id));
export function forcesNow() { return gatherForces(); }
const sigs = new Map();       // nodeId -> content signature
let postFx = null, postPass = null, screenFx = null, spatialSP = null, canvasSP = null, traceCanvasSP = null;
let axisLines = null;   // the axis a G / R / S is locked to
let needs = true, studio, ambient, hemi, gridFine, gridCoarse, axes, selHelpers = [], pmrem, envTex = null;
const solidMat = new THREE.MeshStandardMaterial({ color: 0xbdbdbd, roughness: 0.75, metalness: 0 });
const wireMat = new THREE.MeshBasicMaterial({ color: 0xd8d8d8, wireframe: true });
const helperMat = (c) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthTest: true });
const pickMat = new THREE.MeshBasicMaterial({ visible: false });
const depthOnlyMat = new THREE.MeshBasicMaterial({ colorWrite: false });
export const requestRender = () => { needs = true; };

export function createViewport(el) {
  container = h('<div class="viewport" data-doc="viewport"></div>');
  el.appendChild(container);
  renderer = new THREE.WebGLRenderer({ antialias: SET.msaa, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  canvas = renderer.domElement; canvas.tabIndex = 0; bindPieceDrop(); bindMaterialDrop();
  // a GPU reset (driver timeout, out of memory) loses the WebGL context; three restores its own buffers when the
  // context comes back, but the path tracer's are gone: drop it so Rendered shading builds a fresh one
  canvas.addEventListener('webglcontextlost', () => { tracer = null; console.warn('Diffuser: the graphics context was lost (GPU reset); waiting for it to come back'); });
  canvas.addEventListener('webglcontextrestored', () => { tracer = null; needs = true; bus.emit('vp-state'); });
  container.appendChild(canvas);
  overlay = h('<div class="vp-overlay"></div>'); container.appendChild(overlay);
  const nav = h('<div class="vp-nav" data-tip="Navigation gizmo: click an axis to look along it (orthographic), click the middle for the perspective view, drag to orbit." data-doc="viewport-nav"><canvas width="168" height="168" style="width:84px;height:84px"></canvas></div>');
  container.appendChild(nav); navCanvas = $('canvas', nav);
  modalEl = h('<div class="vp-modal"></div>'); container.appendChild(modalEl);
  container.appendChild(h('<div class="vp-drop">Drop to import into the scene</div>'));

  scene = new THREE.Scene(); orthoSky(scene, furViewList);
  pmrem = new THREE.PMREMGenerator(renderer);
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: SET.msaa ? 4 : 0, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) }));
  renderPass = new RenderPass(scene, camP); bloomPass = safeBloom(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.4, 0.9));
  postFx = new PostFX(renderer); postPass = new PostPass();
  screenFx = new ScreenFX(renderer); spatialSP = new ScreenPass('spatial'); canvasSP = new ScreenPass('canvas'); traceCanvasSP = new ScreenPass('canvas');
  composer.addPass(renderPass); composer.addPass(spatialSP); composer.addPass(postPass); composer.addPass(bloomPass); composer.addPass(new OutputPass()); composer.addPass(canvasSP);
  // Rendered shading: the path tracer (plus composited particle sprites), then the same glow and tone mapping
  traceComposer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
  tracePass = new TracePass(); traceBloom = safeBloom(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.4, 0.9));
  traceComposer.addPass(tracePass); traceComposer.addPass(traceBloom); traceComposer.addPass(new OutputPass()); traceComposer.addPass(traceCanvasSP);
  camP = new THREE.PerspectiveCamera(50, 1, 0.05, 5000);
  camO = new THREE.OrthographicCamera(-5, 5, 5, -5, -1000, 5000);
  cam = camP; camP.position.set(6, 4.5, 8);
  // TransformControls first, so its pointerdown runs before the orbit controls'
  tc = new TransformControls(cam, canvas);
  tc.setSize(0.9);
  scene.add(tc.getHelper());
  controls = new OrbitControls(cam, canvas);
  controls.enableDamping = false; controls.zoomToCursor = true; controls.screenSpacePanning = true;
  controls.target.set(0, 0.5, 0);
  applyNavStyle();
  // 'start' is every click on the canvas; the view only stops being the camera's (or starts moving it) once it really moves
  let pressed = false;
  const firstMove = () => {
    pressed = false; if (camLocked()) { camLockStart(); return; }
    if (VP.ortho) { if (!VP.viewName.startsWith('User')) VP.viewName = 'User Orthographic'; } else if (VP.viewName !== 'User Perspective') { VP.viewName = 'User Perspective'; bus.emit('vp-state'); }
  };
  controls.addEventListener('start', () => { pressed = true; });
  controls.addEventListener('change', () => { needs = true; if (pressed) firstMove(); leaveAxisView(); if (camDrag) camLockMove(); drawNav(); updateOverlay(); });
  controls.addEventListener('end', () => { pressed = false; if (camDrag) camLockEnd(); });
  tc.addEventListener('dragging-changed', (e) => { controls.enabled = !e.value; if (e.value) { gizmoUsed = true; tcStart(); } else tcEnd(); });
  tc.addEventListener('objectChange', tcChange);

  // studio light for Solid shading, and when a scene has no lights of its own
  studio = new THREE.Group();
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(4, 8, 6);
  const fill = new THREE.DirectionalLight(0xffffff, 0.8); fill.position.set(-6, 3, -4);
  studio.add(key, fill); scene.add(studio);
  hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.9); scene.add(hemi);
  ambient = new THREE.AmbientLight(0xffffff, 0.4); scene.add(ambient);
  buildGrid();

  new ResizeObserver(resize).observe(container);
  bindPointer();
  bus.on('doc', sync); bus.on('doc-soft', sync); bus.on('sprite-ready', () => { needs = true; }); bus.on('sprites', sync);
  bus.on('evaluated', applyEvaluated);
  for (const ev of ['doc', 'doc-soft', 'vp-loaded', 'theme']) bus.on(ev, () => { if (!camDrag) tracer?.markScene(); });   // (piloting only moves the camera: nothing to rebuild)
  bus.on('evaluated', () => tracer?.markEval());   // rebuilds only if something traced moved (see ViewportTracer.markEval)
  bus.on('sel', () => { updateSelection(); updateOverlay(); });
  bus.on('theme', () => { buildGrid(); applyWorld(); needs = true; });
  bus.on('hdri-ready', () => { applyWorld(); tracer?.markScene(); needs = true; });
  bus.on('tex-ready', () => { tracer?.markScene(); needs = true; }); bus.on('materials', sync);
  for (const ev of ['doc', 'doc-soft', 'vp-loaded', 'hdri-ready', 'tex-ready', 'materials']) bus.on(ev, () => { giDirty = true; });
  sync();
  loop();
  return container;
}
function applyNavStyle() {
  const M = THREE.MOUSE;
  if (SET.navStyle === 'blender') controls.mouseButtons = { LEFT: null, MIDDLE: M.ROTATE, RIGHT: null };
  else controls.mouseButtons = { LEFT: M.ROTATE, MIDDLE: M.ROTATE, RIGHT: M.PAN };
}
bus.on('settings', (k) => { if (k === 'navStyle' && controls) applyNavStyle(); if (k === 'viewport_custom') { tracer?.markScene(); needs = true; } });

function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim() || '#808080'; }
// Blender-style floor grid: one plane with a shader (1 m lines, 10 m lines, the X and Z
// axes, fading with distance). No GL lines, so it looks the same on every GPU.
const GRID_VS = `varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GRID_FS = `uniform vec3 uMinor; uniform vec3 uMajor; uniform vec3 uX; uniform vec3 uZ; uniform vec3 uCam; uniform float uFade;
varying vec3 vWorld;
float lineAt(vec2 p, float s, float w){ vec2 c = p / s; vec2 g = abs(fract(c - 0.5) - 0.5) / (fwidth(c) * w); return 1.0 - min(min(g.x, g.y), 1.0); }
void main(){
  vec2 p = vWorld.xz;
  float minor = lineAt(p, 1.0, 1.0), major = lineAt(p, 10.0, 1.2);
  vec3 col = uMinor; float a = minor * 0.55;
  col = mix(col, uMajor, major); a = max(a, major * 0.85);
  vec2 d = abs(p) / (fwidth(p) * 1.5);
  float ax = 1.0 - min(d.y, 1.0), az = 1.0 - min(d.x, 1.0);
  col = mix(col, uX, ax); a = max(a, ax); col = mix(col, uZ, az); a = max(a, az);
  float dist = length(vWorld - uCam);
  a *= 1.0 - smoothstep(uFade * 0.35, uFade, dist);
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;
function buildGrid() {
  if (!scene) return;
  [gridFine, gridCoarse, axes].forEach((g) => g && scene.remove(g));
  const view = new THREE.Color(cssVar('view')), text = new THREE.Color(cssVar('text'));
  const mat = new THREE.ShaderMaterial({
    vertexShader: GRID_VS, fragmentShader: GRID_FS, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    uniforms: { uMinor: { value: view.clone().lerp(text, 0.16) }, uMajor: { value: view.clone().lerp(text, 0.32) }, uX: { value: new THREE.Color(cssVar('x')) }, uZ: { value: new THREE.Color(cssVar('z')) }, uCam: { value: new THREE.Vector3() }, uFade: { value: 60 } },
  });
  gridFine = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2), mat);
  gridFine.userData.helper = true; gridFine.renderOrder = 10; gridFine.visible = VP.grid; gridFine.frustumCulled = false;
  gridFine.onBeforeRender = (_r, _s, c) => {
    mat.uniforms.uCam.value.copy(c.position);
    const d = c.isOrthographicCamera ? (c.top - c.bottom) / c.zoom * 2 : c.position.distanceTo(controls.target);
    mat.uniforms.uFade.value = Math.max(25, d * 6);
  };
  gridCoarse = null; axes = null;
  scene.add(gridFine);
}
export function setGrid(on) { if (VP.clean) { on = true; setClean(false); } VP.grid = on; if (gridFine) gridFine.visible = on; needs = true; bus.emit('vp-state'); }
// Clean preview: hides every editor-only object for drawing (the objects stay pickable), plus the overlay text
// and the navigation gizmo, so only the effect is left. Nothing in the document changes.
// Simulations on/off: pausing also stops the gas and liquid previews still computing in their workers (they
// restart when resumed); bakes in progress and finished or baked results are kept. Renders still evaluate.
export function setSimPaused(on) {
  VP.simPaused = !!on;
  if (VP.simPaused) { for (const g of [...gasSystems.values(), ...liquidSystems.values()]) if (!g.cache.done && !g.cache.baked && !g.cache.busyBake) { g.cache.stop(); g.cache.key = ''; g.checked = false; } }
  else { for (const g of liquidSystems.values()) g.checked = false; liqDirty = true; lastFrame = performance.now(); }
  needs = true; updateOverlay(); bus.emit('vp-state');
}
export function setClean(on) { VP.clean = !!on; if (on) toast('Clean preview: the grid, icons, gizmos and text are hidden. Press the eye button, the grid button or <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>Z</kbd> to bring them back.'); container?.classList.toggle('vp-clean', VP.clean); needs = true; bus.emit('vp-state'); }

function resize() {
  const w = container.clientWidth, hh = container.clientHeight; if (!w || !hh) return;
  renderer.setSize(w, hh, false); composer.setSize(w, hh); traceComposer.setSize(w, hh); tracer?.markScene();
  camP.aspect = w / hh; camP.updateProjectionMatrix();
  updateOrtho(); needs = true; drawNav();
}
// The height of space the view shows at the orbit target. Every change between perspective and orthographic, and between
// lenses, keeps it: whatever the order of views, zooms and panel sizes, the scale on screen can't drift.
const LENS = 50;   // the viewport's own lens; looking through a camera borrows the camera's
const aspectNow = () => (container.clientWidth || 1) / (container.clientHeight || 1);
const viewHeight = () => (cam.isOrthographicCamera ? (camO.top - camO.bottom) / camO.zoom : 2 * Math.max(1e-4, camP.position.distanceTo(controls.target)) * Math.tan(camP.fov * D2R / 2));
function setOrthoHeight(v) { camO.top = v / 2; camO.bottom = -v / 2; camO.zoom = 1; updateOrtho(); }
function updateOrtho() { const a = aspectNow(); camO.left = camO.bottom * a; camO.right = camO.top * a; camO.updateProjectionMatrix(); }   // the panel's shape
function setLens(fov) { camP.fov = fov; camP.updateProjectionMatrix(); }
/** places the perspective camera so that it shows `v` of space at the target */
function dollyTo(v) { const d = camP.position.clone().sub(controls.target); if (d.lengthSq() < 1e-12) d.set(0, 0, 1).applyQuaternion(camP.quaternion); camP.position.copy(controls.target).add(d.setLength(v / 2 / Math.tan(camP.fov * D2R / 2))); }
/** gives the viewport its own lens back after a camera's, showing the same amount of the scene */
function ownLens() { if (camP.fov === LENS) return; if (cam === camP) { const v = viewHeight(); setLens(LENS); dollyTo(v); } else setLens(LENS); needs = true; }

// ---------- post effects of Material shading (post.js): AO, reflections, fog, depth of field ----------
class PostPass extends Pass {
  constructor() { super(); this.camera = null; }
  render(r, writeBuffer, readBuffer) { const res = postFx.apply(readBuffer, postContext(this.camera || cam)); postFx.copyTo(res, writeBuffer); }
}
// screen shaders and Adjustments of the World (screenfx.js, 0.13): spatial ones on the linear picture
// (in place, so AO and reflections still find the depth), 2D ones after tone mapping
class ScreenPass extends Pass {
  constructor(stage) { super(); this.stage = stage; this.needsSwap = stage === 'canvas'; this.enabled = false; }
  render(r, writeBuffer, readBuffer) {
    const camera = renderPass.camera || cam;
    if (this.stage === 'spatial') { screenFx.runInPlace('spatial', readBuffer, camera, { depthTexture: readBuffer.depthTexture }); return; }
    const dst = this.renderToScreen ? null : writeBuffer;
    if (!screenFx.run('canvas', readBuffer, dst, camera)) { screenFx.copy.uniforms.map.value = readBuffer.texture; screenFx.draw(screenFx.copy, dst); }
  }
}
const screenOn = () => VP.shading !== 'solid' && VP.shading !== 'wireframe' && (screenActive('spatial') || screenActive('canvas'));
function syncScreenPasses() { const on = VP.shading === 'material' || bakedMode(); spatialSP.enabled = on && screenActive('spatial'); canvasSP.enabled = on && screenActive('canvas'); traceCanvasSP.enabled = VP.shading === 'rendered' && !bakedMode() && screenActive('canvas'); }
export const screenFxErrors = (e) => screenFx?.errorOf(e) || null;
// the Camera3D node the viewport looks through, if any
function viewingCam() { return VP.viewName?.startsWith('Camera · ') ? currentCameraNode() : null; }
// what the post effects need to know about the scene: the sun, the sky light, where to focus
export function postContext(camera, camNode = viewingCam()) {
  const w = P.doc.world; let sun = null;
  scene.traverseVisible((o) => { if (!sun && o.isDirectionalLight && o.parent !== studio) { o.updateMatrixWorld(); const d = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(o.target.matrixWorld)).normalize(); sun = { dir: d, color: o.color.clone().multiplyScalar(o.intensity) }; } });
  let amb;
  if (w.background === 'hdri') { const H = hdriSettings(); const t = hdriNow(H.key); const hs = t && (t.userData.hemis ||= hdriHemispheres(t)); amb = hs ? hs.top.clone().add(hs.bottom).multiplyScalar(0.5 * H.energy) : new THREE.Color(0.3, 0.3, 0.3); }
  else amb = new THREE.Color(w.ambient || '#ffffff').convertSRGBToLinear().multiplyScalar((w.ambient_energy ?? 0.4) * 1.6);
  // depth of field: the Camera3D looked through (camNode), with its focus target if it has one
  let dof = null;
  if (camNode?.props.dof) {
    let focus = PL.ev.get(camNode.id)?.['camera:focus_distance'] ?? camNode.props.focus_distance ?? 5;
    const fw = camNode.props.focus_node && node(camNode.props.focus_node) && wrappers.get(camNode.props.focus_node);
    if (fw) { camera.updateMatrixWorld(); const p = new THREE.Vector3().setFromMatrixPosition(fw.matrixWorld); const c = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld); const fwd = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld); focus = Math.max(0.05, p.sub(c).dot(fwd)); }
    dof = { focus, fstop: camNode.props.f_stop ?? 2.8, near: camNode.props.dof_near_transition || 0, far: camNode.props.dof_far_transition || 0 };
  }
  return { world: previewWorld(w), scene, camera, sun, amb, dof, hide: hideForPost };
}
// sprites, volumes, the cloud sky and editor helpers take no part in occlusion and reflections
function hideForPost(fn) {
  const hidden = [];
  scene.traverse((o) => { if (o !== scene && o.visible && (isEditorOnly(o) || o.name === '__particles' || o.userData.volume || o.userData.fur || o.userData.sky || o.isSprite)) { o.visible = false; hidden.push(o); } });
  for (const f of [...fxSystems.values(), ...gasSystems.values()]) if (f.view?.group?.visible) { f.view.group.visible = false; hidden.push(f.view.group); }
  try { fn(); } finally { for (const o of hidden) o.visible = true; }
}
const usePost = () => postActive(previewWorld(P.doc.world), viewingCam()?.props.dof);
// with post effects on, editor helpers (grid, gizmo, outlines, icons) are drawn afterwards, sharp and unfogged
function drawWithPost(camera) {
  const hidden = []; scene.traverse((o) => { if (o !== scene && o.visible && isEditorOnly(o)) { o.visible = false; hidden.push(o); } });
  const th = tc.getHelper(); if (th.visible) { th.visible = false; hidden.push(th); }
  renderPass.camera = camera; postPass.camera = camera; composer.render();
  for (const o of hidden) o.visible = true;
  // depth of the real objects, then only the helpers on top
  renderer.autoClear = false; renderer.clearDepth();
  const bg = scene.background; scene.background = null;
  const off = []; const walk = (o, under) => { const eo = under || (o !== scene && (isEditorOnly(o) || o === th)); if (!eo && o !== scene && (o.isMesh || o.isPoints || o.isSprite) && o.visible) off.push(o); for (const c of o.children) walk(c, eo); }; walk(scene, false);
  scene.overrideMaterial = depthOnlyMat; const helpers = []; scene.traverse((o) => { if (o !== scene && isEditorOnly(o) && o.visible) { o.visible = false; helpers.push(o); } }); if (th.visible) { th.visible = false; helpers.push(th); }
  renderer.render(scene, camera); scene.overrideMaterial = null; for (const o of helpers) o.visible = true;
  for (const o of off) o.visible = false; renderer.render(scene, camera); for (const o of off) o.visible = true;
  scene.background = bg; renderer.autoClear = true;
}

// ---------- the world (WorldEnvironment) ----------
function applyWorld() {
  const w = P.doc.world;
  renderer.toneMapping = w.tonemap === 'linear' ? THREE.NoToneMapping : w.tonemap === 'agx' ? THREE.AgXToneMapping : w.tonemap === 'filmic' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = w.exposure ?? 1;
  ambient.color.set(w.ambient || '#ffffff'); ambient.intensity = w.ambient_energy ?? 0.4;
  for (const b of [bloomPass, traceBloom]) { b.strength = w.glow !== false ? (w.glow_intensity ?? 0.8) : 0; b.threshold = w.glow_threshold ?? 0.9; b.radius = w.glow_radius ?? 0.4; }
  // Rendered view: three's bloom adds five blur levels (about 3x Godot's glow at the same intensity) and traced
  // lights land brighter on surfaces than in the raster preview, so lit walls bloomed like lamps: a third of the
  // glow above twice the threshold keeps the glow on fire, emission and hot highlights
  traceBloom.strength *= 0.3; traceBloom.threshold *= 2;
  tracer?.markScene();
  const H = hdriSettings(); const hdr = w.background === 'hdri' ? hdriNow(H.key) : null;
  const key = JSON.stringify([w.background, w.bg, w.sky_top, w.sky_horizon, w.background === 'hdri' ? H.key : '', !!hdr]);
  if (key !== applyWorld.k) {
    applyWorld.k = key;
    const sky = new THREE.Scene();
    if (hdr) { applyWorld.bgTex = hdr; envTex?.dispose(); envTex = pmrem.fromEquirectangular(hdr).texture; }
    else if (w.background === 'sky') {
      const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, w.sky_top); gr.addColorStop(0.5, w.sky_horizon); gr.addColorStop(1, '#3a3530'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
      const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
      applyWorld.bgTex = t; sky.background = t;
    } else { applyWorld.bgTex = null; sky.background = new THREE.Color(w.bg); }
    if (!hdr) { envTex?.dispose(); envTex = pmrem.fromScene(sky, 0.04).texture; }
  }
  const solid = VP.shading !== 'material' && VP.shading !== 'rendered';
  // HDRI: it lights the scene (energy), turns with the rotation, and shows behind (or not) with its own blur and brightness
  const rot = hdr ? (H.rotation || 0) * D2R : 0;
  scene.environmentRotation.set(0, rot, 0); scene.backgroundRotation.set(0, rot, 0);
  scene.environmentIntensity = hdr ? H.energy : 1;
  scene.backgroundBlurriness = hdr && H.visible ? Math.max(0, Math.min(1, H.blur)) : 0; scene.backgroundIntensity = hdr && H.visible ? H.energy * (H.bg_energy ?? 1) : 1;
  if (hdr) ambient.intensity = 0;
  postPass.enabled = usePost();
  scene.background = solid ? new THREE.Color(cssVar('view')) : (hdr ? (H.visible ? hdr : new THREE.Color(w.bg)) : (applyWorld.bgTex || new THREE.Color(w.bg)));
  scene.environment = solid ? null : envTex;
  updateCloudDome(scene, !solid);
  needs = true;
}

// ---------- document -> three.js ----------
function meshGeometry(m) {
  switch (m.type) {
    case 'BoxMesh': return new THREE.BoxGeometry(...m.size);
    case 'SphereMesh': { const g = new THREE.SphereGeometry(m.radius, Math.max(3, m.radial_segments | 0), Math.max(2, m.rings | 0)); if (m.radius > 0) g.scale(1, m.height / (2 * m.radius), 1); return g; }
    case 'CylinderMesh': return new THREE.CylinderGeometry(m.top_radius, m.bottom_radius, m.height, Math.max(3, m.radial_segments | 0));
    case 'CapsuleMesh': return new THREE.CapsuleGeometry(m.radius, Math.max(0, m.height - 2 * m.radius), 8, Math.max(3, m.radial_segments | 0));
    case 'PlaneMesh': { const g = new THREE.PlaneGeometry(m.size[0], m.size[1], (m.subdivide_width | 0) + 1, (m.subdivide_depth | 0) + 1); g.rotateX(-Math.PI / 2); return g; }
    case 'TextMesh': return textGeometry(m);
    case 'TorusMesh': { const tube = Math.abs(m.outer_radius - m.inner_radius) / 2, R = (m.outer_radius + m.inner_radius) / 2; const g = new THREE.TorusGeometry(R, tube, Math.max(3, m.ring_segments | 0), Math.max(3, m.rings | 0)); g.rotateX(Math.PI / 2); return g; }
    case 'PrismMesh': {
      const [w, hh, d] = m.size, a = (m.left_to_right - 0.5) * w;
      const sh = new THREE.Shape([new THREE.Vector2(-w / 2, -hh / 2), new THREE.Vector2(w / 2, -hh / 2), new THREE.Vector2(a, hh / 2)]);
      const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); g.computeVertexNormals(); return g;
    }
  }
  return new THREE.BoxGeometry(1, 1, 1);
}
function cameraGlyph(colour) {
  const g = new THREE.BufferGeometry();
  const w = 0.32, hh = 0.2, d = 0.5;
  const P0 = [0, 0, 0], c = [[-w, -hh, -d], [w, -hh, -d], [w, hh, -d], [-w, hh, -d]];
  const pts = []; for (const q of c) pts.push(...P0, ...q);
  for (let i = 0; i < 4; i++) pts.push(...c[i], ...c[(i + 1) % 4]);
  pts.push(-w * 0.5, hh + 0.04, -d, w * 0.5, hh + 0.04, -d, w * 0.5, hh + 0.04, -d, 0, hh + 0.16, -d, 0, hh + 0.16, -d, -w * 0.5, hh + 0.04, -d);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(g, helperMat(colour));
}
function lightGlyph(type, colour, p = {}) {
  const grp = new THREE.Group();
  if (type === 'AreaLight3D') {   // the rectangle itself and the side it shines towards
    const w = (p.width ?? 1) / 2, hh = (p.height ?? 1) / 2;
    grp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([[-w, -hh], [w, -hh], [w, -hh], [w, hh], [w, hh], [-w, hh], [-w, hh], [-w, -hh], [-w, -hh], [w, hh], [w, -hh], [-w, hh]].map(([x, y]) => new THREE.Vector3(x, y, 0))), helperMat(colour)));
    grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -0.9)]), helperMat(colour)));
    return grp;
  }
  const ring = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(0.14, 0)), helperMat(colour)); grp.add(ring);
  if (type !== 'OmniLight3D') {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -0.9)]);
    grp.add(new THREE.Line(g, helperMat(colour)));
  }
  return grp;
}
function emitterGlyph(p) {
  const g = new THREE.Group(); const col = 0xff9f43; const e = p.process;
  const star = new THREE.BufferGeometry().setFromPoints([[-0.15, 0, 0], [0.15, 0, 0], [0, -0.15, 0], [0, 0.15, 0], [0, 0, -0.15], [0, 0, 0.15]].map((a) => new THREE.Vector3(...a)));
  g.add(new THREE.LineSegments(star, helperMat(col)));
  let shape = null; const off = e.emission_shape_offset || [0, 0, 0];
  if (/sphere/.test(e.emission_shape)) shape = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(Math.max(0.01, e.emission_sphere_radius), 1));
  else if (e.emission_shape === 'box') shape = new THREE.EdgesGeometry(new THREE.BoxGeometry(...e.emission_box_extents.map((v) => Math.max(0.001, v * 2))));
  else if (e.emission_shape === 'ring') { const pts = []; for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * e.emission_ring_radius, Math.sin(a) * e.emission_ring_radius, 0)); } shape = new THREE.BufferGeometry().setFromPoints(pts);
    const ax = new THREE.Vector3(...e.emission_ring_axis).normalize(); const ln = new THREE.Line(shape, helperMat(col)); ln.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), ax.lengthSq() ? ax : new THREE.Vector3(0, 0, 1)); ln.position.fromArray(off); g.add(ln); shape = null; }
  if (shape) { const l = new THREE.LineSegments(shape, helperMat(col)); l.material.opacity = 0.5; l.position.fromArray(off); g.add(l); }
  return g;
}
function arrowGlyph(col) { const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -0.6), new THREE.Vector3(0, 0, -0.6), new THREE.Vector3(0.08, 0, -0.48), new THREE.Vector3(0, 0, -0.6), new THREE.Vector3(-0.08, 0, -0.48)]); return new THREE.LineSegments(g, helperMat(col)); }
function pickBox(size) { const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), pickMat); m.userData.pick = true; return m; }

let cutters = new Set();   // nodes that only shape others (booleans): an outline here, nothing in renders
function contentSig(n) {
  const p = n.props;
  if (n.type === 'MeshInstance3D') return 'mesh:' + JSON.stringify(p.mesh) + (isText(n) ? shapesVersion() : '') + (cutters.has(n.id) ? ':cutter' : '');
  if (n.type === 'Instance') return 'inst:' + p.asset + ':' + p.piece + (cutters.has(n.id) ? ':cutter' : '');
  if (n.type === 'GPUParticles3D') { const e = p.process; return 'fx:' + JSON.stringify([e.emission_shape, e.emission_sphere_radius, e.emission_box_extents, e.emission_ring_radius, e.emission_ring_inner_radius, e.emission_ring_axis, e.emission_shape_offset]); }
  if (/^GPUParticles(Attractor|Collision)/.test(n.type)) return n.type + JSON.stringify([p.radius, p.size]);
  if (n.type === 'FluidDomain3D') return n.type + JSON.stringify(p.size);
  if (n.type === 'AreaLight3D') return n.type + JSON.stringify([p.width, p.height]);   // the outline follows the size
  if (n.type === 'GasVolume3D') return n.type + JSON.stringify([p.size, p.source, !!p.imported]);
  if (n.type === 'FluidInflow3D' || n.type === 'FluidOutflow3D') return n.type + JSON.stringify([p.shape, p.radius, p.size, p.height, p.mode, p.speed]);
  return n.type;
}
// a boolean's cutter: its meshes stay for the calculation (hidden, skipped by renders, exports and colliders), its edges show
function asCutter(c) {
  const l = []; c.traverse((o) => { if (o.isMesh && !o.userData.pick && !o.userData.glyph) l.push(o); });
  for (const o of l) { o.visible = false; o.userData.helper = o.userData.cutter = true; o.castShadow = o.receiveShadow = false; const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 30), helperMat(0xff9f43)); e.userData.glyph = true; e.position.copy(o.position); e.quaternion.copy(o.quaternion); e.scale.copy(o.scale); o.parent.add(e); }
}
function refreshShapes(force = false) {   // booleans follow their nodes; everything that uses the shape is told
  deflateForBooleans(contentOf); const ch = [...new Set([...updateBooleans(contentOf, { force }), ...updateInflate(contentOf)])]; if (!ch.length) return false;
  for (const id of ch) { const w = wrappers.get(id); if (w) applyShadingTo(ownContent(w)); }
  touchSoft(); liqDirty = true; tracer?.markScene(); needs = true; bus.emit('shapes'); return true;
}
function buildContent(n, w) {
  w.userData.shSig = undefined; liveFx.delete(n.id);
  const old = ownContent(w); if (old) { w.remove(old); disposeTree(old); }
  const c = new THREE.Group(); c.name = '__content'; w.add(c);
  const helperCol = new THREE.Color(cssVar('acc'));
  switch (n.type) {
    case 'MeshInstance3D': {
      const mesh = new THREE.Mesh(meshGeometry(n.props.mesh), newThreeMaterial());
      mesh.castShadow = mesh.receiveShadow = true; mesh.userData.own = true; c.add(mesh); if (cutters.has(n.id)) asCutter(c); break;
    }
    case 'Instance': {
      const asset = P.doc.assets[n.props.asset];
      const ph = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), helperMat(helperCol)); ph.position.y = 0.5; ph.name = '__loading'; c.add(ph);
      if (!asset) { ph.material.color.set(cssVar('danger')); break; }
      const token = Symbol(); w.userData.token = token;
      instantiate(asset, n.props.piece).then((o) => {
        if (w.userData.token !== token) return;
        c.remove(ph); o.traverse((x) => { if (x.isMesh) { x.castShadow = x.receiveShadow = true; x.userData.orig = x.material; } }); c.add(o); if (cutters.has(n.id)) asCutter(c);
        if (n.props.material_overrides) applyOverrides(o, n); w.userData.ovSig = null;
        o.traverse((x) => { for (const m of [].concat(x.material || [])) if (m?.userData?.fx) liveFx.add(n.id); });
        const clips = clipsOf(asset.id, n.props.piece);
        CLIPS.set(n.id, clips.map((k) => k.name));
        if (clips.length) { w.userData.mixer = new THREE.AnimationMixer(o); w.userData.clips = clips; resolveAutoClip(n, clips); }
        else if (n.props.clip === '__auto') n.props.clip = null;
        applyProps(n, w, PL.ev.get(n.id));
        applyShadingTo(c); needs = true; scatDirty = true; bus.emit('vp-loaded', n.id);
        const rep = takeReport(asset.id);
        if (rep && (rep.missingTex.length || rep.shaderFail || rep.paint)) toast(`Whisk kit "${esc(asset.name)}": ${[rep.missingTex.length ? `${rep.missingTex.length} texture(s) not found (shown with Whisk's default stone)` : '', rep.shaderFail ? `${rep.shaderFail} Whisk shader(s) could not be translated and show the plain texture` : '', rep.paint ? `${rep.paint} part(s) have Texture Paint, which is not shown yet` : ''].filter(Boolean).join(' · ')}.`, 'warn');
      }).catch((e) => { ph.material.color.set(cssVar('danger')); toast(`Couldn't show "${esc(n.name)}": ${esc(e.message)}`, 'warn'); });
      break;
    }
    case 'Camera3D': c.add(cameraGlyph(0xc678dd)); c.add(pickBox(0.45)); break;
    case 'AreaLight3D': {
      if (!rectLib) { RectAreaLightUniformsLib.init(); rectLib = true; }
      const L = new THREE.RectAreaLight(0xffffff, 1, n.props.width ?? 1, n.props.height ?? 1); L.name = '__light';   // shines along its local -Z, like a spot
      c.add(L); c.add(lightGlyph(n.type, 0xe5c07b, n.props)); c.add(pickBox(0.35)); break;
    }
    case 'DirectionalLight3D': case 'OmniLight3D': case 'SpotLight3D': {
      const L = n.type === 'DirectionalLight3D' ? new THREE.DirectionalLight() : n.type === 'OmniLight3D' ? new THREE.PointLight() : new THREE.SpotLight();
      L.name = '__light'; L.castShadow = n.type === 'DirectionalLight3D' && !!n.props.shadow;
      if (L.target) { L.target.position.set(0, 0, -1); c.add(L.target); }
      c.add(L); c.add(lightGlyph(n.type, 0xe5c07b)); c.add(pickBox(0.35)); break;
    }
    case 'GPUParticles3D': c.add(emitterGlyph(n.props)); c.add(pickBox(0.3)); break;
    case 'GasVolume3D': { const g = gasGlyph(n.props); if (n.props.imported) g.children[1].visible = false; g.name = '__gasglyph'; c.add(g); c.add(pickBox(0.3)); break; }
    case 'FluidDomain3D': { const g = domainGlyph(n.props); g.name = '__liquidglyph'; c.add(g); c.add(pickBox(0.3)); break; }
    case 'FluidInflow3D': c.add(inflowGlyph(n.props)); c.add(pickBox(0.25)); break;
    case 'FluidOutflow3D': c.add(outflowGlyph(n.props)); c.add(pickBox(0.25)); break;
    case 'GPUParticlesAttractorSphere3D': case 'GPUParticlesCollisionSphere3D': {
      const col = n.type.includes('Attractor') ? 0xe5c07b : 0x56b6c2;
      c.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(n.props.radius, 1)), helperMat(col)));
      if (n.type.includes('Attractor')) c.add(arrowGlyph(col)); c.add(pickBox(Math.min(0.5, n.props.radius))); break;
    }
    case 'GPUParticlesAttractorBox3D': case 'GPUParticlesCollisionBox3D': case 'GPUParticlesCollisionHeightField3D': {
      const col = n.type.includes('Attractor') ? 0xe5c07b : 0x56b6c2; const sz = n.props.size;
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(sz[0], n.type.includes('Height') ? 0.001 : sz[1], sz[2])), helperMat(col)); c.add(box);
      if (n.type.includes('Attractor')) c.add(arrowGlyph(col)); c.add(pickBox(0.4)); break;
    }
    case 'Scatter3D': c.add(pickBox(0.3)); break;   // its plants come from scatter.js (updateScatter)
    case 'Wind3D': {   // three arrows along -Z, and the box it blows in
      const col = 0xe5c07b; const pts = [];
      for (const [x, y] of [[0, 0.25], [-0.22, -0.12], [0.22, -0.12]]) pts.push(x, y, 0.5, x, y, -0.5, x, y, -0.5, x - 0.08, y, -0.38, x, y, -0.5, x + 0.08, y, -0.38);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); c.add(new THREE.LineSegments(g, helperMat(col)));
      if (n.props.shape === 'box') c.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...n.props.size)), helperMat(col)));
      c.add(pickBox(0.35)); break;
    }
    default: {
      const g = new THREE.AxesHelper(0.35); g.material.transparent = true; g.material.opacity = 0.7; c.add(g); c.add(pickBox(0.2));
    }
  }
  c.traverse((x) => { x.userData.nodeId = n.id; if (x.isLine || x.isLineSegments || x.isAxesHelper) x.userData.glyph = true; });
  applyShadingTo(c);
}
function disposeTree(o) { o.traverse((x) => { x.geometry?.dispose?.(); }); }

function applyProps(n, w, ev) {
  const v = ev || {};
  const pos = v.position || n.pos, rot = v.rotation || n.rot, scl = v.scale || n.scl;
  w.position.fromArray(pos); w.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R, 'YXZ'); w.scale.fromArray(scl.map((s) => (Math.abs(s) < 1e-5 ? 1e-5 : s)));
  w.visible = v.visible ?? n.visible;
  const c = ownContent(w); if (!c) return;
  if (w.userData.mixer) applyClip(n, w, v.__clip);
  if (n.type === 'Instance') { const sig = JSON.stringify([n.props.material_overrides || null, n.props.material_overrides ? Object.values(n.props.material_overrides).map((id) => P.doc.materials?.[id]?.spec) : 0]); if (w.userData.ovSig !== sig) { const o = c.children.find((x) => x.name !== '__loading'); if (o) { applyOverrides(o, n); w.userData.ovSig = sig; applyShadingTo(c); } } }
  const get = (k) => (v[k] !== undefined ? v[k] : undefined);
  if (n.type === 'MeshInstance3D') {
    const m = n.props.material || {}; const mesh = c.children.find((x) => x.isMesh);
    // a Godot shader on the mesh (code, node graph or Whisk preset): previewed by Whisk's translator
    const sh = m.shader; const shSig = sh ? JSON.stringify(sh) : '';
    if (mesh && w.userData.shSig !== shSig) {
      w.userData.shSig = shSig; if (w.userData.shMat) { w.userData.shMat.dispose(); w.userData.shMat = null; }
      if (sh) {
        if (!mesh.geometry.attributes.color) { const k = mesh.geometry.attributes.position.count; mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(k * 3).fill(1), 3)); }
        const shd = { id: 'mesh_' + n.id, bind: {}, unlit: false, ...sh }, part = { mat: { tex: sh.texture || null } };
        const bad = checkCompile(renderer, shd, part); // a shader that does not compile keeps the plain material
        const fm = bad ? null : makeFxMaterial(shd, part);
        if (bad) LAST_ERRORS.set('mesh_' + n.id, (bad.line ? 'Line ' + bad.line + ': ' : '') + bad.message);
        if (fm) { w.userData.shMat = fm; liveFx.add(n.id); } else bus.emit('shader-error', { id: n.id, msg: LAST_ERRORS.get('mesh_' + n.id) });
      } else liveFx.delete(n.id);
      if (!w.userData.shMat) mesh.userData.orig = mesh.userData.stdMat || mesh.userData.orig;
      else { mesh.userData.stdMat ||= mesh.userData.orig || mesh.material; mesh.userData.orig = w.userData.shMat; }
      mesh.material = VP.shading === 'material' || VP.shading === 'rendered' ? mesh.userData.orig : mesh.material;
    }
    if (mesh && !w.userData.shMat) {
      const mat = mesh.userData.orig || mesh.material; mesh.userData.orig = mat;
      // the full PBR material (pbr.js): textures, normal, height, AO, transparency, refraction, clear coat
      if (mat.userData.pbr) applySpec(mat, m, v); else { mat.color.set(get('material:albedo') ?? m.albedo ?? '#ffffff'); mat.metalness = get('material:metallic') ?? m.metallic ?? 0; mat.roughness = get('material:roughness') ?? m.roughness ?? 1; }
    }
  }
  const L = c.getObjectByName('__light');
  if (L) {
    const p = n.props;
    L.color.set(get('light:color') ?? p.color); const e = get('light:energy') ?? p.energy;
    if (L.isDirectionalLight) L.intensity = e * 2.5;
    else if (L.isRectAreaLight) { L.intensity = e * 6; L.width = p.width ?? 1; L.height = p.height ?? 1; }
    else { L.intensity = e * 12; L.distance = get('light:range') ?? p.range; L.decay = 1.5; if (L.isSpotLight) { L.angle = Math.min(89, get('light:angle') ?? p.angle) * D2R; L.penumbra = 0.2; } }
  }
}
// Animations that came inside an imported file (glTF/FBX/Blender clips, Whisk idle animations).
// The node's Animation plays in step with the timeline; an Animation Playback Track (Godot) can
// start another clip at a key.
function resolveAutoClip(n, clips) {
  if (n.props.clip !== '__auto') return;
  const auto = clips.find((k) => k.userData?.autoplay) || clips[0];
  n.props.clip = auto.name;
  if (!P.doc.animations.length) { // give the timeline something to play the clip on
    const a = newAnimation('idle'); a.length = Math.max(0.1, Math.round(auto.duration * 100) / 100); a.loop = 'linear'; setAnim(a.id);
  } else if (P.doc.animations.length === 1 && P.doc.animations[0].name === 'idle' && !P.doc.animations[0].tracks.length) { // still the automatic one: make room for the longer clip
    const a = P.doc.animations[0]; a.length = Math.max(a.length, Math.round(auto.duration * 100) / 100);
  }
  toast(`"${esc(n.name)}" brought ${clips.length} animation${clips.length > 1 ? 's' : ''}: <b>${esc(auto.name)}</b> plays on the timeline. Change it in the Inspector.`);
  bus.emit('doc-soft');
}
function applyClip(n, w, trackClip) {
  const ud = w.userData; let name = n.props.clip, t = S.time;
  if (trackClip) { name = trackClip.name; t = S.time - trackClip.start; }
  const clip = name && name !== '[stop]' ? ud.clips.find((k) => k.name === name) : null;
  if (ud.clipName !== (clip?.name || null)) {
    ud.mixer.stopAllAction(); ud.action = null; ud.clipName = clip?.name || null;
    if (clip) { ud.action = ud.mixer.clipAction(clip); ud.action.play(); }
  }
  if (!ud.action) { ud.mixer.setTime(0); return; }
  const loop = n.props.clip_loop !== false;
  ud.action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); ud.action.clampWhenFinished = true;
  const tt = Math.max(0, t * (n.props.clip_speed ?? 1));
  ud.mixer.setTime(loop ? tt : Math.min(tt, clip.duration - 1e-4));
}
// ---------- particle systems (GPUParticles3D) ----------
// Time: while the timeline plays or is being scrubbed, particles follow the playhead (exactly
// repeatable); otherwise, with Live on, they keep running like in Godot's editor.
const fxSystems = new Map();   // nodeId -> { sim, view, key }
let liveClock = 0, lastScrub = -1e9, lastFrame = performance.now(), followTimeline = false, frozen = false, fxCam = null;
bus.on('time', () => { if (!S.playing) lastScrub = performance.now(); });
/** the time the simulations on screen are at: the timeline's, or the Live clock's (looping) while Live plays them */
export function shownTime() { const { fps, length } = bakeSettings(); return followTimeline ? S.time : (liveClock % Math.max(1 / fps, length)); }
export function restartParticles(id) { const fx = fxSystems.get(id); if (fx) { fx.key = ''; } liveClock = 0; needs = true; }
export const particleCount = () => [...fxSystems.values()].reduce((a, f) => a + (f.view.liveCount || 0), 0);
function trackFor(anim, nodeId, prop) { return anim ? anim.tracks.find((t) => t.node === nodeId && t.type === 'value' && t.prop === prop && t.enabled !== false) : null; }
// collider meshes for particles: one signed distance grid over all of them (rebuilt when they change)
let particleSDF = null;
const hashOf = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
function meshSDFCollider() {
  const ns = colliderNodes(); if (!ns.length) return null;
  const parts = []; const box = new THREE.Box3(); const v = new THREE.Vector3();
  for (const c of ns) {
    if (clothOn(c)) { const q = Math.round(S.time * 5) / 5, sh = clothShape(c, q); if (sh) parts.push({ t: sh, m: new THREE.Matrix4(), id: c.id, th: 0 }); continue; }   // cloth: as it hangs now, five times a second
    const t = colliderTris(c); if (!t?.tris.length) continue; const w = wrappers.get(c.id); w.updateWorldMatrix(true, false); parts.push({ t, m: w.matrixWorld.clone(), id: c.id, th: c.props.collider?.thickness || 0 }); }
  const sig = parts.map((x) => x.id + ':' + (x.t.key.length < 40 ? x.t.key : hashOf(x.t.key)) + ':' + x.m.elements.map((e) => e.toFixed(3)).join(',') + ':' + x.th).join('|');
  if (particleSDF?.sig === sig) return particleSDF.col;
  const all = []; for (const x of parts) for (let i = 0; i < x.t.tris.length; i += 3) { v.set(x.t.tris[i], x.t.tris[i + 1], x.t.tris[i + 2]).applyMatrix4(x.m); all.push(v.x, v.y, v.z); box.expandByPoint(v); }
  if (box.isEmpty()) return null; box.expandByScalar(0.3);
  const size = box.getSize(new THREE.Vector3()); const h = Math.max(size.x, size.y, size.z) / 72;
  const dim = { nx: Math.max(2, Math.ceil(size.x / h)), ny: Math.max(2, Math.ceil(size.y / h)), nz: Math.max(2, Math.ceil(size.z / h)), h, ox: box.min.x, oy: box.min.y, oz: box.min.z };
  // per mesh (closed or a shell), then the minimum
  let phi = null; let o = 0;
  for (const x of parts) { const n = x.t.tris.length; const f = meshSDF(dim, new Float32Array(all.slice(o, o + n)), x.t.closed, x.th); o += n; if (!phi) phi = f; else for (let a = 0; a < f.length; a++) if (f[a] < phi[a]) phi[a] = f[a]; }
  const col = { kind: 'sdf', min: [dim.ox, dim.oy, dim.oz], h, nx: dim.nx, ny: dim.ny, nz: dim.nz, phi };
  particleSDF = { sig, col }; return col;
}
function gatherForces() {
  const att = [], col = []; const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  if (Object.values(nodes()).some((n) => n.type === 'GPUParticles3D' && n.props.process?.collision_mode && n.props.process.collision_mode !== 'disabled')) { const m = meshSDFCollider(); if (m) col.push(m); }
  for (const [id, w] of wrappers) {
    const n = node(id); if (!n || !/^GPUParticles(Attractor|Collision)/.test(n.type) || !w.visible) continue;
    w.updateWorldMatrix(true, false); w.matrixWorld.decompose(p, q, sc); const ev = PL.ev.get(id) || {};
    if (n.type.includes('Attractor')) {
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      att.push({ p: p.toArray(), box: n.type.includes('Box'), radius: (n.props.radius || 1) * Math.max(sc.x, sc.y, sc.z), size: (n.props.size || [2, 2, 2]).map((v, i) => v * sc.getComponent(i)),
        inv: new THREE.Matrix4().makeRotationFromQuaternion(q.clone().invert()).elements, strength: ev['attractor:strength'] ?? n.props.strength, attenuation: Math.max(0.01, ev['attractor:attenuation'] ?? n.props.attenuation), directionality: n.props.directionality, dir: dir.toArray() });
    } else col.push({ kind: n.type.includes('Sphere') ? 'sphere' : n.type.includes('Height') ? 'plane' : 'box', p: p.toArray(), radius: (n.props.radius || 1) * Math.max(sc.x, sc.y, sc.z), size: (n.props.size || [2, 2, 2]).map((v, i) => v * sc.getComponent(i)) });
  }
  return { att, col };
}
// ---------- gas volumes ----------
const gasSystems = new Map();   // nodeId -> { cache, view, key }
export const gasState = (id) => gasSystems.get(id);
export function bakeSettings() { const b = P.doc.bake || {}; const a = currentAnim(); return { fps: b.fps || 30, length: b.length > 0 ? b.length : (a?.length > 0.5 ? a.length : 4) }; }
function gasColliders(n, w) {
  const inv = new THREE.Matrix4().copy(w.matrixWorld).invert(); const out = []; const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  for (const [id, cw] of wrappers) {
    const c = node(id); if (!c || !/^GPUParticlesCollision(Sphere|Box)3D$/.test(c.type) || !cw.visible) continue;
    cw.updateWorldMatrix(true, false); cw.matrixWorld.decompose(p, q, sc); const lp = p.clone().applyMatrix4(inv);
    if (c.type.includes('Sphere')) out.push({ kind: 'sphere', c: lp.toArray(), r: (c.props.radius || 1) * Math.max(sc.x, sc.y, sc.z) });
    else { const hs = (c.props.size || [2, 2, 2]).map((v, i) => v * sc.getComponent(i) / 2); out.push({ kind: 'box', min: [lp.x - hs[0], lp.y - hs[1], lp.z - hs[2]], max: [lp.x + hs[0], lp.y + hs[1], lp.z + hs[2]] }); }
  }
  // collider meshes overlapping the box, as triangles in its space
  const half = n.props.size.map((v) => v / 2); const dBox = new THREE.Box3(new THREE.Vector3(-half[0], -half[1], -half[2]), new THREE.Vector3(...half)).applyMatrix4(w.matrixWorld);
  for (const c of colliderNodes()) {
    if (clothOn(c)) { const sh = clothShape(c, 1e9); if (sh) { const tr = new Float32Array(sh.tris.length), v = new THREE.Vector3(); for (let i = 0; i < tr.length; i += 3) v.fromArray(sh.tris, i).applyMatrix4(inv).toArray(tr, i); out.push({ kind: 'mesh', tris: tr, closed: sh.closed, thickness: 0, id: c.id + ':' + sh.key }); } continue; }   // cloth: where it comes to rest (gas has still colliders)
    const cb = worldBox(c.id); if (!cb || !cb.intersectsBox(dBox)) continue; const t = colliderTris(c); if (!t?.tris.length) continue;
    const cw = wrappers.get(c.id); cw.updateWorldMatrix(true, false); const m = new THREE.Matrix4().multiplyMatrices(inv, cw.matrixWorld); const v = new THREE.Vector3(); const tr = new Float32Array(t.tris.length);
    for (let i = 0; i < tr.length; i += 3) { v.set(t.tris[i], t.tris[i + 1], t.tris[i + 2]).applyMatrix4(m); tr[i] = +v.x.toFixed(4); tr[i + 1] = +v.y.toFixed(4); tr[i + 2] = +v.z.toFixed(4); }
    out.push({ kind: 'mesh', tris: tr, closed: t.closed, thickness: c.props.collider?.thickness || 0, id: c.id + ':' + hashOf(t.key) });
  }
  return out;
}
// everything that decides a gas node's frames (a baked cache is used only while this matches)
export function gasJob(n) {
  if (n.props.imported) return { key: 'imported:' + n.id, imported: true, fps: n.props.imported.fps, frames: n.props.imported.frames };
  const w = wrappers.get(n.id); if (!w) return null; w.updateWorldMatrix(true, false);
  const { fps, length } = bakeSettings(); const frames = Math.max(2, Math.round(length * fps) + 1);
  const anim = currentAnim(); const tr = trackFor(anim, n.id, 'gas:emitting');
  const emit = tr ? Array.from({ length: frames }, (_, i) => (sampleTrack(tr, i / fps, anim) ? 1 : 0)) : (n.props.emitting === false ? new Array(frames).fill(0) : null);
  const colliders = gasColliders(n, w);
  return { fps, frames, colliders, emit, key: simKey(n.props) + JSON.stringify([fps, frames, colliders.map((c) => (c.kind === 'mesh' ? [c.id, c.tris.length, c.tris[0], c.tris[c.tris.length - 1]] : c)), emit]) };
}
const unpacking = new Set();
function updateGas() {
  let any = false;
  const sun = Object.values(nodes()).find((x) => x.type === 'DirectionalLight3D' && x.visible);
  const light = { dir: new THREE.Vector3(0, 1, 0), color: new THREE.Color(0.8, 0.8, 0.8) };
  if (sun) { const sw = wrappers.get(sun.id); if (sw) { sw.updateWorldMatrix(true, false); light.dir.set(0, 0, 1).transformDirection(sw.matrixWorld); } light.color.set(sun.props.color).convertSRGBToLinear().multiplyScalar((PL.ev.get(sun.id)?.['light:energy'] ?? sun.props.energy) * 1.2); }
  const W = P.doc.world; const amb = new THREE.Color(W.ambient || '#ffffff').convertSRGBToLinear().multiplyScalar((W.ambient_energy ?? 0.4) * 1.3);
  const live = new Set();
  for (const n of Object.values(nodes())) {
    if (n.type !== 'GasVolume3D') continue; any = true; live.add(n.id);
    const w = wrappers.get(n.id); if (!w) continue;
    let g = gasSystems.get(n.id);
    if (!g) { g = { cache: new GasCache(), view: new VolumeView() }; g.view.mesh.raycast = () => {}; g.cache.listeners.add(() => { needs = true; bus.emit('gas-progress', n.id); }); gasSystems.set(n.id, g); }
    // kept at scene level with the node's world matrix, so renders can lift it into their own scene
    if (g.view.group.parent !== scene) scene.add(g.view.group);
    w.updateWorldMatrix(true, false); g.view.group.matrixAutoUpdate = false; g.view.group.matrix.copy(w.matrixWorld); g.view.group.matrixWorldNeedsUpdate = true;
    let shown = true; for (let x = w; x; x = x.parent) if (x.visible === false) shown = false;
    g.view.group.visible = shown && VP.shading !== 'wire';
    // (re)start or load the bake when the inputs change
    const job = gasJob(n);
    if (job && job.key !== g.cache.key) {
      const item = P.doc.bake?.items?.['gas/' + n.id];
      if (item && item.key === job.key && P.bakes.has('gas/' + n.id)) {
        if (!unpacking.has(n.id)) { unpacking.add(n.id); unpackGas(P.bakes.get('gas/' + n.id)).then((b) => { g.cache.setBaked(b.meta, b.frames, job.key); unpacking.delete(n.id); needs = true; bus.emit('gas-progress', n.id); }).catch(() => { unpacking.delete(n.id); g.cache.run(n.props, job); }); }
      } else if (!unpacking.has(n.id) && !job.imported) g.cache.run(n.props, job);
    }
    g.view.setLook(n.props, light, amb);
    const { fps } = bakeSettings(); const T = followTimeline ? S.time : liveClock;
    let fi = Math.floor(T * fps + 1e-4); if (!followTimeline && g.cache.total) fi %= g.cache.total;
    fi = Math.max(0, Math.min(fi, (g.cache.total || 1) - 1));
    const fr = g.cache.frameAt(fi);
    g.view.setFrame(g.cache.meta, fr?.f, fr ? g.cache.key + ':' + fr.i : '');
  }
  for (const [id, g] of gasSystems) if (!live.has(id)) { g.view.group.parent?.remove(g.view.group); g.view.dispose(); g.cache.dispose(); gasSystems.delete(id); }
  return any;
}
export const gasViews = () => [...gasSystems.values()].map((g) => g.view);

// ---------- colliders (liquids and gas) ----------
// a mesh is a collider when its Collider is On, or Auto while the project's "visible meshes are
// colliders" is on and it is visible
const shownChain = (n) => { for (let x = n; x; x = node(x.parent)) if (x.visible === false) return false; return true; };
export function isCollider(n) {
  if (!n || (n.type !== 'MeshInstance3D' && n.type !== 'Instance') || cutters.has(n.id)) return false;
  const mode = n.props.collider?.mode || 'auto';
  if (mode === 'on') return true; if (mode === 'off') return false;
  return P.doc.physics?.auto_colliders !== false && shownChain(n);
}
export const colliderNodes = () => Object.values(nodes()).filter(isCollider);
// triangles of a node's meshes in the node's own space (cached), and whether they close a volume
const triCache = new Map();
export function colliderTris(n) {
  const w = wrappers.get(n.id); const c = ownContent(w); if (!c) return null;
  w.updateWorldMatrix(true, true); const inv = new THREE.Matrix4().copy(w.matrixWorld).invert();
  const meshes = []; c.traverse((o) => { if (o.isMesh && !o.userData.pick && !o.userData.glyph && !o.userData.helper && !o.userData.particleMesh && !o.isInstancedMesh) meshes.push(o); });
  const key = meshes.map((o) => o.geometry.uuid + ':' + (o.geometry.attributes.position?.version || 0) + ':' + new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld).elements.map((v) => v.toFixed(4)).join(',')).join('|');
  const hit = triCache.get(n.id); if (hit && hit.key === key) return hit;
  const out = []; const v = new THREE.Vector3(); const edges = new Map(); let open = false;
  const vk = (x, y, z) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
  for (const o of meshes) {
    const g = o.geometry, pos = g.attributes.position; if (!pos) continue; const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const ix = g.index ? g.index.array : null; const nt = (ix ? ix.length : pos.count) / 3;
    for (let t = 0; t < nt; t++) {
      const ids = []; for (let q = 0; q < 3; q++) { const vi = ix ? ix[t * 3 + q] : t * 3 + q; v.fromBufferAttribute(pos, vi).applyMatrix4(m); out.push(v.x, v.y, v.z); ids.push(vk(v.x, v.y, v.z)); }
      for (let q = 0; q < 3; q++) { const a = ids[q], b = ids[(q + 1) % 3]; const e = a < b ? a + '|' + b : b + '|' + a; edges.set(e, (edges.get(e) || 0) + 1); }
    }
  }
  for (const c2 of edges.values()) if (c2 % 2) { open = true; break; }
  const r = { key, tris: new Float32Array(out), closed: out.length > 0 && (!open || meshes.every((o) => o.geometry.userData.closed)) }; triCache.set(n.id, r); return r;
}
// a subtle cyan wireframe on everything liquids, gas and particles will bump into
const overlayCache = new Map();
function updateColliderOverlay() {
  const sims = Object.values(nodes()).some((n) => n.type === 'FluidDomain3D' || n.type === 'GasVolume3D');
  const on = sims && SET.vp_colliders !== false && VP.shading !== 'rendered';
  for (const [id, w] of wrappers) {
    const n = node(id); let ov = w.getObjectByName('__colliderOverlay');
    const want = on && isCollider(n) && !clothOn(n) && !customShape(n);   // (a cloth's flat rest shape is not where it is)
    if (!want) { if (ov) { w.remove(ov); ov.traverse((o) => o.geometry?.dispose?.()); } continue; }
    const c = ownContent(w); if (!c) continue;
    const sig = c.uuid + ':' + (c.children.length);
    if (ov && ov.userData.sig === sig) continue;
    if (ov) w.remove(ov);
    ov = new THREE.Group(); ov.name = '__colliderOverlay'; ov.userData.helper = true; ov.userData.sig = sig;
    w.updateWorldMatrix(true, true); const inv = new THREE.Matrix4().copy(w.matrixWorld).invert();
    c.traverse((o) => {
      if (!o.isMesh || o.userData.pick || o.userData.glyph || o.isInstancedMesh) return;
      let eg = overlayCache.get(o.geometry.uuid); if (!eg) { eg = new THREE.EdgesGeometry(o.geometry, 35); overlayCache.set(o.geometry.uuid, eg); }
      const l = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x4fd1e8, transparent: true, opacity: 0.45, depthTest: true }));
      l.userData.helper = true; l.matrixAutoUpdate = false; l.matrix.multiplyMatrices(inv, o.matrixWorld); l.raycast = () => {}; ov.add(l);
    });
    w.add(ov);
  }
}

// ---------- liquids ----------
const liquidSystems = new Map();   // nodeId -> { cache, view }
export const liquidState = (id) => liquidSystems.get(id);
const worldBox = (id) => { const w = wrappers.get(id); const c = ownContent(w); if (!c) return null; const b = new THREE.Box3(); c.traverse((o) => { if (o.isMesh && !o.userData.pick && !o.userData.glyph && !o.userData.helper) { o.geometry.computeBoundingBox?.(); if (o.geometry.boundingBox) b.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); } }); return b.isEmpty() ? null : b; };
function shapeBox(p, m) {
  const h = p.shape === 'box' ? p.size.map((v) => v / 2) : p.shape === 'sphere' ? [p.radius, p.radius, p.radius] : [p.radius, p.height / 2, p.radius];
  const b = new THREE.Box3(); const v = new THREE.Vector3();
  for (let q = 0; q < 8; q++) { v.set(q & 1 ? h[0] : -h[0], q & 2 ? h[1] : -h[1], q & 4 ? h[2] : -h[2]).applyMatrix4(m); b.expandByPoint(v); }
  return b;
}
// Auto size: the box around the inflows (and where they pour), down to the colliders beneath
export function autoDomain(n) {
  if (!n.props.auto_size) return false;
  const ins = Object.values(nodes()).filter((x) => x.type === 'FluidInflow3D' && shownChain(x)); if (!ins.length) return false;
  const b = new THREE.Box3();
  for (const x of ins) { const m = worldMatrix(x.id, PL.ev); const sb = shapeBox(x.props, m); b.union(sb);
    if (x.props.mode !== 'fill') { const reach = Math.min(3, 0.4 + (x.props.speed || 0) * 0.35); const d = new THREE.Vector3(0, -1, 0).transformDirection(m); b.union(sb.clone().translate(d.multiplyScalar(reach))); } }
  b.expandByVector(new THREE.Vector3(0.45, 0.25, 0.45));
  // colliders under the footprint: their tops decide the bottom; small ones widen the box
  let bottom = b.min.y - 2;
  for (const c of colliderNodes()) { const cb = worldBox(c.id); if (!cb) continue;
    if (cb.max.x < b.min.x || cb.min.x > b.max.x || cb.max.z < b.min.z || cb.min.z > b.max.z || cb.min.y > b.max.y) continue;
    const sz = cb.getSize(new THREE.Vector3()); if (sz.x < 6 && sz.z < 6) { b.min.x = Math.min(b.min.x, cb.min.x - 0.1); b.max.x = Math.max(b.max.x, cb.max.x + 0.1); b.min.z = Math.min(b.min.z, cb.min.z - 0.1); b.max.z = Math.max(b.max.z, cb.max.z + 0.1); bottom = Math.max(bottom, Math.min(cb.min.y, b.min.y - 0.5)); }
    else bottom = Math.max(bottom, cb.max.y - 0.15); }
  b.min.y = Math.min(b.min.y, bottom);
  // wind carries it sideways as it falls: room for that, downwind
  if ((n.props.wind_response ?? 1) > 0) {
    const mid = b.getCenter(new THREE.Vector3()), W = new THREE.Vector3().fromArray(n.props.wind || [0, 0, 0]);
    for (const f of windsAt(PL.ev)) { if (f.inv) { const q = mid.clone().applyMatrix4(new THREE.Matrix4().fromArray(f.inv)); if (Math.abs(q.x) > f.h[0] || Math.abs(q.y) > f.h[1] || Math.abs(q.z) > f.h[2]) continue; } W.add(new THREE.Vector3().fromArray(f.v)); }
    const sp = W.length(); if (sp > 0.1) { const d = Math.min(3.5, 0.011 * sp * sp * (n.props.wind_response ?? 1) * 998 / Math.max(1, n.props.density || 998) * (b.max.y - b.min.y)); W.multiplyScalar(d / sp); b.min.x += Math.min(0, W.x); b.max.x += Math.max(0, W.x); b.min.z += Math.min(0, W.z); b.max.z += Math.max(0, W.z); }
  }
  const size = b.getSize(new THREE.Vector3()).toArray().map((v) => +Math.min(12, Math.max(0.3, v)).toFixed(2)); const ctr = b.getCenter(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2));
  const same = (a, c) => a.every((v, i) => Math.abs(v - c[i]) < 0.02);
  if (n.parent === P.doc.scene.root && same(size, n.props.size) && same(ctr, n.pos)) return false;
  n.props.size = size; if (n.parent === P.doc.scene.root) { n.pos = ctr; n.rot = [0, 0, 0]; }
  return true;
}
// the wind on a liquid, per frame, in its box's space: every Wind3D, and the liquid's own. null: still air
function liquidWinds(n, dInv, animated, evAt, frames) {
  const p = n.props, resp = p.wind_response ?? 1; if (!(resp > 0)) return null; const own = p.wind || [0, 0, 0]; const s = Math.max(1e-4, p.unit_scale || 1);
  const ns = Object.values(nodes()).filter((x) => x.type === 'Wind3D' && shownChain(x)); if (!ns.length && !own.some((v) => v)) return null;
  const moves = (id) => { for (let x = node(id); x; x = node(x.parent)) if (animated(x.id)) return true; return false; };
  const R = new THREE.Matrix4().extractRotation(dInv), D = new THREE.Matrix4().copy(dInv).invert(), v = new THREE.Vector3(), r5 = (a) => a.map((e) => +e.toFixed(5));
  const at = (ev) => {
    const l = windsAt(ev).map((w) => ({ v: r5(v.fromArray(w.v).divideScalar(s).applyMatrix4(R).toArray()), k: w.k, ph: +w.ph.toFixed(3), ...(w.inv ? { inv: r5(new THREE.Matrix4().fromArray(w.inv).multiply(D).elements), h: w.h } : {}) }));
    if (own.some((x) => x)) l.push({ v: r5(v.fromArray(own).divideScalar(s).applyMatrix4(R).toArray()), k: p.wind_gusts ?? 0.4, ph: 0 }); return l;
  };
  const list = ns.some((x) => moves(x.id)) ? Array.from({ length: frames }, (_, f) => at(evAt(f))) : [at(evAt(0))];
  return list.some((l) => l.length) ? { resp: +(resp * 998 / Math.max(1, p.density || 998) * s).toPrecision(5), frames: list } : null;
}
// everything that decides a liquid's frames: per-frame transforms of inflows, outflows and colliders
export function liquidJob(n, { bake = false } = {}) {
  const w = wrappers.get(n.id); if (!w) return null; w.updateWorldMatrix(true, false);
  const { fps, length } = bakeSettings(); const frames = Math.max(2, Math.round(length * fps) + 1);
  const anim = currentAnim(); const animated = (id) => !!anim?.tracks?.some((t) => t.node === id && t.enabled !== false);
  const dInv = new THREE.Matrix4().copy(w.matrixWorld).invert(); const half = n.props.size.map((v) => v / 2);
  const evs = []; const evAt = (f) => (evs[f] ||= evalAt(f / fps, anim));
  const perFrame = (id, fn) => { if (!animated(id)) return [fn(evAt(0), 0)]; const a = []; for (let f = 0; f < frames; f++) a.push(fn(evAt(f), f)); return a; };
  const shapeFrames = (x, inflow) => perFrame(x.id, (ev, f) => {
    const m = new THREE.Matrix4().multiplyMatrices(dInv, worldMatrix(x.id, ev)); const b = shapeBox(x.props, m); const t = f / fps; const v = ev?.get?.(x.id) || {};
    const on = (v['fluid:emitting'] ?? x.props.emitting) !== false && t >= (x.props.start || 0) && (!x.props.end || t < x.props.end);
    const dir = new THREE.Vector3(0, -1, 0).transformDirection(m).multiplyScalar(inflow ? x.props.speed || 0 : 0);
    return { inv: new THREE.Matrix4().copy(m).invert().elements.map((e) => +e.toFixed(6)), box: [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((e) => +e.toFixed(4)), on, v: dir.toArray().map((e) => +e.toFixed(4)) };
  });
  const inDomain = (x) => { const p = new THREE.Vector3().setFromMatrixPosition(worldMatrix(x.id, PL.ev)).applyMatrix4(dInv); return Math.abs(p.x) <= half[0] + 0.5 && Math.abs(p.y) <= half[1] + 0.5 && Math.abs(p.z) <= half[2] + 0.5; };
  const all = Object.values(nodes());
  const inflows = all.filter((x) => x.type === 'FluidInflow3D' && shownChain(x) && inDomain(x)).map((x) => ({ shape: x.props.shape, mode: x.props.mode, radius: x.props.radius, size: x.props.size, height: x.props.height, spread: x.props.spread, frames: shapeFrames(x, true) }));
  const outflows = all.filter((x) => x.type === 'FluidOutflow3D' && shownChain(x) && inDomain(x)).map((x) => ({ shape: x.props.shape, radius: x.props.radius, size: x.props.size, height: x.props.height, frames: shapeFrames(x, false) }));
  const dBox = new THREE.Box3(new THREE.Vector3(-half[0], -half[1], -half[2]), new THREE.Vector3(...half)).applyMatrix4(w.matrixWorld).expandByScalar(0.3);
  const colliders = [], ids = []; let cloth = false;
  for (const c of colliderNodes()) {
    if (clothOn(c)) {   // the cloth as it moves, computed first
      const rest = worldBox(c.id), reach = rest && rest.getSize(new THREE.Vector3()).length(); if (!rest || !rest.expandByVector(new THREE.Vector3(reach, reach + 10, reach)).intersectsBox(dBox)) continue;
      const mo = clothMotion(c); if (!mo) return { waiting: true };
      const near = mo.frames.some((X) => { for (let i = 0; i < X.length; i += 3) if (X[i] > dBox.min.x && X[i] < dBox.max.x && X[i + 1] > dBox.min.y && X[i + 1] < dBox.max.y && X[i + 2] > dBox.min.z && X[i + 2] < dBox.max.z) return true; return false; }); if (!near) continue;
      cloth = true; const v = new THREE.Vector3(); colliders.push({ verts: mo.frames.map((X) => { const o = new Float32Array(X.length); for (let i = 0; i < o.length; i += 3) v.fromArray(X, i).applyMatrix4(dInv).toArray(o, i); return o; }), idx: mo.idx, closed: mo.closed, thickness: mo.thickness, friction: mo.friction, stickiness: 0 });
      ids.push('cloth:' + c.id + hashOf(mo.key + dInv.elements.map((e) => e.toFixed(4)).join())); continue;
    }
    const cb = worldBox(c.id); if (!cb || !cb.intersectsBox(dBox)) continue; const t = colliderTris(c); if (!t || !t.tris.length) continue;
    const cp = c.props.collider || {};
    colliders.push({ tris: t.tris, closed: t.closed, friction: cp.friction ?? 0.1, stickiness: cp.stickiness ?? 0, thickness: (cp.thickness ?? 0) + (furOn(c) ? fur(c).length * 0.4 : 0), mats: perFrame(c.id, (ev) => new THREE.Matrix4().multiplyMatrices(dInv, worldMatrix(c.id, ev)).elements.map((e) => +e.toFixed(6))) });
    ids.push(c.id + ':' + t.key.length + ':' + t.tris.length + (customShape(c) ? hashOf(t.key) : ''));
  }
  for (const c of all) {
    if (!/^GPUParticlesCollision(Sphere|Box)3D$/.test(c.type) || !shownChain(c)) continue;
    const fr = perFrame(c.id, (ev) => { const m = new THREE.Matrix4().multiplyMatrices(dInv, worldMatrix(c.id, ev)); const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); m.decompose(p, q, sc);
      return c.type.includes('Sphere') ? { c: p.toArray(), r: (c.props.radius || 1) * Math.max(sc.x, sc.y, sc.z) } : { c: p.toArray(), hs: (c.props.size || [2, 2, 2]).map((v, i) => (v * sc.getComponent(i)) / 2) }; });
    colliders.push({ kind: c.type.includes('Sphere') ? 'sphere' : 'box', frames: fr, friction: 0.1 });
  }
  const winds = liquidWinds(n, dInv, animated, evAt, frames);
  const scene3 = { inflows, outflows, colliders, winds };
  const key = liquidSimKey(n.props, bake) + JSON.stringify([fps, frames, inflows, outflows, colliders.map((c, i) => (c.verts ? ids[i] : c.tris ? [ids[i], c.mats, c.friction, c.stickiness, c.thickness] : c))]) + (winds ? JSON.stringify(winds) : '');   // (only with wind: older bakes stay valid)
  return { fps, frames, scene: scene3, key, cloth };
}
const unpackingL = new Set(); let liqDirty = true;
function updateLiquid() {
  const live = new Set(); let changed = false; const dirty = liqDirty; liqDirty = false;
  for (const n of Object.values(nodes())) {
    if (n.type !== 'FluidDomain3D') continue; live.add(n.id);
    if (dirty && autoDomain(n)) { changed = true; continue; }
    const w = wrappers.get(n.id); if (!w) continue;
    let g = liquidSystems.get(n.id);
    if (!g) { g = { cache: new LiquidCache(), view: new LiquidView() }; g.view.mesh.raycast = () => {}; g.view.points.raycast = () => {}; g.view.sec.raycast = () => {}; g.cache.listeners.add(() => { needs = true; bus.emit('liquid-progress', n.id); }); liquidSystems.set(n.id, g); }
    if (g.view.group.parent !== scene) scene.add(g.view.group);
    w.updateWorldMatrix(true, false); g.view.group.matrixAutoUpdate = false; g.view.group.matrix.copy(w.matrixWorld); g.view.group.matrixWorldNeedsUpdate = true;
    g.view.group.visible = shownChain(n) && VP.shading !== 'wire';
    // the bake when it still matches, else the live preview
    const item = P.doc.bake?.items?.['liquid/' + n.id];
    if (!g.cache.busyBake && (dirty || !g.checked)) { g.checked = true;
      const baked = item && P.bakes.has('liquid/' + n.id); const bj = baked ? liquidJob(n, { bake: true }) : null; const job = bj?.waiting ? bj : liquidJob(n);
      const was = g.waiting; g.waiting = !!job?.waiting; if (was !== g.waiting) bus.emit('liquid-progress', n.id);
      if (g.waiting) g.checked = false;   // a cloth it touches is still being computed: looks again next frame
      else {
        g.cloth = !!job?.cloth;
        if (bj && item.key === bj.key) { if (g.cache.key !== bj.key && !unpackingL.has(n.id)) { unpackingL.add(n.id); unpackLiquid(P.bakes.get('liquid/' + n.id)).then((b) => { g.cache.setBaked(b.meta, b.frames, bj.key); unpackingL.delete(n.id); needs = true; bus.emit('liquid-progress', n.id); }).catch(() => unpackingL.delete(n.id)); } }
        else if (job && job.key !== g.cache.key && (baked || !unpackingL.has(n.id))) g.cache.run(n.props, job, 'preview');
      }
    }
    liquidLook(g, n);
    // with a cloth in it the liquid always follows the timeline, like the cloth: the two only fit together at the same moment
    const follow = followTimeline || g.cloth; const { fps } = bakeSettings(); const T = follow ? S.time : liveClock;
    let fi = Math.floor(T * fps + 1e-4); if (!follow && g.cache.total) fi %= g.cache.total;
    fi = Math.max(0, Math.min(fi, (g.cache.total || 1) - 1));
    const fr = g.cache.frameAt(fi); const k0 = g.view.key;
    g.view.setFrame(g.cache.meta || { size: n.props.size }, fr?.f, fr ? g.cache.key + ':' + fr.i : '');
    if (k0 !== g.view.key) needs = true;
    if (dirty) { liquidLook(g, n); needs = true; }
    if (g.view.caustics && (!follow || S.playing || k0 !== g.view.key)) { g.view.updateCaustics(T); needs = true; }
    if (g.view.tick(T)) needs = true;
  }
  for (const [id, g] of liquidSystems) if (!live.has(id)) { g.view.group.parent?.remove(g.view.group); g.cache.dispose(); g.view.dispose(); liquidSystems.delete(id); }
  if (changed) { sync(); bus.emit('doc-soft'); }
  return live.size > 0;
}
// a liquid's surface: its own look settings, or a library material (Surface material, 0.9)
function liquidLook(g, n) {
  const v = g.view; const sp = n.props.surface_material && P.doc.materials?.[n.props.surface_material]?.spec;
  if (!sp && v.material.userData.spec) { v.material.dispose(); v.material = v.mesh.material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, ior: 1.333, roughness: 0.02, thickness: 0.5 }); }
  v.setLook(n.props, g.cache.meta?.h, { ripples: !sp });   // a library material brings its own normal map (or none)
  if (sp) { applySpec(v.material, sp); if (v.material.transmission > 0) { v.material.thickness = 0.6; v.material.transparent = false; v.material.depthWrite = true; } }
}
// the simulations start with the first drawn pictures: an export can be earlier, and a window in the background may draw none
export async function startSims(has) { for (let i = 0; i < 100 && !has(); i++) { updateGas(); updateLiquid(); if (!has()) await new Promise((r) => setTimeout(r, 50)); } }
export const liquidViews = () => [...liquidSystems.values()].map((g) => g.view);
/** the cloths, then the liquids that touch them: ready to be read frame by frame (bakes, renders, exports) */
export async function settleCloth() { let any = false; for (const n of softNodes()) if (clothOn(n)) { await softFrames(n.id); any = true; } if (any && liquidSystems.size) { for (const g of liquidSystems.values()) g.checked = false; updateLiquid(); } }
export const touchLiquid = () => { liqDirty = true; needs = true; };

function updateFx() {
  const now = performance.now(); const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
  let any = false;
  for (const n of Object.values(nodes())) {
    if (n.type !== 'GPUParticles3D') continue; any = true;
    let fx = fxSystems.get(n.id);
    if (!fx) { fx = { sim: new ParticleSim(), view: new ParticleView(), key: '' }; fxSystems.set(n.id, fx); }
    const w = wrappers.get(n.id); if (!w) continue;
    const props = effectiveProps(n.props);
    const key = JSON.stringify({ ...props, emitting: 0, amount_ratio: 0, speed_scale: 0, draw: 0, material: 0 });
    if (key !== fx.key) { fx.key = key; fx.sim.reset(props); }
    fx.sim.props = props;
    let shown = true; for (let x = w; x; x = x.parent) if (x.visible === false) shown = false;
    const parent = props.local_coords ? ownContent(w) : scene;
    if (fx.view.group.parent !== parent) parent?.add(fx.view.group);
    fx.view.group.visible = shown && VP.shading !== 'wire';
    if (!shown) continue;
    w.updateWorldMatrix(true, false);
    const anim = currentAnim(); const ev = PL.ev.get(n.id) || {};
    const speed = ev['particles:speed_scale'] ?? props.speed_scale;
    const tEm = trackFor(anim, n.id, 'particles:emitting'), tRa = trackFor(anim, n.id, 'particles:amount_ratio');
    const { att, col } = gatherForces();
    const ctx = { emitM: w.matrixWorld, emitQ: w.getWorldQuaternion(new THREE.Quaternion()), attractors: att, colliders: col,
      emittingAt: followTimeline && tEm ? (st) => sampleTrack(tEm, st / Math.max(1e-4, speed), anim) : () => (ev['particles:emitting'] ?? props.emitting),
      ratioAt: followTimeline && tRa ? (st) => sampleTrack(tRa, st / Math.max(1e-4, speed), anim) : () => (ev['particles:amount_ratio'] ?? props.amount_ratio) };
    // keyed process-material values (gravity, speeds, scale, colour…): sampled at each simulation step when following the timeline
    const pTr = processTracks(anim, n.id);
    if (pTr.length) { if (followTimeline) ctx.processAt = processAtFn(props.process, pTr, anim, speed); else { const Mv = processFromEv(props.process, ev); if (Mv) ctx.processAt = () => Mv; } }
    const t = (followTimeline ? S.time : liveClock) * speed;
    fx.sim.seek(t, ctx);
    fx.view.update(fx.sim, props, fxCam || cam, null);
  }
  if (!any) return false;
  return true;
}
// what scatter.js needs to know about the scene
let scatDirty = false;
export const scatterCtx = { tris: (n) => colliderTris(n), wrapper: (id) => wrappers.get(id), contentOf: (id) => contentOf(id), shown: (n) => shownChain(n), request: () => { needs = true; tracer?.markScene(); giDirty = true; bus.emit('scatter'); } };
export const touchScatter = () => { scatDirty = true; needs = true; };
let syncing = false;
export function sync() {
  if (!scene || syncing) return; syncing = true;
  try {
    const live = new Set(); cutters = hiddenCutters();
    walkNodes((n) => {
      live.add(n.id);
      let w = wrappers.get(n.id);
      if (!w) { w = new THREE.Group(); w.userData.nodeId = n.id; wrappers.set(n.id, w); }
      const parent = n.parent ? wrappers.get(n.parent) : scene;
      if (w.parent !== parent) parent.add(w);
      const sig = contentSig(n) + (n.id === P.doc.scene.root ? ':root' : '');
      if (sigs.get(n.id) !== sig) { sigs.set(n.id, sig); if (n.id !== P.doc.scene.root) buildContent(n, w); }
      applyProps(n, w, PL.ev.get(n.id));
    });
    for (const [id, w] of wrappers) if (!live.has(id)) { w.parent?.remove(w); disposeTree(w); wrappers.delete(id); sigs.delete(id); }
    for (const [id, fx] of fxSystems) if (!live.has(id) || node(id)?.type !== 'GPUParticles3D') { fx.view.group.parent?.remove(fx.view.group); fx.view.dispose(); fxSystems.delete(id); }
    applyWorld();
    updateLightsMode();
    updateSelection();
    updateOverlay();
    updateColliderOverlay(); liqDirty = true; scatDirty = true;
  } finally { syncing = false; }
  needs = true;
}
function applyEvaluated() {
  if (!scene || modal) return;
  for (const [id, w] of wrappers) { const n = node(id); if (n) applyProps(n, w, PL.ev.get(id)); }
  updateSelection(); updateOverlay(); needs = true;
}

// ---------- shading ----------
function applyShadingTo(root) {
  root.traverse((x) => {
    if (!x.isMesh || x.userData.pick || x.userData.particleMesh || x.userData.liveShader) return;
    x.userData.orig ||= x.material;
    x.material = VP.shading === 'solid' ? solidMat : VP.shading === 'wire' ? wireMat : x.userData.orig;   // material and rendered: the real ones
  });
}
// every mesh, and the cloth and hair the simulations draw (they live beside the nodes' own meshes)
function reshade() { for (const w of wrappers.values()) { const c = ownContent(w); if (c) applyShadingTo(c); } for (const m of softViewList()) applyShadingTo(m); }
export const shadedMaterial = (orig) => (VP.shading === 'solid' ? solidMat : VP.shading === 'wire' ? wireMat : orig);
function updateLightsMode() {
  let has = false;
  for (const w of wrappers.values()) { const L = w.getObjectByName('__light'); if (L) { L.visible = VP.shading === 'material'; if (w.visible) has = true; } }
  const lit = VP.shading === 'material' || VP.shading === 'rendered';
  for (const w of wrappers.values()) { const L = w.getObjectByName('__light'); if (L) L.visible = lit; }
  studio.visible = !lit || !has;
  hemi.visible = !lit;
  ambient.visible = lit;
}
export function setShading(s) {
  // while a render runs it owns the scene's materials (Solid and Wireframe would reach it): remember the choice and
  // show it as soon as the render ends; before, endRender put the old shading back and the new choice was lost
  if (frozen) { renderShading = s; if (s === 'solid' || s === 'wire') { bus.emit('vp-state'); updateOverlay(); return; } }
  if (s !== 'rendered' && tracer) { tracer.dispose(); tracer = null; }
  VP.shading = s;
  reshade();
  updateLightsMode(); applyWorld(); needs = true; bus.emit('vp-state');
}

// ---------- selection ----------
function updateSelection() {
  if (!scene) return;
  selHelpers.forEach((b) => { scene.remove(b); b.geometry.dispose(); }); selHelpers = [];
  const acc = new THREE.Color(cssVar('acc'));
  S.sel.forEach((id, i) => {
    const w = wrappers.get(id); if (!w || id === P.doc.scene.root) return;
    const box = new THREE.Box3().setFromObject(w, true);
    if (box.isEmpty()) return;
    const b = new THREE.Box3Helper(box, i === S.sel.length - 1 ? acc : acc.clone().multiplyScalar(0.6)); b.userData.helper = true; scene.add(b); selHelpers.push(b);
  });
  const active = wrappers.get(S.sel[S.sel.length - 1]);
  if (active && !brush && node(S.sel[S.sel.length - 1])?.type !== 'Scatter3D' && VP.gizmo !== 'select' && S.sel[S.sel.length - 1] !== P.doc.scene.root && !modal) {
    tc.attach(active); tc.setMode(VP.gizmo === 'move' ? 'translate' : VP.gizmo === 'rotate' ? 'rotate' : 'scale'); tc.setSpace(VP.space === 'local' ? 'local' : 'world');
  } else tc.detach();
  needs = true;
}
export function setGizmo(g) { VP.gizmo = g; updateSelection(); bus.emit('vp-state'); }
export function setSpace(s) { VP.space = s; updateSelection(); bus.emit('vp-state'); }
export function setSnap(on) {
  VP.snap = on;
  tc.setTranslationSnap(on ? VP.moveStep : null); tc.setRotationSnap(on ? VP.rotStep * D2R : null); tc.setScaleSnap(on ? VP.scaleStep : null);
  bus.emit('vp-state');
}
export function select(ids, add = false) {
  if (add) { for (const id of ids) { const i = S.sel.indexOf(id); if (i >= 0) S.sel.splice(i, 1); else S.sel.push(id); } }
  else S.sel = ids.slice();
  bus.emit('sel');
}

// ---------- gizmo -> document ----------
let tcBefore = null;
function tcStart() { const id = S.sel[S.sel.length - 1]; tcBefore = id; checkpoint(); }
function tcChange() {
  const id = tcBefore; const w = wrappers.get(id); if (!w) return;
  const res = [];
  if (tc.mode === 'translate') res.push(['position', w.position.toArray().map(r4)]);
  if (tc.mode === 'rotate') { const e = new THREE.Euler().setFromQuaternion(w.quaternion, 'YXZ'); res.push(['rotation', [e.x, e.y, e.z].map((v) => r4(v / D2R))]); }
  if (tc.mode === 'scale') res.push(['scale', w.scale.toArray().map(r4)]);
  for (const [p, v] of res) { const r = setProp(id, p, v); if (r === 'animated') tcChange.animated = p; }
  markDirty('doc-soft'); updateSelection();
}
function tcEnd() { markDirty(); if (tcChange.animated) { warnAnimated(tcChange.animated); tcChange.animated = null; } tcBefore = null; }
const r4 = (v) => Math.round(v * 10000) / 10000;

// ---------- pointer: pick, context menu ----------
let down = null, gizmoUsed = false, skipMenu = false;
function bindPointer() {
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus(); gizmoUsed = skipMenu = false;
    if (brush && e.button === 0 && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); down = null; canvas.setPointerCapture(e.pointerId); brush.down(e); return; }
    // the click that ends a G / R / S only does that: it doesn't pick (which lost the selection), orbit or open the menu
    if (modal && e.button !== 1) { e.preventDefault(); e.stopImmediatePropagation(); down = null; skipMenu = e.button === 2; modalEnd(e.button === 0); return; }
    down = { x: e.clientX, y: e.clientY, b: e.button };
  }, true);
  bindDomainHandles();
  canvas.addEventListener('pointerup', (e) => {
    if (brush && e.button === 0) { brush.up(e); return; }
    if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4; const b = down.b; down = null;
    if (gizmoUsed) { gizmoUsed = false; return; }   // a gizmo was used, however little it moved: what it moved stays selected
    if (moved || tc.dragging || b !== 0 || tc.axis) return;
    if (focusPick) { const f = focusPick; focusPick = null; canvas.style.cursor = ''; f(pickPoint(e)); return; }
    const id = pick(e);
    if (id) select([id], e.shiftKey || e.ctrlKey); else if (!e.shiftKey) select([]);
  });
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (modal || skipMenu) { skipMenu = false; return; }
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
    const id = pick(e);
    if (id && !S.sel.includes(id)) select([id]);
    bus.emit('vp-context', { ev: e, id });
  });
  canvas.addEventListener('pointermove', (e) => { if (brush) brush.move(e); if (modal) modalMove(e); lastMouse = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('dblclick', (e) => { const id = pick(e); if (id && isText(node(id)) && typeTool) { typeTool.type(id); return; } if (id) { select([id]); frameSelected(); } });
  // navigation gizmo
  let navDrag = null;
  navCanvas.addEventListener('pointerdown', (e) => { navDrag = { x: e.clientX, y: e.clientY, moved: false }; navCanvas.setPointerCapture(e.pointerId); });
  navCanvas.addEventListener('pointermove', (e) => {
    if (!navDrag) { navHover(e); return; }
    const dx = e.clientX - navDrag.x, dy = e.clientY - navDrag.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) navDrag.moved = true;
    if (navDrag.moved) { orbitBy(-dx * 0.012, -dy * 0.012); navDrag.x = e.clientX; navDrag.y = e.clientY; }
  });
  navCanvas.addEventListener('pointerup', (e) => { if (navDrag && !navDrag.moved) navClick(e); navDrag = null; });
}

// ---------- domain resize handles (gas and liquid boxes) ----------
// Six square handles on the faces of the selected GasVolume3D / FluidDomain3D box. Dragging one moves
// that face (the opposite face stays put); Shift moves both faces (the centre stays put); snapping uses
// the Move step. The box that an inflated shape fills has them too. Only props.size and the node's position change, exactly like the Inspector would.
const DOMAIN_TYPES = new Set(['GasVolume3D', 'FluidDomain3D']);
let domHandles = null, domDrag = null;
const domHover = new THREE.Color();
function domainNode() {
  const id = S.sel[S.sel.length - 1]; const n = id && node(id);
  if (inflateBoxed(n) && S.sel.length === 1) return inflateBox(n.id) ? n : null;
  if (n && isText(n) && S.sel.length === 1) return n;   // a text: only its front and back, which change the extrusion
  return n && DOMAIN_TYPES.has(n.type) && S.sel.length === 1 && Array.isArray(n.props.size) ? n : null;
}
const onlyDepth = (n) => isText(n) && !inflateBoxed(n);
const handleSize = (n) => { if (inflateBoxed(n)) return inflateBox(n.id)?.s || [1, 1, 1]; if (!isText(n)) return n.props.size; const L = textLayout(n.props.mesh); return [L?.width || 1, L?.height || 1, n.props.mesh.depth]; };
const setHandleSize = (n, v) => { if (inflateBoxed(n)) setInflateBox(n, v); else if (isText(n)) n.props.mesh.depth = v[2]; else n.props.size = v; };
function ensureDomHandles() {
  if (domHandles) return domHandles;
  domHandles = new THREE.Group(); domHandles.userData.helper = true; domHandles.name = '__domainHandles'; domHandles.renderOrder = 999;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95, toneMapped: false }));
    m.userData.helper = true; m.userData.axis = i >> 1; m.userData.sign = i & 1 ? -1 : 1; m.renderOrder = 999; domHandles.add(m);
  }
  const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55, toneMapped: false })); wire.userData.helper = wire.userData.wire = true; wire.matrixAutoUpdate = false; domHandles.add(wire);   // (an inflated shape's box; the simulation boxes draw their own)
  domHandles.visible = false; scene.add(domHandles); return domHandles;
}
function updateDomainHandles() {
  if (!scene) return;
  const n = domainNode(); const w = n && wrappers.get(n.id);
  const show = !!(w && (domDrag || !modal && !VP.clean && !typingHelper));
  if (!show) { if (domHandles) domHandles.visible = false; return; }
  const g = ensureDomHandles(); g.visible = true; w.updateWorldMatrix(true, false);
  const acc = cssVar('acc'); const sz = handleSize(n); const p = new THREE.Vector3(); const mid = inflateBoxed(n) ? inflateBox(n.id)?.c : null;
  for (const m of g.children) {
    if (m.userData.wire) { m.visible = !!mid; if (mid) { m.material.color.set(acc); m.matrix.compose(p.fromArray(mid), new THREE.Quaternion(), new THREE.Vector3().fromArray(sz)).premultiply(w.matrixWorld); m.matrixWorldNeedsUpdate = true; } continue; }
    const a = m.userData.axis; m.visible = !onlyDepth(n) || a === 2; p.fromArray(mid || [0, 0, 0]); p.setComponent(a, p.getComponent(a) + m.userData.sign * sz[a] / 2).applyMatrix4(w.matrixWorld);
    m.position.copy(p); m.quaternion.setFromRotationMatrix(w.matrixWorld);
    const d = cam.isOrthographicCamera ? (cam.top - cam.bottom) / cam.zoom : p.distanceTo(cam.position) * Math.tan(((cam.fov || 50) * D2R) / 2) * 2;
    m.scale.setScalar(Math.max(1e-3, d * 0.018));
    const hot = domDrag ? domDrag.handle === m : m.userData.hover;
    m.material.color.set(hot ? '#ffffff' : acc);
  }
}
function domainHit(e) {
  if (!domHandles?.visible) return null;
  ray.setFromCamera(ndc(e), cam); const hit = ray.intersectObjects(domHandles.children.filter((m) => m.visible && !m.userData.wire), false)[0];
  return hit ? hit.object : null;
}
// position along the handle's local axis under the mouse (closest point between the mouse ray and the axis)
// (measured in the box's frame from when the drag started, because the node itself moves while a face is dragged)
function axisParam(e, inv, a) {
  ray.setFromCamera(ndc(e), cam);
  const o = ray.ray.origin.clone().applyMatrix4(inv); const d = ray.ray.origin.clone().add(ray.ray.direction).applyMatrix4(inv).sub(o).normalize();
  const u = new THREE.Vector3().setComponent(a, 1); const b = u.dot(d); const den = 1 - b * b; if (den < 1e-6) return null;
  return (u.dot(o) - b * d.dot(o)) / den;
}
function bindDomainHandles() {
  canvas.addEventListener('pointerdown', (e) => { if (e.button === 0 && typeTool?.click(e)) e.stopImmediatePropagation(); }, true);
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || modal) return; const hnd = domainHit(e); if (!hnd) return;
    const n = domainNode(); const w = n && wrappers.get(n.id); if (!w) return;
    const a = hnd.userData.axis; w.updateWorldMatrix(true, false); const inv = new THREE.Matrix4().copy(w.matrixWorld).invert(); const t0 = axisParam(e, inv, a); if (t0 == null) return;
    e.preventDefault(); e.stopImmediatePropagation(); down = null; try { canvas.setPointerCapture(e.pointerId); } catch { /* not a live pointer */ }
    checkpoint(); if (n.type === 'FluidDomain3D' && n.props.auto_size) { n.props.auto_size = false; toast('Auto size is now off for this liquid box, so your size is kept.'); }
    domDrag = { id: n.id, handle: hnd, a, sign: hnd.userData.sign, t0, inv, size0: handleSize(n).slice(), pos0: (n.pos || [0, 0, 0]).slice(), quat: w.quaternion.clone(), scl: w.scale.clone(), animated: null,
      // what lives in the box's own frame and must not move with its centre: the gas source and child nodes
      src0: n.type === 'GasVolume3D' && Array.isArray(n.props.source?.offset) ? n.props.source.offset.slice() : null, kids: n.children.map((k) => [k, (node(k)?.pos || [0, 0, 0]).slice()]) };
    controls.enabled = false; needs = true;
  }, true);
  canvas.addEventListener('pointermove', (e) => {
    if (!domDrag) {
      const h0 = domHandles?.visible ? domainHit(e) : null;
      let ch = false; for (const m of domHandles?.children || []) { if (m.userData.wire) continue; const v = m === h0; if (!!m.userData.hover !== v) { m.userData.hover = v; ch = true; } }
      if (ch) { canvas.style.cursor = h0 ? 'grab' : ''; needs = true; }
      return;
    }
    const n = node(domDrag.id); const w = wrappers.get(domDrag.id); if (!n || !w) return;
    const { a, sign } = domDrag; const t = axisParam(e, domDrag.inv, a); if (t == null) return;
    const delta = (t - domDrag.t0) * sign; const sym = e.shiftKey;
    let size = domDrag.size0[a] + (sym ? 2 : 1) * delta;
    if (VP.snap !== e.ctrlKey) size = Math.round(size / VP.moveStep) * VP.moveStep;
    size = Math.max(onlyDepth(n) ? 0.002 : inflateBoxed(n) ? 0.02 : 0.1, Math.min(200, +size.toFixed(4)));
    const grow = size - domDrag.size0[a];
    const next = domDrag.size0.slice(); next[a] = size; setHandleSize(n, next);
    const off = sym ? 0 : grow / 2 * sign;
    const v = new THREE.Vector3().setComponent(a, off).multiply(domDrag.scl).applyQuaternion(domDrag.quat);
    const pos = [0, 1, 2].map((i) => r4(domDrag.pos0[i] + v.getComponent(i)));
    const r = setProp(domDrag.id, 'position', pos); if (r === 'animated') domDrag.animated = 'position';
    // the box's centre moved by `off` along its axis: the simulation origin (gas source, children) moves back by as much
    if (domDrag.src0) { const o = domDrag.src0.slice(); o[a] = r4(o[a] - off); n.props.source = { ...n.props.source, offset: o }; }
    for (const [k, p0] of domDrag.kids) { if (!node(k)) continue; const q = p0.slice(); q[a] = r4(q[a] - off); setProp(k, 'position', q); }
    markDirty('doc-soft'); needs = true;
  });
  const end = (e) => {
    if (!domDrag) return; const d = domDrag; domDrag = null; controls.enabled = true;
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    markDirty(); if (d.animated) warnAnimated(d.animated); updateSelection(); needs = true;
  };
  canvas.addEventListener('pointerup', end, true); canvas.addEventListener('pointercancel', end, true);
}

let lastMouse = { x: 0, y: 0 };
const ray = new THREE.Raycaster();
function ndc(e) { const r = canvas.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
export function pick(e) {
  ray.setFromCamera(ndc(e), cam);
  ray.params.Line.threshold = 0.05;
  const objs = []; for (const w of wrappers.values()) { const c = ownContent(w); if (c) objs.push(c); const sv = w.children.find((x) => x.name === '__soft'); if (sv) objs.push(sv); }
  const hits = ray.intersectObjects(objs, true);
  for (const hh of hits) {
    if (hh.object.userData.glyph && !hh.object.isMesh) continue;
    let o = hh.object; let vis = true; for (let x = o; x; x = x.parent) if (x.visible === false && !x.userData.pick) vis = false;
    if (!vis && !hh.object.userData.pick) continue;
    const id = o.userData.nodeId; if (id && node(id)) { const w = wrappers.get(id); let shown = true; for (let x = w; x; x = x.parent) if (x.visible === false) shown = false; if (shown) return id; }
  }
  return null;
}

// the mesh under the cursor: its node, and for an imported model the mesh's path inside it (material drops)
export function pickMesh(e) {
  ray.setFromCamera(ndc(e), cam);
  // simulated surfaces first tell how far they are: cloth and hair (their node's own mesh is hidden), then liquids
  let sim = null; const near = (d, hit) => { if (!sim || d < sim.d) sim = { d, hit }; };
  for (const m of softViewList()) { const n = node(m.userData.nodeId); const h0 = n && ray.intersectObject(m, false)[0]; if (h0) near(h0.distance, { nodeId: n.id, meshPath: '*', name: n.name }); }
  for (const [id, g] of liquidSystems) {
    const n = node(id); if (!n || !g.view.group.visible) continue; const hit = { nodeId: id, meshPath: '*', name: n.name };
    for (const o of [g.view.mesh, g.view.points]) { if (!o?.visible || !o.geometry.attributes.position?.count) continue; o.geometry.boundingSphere = null; ray.params.Points.threshold = 0.05; const h0 = ray.intersectObject(o, false)[0]; if (h0) near(h0.distance, hit); }
  }
  const own = pickOwnMesh(); if (own && (!sim || own.d < sim.d)) return own.hit;
  if (sim) return sim.hit;
  // nothing solid there: the box of a liquid (an empty domain, or a gap in the splash)
  for (const [id, w] of wrappers) { const n = node(id); if (n?.type !== 'FluidDomain3D' || !w.visible) continue; const inv = new THREE.Matrix4().copy(w.matrixWorld).invert(); const s = (n.props.size || [2, 2, 2]).map((x) => x / 2); if (ray.ray.clone().applyMatrix4(inv).intersectsBox(new THREE.Box3(new THREE.Vector3(-s[0], -s[1], -s[2]), new THREE.Vector3(...s)))) return { nodeId: id, meshPath: '*', name: n.name }; }
  return null;
}
function pickOwnMesh() {
  const objs = []; for (const w of wrappers.values()) { const c = ownContent(w); if (c) objs.push(c); }
  for (const hh of ray.intersectObjects(objs, true)) {
    const o = hh.object; if (!o.isMesh || o.userData.glyph || o.userData.pick || o.userData.helper || o.userData.scatter) continue;
    let vis = true; for (let x = o; x; x = x.parent) if (x.visible === false) vis = false; if (!vis) continue;
    let id = null, content = null; for (let x = o; x; x = x.parent) { if (x.name === '__content') { content = x; break; } }
    for (const [nid, w] of wrappers) if (w === content?.parent) { id = nid; break; }
    const n = id && node(id); if (!n) continue;
    if (n.type === 'Instance') { const root = content.children.find((x) => x.name !== '__loading'); let path = ''; const parts = []; for (let x = o; x && x !== root; x = x.parent) parts.unshift(x.name || String(x.parent ? x.parent.children.indexOf(x) : 0)); path = parts.join('/'); return { d: hh.distance, hit: { nodeId: id, meshPath: path, name: o.name } }; }
    return { d: hh.distance, hit: { nodeId: id, meshPath: '*', name: n.name } };
  }
  return null;
}
// materials dragged from PBR Maker land on the mesh under the cursor
let matDrop = null;
export function initMaterialDrop(fn) { matDrop = fn; if (canvas) bindMaterialDrop(); }
function bindMaterialDrop() {
  if (!matDrop || canvas.__matDrop) return; canvas.__matDrop = true;
  canvas.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('application/x-diffuser-material')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  canvas.addEventListener('drop', (e) => {
    const d = e.dataTransfer.getData('application/x-diffuser-material'); if (!d) return; e.preventDefault(); e.stopPropagation();
    matDrop(JSON.parse(d), pickMesh(e), e);
  });
}
// Whisk kit pieces dragged from the Assets panel land on the ground under the cursor (snapped to 0.25 m)
let pieceDrop = null;
export function initPieceDrop(place) { pieceDrop = place; if (canvas) bindPieceDrop(); }
function bindPieceDrop() {
  if (!pieceDrop || canvas.__pieceDrop) return; canvas.__pieceDrop = true; const place = pieceDrop;
  canvas.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('application/x-diffuser-piece')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  canvas.addEventListener('drop', (e) => {
    const d = e.dataTransfer.getData('application/x-diffuser-piece'); if (!d) return; e.preventDefault(); e.stopPropagation();
    const { asset, piece } = JSON.parse(d); const p = planeHit(e, AX.y, new THREE.Vector3()) || new THREE.Vector3();
    const sn = (v) => Math.round(v * 4) / 4; place(asset, piece, [sn(p.x), 0, sn(p.z)]);
  });
}
// click-to-focus: the next click in the viewport gives a point on the scene (or null)
let focusPick = null;
export function pickFocusPoint(cb) {
  focusPick = cb; canvas.style.cursor = 'crosshair'; toast('Click the point to focus on (Esc cancels).');
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cancelFocusPick(); } if (!focusPick) window.removeEventListener('keydown', esc, true); }; window.addEventListener('keydown', esc, true);
}
export function cancelFocusPick() { if (focusPick) { focusPick(undefined); focusPick = null; canvas.style.cursor = ''; } }
function pickPoint(e) {
  ray.setFromCamera(ndc(e), cam);
  const objs = []; for (const w of wrappers.values()) { const c = ownContent(w); if (c) objs.push(c); }
  for (const hh of ray.intersectObjects(objs, true)) { if (!hh.object.isMesh || hh.object.userData.glyph || hh.object.userData.pick || hh.object.userData.scatter) continue; let vis = true; for (let x = hh.object; x; x = x.parent) if (x.visible === false) vis = false; if (vis) return hh.point.clone(); }
  return null;
}

// ---------- a brush over surfaces (scatterui.js): it gets the left button; the other buttons still move the view ----------
let brush = null;
export function setBrush(b) { if (brush?.ring) scene.remove(brush.ring); brush = b; if (b?.ring) scene.add(b.ring); canvas.style.cursor = b ? 'crosshair' : ''; if (b) tc.detach(); else updateSelection(); needs = true; }
export const brushOn = () => !!brush;
bus.on('vp-request', () => { needs = true; }); bus.on('scatter-brush', () => { needs = true; });
export function shownBounds(id) { const c = contentOf(id); if (!c) return null; const b = new THREE.Box3().setFromObject(c); return b.isEmpty() ? null : b; }
/** the point of the given nodes under the cursor: { point, normal } in world space, or null */
export function surfaceAt(e, ids) {
  ray.setFromCamera(ndc(e), cam); const objs = ids.map((id) => contentOf(id)).filter(Boolean);
  for (const x of ray.intersectObjects(objs, true)) { const o = x.object; if (!o.isMesh || o.userData.glyph || o.userData.pick || o.userData.helper || !x.face) continue; const nm = x.face.normal.clone().transformDirection(o.matrixWorld); if (nm.dot(ray.ray.direction) > 0) nm.negate(); return { point: x.point.clone(), normal: nm }; }
  return null;
}
// ---------- G / R / S like Blender ----------
let modal = null;
export function modalStart(kind) {
  const ids = S.sel.filter((id) => id !== P.doc.scene.root && wrappers.get(id)); if (!ids.length) { toast('Select something first.'); return; }
  if (ids.every((id) => node(id).type === 'Scatter3D')) { toast('What a Scatter3D grows follows its surfaces: move those, or paint where it grows.'); return; }
  tc.detach();
  const items = ids.map((id) => { const w = wrappers.get(id); return { id, w, pos: w.position.clone(), quat: w.quaternion.clone(), scl: w.scale.clone(), world: w.getWorldPosition(new THREE.Vector3()) }; });
  const centre = items.reduce((a, it) => a.add(it.world), new THREE.Vector3()).multiplyScalar(1 / items.length);
  const r = canvas.getBoundingClientRect();
  const cs = centre.clone().project(cam); const cScreen = { x: (cs.x + 1) / 2 * r.width + r.left, y: (1 - cs.y) / 2 * r.height + r.top };
  modal = { kind, items, centre, cScreen, start: { ...lastMouse }, axis: null, local: false, typed: '' };
  modalEl.style.display = 'block'; modalMove({ clientX: lastMouse.x, clientY: lastMouse.y });
}
// the axis the change is locked to, drawn through what moves and across the whole view, as in Blender: the world's axis
// for G and R; S works along each object's own axes, so it shows those
function updateAxisLines() {
  if (axisLines) { scene.remove(axisLines); axisLines.geometry.dispose(); axisLines.material.dispose(); axisLines = null; }
  const m = modal; if (!m?.axis) return; const L = 1000, pts = [];
  const line = (at, dir) => pts.push(at.clone().addScaledVector(dir, -L), at.clone().addScaledVector(dir, L));
  if (m.kind === 'S') for (const it of m.items) line(it.world, AX[m.axis].clone().applyQuaternion(it.w.getWorldQuaternion(new THREE.Quaternion())).normalize());
  else line(m.centre, AX[m.axis]);
  axisLines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: new THREE.Color(cssVar(m.axis)).lerp(new THREE.Color(0xffffff), 0.15), transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false }));
  axisLines.name = '__axis'; axisLines.userData.helper = true; axisLines.renderOrder = 998; axisLines.frustumCulled = false; axisLines.raycast = () => {}; scene.add(axisLines);
}
function planeHit(e, normal, point) {
  ray.setFromCamera(ndc(e), cam);
  const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point); const out = new THREE.Vector3();
  return ray.ray.intersectPlane(pl, out) ? out : null;
}
const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
function modalMove(e) {
  const m = modal; if (!m) return;
  const viewN = cam.getWorldDirection(new THREE.Vector3());
  const ctrl = e.ctrlKey; const snap = VP.snap !== !!ctrl;
  const typed = m.typed !== '' && m.typed !== '-' ? parseFloat(m.typed) : null;
  let label = '';
  if (m.kind === 'G') {
    let d;
    if (typed !== null && m.axis) d = AX[m.axis].clone().multiplyScalar(typed);
    else {
      const n = m.axis ? (() => { const a = AX[m.axis]; const t = new THREE.Vector3().crossVectors(a, viewN); return new THREE.Vector3().crossVectors(a, t).normalize(); })() : viewN;
      const a = planeHit({ clientX: m.start.x, clientY: m.start.y }, n, m.centre), b = planeHit(e, n, m.centre);
      d = a && b ? b.sub(a) : new THREE.Vector3();
      if (m.axis) d = AX[m.axis].clone().multiplyScalar(d.dot(AX[m.axis]));
      if (snap) d.set(Math.round(d.x / VP.moveStep) * VP.moveStep, Math.round(d.y / VP.moveStep) * VP.moveStep, Math.round(d.z / VP.moveStep) * VP.moveStep);
    }
    for (const it of m.items) {
      const parentInv = new THREE.Matrix4().copy(it.w.parent.matrixWorld).invert();
      const wp = it.world.clone().add(d).applyMatrix4(parentInv); it.w.position.copy(wp);
    }
    label = `Move ${m.axis ? m.axis.toUpperCase() : ''}  ${d.x.toFixed(3)}, ${d.y.toFixed(3)}, ${d.z.toFixed(3)} m`;
  } else if (m.kind === 'R') {
    let ang;
    if (typed !== null) ang = typed * D2R;
    else {
      const a0 = Math.atan2(m.start.y - m.cScreen.y, m.start.x - m.cScreen.x), a1 = Math.atan2(e.clientY - m.cScreen.y, e.clientX - m.cScreen.x);
      ang = -(a1 - a0); if (snap) ang = Math.round(ang / (VP.rotStep * D2R)) * VP.rotStep * D2R;
    }
    const axis = m.axis ? AX[m.axis].clone() : viewN.clone().negate();
    if (!m.axis && cam.isOrthographicCamera) axis.copy(viewN).negate();
    const q = new THREE.Quaternion().setFromAxisAngle(axis, ang);
    for (const it of m.items) {
      const pq = it.w.parent.getWorldQuaternion(new THREE.Quaternion());
      const wq = pq.clone().multiply(it.quat); const nq = q.clone().multiply(wq);
      it.w.quaternion.copy(pq.clone().invert().multiply(nq));
      if (m.items.length > 1) { const off = it.world.clone().sub(m.centre).applyQuaternion(q).add(m.centre); it.w.position.copy(off.applyMatrix4(new THREE.Matrix4().copy(it.w.parent.matrixWorld).invert())); }
    }
    label = `Rotate ${m.axis ? m.axis.toUpperCase() : 'view'}  ${(ang / D2R).toFixed(1)}°`;
  } else {
    let f;
    if (typed !== null) f = typed;
    else {
      const d0 = Math.hypot(m.start.x - m.cScreen.x, m.start.y - m.cScreen.y) || 1, d1 = Math.hypot(e.clientX - m.cScreen.x, e.clientY - m.cScreen.y);
      f = d1 / d0; if (snap) f = Math.max(VP.scaleStep, Math.round(f / VP.scaleStep) * VP.scaleStep);
    }
    for (const it of m.items) {
      const s = it.scl.clone();
      if (m.axis) s[m.axis] *= f; else s.multiplyScalar(f);
      it.w.scale.copy(s);
    }
    label = `Scale ${m.axis ? m.axis.toUpperCase() : ''}  ×${f.toFixed(3)}`;
  }
  modalEl.innerHTML = `${esc(label)}${m.typed ? ` <b>[${esc(m.typed)}]</b>` : ''} <span class="muted">· X Y Z axis · type a number · click/Enter OK · Esc cancel</span>`;
  m.last = e; needs = true; updateSelection();
}
function modalEnd(ok) {
  const m = modal; if (!m) return; modal = null; modalEl.style.display = 'none'; updateAxisLines();
  if (ok) {
    checkpoint();
    let animated = null;
    for (const it of m.items) {
      const e = new THREE.Euler().setFromQuaternion(it.w.quaternion, 'YXZ');
      const vals = m.kind === 'G' ? [['position', it.w.position.toArray().map(r4)]] : m.kind === 'R' ? [['rotation', [e.x, e.y, e.z].map((v) => r4(v / D2R))], ...(m.items.length > 1 ? [['position', it.w.position.toArray().map(r4)]] : [])] : [['scale', it.w.scale.toArray().map(r4)]];
      for (const [p, v] of vals) if (setProp(it.id, p, v) === 'animated') animated = p;
    }
    markDirty(); if (animated) warnAnimated(animated);
  } else sync();
  updateSelection();
}
export function modalKey(e) {
  const m = modal; if (!m) return false;
  const k = e.key.toLowerCase();
  if (k === 'escape') modalEnd(false);
  else if (k === 'enter') modalEnd(true);
  else if (['x', 'y', 'z'].includes(k)) { m.axis = m.axis === k ? null : k; updateAxisLines(); modalMove(m.last || { clientX: lastMouse.x, clientY: lastMouse.y }); }
  else if (/^[0-9.\-]$/.test(e.key)) { m.typed += e.key; modalMove(m.last || { clientX: lastMouse.x, clientY: lastMouse.y }); }
  else if (k === 'backspace') { m.typed = m.typed.slice(0, -1); modalMove(m.last || { clientX: lastMouse.x, clientY: lastMouse.y }); }
  else if (['g', 'r', 's'].includes(k)) { const kind = k.toUpperCase(); modalEnd(false); modalStart(kind); }
  e.preventDefault(); e.stopPropagation();
  return true;
}
export const inModal = () => !!modal;

// ---------- views ----------
function orbitBy(dTheta, dPhi) {
  const off = cam.position.clone().sub(controls.target); const sph = new THREE.Spherical().setFromVector3(off);
  sph.theta += dTheta; sph.phi = Math.min(Math.PI - 0.001, Math.max(0.001, sph.phi + dPhi));
  cam.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(sph)); cam.lookAt(controls.target);
  VP.viewName = VP.ortho ? 'User Orthographic' : 'User Perspective';
  controls.update(); needs = true; drawNav(); updateOverlay();
}
// Front, side and top views switch to orthographic; orbiting out of one goes back to perspective (Blender's Auto
// Perspective), so a click on the axis gizmo doesn't leave the view orthographic for good. Numpad 5 keeps what you chose.
let autoPersp = null;   // the axis view's rotation, while it was entered from perspective
function leaveAxisView() { if (!autoPersp || !VP.ortho || cam.quaternion.angleTo(autoPersp) < 1e-3) return; autoPersp = null; swapCamera(false); VP.viewName = 'User Perspective'; bus.emit('vp-state'); }
function swapCamera(ortho) {
  autoPersp = null;
  const from = cam; const to = ortho ? camO : camP;
  if (from === to) return;
  const v = viewHeight(); to.position.copy(from.position); to.quaternion.copy(from.quaternion);
  if (ortho) setOrthoHeight(v); else { setLens(LENS); dollyTo(v); }
  cam = to; controls.object = cam; tc.camera = cam; VP.ortho = ortho; controls.update(); needs = true;
}
/** any view that isn't through the camera ends piloting */
function leavePilot() { if (VP.pilot) { VP.pilot = false; toast('Stopped piloting: the camera stays where it is. <kbd>Shift</kbd>+<kbd>C</kbd> pilots it again.'); } }
export function toggleOrtho() { leavePilot(); swapCamera(!VP.ortho); VP.viewName = VP.ortho ? 'User Orthographic' : 'User Perspective'; updateOverlay(); bus.emit('vp-state'); }
export function viewAxis(axis, opposite = false) {
  const names = { x: ['Right', 'Left'], y: ['Top', 'Bottom'], z: ['Front', 'Back'] };
  leavePilot(); const dir = AX[axis].clone().multiplyScalar(opposite ? -1 : 1);
  if (axis === 'y') dir.z = 0.0001;
  const dist = cam.position.distanceTo(controls.target); const auto = autoPersp ? true : !VP.ortho;
  swapCamera(true);
  cam.position.copy(controls.target).add(dir.normalize().multiplyScalar(dist)); cam.lookAt(controls.target); controls.update();
  autoPersp = auto ? cam.quaternion.clone() : null;
  VP.viewName = names[axis][opposite ? 1 : 0] + ' Orthographic'; needs = true; drawNav(); updateOverlay(); bus.emit('vp-state');
}
export function viewHome() {
  leavePilot(); swapCamera(false); setLens(LENS); controls.target.set(0, 0.5, 0); cam.position.set(6, 4.5, 8); controls.update();
  VP.viewName = 'User Perspective'; needs = true; drawNav(); updateOverlay(); bus.emit('vp-state');
}
let beforeCam = null;   // the view to go back to when leaving the camera
export function viewCamera(id = null) {
  const camNode = (typeof id === 'string' && node(id)) || currentCameraNode();
  if (!camNode) { toast('There is no Camera3D in the scene. Add one with Add ▸ Camera3D (Shift+A).'); return false; }
  if (camNode !== currentCameraNode()) { checkpoint(); for (const x of Object.values(nodes())) if (x.type === 'Camera3D') x.props.current = x === camNode; markDirty(); }   // the one you look through is the one that renders
  if (!viewingCam()) beforeCam = { pos: cam.position.clone(), target: controls.target.clone(), ortho: VP.ortho, height: viewHeight(), name: VP.viewName };
  const w = wrappers.get(camNode.id); w.updateWorldMatrix(true, false);
  swapCamera(false);
  const pos = w.getWorldPosition(new THREE.Vector3()), q = w.getWorldQuaternion(new THREE.Quaternion());
  camP.fov = (PL.ev.get(camNode.id)?.['camera:fov'] ?? camNode.props.fov); camP.updateProjectionMatrix();
  // orbit around what it looks at: as far ahead as the middle of the scene
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q); const box = new THREE.Box3(); for (const n of Object.values(nodes())) if (['MeshInstance3D', 'Instance', 'FluidDomain3D', 'GasVolume3D'].includes(n.type) && n.visible) { const x = wrappers.get(n.id); if (x) box.expandByPoint(x.getWorldPosition(new THREE.Vector3())); }
  const d = box.isEmpty() ? 5 : Math.max(1, Math.min(200, box.getCenter(new THREE.Vector3()).sub(pos).dot(fwd)));
  cam.position.copy(pos); controls.target.copy(pos).addScaledVector(fwd, d); cam.quaternion.copy(q);
  controls.update(); cam.quaternion.copy(q);
  VP.viewName = 'Camera · ' + camNode.name; needs = true; drawNav(); updateOverlay(); bus.emit('vp-state'); return true;
}
/** back to the view you had before looking through the camera */
export function leaveCamera() {
  VP.pilot = false; setLens(LENS); const v = beforeCam; beforeCam = null;
  if (v) { controls.target.copy(v.target); cam.position.copy(v.pos); if (v.ortho) { swapCamera(true); setOrthoHeight(v.height); } controls.update(); }
  VP.viewName = v && !v.name.startsWith('Camera') ? v.name : 'User Perspective'; needs = true; drawNav(); updateOverlay(); bus.emit('vp-state');
}
export const toggleCameraView = () => (viewingCam() ? leaveCamera() : viewCamera(S.sel.find((id) => node(id)?.type === 'Camera3D') || null));   // the selected camera, or the current one
// ---------- Pilot the camera (Blender: Lock Camera to View): orbit, pan and zoom move the Camera3D itself ----------
const camLocked = () => VP.pilot && !VP.ortho && !!viewingCam() && !frozen;
let camDrag = false;
export const piloting = () => camLocked();
/** on: goes to the camera's view and lets you fly it; off: stays there, without moving the camera any more. `id`: which camera */
export function pilotCamera(on = !camLocked(), id = null) {
  if (on) { if (!viewingCam() || (id && currentCameraNode()?.id !== id)) { if (!viewCamera(id)) return; } VP.pilot = true; toast('<b>Piloting the camera</b>: orbit, pan and zoom to frame the shot. <kbd>Shift</kbd>+<kbd>C</kbd> stops, <kbd>0</kbd> goes back to your view.'); }
  else VP.pilot = false;
  updateOverlay(); bus.emit('vp-state');
}
function camLockStart() { checkpoint(); camDrag = true; }
function camLockMove() {
  const n = viewingCam(); if (!n) return;
  cam.updateMatrixWorld(); const M = cam.matrixWorld.clone(); const pw = wrappers.get(n.parent);
  if (pw && n.parent !== P.doc.scene.root) { pw.updateWorldMatrix(true, false); M.premultiply(new THREE.Matrix4().copy(pw.matrixWorld).invert()); }
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); M.decompose(pos, q, s); const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  for (const [p, v] of [['position', pos.toArray().map(r4)], ['rotation', [e.x, e.y, e.z].map((a) => r4(a / D2R))]]) if (setProp(n.id, p, v) === 'animated') camLockMove.animated = p;
  markDirty('doc-soft');
}
function camLockEnd() { markDirty(); camDrag = false; if (camLockMove.animated) { warnAnimated(camLockMove.animated); camLockMove.animated = null; } }
export function frameSelected() {
  const box = new THREE.Box3();
  const ids = S.sel.length ? S.sel : [...wrappers.keys()];
  for (const id of ids) { const w = wrappers.get(id); if (w && id !== P.doc.scene.root) box.expandByObject(w, true); }
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(2, 2, 2));
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(0.3, box.getSize(new THREE.Vector3()).length() / 2);
  const dir = cam.position.clone().sub(controls.target).normalize();
  const pil = camLocked(); if (pil) camLockStart(); else if (viewingCam()) { VP.viewName = 'User Perspective'; setLens(LENS); }   // piloting: the camera frames it
  const v = 2 * r * 1.15 / Math.min(1, aspectNow());
  controls.target.copy(c); cam.position.copy(c).add(dir.multiplyScalar(v / 2 / Math.tan(camP.fov * D2R / 2)));
  if (VP.ortho) setOrthoHeight(v);
  controls.update(); if (pil) { camLockMove(); camLockEnd(); } needs = true; updateOverlay(); bus.emit('vp-state');
}
export function getViewState() { return { pos: cam.position.toArray().map(r4), target: controls.target.toArray().map(r4), ortho: VP.ortho, height: r4(viewHeight()), shading: VP.shading }; }
/** where a new camera goes to show what the viewport shows now: { pos, rot (degrees), fov }, inside `parent` when given. From an
 *  orthographic view it stands straight on that axis, as far away as its lens needs to frame the same height */
export function cameraFromView(parent = null) {
  const at = new THREE.Vector3(), q = cam.quaternion.clone(), fov = camP.fov; at.copy(cam.position);
  if (VP.ortho) at.copy(controls.target).addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(q), viewHeight() / 2 / Math.tan(fov * D2R / 2));
  const w = parent && parent !== P.doc.scene.root && wrappers.get(parent); if (w) { w.updateWorldMatrix(true, false); at.applyMatrix4(new THREE.Matrix4().copy(w.matrixWorld).invert()); q.premultiply(w.getWorldQuaternion(new THREE.Quaternion()).invert()); }
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); return { pos: at.toArray().map(r4), rot: [e.x, e.y, e.z].map((x) => { const a = Math.round(x / D2R * 1000) / 1000, s = Math.round(a / 90) * 90; return (Math.abs(a - s) < 0.02 ? s : a) + 0; }), fov: Math.round(fov * 100) / 100 };
}
export function setViewState(v) {
  if (!v || !cam) return;
  VP.pilot = false; swapCamera(!!v.ortho); setLens(LENS); cam.position.fromArray(v.pos); controls.target.fromArray(v.target); if (v.ortho) setOrthoHeight(v.height || 2 * cam.position.distanceTo(controls.target) * Math.tan(LENS * D2R / 2)); controls.update();
  if (v.shading) setShading(v.shading);
  VP.viewName = v.ortho ? 'User Orthographic' : 'User Perspective'; needs = true; drawNav(); updateOverlay();
}

// ---------- nav gizmo ----------
function navAxes() {
  const q = cam.quaternion.clone().invert(); const out = [];
  for (const [k, v] of Object.entries(AX)) for (const s of [1, -1]) { const p = v.clone().multiplyScalar(s).applyQuaternion(q); out.push({ k, s, x: 84 + p.x * 56, y: 84 - p.y * 56, z: p.z }); }
  return out.sort((a, b) => a.z - b.z);
}
let navHot = null;
function drawNav() {
  if (!navCanvas) return;
  const g = navCanvas.getContext('2d'); g.clearRect(0, 0, 168, 168);
  if (navHot === 'centre' || navHot) { g.fillStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.arc(84, 84, 80, 0, 7); g.fill(); }
  const col = { x: cssVar('x'), y: cssVar('y'), z: cssVar('z') };
  for (const a of navAxes()) {
    if (a.s > 0) { g.strokeStyle = col[a.k]; g.lineWidth = 4; g.beginPath(); g.moveTo(84, 84); g.lineTo(a.x, a.y); g.stroke(); }
    g.globalAlpha = a.s > 0 ? 1 : 0.45; g.fillStyle = col[a.k]; g.beginPath(); g.arc(a.x, a.y, a.s > 0 ? 15 : 11, 0, 7); g.fill();
    if (navHot === a.k + a.s) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); }
    g.globalAlpha = 1;
    if (a.s > 0) { g.fillStyle = '#111'; g.font = 'bold 17px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(a.k.toUpperCase(), a.x, a.y + 1); }
  }
}
function navHit(e) {
  const r = navCanvas.getBoundingClientRect(); const x = (e.clientX - r.left) * 2, y = (e.clientY - r.top) * 2;
  const hits = navAxes().reverse().find((a) => Math.hypot(a.x - x, a.y - y) < (a.s > 0 ? 17 : 13));
  if (hits) return hits;
  return Math.hypot(x - 84, y - 84) < 30 ? 'centre' : null;
}
function navHover(e) { const hh = navHit(e); const k = hh === 'centre' ? 'centre' : hh ? hh.k + hh.s : null; if (k !== navHot) { navHot = k; drawNav(); } }
function navClick(e) { const hh = navHit(e); if (hh === 'centre') viewHome(); else if (hh) viewAxis(hh.k, hh.s < 0); }

// ---------- overlay + render loop ----------
function updateOverlay() {
  if (!viewingCam()) { if (VP.pilot) { VP.pilot = false; bus.emit('vp-state'); } if (!frozen) ownLens(); }   // any other view ends piloting and gives the viewport its own lens back
  if (!overlay) return;
  const a = S.sel[S.sel.length - 1]; const n = a && node(a);
  overlay.classList.toggle('lit', VP.shading === 'rendered'); overlay.innerHTML = `${esc(VP.viewName)}<br>${n ? `(${S.time.toFixed(2)} s) ${esc(n.name)}` : `(${S.time.toFixed(2)} s) Scene`}${bakedMode() ? '<br><span style="color:var(--acc)">Rendered · baked lighting</span>' : VP.shading === 'rendered' && tracer ? (frozen ? '<br><span style="color:var(--warn)">Rendered view paused while the render runs (it would share the GPU). Switch to Material shading to look around.</span>' : `<br><span style="color:var(--acc)">Rendered · ${esc(tracer.status)}</span>`) : ''}${camLocked() ? '<br><span style="color:var(--acc)">● Piloting the camera</span>' : ''}${frozen && renderShading && renderShading !== VP.shading ? `<br><span class="muted">${{ solid: 'Solid', wire: 'Wireframe', material: 'Material', rendered: 'Rendered' }[renderShading] || renderShading} shading when the render ends</span>` : ''}${VP.simPaused ? '<br><span style="color:var(--warn)">Simulations paused</span>' : ''}${VP.shading === 'material' && giProbe?.intensity > 0 ? `<br><span class="muted">GI preview: ${giSettings().mode === 'voxelgi' ? 'VoxelGI' : 'SDFGI'} (approximate)</span>` : ''}`;
}
export function sceneStats() {
  let tris = 0, count = 0;
  for (const [id, w] of wrappers) { if (id === P.doc.scene.root) continue; count++; const c = ownContent(w); if (c) tris += statsOf(c).tris; }
  return { nodes: count, tris };
}
function loop() {
  requestAnimationFrame(loop);
  if (frozen) {   // a render owns the scene: it moves time and draws frames itself
    // ... but the path tracer, LuxCore and Cycles render elsewhere (own GPU context, other programs): the viewport still
    // redraws, a few times a second and only when something changed (a resize, another workspace, the camera), as it
    // stands, so it doesn't go grey and you can look around while the render runs
    const eng = P.doc.render.engine; const now = performance.now();
    if (needs && eng !== 'material' && eng !== 'baked' && now - (loop.frozenDraw || 0) > 150) {
      needs = false; loop.frozenDraw = now; const sh = VP.shading;
      if (sh === 'rendered') { if (tracer) tracer.hold = true; syncScreenPasses(); traceComposer.render(); } else { syncScreenPasses(); if (sh === 'material' && P.doc.world.glow !== false && !usePost() && !screenOn()) { renderPass.camera = cam; postPass.camera = cam; composer.render(); } else renderer.render(scene, cam); }
      updateOverlay();
    }
    return;
  }
  const now = performance.now();
  const wasFollowing = followTimeline;
  followTimeline = !!S.playing || now - lastScrub < 400 || !VP.liveParticles;
  if (!followTimeline) { liveClock += Math.min(0.1, (now - lastFrame) / 1000); if (wasFollowing) liveClock = S.time; }
  const paused = VP.simPaused;   // nothing is stepped, simulated or re-meshed while paused; the last frames stay on screen
  const liqActive = !paused && (liquidSystems.size || Object.values(nodes()).some((n) => n.type === 'FluidDomain3D'));
  if (liqActive) updateLiquid();
  const gasActive = !paused && (gasSystems.size || Object.values(nodes()).some((n) => n.type === 'GasVolume3D'));
  if (gasActive) { const before = gasSystems.size; updateGas(); if (before !== gasSystems.size) needs = true; if (!followTimeline) needs = true; }
  const fxActive = !paused && (fxSystems.size || Object.values(nodes()).some((n) => n.type === 'GPUParticles3D'));
  const liveShaders = whiskFxTime && liveFx.size;
  if (liveShaders) whiskFxTime.value = followTimeline ? S.time : now / 1000 % 3600;
  if (fxActive) updateFx(); else lastFrame = now;
  refreshShapes();
  const softOn = softNodes().length > 0;
  if ((softOn ? !paused : loop.soft) && updateSoft(S.time)) { needs = true; if (!S.playing) tracer?.markScene(); }   // stopped: traced again with the new shape; playing: drawn over the picture   // cloth and hair (softbody.js) follow the timeline
  if (dropStaleSoft()) { needs = true; tracer?.markScene(); }
  loop.soft = softOn;
  // fur (fur.js): bends on the GPU; in the timeline's time while it plays, in the Live clock's otherwise
  if (furNodes().length || loop.fur) { loop.fur = furNodes().length > 0; if (updateFur(contentOf, followTimeline ? S.time : liveClock, Math.min(0.1, (now - (loop.furAt || now)) / 1000), { live: !S.playing, show: VP.shading === 'material' || VP.shading === 'rendered', clock: !paused && (!followTimeline || !!S.playing) })) needs = true; loop.furAt = now; }
  // scattered plants (scatter.js): placed again when something they stand on changed; they sway on the GPU
  if (scatDirty && !modal) { scatDirty = false; if (updateScatter(scatterCtx)) needs = true; }
  if (scatterNodes().length && VP.shading !== 'wire' && swayScatter(followTimeline ? S.time : liveClock) && VP.shading !== 'rendered' && !paused && (!followTimeline || S.playing)) needs = true;
  // screen shaders that use TIME keep the viewport moving
  const liveScreen = VP.shading !== 'solid' && VP.shading !== 'wireframe' && (P.doc.world.screen_fx || []).some((e) => e.enabled !== false && /\bTIME\b/.test(e.code));
  if (liveScreen && !liveShaders) WFX.time.value = followTimeline ? S.time : now / 1000 % 3600;
  if (!needs && !S.playing && !(fxActive && (!followTimeline || S.playing)) && !liveShaders && !liveScreen) return;
  needs = false;
  for (const b of selHelpers) b.updateMatrixWorld();
  renderFrame();
}
// Material shading gets Godot-style glow (bloom); Solid and Wireframe draw plain.
let wasBaked = false;
function renderFrame() {
  if (typingHelper) tc.getHelper().visible = false;   // the arrows would sit on the letters
  updateDomainHandles(); updateGIPreview();
  if (!VP.clean) { renderFrameInner(); return; }
  const hidden = []; scene.traverse((o) => { if (o !== scene && o.visible && (isEditorOnly(o) || o === domHandles)) { o.visible = false; hidden.push(o); } });
  const th = tc.getHelper(); if (th.visible) { th.visible = false; hidden.push(th); }
  try { renderFrameInner(); } finally { for (const o of hidden) o.visible = true; }
}
function renderFrameInner() {
  const bm = !!bakedMode(); if (wasBaked && !bm) leaveBaked(); wasBaked = bm;
  if (externalRender && externalRender()) return;
  if (bm) { renderBakedFrame(); return; }
  if (VP.shading === 'rendered') {
    syncScreenPasses(); traceComposer.render();
    if (tracePass.refining) needs = true;
    // helpers (grid, gizmo, selection) on top, like Blender's overlays
    renderer.autoClear = false; renderer.clearDepth();
    const ov = new THREE.Scene(); ov.background = null; const back = [];
    for (const o of [...selHelpers, gridFine, tc.getHelper(), domHandles, typingHelper, axisLines]) if (o && o.parent === scene && o.visible) { back.push(o); ov.add(o); }
    // depth of the real objects first, so the grid hides behind them
    const hidden = []; for (const f of [...fxSystems.values(), ...gasSystems.values()]) if (f.view?.group?.visible) { f.view.group.visible = false; hidden.push(f.view.group); }
    { const sky = scene.getObjectByName('__clouds'); if (sky?.visible) { sky.visible = false; hidden.push(sky); } }   // the cloud dome (10 m around the camera) would hide the grid
    const bg = scene.background; scene.background = null; scene.overrideMaterial = depthOnlyMat;
    renderer.render(scene, cam); scene.overrideMaterial = null; scene.background = bg; for (const g of hidden) g.visible = true;
    renderer.render(ov, cam); for (const o of back) scene.add(o); renderer.autoClear = true;
    updateOverlay(); return;
  }
  syncScreenPasses();
  if (VP.shading === 'material' && (usePost() || screenOn())) drawWithPost(cam);
  else if (VP.shading === 'material' && P.doc.world.glow !== false) { renderPass.camera = cam; postPass.camera = cam; composer.render(); }
  else renderer.render(scene, cam);
}
// ---------- VoxelGI / SDFGI preview (Material shading) ----------
// Godot computes this bounce light itself; Diffuser shows an approximation so the choice is visible while you
// work: the scene is captured into a small cube map (lights and ambient on, sky off, so only light coming
// back from surfaces counts), projected onto a light probe (spherical harmonics, like Godot's GI probes),
// and that probe lights everything with the World's GI energy. VoxelGI: one probe in the middle of the
// VoxelGI box (drawn as a dashed outline); SDFGI: the probe follows the view, like its cascades.
// Exports are unchanged; the Rendered (path-traced) view already has real bounce light.
let giProbe = null, giCube = null, giCubeCam = null, giDirty = true, giLast = 0, giAt = new THREE.Vector3(1e9, 0, 0), giBox = null, giBoxKey = '';
const SH_N = new THREE.Vector3();
function captureGI(at) {
  if (!giCube) { giCube = new THREE.WebGLCubeRenderTarget(32, { type: THREE.HalfFloatType }); giCubeCam = new THREE.CubeCamera(0.05, 500, giCube); }
  const hidden = []; scene.traverse((o) => { if (o !== scene && o.visible && (isEditorOnly(o) || o.name === '__particles' || o.userData.volume || o === domHandles || o === giBox)) { o.visible = false; hidden.push(o); } });
  for (const f of [...fxSystems.values(), ...gasSystems.values()]) if (f.view?.group?.visible) { f.view.group.visible = false; hidden.push(f.view.group); }
  const th = tc.getHelper(); if (th.visible) { th.visible = false; hidden.push(th); }
  const bg = scene.background, inten = giProbe.intensity; scene.background = null; giProbe.intensity = 0;
  const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  giCubeCam.position.copy(at); giCubeCam.updateMatrixWorld();
  try { giCubeCam.update(renderer, scene); } finally { scene.background = bg; giProbe.intensity = inten; renderer.toneMapping = tm; for (const o of hidden) o.visible = true; }
  // project the six faces onto 9 SH coefficients (as three's LightProbeGenerator.fromCubeRenderTarget)
  const W = 32, px = 2 / W; const buf = new Uint16Array(W * W * 4); const sh = new THREE.SphericalHarmonics3(); const basis = new Array(9).fill(0); const col = new THREE.Color(); let total = 0;
  const half = THREE.DataUtils.fromHalfFloat;
  for (let f = 0; f < 6; f++) {
    renderer.readRenderTargetPixels(giCube, 0, 0, W, W, buf, f);
    for (let i = 0; i < W * W; i++) {
      const r = half(buf[i * 4]), g = half(buf[i * 4 + 1]), b = half(buf[i * 4 + 2]); if (!(r >= 0 && g >= 0 && b >= 0) || !isFinite(r + g + b)) continue;
      const cx = -1 + ((i % W) + 0.5) * px, cy = 1 - (Math.floor(i / W) + 0.5) * px;
      switch (f) { case 0: SH_N.set(-1, cy, -cx); break; case 1: SH_N.set(1, cy, cx); break; case 2: SH_N.set(-cx, 1, -cy); break; case 3: SH_N.set(-cx, -1, cy); break; case 4: SH_N.set(-cx, cy, 1); break; default: SH_N.set(cx, cy, -1); }
      const l2 = SH_N.lengthSq(); const w = 4 / (Math.sqrt(l2) * l2); total += w; SH_N.normalize();
      THREE.SphericalHarmonics3.getBasisAt(SH_N, basis); col.setRGB(Math.min(r, 64), Math.min(g, 64), Math.min(b, 64));
      for (let j = 0; j < 9; j++) { sh.coefficients[j].x += basis[j] * col.r * w; sh.coefficients[j].y += basis[j] * col.g * w; sh.coefficients[j].z += basis[j] * col.b * w; }
    }
  }
  const norm = (4 * Math.PI) / Math.max(1e-6, total); for (const c of sh.coefficients) c.multiplyScalar(norm);
  giProbe.sh.copy(sh);
}
function updateGIPreview() {
  const g = giSettings(); const on = VP.shading === 'material' && (g.mode === 'voxelgi' || g.mode === 'sdfgi');
  if (!giProbe) { if (!on) return; giProbe = new THREE.LightProbe(); giProbe.userData.giPreview = true; scene.add(giProbe); }
  // the VoxelGI box, as an editor outline (hidden in Clean preview and in renders)
  const bnd = g.mode === 'voxelgi' ? sceneBounds() : null; const bk = bnd && on ? JSON.stringify(bnd) : '';
  if (bk !== giBoxKey) {
    giBoxKey = bk; if (giBox) { scene.remove(giBox); giBox.geometry.dispose(); giBox.material.dispose(); giBox = null; }
    if (bk) { giBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...bnd.size)), new THREE.LineDashedMaterial({ color: 0x9ad06b, dashSize: 0.25, gapSize: 0.15, transparent: true, opacity: 0.7 })); giBox.computeLineDistances(); giBox.position.fromArray(bnd.center); giBox.userData.helper = true; giBox.name = '__voxelgi'; scene.add(giBox); }
  }
  if (on !== !!giProbe.userData.on) { giProbe.userData.on = on; queueMicrotask(updateOverlay); }   // the "GI preview" line
  if (!on) { giProbe.intensity = 0; return; }
  const at = g.mode === 'voxelgi' ? new THREE.Vector3().fromArray(bnd.center) : controls.target.clone();
  const moved = at.distanceTo(giAt) > Math.max(0.5, (g.sdfgi_min_cell || 0.2) * 5);
  const now = performance.now();
  if ((giDirty || moved) && now - giLast > 400) { giDirty = false; giLast = now; giAt.copy(at); try { captureGI(at); } catch (e) { console.warn('GI preview', e); } }
  else if (giDirty || moved) needs = true;   // try again after the throttle
  giProbe.intensity = Math.max(0, g.energy ?? 1);
}

// ---------- baked lighting (light maps) ----------
// meshes that can carry a light map: plain meshes and imported models that are not deformed
export function lightmapTargets() {
  const out = [];
  for (const [id, w] of wrappers) {
    const n = node(id); if (!n || !['MeshInstance3D', 'Instance'].includes(n.type) || n.props.lightmap === false || unrendered(n)) continue;
    let vis = true; for (let x = w; x; x = x.parent) if (x.visible === false) vis = false; if (!vis) continue;
    const c = ownContent(w); if (!c) continue; let i = 0;
    c.updateMatrixWorld(true);
    c.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.morphTargetInfluences || o.userData.pick || o.userData.glyph || o.userData.helper) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material; if (!m || m.visible === false) return;
      const key = `${id}#${i++}`; o.userData.lmKey = key; out.push({ key, mesh: o, nodeId: id });
    });
  }
  return out;
}
let LM = null, lmTex = null, lmEnv = null, lmEnvKey = '';
export function setLightmap(lm) { LM = lm; lmTex?.dispose(); lmTex = lm ? lightmapTexture(lm) : null; for (const w of wrappers.values()) w.traverse((o) => { if (o.userData.lmOn) unapplyLM(o); }); needs = true; }
export const currentLightmap = () => LM;
const bakedMode = () => VP.shading === 'rendered' && P.doc.render.engine === 'baked' && LM;
function applyLM(o) {
  const uv = LM.uvs[o.userData.lmKey]; if (!uv) return;
  const orig = { geometry: o.geometry, material: o.material };
  const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); if (g.attributes.position.count * 2 !== uv.length) { g.dispose(); return; }
  g.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
  const mats = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => { if (!m.isMeshStandardMaterial) return m; const c = m.clone(); c.lightMap = lmTex; c.lightMapIntensity = 1; return c; });
  o.userData.lmOrig = orig; o.userData.lmOn = true; o.geometry = g; o.material = Array.isArray(o.material) ? mats : mats[0];
}
function unapplyLM(o) { const orig = o.userData.lmOrig; if (!orig) return; o.geometry.dispose(); o.geometry = orig.geometry; o.material = orig.material; o.userData.lmOn = false; o.userData.lmOrig = null; }
function bakedEnv() {
  const w = P.doc.world;
  if (w.background === 'hdri' && envTex && hdriNow(hdriSettings().key)) return envTex; const key = JSON.stringify([w.background, w.sky_top, w.sky_horizon, w.ambient, w.ambient_energy]);
  if (lmEnv && lmEnvKey === key) return lmEnv;
  lmEnv?.dispose(); lmEnvKey = key;
  const env = new GradientEquirectTexture(64); const amb = new THREE.Color(w.ambient || '#ffffff');
  if (w.background === 'sky') { env.topColor.set(w.sky_top).lerp(amb, 0.25); env.bottomColor.set(w.sky_horizon || '#b9c6d6').multiplyScalar(0.6); } else { env.topColor.copy(amb); env.bottomColor.copy(amb).multiplyScalar(0.55); }
  env.update(); const pm = new THREE.PMREMGenerator(renderer); lmEnv = pm.fromEquirectangular(env).texture; pm.dispose(); env.dispose();
  return lmEnv;
}
function renderBakedFrame() {
  // meshes get their light map (lazily, so rebuilt meshes get it too); lights are already in it
  for (const t of lightmapTargets()) if (!t.mesh.userData.lmOn) applyLM(t.mesh);
  const off = []; scene.traverse((o) => { if (o.isLight && o.visible) { o.visible = false; off.push(o); } });
  const env = scene.environment; scene.environment = bakedEnv(); const ei = scene.environmentIntensity; scene.environmentIntensity = Math.max(0.02, (P.doc.world.ambient_energy ?? 0.4) * 1.6);
  syncScreenPasses();
  if (usePost() || screenOn()) drawWithPost(cam); else { renderPass.camera = cam; postPass.camera = cam; if (P.doc.world.glow !== false) composer.render(); else renderer.render(scene, cam); }
  for (const o of off) o.visible = true; scene.environment = env; scene.environmentIntensity = ei;
  updateOverlay();
}
function leaveBaked() { for (const w of wrappers.values()) w.traverse((o) => { if (o.userData.lmOn) unapplyLM(o); }); }

let externalRender = null;
export function setExternalRender(fn) { externalRender = fn; needs = true; }

// ---------- frame by frame (video and still renders) ----------
// beginRender freezes the viewport (time, particles and gas only move when a render asks) and
// switches to the real materials; endRender gives it back as it was.
// Nodes with "Show in renders" off: they stay in the viewport, in the simulations (liquid still lands on them) and in what
// they do to others, but no render draws them, reflects them or lets them cast a shadow. Their children are drawn as usual.
export const unrendered = (n) => n?.render === false;
function withoutUnrendered(fn) {
  const hidden = []; const hide = (o) => { if (o?.visible) { o.visible = false; hidden.push(o); } };
  for (const n of Object.values(nodes())) {
    if (!unrendered(n)) continue; const w = wrappers.get(n.id);
    for (const c of w?.children || []) if (wrappers.get(c.userData.nodeId) !== c) hide(c);   // its meshes, light, fur, cloth and hair, not its child nodes
    for (const m of [fxSystems, gasSystems, liquidSystems]) hide(m.get(n.id)?.view.group);
  }
  try { return fn(); } finally { for (const o of hidden) o.visible = true; }
}
let renderShading = null, liveBefore = false;
function beginRender() {
  liveBefore = !followTimeline; frozen = true; renderShading = VP.shading;
  if (VP.shading === 'solid' || VP.shading === 'wire') { VP.shading = 'material'; reshade(); updateLightsMode(); applyWorld(); }
  updateOverlay(); needs = true;
}
function endRender() {
  if (renderShading && renderShading !== VP.shading) { VP.shading = renderShading; reshade(); updateLightsMode(); applyWorld(); }
  if (!bakedMode()) leaveBaked();
  // Live simulations go on from here at once. (They followed the timeline for a moment first, and the Rendered view
  // rebuilt its whole scene twice for that: with a liquid in it, seconds of frozen window after every Stop.)
  if (liveBefore) { followTimeline = false; lastScrub = -1e9; liveClock = S.time; }
  renderShading = null; frozen = false; lastFrame = performance.now(); needs = true; if (tracer) tracer.hold = false;
}
// puts the whole scene at time t: animation, imported clips, particles (replayed exactly), gas
// (waits for the frame if the simulation is still running), live shaders
/** every text and boolean built and up to date (renders, exports) */
export async function settleShapes() {
  const blown = Object.values(nodes()).some(inflateOn); if (!(await shapesReady()) && !blown) return;
  sync(); refreshShapes(true); scatDirty = true; if (blown) { await inflateReady(); refreshShapes(true); }
}
inflateListeners.add(() => { needs = true; });
readyListeners.add(() => { sync(); needs = true; bus.emit('shapes'); });
// typing in the viewport (shapesui.js): the caret is a helper drawn over everything
let typingHelper = null;
export function setTypingHelper(o) { if (typingHelper) scene.remove(typingHelper); typingHelper = o; if (o) scene.add(o); else tc.getHelper().visible = !!tc.object; needs = true; }
export const rayAt = (e) => { ray.setFromCamera(ndc(e), cam); return ray.ray; };
let typeTool = null; export const setTypeTool = (t) => { typeTool = t; };
async function prepareFrame(t, camera, { gasTimeout = 120000, signal = null } = {}) {
  const waiting = () => !signal?.aborted && performance.now() - t0 < gasTimeout;   // Stop doesn't wait for a simulation
  followTimeline = true; setTime(t);
  if (whiskFxTime) whiskFxTime.value = t;
  await settleShapes();
  updateGas();
  const { fps } = bakeSettings(); const t0 = performance.now();
  for (const [id, g] of gasSystems) {
    const n = node(id); if (!n) continue;
    const want = Math.max(0, Math.floor(t * fps + 1e-4));
    while (!g.cache.frames[Math.min(want, Math.max(0, g.cache.total - 1))] && !g.cache.done && waiting()) await new Promise((r) => setTimeout(r, 30));
  }
  updateGas();
  { const { softFrames } = await import('./softbody.js'); for (const n of softNodes()) await softFrames(n.id); updateSoft(t); }
  updateFur(contentOf, t, 0, { live: false });
  if (scatterNodes().length) { await scatterReady(scatterCtx); swayScatter(t); }
  liqDirty = true; updateLiquid();
  for (const [id, g] of liquidSystems) {
    if (!node(id)) continue; const want = Math.max(0, Math.floor(t * fps + 1e-4));
    while (!g.cache.frames[Math.min(want, Math.max(0, g.cache.total - 1))] && !g.cache.done && waiting()) await new Promise((r) => setTimeout(r, 30));
  }
  updateLiquid();
  fxCam = camera || null; lastFrame = performance.now(); updateFx(); fxCam = null;
  scene.updateMatrixWorld(true);
}
// draws the scene as Material shading (or with the baked light map) into an HDR render target
const isEditorOnly = (o) => o.userData.helper || o.userData.glyph || o.userData.pick || o.isLine || o.isLineSegments || o.isAxesHelper || o.isTransformControlsGizmo || o.type === 'TransformControlsGizmo' || o.type === 'TransformControlsPlane' || o.isTransformControlsRoot;
function drawHDR(target, camera, o = {}) { withoutUnrendered(() => drawHDRNow(target, camera, o)); }
function drawHDRNow(target, camera, { baked = false, transparent = false } = {}) {
  const hidden = [];
  scene.traverse((o) => { if (o !== scene && o.visible && isEditorOnly(o)) { o.visible = false; hidden.push(o); } });
  const th = tc.getHelper(); if (th.visible) { th.visible = false; hidden.push(th); }
  for (const o of [studio, hemi]) if (o.visible) { o.visible = false; hidden.push(o); }
  const off = []; let env = scene.environment, ei = scene.environmentIntensity;
  if (baked) {
    for (const t of lightmapTargets()) if (!t.mesh.userData.lmOn) applyLM(t.mesh);
    scene.traverse((o) => { if (o.isLight && o.visible) { o.visible = false; off.push(o); } });
    scene.environment = bakedEnv(); scene.environmentIntensity = Math.max(0.02, (P.doc.world.ambient_energy ?? 0.4) * 1.6);
  }
  const bg = scene.background; if (transparent) scene.background = null; setFurSmooth(!transparent);
  const prevT = renderer.getRenderTarget(), ac = renderer.autoClear; const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
  renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 0); renderer.autoClear = true; renderer.clear(); renderer.render(scene, camera);
  renderer.setRenderTarget(prevT); renderer.setClearColor(cc, ca); renderer.autoClear = ac; setFurSmooth(true);
  scene.background = bg;
  if (baked) { for (const o of off) o.visible = true; scene.environment = env; scene.environmentIntensity = ei; }
  for (const o of hidden) o.visible = true;
}
export const liveFx = new Set();
const vpApi = {
  get renderer() { return renderer; }, get scene() { return scene; }, camera: () => cam,
  fxViews: () => [...[...fxSystems.values()].map((f) => Object.assign(f.view, { kind: f.view.kind })), ...gasViews()],
  // simulations change every frame (playing, or running live): Rendered shading draws them over the traced picture
  simsMoving: () => !VP.simPaused && (!!S.playing || !followTimeline) && ([...liquidSystems.values()].some((g) => S.playing || !g.cloth) || [...fxSystems.values()].some((f) => f.view?.kind === 'mesh') || (!!S.playing && softViewList().length > 0)),
  softViews: () => softViewList(), furViews: () => furViewList(),
  viewingCamera: () => (VP.viewName.startsWith('Camera · ') ? currentCameraNode() : null),
  currentCameraNode, cameraObjectOf, request: () => { needs = true; }, lightmap: () => LM, postContext,
  beginRender, endRender, prepareFrame, drawHDR, withoutUnrendered, bakeSettings, liquidViews, get toneMapping() { return renderer.toneMapping; }, get exposure() { return renderer.toneMappingExposure; },
};
export const viewportApi = vpApi;
export function currentCameraNode() { const all = Object.values(nodes()).filter((n) => n.type === 'Camera3D'); return all.find((n) => n.props.current) || all[0] || null; }
export function cameraObjectOf(id) {
  const n = node(id), w = wrappers.get(id); const c = new THREE.PerspectiveCamera(PL.ev.get(id)?.['camera:fov'] ?? n.props.fov, 16 / 9, n.props.near, n.props.far);
  w.updateWorldMatrix(true, false); w.matrixWorld.decompose(c.position, c.quaternion, new THREE.Vector3()); c.updateMatrixWorld(); return c;
}
export const tracerStatus = () => tracer?.status || '';
export function refreshShaders() { for (const w of wrappers.values()) w.userData.shSig = undefined; sync(); }
export const getRenderer = () => renderer;
export function renderNow() { renderFrame(); }
export function screenshot(type = 'image/png', q) { renderNow(); return canvas.toDataURL(type, q); }
export function rendererInfo() { const gl = renderer.getContext(); return { webgl2: renderer.capabilities.isWebGL2, maxTex: renderer.capabilities.maxTextureSize, vendor: gl.getParameter(gl.VERSION) }; }
export function wrapperOf(id) { return wrappers.get(id); }
export const VPcam = () => cam;
export const vpContainer = () => container;
export { setSetting };
export const MESH_LIST = Object.entries(MESHES);
export const NODE_LIST = Object.entries(NODE_TYPES);
