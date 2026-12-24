// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - viewport + editing core
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/addons/OrbitControls.js';
import { TransformControls } from '../vendor/addons/TransformControls.js';
import { buildFaces, newell, faceUV, faceShade, partMatrix, SHAPES } from './geom.js';
import { TEX, texOrDefault } from './textures.js';
import { faceMaterial, unwrapPart, vertexAtlasXY, PAINT } from './bake.js';
import { prefabById } from './prefabs.js';
import { assetOf, isKitAsset } from './assets.js';
import * as ME from './meshedit.js';
import { makeFxMaterial, shaderById, tickTime, effectiveShader, makeMaskViewMaterial, capShader, capPart } from './fx.js';

THREE.ColorManagement.enabled = false; // colours = raw bytes everywhere (pixel art)
export const uid = () => Math.random().toString(36).slice(2, 10);
const deg = THREE.MathUtils.radToDeg, rad = THREE.MathUtils.degToRad;
const listeners = {}; export const on = (ev, f) => (listeners[ev] = listeners[ev] || []).push(f); export const emit = (ev, ...a) => { if (typeof RENDER !== 'undefined') RENDER.dirty = true; (listeners[ev] || []).forEach(f => f(...a)); };

export const ED = { pick: 'part', lastSel: null, snapOn: true, snapMove: true, snapRotate: true, snapScale: false, scaleSnap: 0.1, scaleSnapMode: 'abs', shading: 'textured', piece: null, sel: new Set(), mode: 'translate', snap: 0.25, rotSnap: 15, paint: false, brush: { color: '#d84c36', size: 1, tool: 'pen', shape: 'square', cut: false }, showGrid: true, bakePreview: null, grid: { cell: 2, level: 1, centered: true } };
let renderer, scene, persp, ortho, camera, orbit, tctl, pivot, gridObj, root, raycaster = new THREE.Raycaster(), dom;
const meshes = new Map(); const helpers = new Map();
let POSE = null; export function setPoseHooks(h) { POSE = h; } // animation workspace: { active(), matrix(part) -> Matrix4|null, write(part, N, kind) -> handled }
const poseOf = (p) => (POSE && POSE.active() && POSE.matrix(p)) || partMatrix(p);
export const isDragging = () => !!gStart; export function updateHelpers() { for (const h of helpers.values()) h.update && h.update(); } export function refreshGizmo() { if (!gStart && !XF) attachGizmo(); } export const draggedIds = () => gStart ? gStart.parts.map(x => x.p.id) : [];
const RENDER = { dirty: true, input: 0, last: 0, live: 0, anim: false }; export function invalidate() { RENDER.dirty = true; } export function setAnimating(on) { if (RENDER.anim !== !!on) { RENDER.anim = !!on; RENDER.dirty = true; } }
function countLive() { let n = 0; for (const m of meshes.values()) if (m.visible && m.userData.fx && ED.shading === 'textured') n++; RENDER.live = n; RENDER.dirty = true; }
const FRAME_HOOKS = new Set(); export const onFrame = (f) => { FRAME_HOOKS.add(f); return () => FRAME_HOOKS.delete(f); };

// ---------- materials: texture + vertex-colour face shading + HSV + paint overlay ----------
function makeMat(te, part) {
  const m = new THREE.MeshBasicMaterial({ map: te.tex, vertexColors: true, side: THREE.FrontSide }); if (te.blend) { m.transparent = true; m.depthWrite = false; } else if (te.hasAlpha) { m.alphaTest = 0.5; m.side = THREE.DoubleSide; } // transparent pixels = cut out (pixel art)
  m.userData.u = { uHSV: { value: new THREE.Vector3(0, 0, 0) }, uPaint: { value: null }, uHasPaint: { value: 0 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 uv1; varying vec2 vPaintUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvPaintUv = uv1;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform vec3 uHSV; uniform sampler2D uPaint; uniform float uHasPaint; varying vec2 vPaintUv;
vec3 rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)); vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-10)),d/(q.x+1e-10),q.x); }
vec3 hsv2rgb(vec3 c){ vec4 K=vec4(1.,2./3.,1./3.,3.); vec3 p=abs(fract(c.xxx+K.xyz)*6.-K.www); return c.z*mix(K.xxx,clamp(p-K.xxx,0.,1.),c.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
if (uHSV.x != 0. || uHSV.y != 0. || uHSV.z != 0.) { vec3 h = rgb2hsv(diffuseColor.rgb); h.x = fract(h.x + uHSV.x / 360.); h.y = clamp(h.y * (1. + uHSV.y / 100.), 0., 1.); h.z = clamp(h.z * (1. + uHSV.z / 100.), 0., 1.); diffuseColor.rgb = hsv2rgb(h); }
if (uHasPaint > .5) { vec4 pc = texture2D(uPaint, vPaintUv); if (pc.a > 0.001 && pc.a < 0.01) discard; diffuseColor.rgb = mix(diffuseColor.rgb, pc.rgb, pc.a); }`);
  };
  m.customProgramCacheKey = () => 'whisk1';
  setMatHSV(m, part.mat); return m;
}
const setMatHSV = (m, mat) => m.userData.u.uHSV.value.set(mat.h || 0, mat.s || 0, mat.v || 0);

function paintEntry(part, uw, create) {
  let pe = PAINT.get(part.id);
  if (pe && pe.sig !== uw.sig) { PAINT.delete(part.id); pe = null; if (part.paint) { delete part.paint; emit('toast', 'Paint on "' + (part.name || 'part') + '" was cleared because its size changed'); } }
  if (!pe && (create || part.paint)) {
    const c = document.createElement('canvas'); c.width = c.height = uw.W; const ctx = c.getContext('2d', { willReadFrequently: true }); const tex = new THREE.CanvasTexture(c);
    tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.flipY = true;
    pe = { canvas: c, ctx, img: ctx.getImageData(0, 0, uw.W, uw.W), sig: uw.sig, W: uw.W, tex, png: null }; PAINT.set(part.id, pe);
    if (part.paint && part.paint.png && part.paint.sig === uw.sig) { const im = new Image(); im.onload = () => { ctx.drawImage(im, 0, 0); pe.img = ctx.getImageData(0, 0, uw.W, uw.W); pe.tex.needsUpdate = true; pe.png = part.paint.png; }; im.src = part.paint.png; }
  }
  return pe;
}

function buildMeshPartMesh(part) { // imported .glb mesh: its own texture, no extra face shading (it is usually already baked)
  const a = assetOf(part); const faces = buildFaces('mesh', part.p, a); const pos = [], nor = [], uv = [], col = [], fidx = [];
  faces.forEach((f, fi) => { const n = newell(f.v).normalize(); for (let k = 0; k < 3; k++) { pos.push(f.v[k].x, f.v[k].y, f.v[k].z); nor.push(n.x, n.y, n.z); uv.push(...f.uvs[k]); col.push(1, 1, 1); fidx.push(fi); } });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('uv1', new THREE.Float32BufferAttribute(new Float32Array(uv.length), 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.userData.faceOfVertex = fidx; geo.computeBoundingSphere(); const mat = makeMat({ tex: a ? a.tex : null, hasAlpha: a && a.hasAlpha }, part); mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geo, [mat]); geo.addGroup(0, pos.length / 3, 0); mesh.matrixAutoUpdate = false; mesh.matrix.copy(partMatrix(part)); mesh.userData.partId = part.id; mesh.userData.uw = null; return mesh;
}
export function buildPartMesh(part, forThumb = false) {
  if (part.shape === 'mesh') return buildMeshPartMesh(part);
  const faces = buildFaces(part.shape, part.p); const uw = unwrapPart(part, 16);
  const M = partMatrix(part); const NM = new THREE.Matrix3().getNormalMatrix(M);
  const groups = [[], []]; const mats = [];
  const teMain = faceMaterial(part, 'side').te, teCap = part.cap ? texOrDefault(part.cap) : teMain;
  const hideOn = ED.editId === part.id; // faces hidden with H exist only in Edit Mode
  faces.forEach((f, fi) => { if (hideOn && f.hid) return; const gi = (f.role === 'top' && part.cap) ? 1 : 0; groups[gi].push([f, fi]); });
  const pos = [], nor = [], uv = [], uv1 = [], col = [], fidx = []; const geo = new THREE.BufferGeometry(); let start = 0;
  groups.forEach((list, gi) => {
    for (const [f, fi] of list) {
      const n = newell(f.v).normalize(); const fm = faceMaterial(part, f.role, f); const uvs = faceUV(f.v, n, fm.mode, fm.te.tile);
      const wn = n.clone().applyMatrix3(NM).normalize(); const s = fm.te.edata ? 1 : faceShade(wn);
      const af = uw.faces[fi]; const a1 = f.v.map(v => { const [x, y] = vertexAtlasXY(af, v); return [x / uw.W, 1 - y / uw.W]; });
      for (let k = 1; k < f.v.length - 1; k++) for (const idx of [0, k, k + 1]) { const v = f.v[idx]; pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); uv.push(...uvs[idx]); uv1.push(...a1[idx]); col.push(s, s, s); fidx.push(fi); }
    }
    const cnt = pos.length / 3 - start; if (cnt) geo.addGroup(start, cnt, gi); start = pos.length / 3;
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.userData.faceOfVertex = fidx; geo.computeBoundingSphere();
  if (ED.shading === 'mask' && !forThumb) { const mm = makeMaskViewMaterial(part, teMain); mats.push(mm, part.cap ? makeMaskViewMaterial(part, teCap) : mm); const mesh = new THREE.Mesh(geo, mats); mesh.matrixAutoUpdate = false; mesh.matrix.copy(M); mesh.userData.partId = part.id; mesh.userData.uw = uw; return mesh; }
  const sh = effectiveShader(part); const fxm = sh ? makeFxMaterial(sh, part) : null; const csh = part.cap ? capShader(part) : sh; const fxc = !part.cap ? fxm : csh ? makeFxMaterial(csh, capPart(part)) : null;
  if (fxm || fxc) { mats.push(fxm || makeMat(teMain, part), fxc || makeMat(teCap, part)); const mesh = new THREE.Mesh(geo, mats); mesh.matrixAutoUpdate = false; mesh.matrix.copy(M); mesh.userData.partId = part.id; mesh.userData.uw = uw; mesh.userData.fx = (sh || csh).id; return mesh; }
  mats.push(makeMat(teMain, part), makeMat(teCap, part));
  const mesh = new THREE.Mesh(geo, mats); mesh.matrixAutoUpdate = false; mesh.matrix.copy(M); mesh.userData.partId = part.id; mesh.userData.uw = uw;
  if (!forThumb) { const pe = paintEntry(part, uw, false); if (pe) mats.forEach(m => { m.userData.u.uPaint.value = pe.tex; m.userData.u.uHasPaint.value = 1; }); }
  return mesh;
}

// ---------- scene ----------
export function initViewport(container) {
  dom = container;
  renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true }); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  container.appendChild(renderer.domElement);
  scene = new THREE.Scene(); scene.background = new THREE.Color('#3d3d3d');
  persp = new THREE.PerspectiveCamera(40, 1, 0.05, 500); persp.position.set(9, 7, 11);
  ortho = new THREE.OrthographicCamera(-8, 8, 6, -6, -200, 400); camera = persp;
  root = new THREE.Group(); scene.add(root); pivot = new THREE.Object3D(); scene.add(pivot);
  orbit = new OrbitControls(camera, renderer.domElement); orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
  orbit.zoomToCursor = true; orbit.zoomSpeed = 1.2; orbit.target.set(0, 1.2, 0); orbit.update();
  // left-drag orbits (Shift+left pans), a click without moving selects, grabbing a gizmo handle moves the part, in paint mode left paints (Alt+left orbits)
  renderer.domElement.addEventListener('pointerdown', (e) => {
    // edit-mode modal tools eat the click: left = confirm, right = cancel
    if (XF) { e.stopImmediatePropagation(); e.preventDefault(); if (e.button === 0) xfEnd(true); else xfEnd(false); return; }
    if (ME.EM.modal) { e.stopImmediatePropagation(); e.preventDefault(); if (e.button === 0) ME.confirmModal(); else ME.cancelModal(); return; }
    if (ME.EM.hover) { e.stopImmediatePropagation(); e.preventDefault(); if (e.button === 0) ME.loopClick(); else ME.cancelModal(); return; }
    if (boxSel && e.button === 0) { e.stopImmediatePropagation(); boxSel.start = [e.clientX, e.clientY]; boxSel.add = e.shiftKey; orbit.enabled = false; return; }
    if (ED.level) { orbit.enabled = true; const nav = ED.level.nav(); orbit.mouseButtons.LEFT = nav || e.altKey ? THREE.MOUSE.ROTATE : null; orbit.mouseButtons.RIGHT = nav ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE; return; } // Level Tester: build mode = right-drag orbits, Shift+right pans
    const onGizmo = tctl.object && tctl.axis !== null;
    orbit.enabled = !(e.button === 0 && onGizmo); orbit.mouseButtons.LEFT = (ED.paint && !e.altKey) ? null : THREE.MOUSE.ROTATE; }, true);
  window.addEventListener('pointermove', (e) => { if (XF) xfMove(e); });
  renderer.domElement.addEventListener('pointermove', (e) => { if (XF) return; if (ME.modalMove(e)) return; if (ME.EM.hover) ME.loopHover(e);
    if (boxSel && boxSel.start) { const r = dom.getBoundingClientRect(); const [x0, y0] = boxSel.start; Object.assign(boxSel.el.style, { display: 'block', left: Math.min(x0, e.clientX) - r.left + 'px', top: Math.min(y0, e.clientY) - r.top + 'px', width: Math.abs(e.clientX - x0) + 'px', height: Math.abs(e.clientY - y0) + 'px' }); } });
  window.addEventListener('pointerup', (e) => { if (boxSel && boxSel.start) { ME.boxSelect(boxSel.start[0], boxSel.start[1], e.clientX, e.clientY, boxSel.add); boxSel.el.remove(); boxSel = null; orbit.enabled = true; emit('status', null); } });
  renderer.domElement.addEventListener('wheel', (e) => { if (ME.EM.hover) { e.preventDefault(); e.stopImmediatePropagation(); ME.loopWheel(e); } }, { capture: true, passive: false });
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  let rdown = null; renderer.domElement.addEventListener('pointerdown', (e) => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); if (e.button === 2) rdown = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => { if (e.button === 2 && rdown && Math.hypot(e.clientX - rdown[0], e.clientY - rdown[1]) < 5 && !XF) { if (ED.level) { if (!ED.level.nav()) ED.level.rclick(e); rdown = null; return; } const h = pick(e); emit('contextmenu', { e, hit: h, ground: groundPoint(e) }); } rdown = null; });
  window.addEventListener('pointerup', () => { if (!tctl.dragging) orbit.enabled = true; });
  tctl = new TransformControls(camera, renderer.domElement); tctl.setSize(0.9); scene.add(tctl.getHelper()); applySnap();
  tctl.addEventListener('dragging-changed', (e) => { orbit.enabled = !e.value; if (tctl.object && tctl.object.userData.ref) { if (!e.value) refGizmoEnd(); return; } if (ME.editing()) { if (e.value) ME.gizmoStart(); else ME.gizmoEnd(); return; } if (e.value) gizmoStart(); else gizmoEnd(); });
  tctl.addEventListener('objectChange', () => { if (refGizmo()) return; ME.editing() ? ME.gizmoMove() : gizmoMove(); });
  buildGrid(); window.addEventListener('resize', resize); new ResizeObserver(resize).observe(container); resize();
  const el = renderer.domElement; let down = null, painting = false;
  el.addEventListener('pointerdown', (e) => { if (ED.level) { if (e.button === 0 && !e.altKey && !ED.level.nav()) { ED.level.down(e); el.setPointerCapture(e.pointerId); } return; } if (e.button !== 0 || e.altKey) return; down = [e.clientX, e.clientY];
    if (ED.paint) { const h = pick(e); if (h) { painting = true; pushUndo(); paintAt(h, e); el.setPointerCapture(e.pointerId); } } });
  el.addEventListener('pointermove', (e) => { if (ED.level) { ED.level.move(e); return; } const hp = ED.paint ? pick(e) : null; if (painting && hp) paintAt(hp, e); if (ED.paint) paintPreview(hp); emit('hover', hp); });
  el.addEventListener('pointerleave', () => { if (ED.level) ED.level.leave(); paintPreview(null); });
  el.addEventListener('pointerup', (e) => { if (ED.level) { if (e.button === 0) ED.level.up(e); return; } if (painting) { painting = false; lastPaint = null; commitPaint(); return; }
    if (e.button === 0 && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 4 && !tctl.dragging && !ED.paint) clickSelect(e); down = null; });
  el.addEventListener('dblclick', (e) => { if (ED.level || ED.paint || ME.editing()) return; const h = pick(e); if (!h) return; if (ED.pick === 'group') { setSelection([h.part.id]); emit('toast', 'Editing a single part - click again to select its whole group'); } else if (h.part.group) { setSelection(groupMembers(h.part.group)); emit('toast', 'Selected the whole group (' + (ED.piece.groups[h.part.group]?.name || 'prefab') + ')'); } });
  el.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; dragHover(e); });
  el.addEventListener('dragleave', () => dragHover(null));
  el.addEventListener('drop', onDrop);
  initNavGizmo(container); scene.add(REFG);
  // render on demand (keeps the fans quiet): full rate only while you interact, ~30 fps while animated shaders / animations are on screen, otherwise 2 fps
  const markInput = () => { RENDER.input = performance.now(); };
  for (const ev of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'resize', 'dragover', 'drop']) window.addEventListener(ev, markInput, { passive: true, capture: true });
  orbit.addEventListener('change', invalidate); tctl.addEventListener('change', invalidate);
  (function loop() { requestAnimationFrame(loop); const now = performance.now(); const t = tickTime(); for (const f of FRAME_HOOKS) { try { f(t); } catch (e) { console.error(e); } } orbit.update();
    const busy = RENDER.dirty || now - RENDER.input < 600 || XF || gStart; const live = RENDER.live > 0 || RENDER.anim;
    const gap = busy ? 14 : live ? (document.hasFocus() ? 33 : 100) : 500; if (now - RENDER.last < gap) return;
    RENDER.last = now; RENDER.dirty = false; updateNavGizmo(); updateRefs(); renderer.render(scene, camera); })();
}
export function resize() { const dock = dom && dom.querySelector('.dock.open'); const w = dom.clientWidth, h = dom.clientHeight - (dock ? dock.offsetHeight : 0); if (!w || !h) return; renderer.setSize(w, h); persp.aspect = w / h; persp.updateProjectionMatrix(); const s = ortho.top; ortho.left = -s * w / h; ortho.right = s * w / h; ortho.updateProjectionMatrix(); }
export function setOrtho(on) {
  const tgt = orbit.target.clone(); const dir = camera.position.clone().sub(tgt);
  if (on) { ortho.position.copy(tgt).add(dir.normalize().multiplyScalar(60)); const d = persp.position.distanceTo(tgt); ortho.top = d * 0.36; ortho.bottom = -ortho.top; camera = ortho; resize(); }
  else { persp.position.copy(tgt).add(dir.normalize().multiplyScalar(Math.max(4, (ortho.top / 0.36)))); camera = persp; }
  orbit.object = camera; tctl.camera = camera; orbit.update(); emit('view', on);
}
export const isOrtho = () => camera === ortho;
export function viewPreset(k) { // 1 front, 3 right, 7 top, 9 iso (2.5D iso)
  const t = orbit.target, d = camera === ortho ? 60 : Math.max(6, camera.position.distanceTo(t));
  const dirs = { 1: [0, 0, 1], 3: [1, 0, 0], 7: [0, 1, 0.0001], 9: [Math.SQRT1_2 * Math.cos(rad(33)), Math.sin(rad(33)), Math.SQRT1_2 * Math.cos(rad(33))], '-1': [0, 0, -1], '-3': [-1, 0, 0] };
  const v = new THREE.Vector3(...dirs[k]).normalize(); camera.position.copy(t).addScaledVector(v, d); camera.lookAt(t); orbit.update();
}
export function frameSelection() {
  const box = new THREE.Box3(); const ids = ED.sel.size ? [...ED.sel] : ED.piece.parts.map(p => p.id);
  ids.forEach(id => { const m = meshes.get(id); if (m) box.expandByObject(m); }); frameBox(box); }
export function frameBox(box) { if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() * 0.6 + 0.5; const dir = camera.position.clone().sub(orbit.target).normalize();
  orbit.target.copy(c); if (camera === ortho) { ortho.top = r * 0.9; ortho.bottom = -ortho.top; resize(); camera.position.copy(c).addScaledVector(dir, 60); } else camera.position.copy(c).addScaledVector(dir, r / Math.tan(rad(20))); orbit.update();
}
export function buildGrid() {
  if (gridObj) scene.remove(gridObj); gridObj = new THREE.Group(); const { cell, centered } = ED.grid; const N = 8; const off = centered ? cell / 2 : 0;
  const major = [], minor = [];
  for (let i = -N; i <= N; i++) { const a = i * cell + off; major.push(a, 0, -N * cell + off, a, 0, N * cell + off, -N * cell + off, 0, a, N * cell + off, 0, a); }
  for (let x = -N * cell; x <= N * cell; x += 0.5) { const a = x + off; if (Math.abs(((a - off) / cell) % 1) < 1e-6) continue; minor.push(a, 0, -N * cell + off, a, 0, N * cell + off, -N * cell + off, 0, a, N * cell + off, 0, a); }
  const L = (arr, c, o) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })); };
  gridObj.add(L(minor, '#555555', 0.5), L(major, '#6e6e6e', 0.9));
  const h = cell / 2; const sq = [-h, 0, -h, h, 0, -h, h, 0, -h, h, 0, h, h, 0, h, -h, 0, h, -h, 0, h, -h, 0, -h].map((v, i) => i % 3 === 1 ? 0.002 : v + (centered ? 0 : (i % 3 === 0 || i % 3 === 2 ? h : 0)));
  gridObj.add(L(sq, '#56a3c1', 0.95));
  const ax = L([0, 0.003, 0, 1.5, 0.003, 0, 0, 0.003, 0, 0, 0.003, 1.5], '#ff6a5a', 0.9); ax.geometry.setAttribute('color', new THREE.Float32BufferAttribute([1, .3, .3, 1, .3, .3, .3, .5, 1, .3, .5, 1], 3)); ax.material.vertexColors = true; ax.material.color.set('#fff'); gridObj.add(ax);
  gridObj.visible = ED.showGrid; scene.add(gridObj);
}
export const setGridVisible = (v) => { ED.showGrid = v; if (gridObj) gridObj.visible = v; };

// ---------- piece <-> scene ----------
export function loadPiece(piece) { ME.exit(); REFSEL = null; ED.piece = piece; piece.groups = piece.groups || {}; ED.sel.clear(); setBakePreview(null); rebuildAll(); undo.length = 0; redo.length = 0; emit('selection'); emit('piece'); }
export function rebuildAll() { for (const m of meshes.values()) { root.remove(m); m.geometry.dispose(); } meshes.clear(); if (!ED.piece) return; ED.piece.parts.forEach(p => addMesh(p)); refreshHelpers(); buildRefs(); countLive(); }
function addMesh(part) { const m = buildPartMesh(part); m.visible = !part.hidden; applyShading(m); root.add(m); meshes.set(part.id, m); return m; }
// viewport shading: textured (default), solid (grey clay with the baked face shading) or wireframe (polygon outlines, see-through)
const SOLID = new THREE.MeshBasicMaterial({ color: '#c4c4c4', vertexColors: true }); const HIDDEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
function applyShading(m) { if (ED.shading === 'textured' || ED.shading === 'mask') return; m.userData.texMats = m.material; m.material = m.material.map(() => ED.shading === 'solid' ? SOLID : HIDDEN);
  if (ED.shading === 'wire' || ED.shading === 'solid') { const lines = new THREE.LineSegments(wireGeometry(m), new THREE.LineBasicMaterial({ color: ED.shading === 'wire' ? '#d8d8d8' : '#2a2a2a', transparent: true, opacity: ED.shading === 'wire' ? 0.9 : 0.35 })); lines.raycast = () => {}; m.add(lines); } }
// wireframe: 'quads' = the real polygon edges (quads / n-gons, like Blender), 'tris' = every triangle Godot draws
function wireGeometry(m) { if (ED.wire === 'tris') return new THREE.WireframeGeometry(m.geometry);
  const part = ED.piece && ED.piece.parts.find(p => p.id === m.userData.partId); if (!part || part.shape === 'mesh') return new THREE.EdgesGeometry(m.geometry, 1);
  const seen = new Set(), pos = []; const k = (v) => v.x.toFixed(4) + ',' + v.y.toFixed(4) + ',' + v.z.toFixed(4); const hideOn = ED.editId === part.id;
  for (const f of buildFaces(part.shape, part.p)) { if (hideOn && f.hid) continue; f.v.forEach((a, i) => { const b = f.v[(i + 1) % f.v.length]; const ka = k(a), kb = k(b); const key = ka < kb ? ka + '|' + kb : kb + '|' + ka; if (seen.has(key)) return; seen.add(key); pos.push(a.x, a.y, a.z, b.x, b.y, b.z); }); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g; }
export function setWireMode(w) { ED.wire = w; rebuildAll(); if (ME.editing()) ME.refresh(); emit('shading', ED.shading); }
export function setShading(mode) { ED.shading = mode; rebuildAll(); if (ME.editing()) ME.refresh(); emit('shading', mode); }
export function setLevelHook(h) { ED.level = h; if (!h && orbit) { orbit.mouseButtons.LEFT = THREE.MOUSE.ROTATE; orbit.mouseButtons.RIGHT = THREE.MOUSE.PAN; } invalidate(); }
export const ctx = () => ({ scene, camera, renderer, orbit, tctl, pivot, meshes, root });
// rebuild one part's mesh without touching selection boxes / gizmo (used while editing vertices)
export function rebuildMeshOnly(part) { const old = meshes.get(part.id); if (old) { root.remove(old); old.geometry.dispose(); } addMesh(part); }
let boxSel = null;
export function startBoxSelect() { if (boxSel) return; boxSel = { start: null, el: document.createElement('div') }; boxSel.el.className = 'boxsel'; dom.appendChild(boxSel.el); emit('status', 'Box select: drag a rectangle (Shift = add) · Esc cancel'); }
export function cancelBoxSelect() { if (boxSel) { boxSel.el.remove(); boxSel = null; orbit.enabled = true; emit('status', null); } }
export function rebuildPart(part) { const old = meshes.get(part.id); if (old) { root.remove(old); old.geometry.dispose(); } addMesh(part); refreshHelpers(); countLive(); }
export function refreshMaterials(part) { const m = meshes.get(part.id); if (m) m.material.forEach(mm => setMatHSV(mm, part.mat)); }
function refreshHelpers() { for (const h of helpers.values()) scene.remove(h); helpers.clear(); if (ME.editing()) { ME.refresh(); return; }
  for (const id of ED.sel) { const m = meshes.get(id); if (!m) continue; const b = new THREE.BoxHelper(m, ED.sel.size > 1 ? '#3d7f99' : '#6fc3e3'); b.material.depthTest = false; b.renderOrder = 10; scene.add(b); helpers.set(id, b); }
  attachGizmo(); }
export const partById = (id) => ED.piece.parts.find(p => p.id === id);
export const selectedParts = () => [...ED.sel].map(partById).filter(Boolean);
export function setSelection(ids, additive = false) { if (ids.length && REFSEL) { REFSEL = null; emit('refsel', null); } if (!additive) ED.sel.clear(); ids.forEach(id => ED.sel.add(id)); if (ids.length) ED.lastSel = ids[ids.length - 1]; refreshHelpers(); emit('selection'); }
// select every visible part that uses the same texture (and the same shader) as the given part
export function selectSimilar(kind = 'texture') { const ref = partById(ED.lastSel) || selectedParts()[0]; if (!ref) { emit('toast', 'Select a part first'); return; }
  const same = (p) => kind === 'shader' ? (effectiveShader(p) || {}).id === (effectiveShader(ref) || {}).id && !!effectiveShader(ref) : kind === 'top' ? (p.cap || null) === (ref.cap || null) : p.mat && ref.mat && p.mat.tex === ref.mat.tex && p.shape !== 'mesh';
  const ids = ED.piece.parts.filter(p => !p.hidden && same(p)).map(p => p.id); setSelection(ids); emit('toast', `${ids.length} parts with the same ${kind === 'shader' ? 'shader' : 'texture'}`); }
export function groupMembers(gid) { return ED.piece.parts.filter(p => p.group === gid).map(p => p.id); }
function clickSelect(e) { if (ME.editing()) return ME.click(e); const h = pick(e);
  if (!h && ED.refsOn) { const r = pickRef(e); if (r) { selectRef(r); return; } } if (REFSEL) selectRef(null);
  if (!h) { if (!e.shiftKey) setSelection([]); return; }
  const ids = ED.pick === 'group' && h.part.group && !(ED.sel.size === 1 && ED.sel.has(h.part.id)) ? groupMembers(h.part.group) : [h.part.id];
  if (e.shiftKey) { const all = ids.every(i => ED.sel.has(i)); if (all) { ids.forEach(i => ED.sel.delete(i)); setSelection([], true); } else setSelection(ids, true); }
  else setSelection(ids); }
function ndc(e) { const r = renderer.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
function pick(e) { raycaster.setFromCamera(ndc(e), camera); const hits = raycaster.intersectObjects([...meshes.values()].filter(m => m.visible), false);
  if (!hits.length) return null; const h = hits[0]; return { ...h, part: partById(h.object.userData.partId) }; }
function groundPoint(e) { raycaster.setFromCamera(ndc(e), camera); const p = new THREE.Vector3(); return raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : new THREE.Vector3(); }

// ---------- gizmo (move / rotate / scale) ----------
let gStart = null;
function attachGizmo() { if (ME.editing()) return ME.attachGizmo();
  const parts = selectedParts(); if (!parts.length && REFSEL && refMeshes.has(REFSEL)) { const m = refMeshes.get(REFSEL); tctl.attach(m); tctl.setMode(ED.mode === 'rotate' ? 'translate' : ED.mode); return; }
  if (!parts.length || ED.paint) { tctl.detach(); return; }
  const box = new THREE.Box3(); parts.forEach(p => { const m = meshes.get(p.id); if (m) box.expandByObject(m); });
  if (parts.length === 1) { const M = poseOf(parts[0]); M.decompose(pivot.position, pivot.quaternion, pivot.scale); }
  else { box.getCenter(pivot.position); pivot.position.y = box.min.y; pivot.quaternion.identity(); }
  pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld(); tctl.attach(pivot); tctl.setMode(parts.length > 1 && ED.mode === 'scale' ? 'translate' : ED.mode);
  tctl.setSpace(parts.length === 1 ? 'local' : 'world');
}
export function setMode(m) { ED.mode = m; attachGizmo(); emit('mode', m); }
export function setSnap(s) { ED.snap = s; applySnap(); }
// snapping: a master switch + separate switches for move / rotate / scale (gizmo and G/R/S). Holding Ctrl while transforming inverts it.
export function setSnapOptions(o) { Object.assign(ED, o); applySnap(); emit('snap'); }
function applySnap() { if (!tctl) return; tctl.setTranslationSnap(ED.snapOn && ED.snapMove && ED.snap ? ED.snap : null); tctl.setRotationSnap(ED.snapOn && ED.snapRotate ? rad(ED.rotSnap) : null); tctl.setScaleSnap(ED.snapOn && ED.snapScale && ED.scaleSnapMode === 'factor' ? ED.scaleSnap : null); }
function gizmoStart() { pushUndo(); pivot.updateMatrixWorld(); gStart = { inv: pivot.matrixWorld.clone().invert(), scale: pivot.scale.clone(), parts: selectedParts().map(p => ({ p, M: poseOf(p), P: JSON.parse(JSON.stringify(p.p)) })) }; }
function gizmoMove() {
  if (!gStart) return; pivot.updateMatrixWorld();
  if (false) { const s = pivot.scale; const { p, P } = gStart.parts[0];
    for (const k of ['w', 'h', 'd']) if (k in P) p.p[k] = Math.max(0.01, +(P[k] * (k === 'w' ? s.x : k === 'h' ? s.y : s.z)).toFixed(3));
    for (const k of ['r', 'rTop']) if (k in P) p.p[k] = Math.max(0, +(P[k] * Math.max(s.x, s.z)).toFixed(3));
    if (p.shape === 'cyl' && 'h' in P) p.p.h = Math.max(0.01, +(P.h * s.y).toFixed(3));
    if (p.shape === 'poly') p.p.faces = P.faces.map(f => ({ ...f, v: f.v.map(([x, y, z]) => [+(x * s.x).toFixed(4), +(y * s.y).toFixed(4), +(z * s.z).toFixed(4)]) }));
    if (p.shape === 'mesh') p.p.scale = +(P.scale * Math.max(s.x, s.y, s.z)).toFixed(4);
    const m = meshes.get(p.id); m.scale.set(1, 1, 1); m.matrix.copy(gStart.parts[0].M).multiply(new THREE.Matrix4().makeScale(s.x / 1, s.y / 1, s.z / 1)); return; }
  const delta = pivot.matrixWorld.clone().multiply(gStart.inv);
  const akind = XF ? XF.kind : tctl.mode;
  for (const { p, M } of gStart.parts) { const N = delta.clone().multiply(M); if (POSE && POSE.active() && POSE.write(p, N, akind)) { const m = meshes.get(p.id); if (m) m.matrix.copy(N); continue; }
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); N.decompose(pos, q, sc);
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); p.pos = [pos.x, pos.y, pos.z].map(v => +v.toFixed(4)); p.rot = [e.x, e.y, e.z].map(v => +deg(v).toFixed(3));
    let ns = [sc.x, sc.y, sc.z].map(v => +Math.max(0.001, v).toFixed(4)); if (scaleSnapping()) ns = snapScaleArr(p, ns); if (ns.some(v => Math.abs(v - 1) > 1e-4)) p.scl = ns; else delete p.scl;
    const m = meshes.get(p.id); if (scaleSnapping()) N.compose(pos, q, new THREE.Vector3(...ns)); m.matrix.copy(N); }
  for (const h of helpers.values()) h.update();
}
// scale snapping: 'abs' = the part's own scale lands on steps (×1.1, ×1.2 …, never 0), 'size' = its size in metres lands on the grid step, 'factor' = the change is stepped (old behaviour)
function scaleSnapping() { if (XF) return XF.kind === 'scale' && xfSnapOn('scale') && ED.scaleSnapMode !== 'factor'; return tctl && tctl.mode === 'scale' && tctl.dragging && ED.snapOn && ED.snapScale && ED.scaleSnapMode !== 'factor'; }
function snapScaleArr(p, ns) { const m = meshes.get(p.id); const st = ED.scaleSnap || 0.1;
  if (ED.scaleSnapMode === 'size' && m && m.geometry) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox; const g = ED.snap || 0.0625; const L = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z];
    return ns.map((v, i) => L[i] < 1e-5 ? v : +(Math.max(g, Math.round(v * L[i] / g) * g) / L[i]).toFixed(4)); }
  return ns.map(v => +Math.max(st, Math.round(v / st) * st).toFixed(4)); }
function gizmoEnd() { if (!gStart) return; const moved = gStart.parts;
  // move group anchors with their parts (needed for variants)
  const delta = pivot.matrixWorld.clone().multiply(gStart.inv); const gids = new Set(moved.map(x => x.p.group).filter(Boolean));
  if (tctl.mode !== 'scale' && !(POSE && POSE.active() && POSE.keying())) for (const gid of gids) { const g = ED.piece.groups[gid]; if (!g) continue; const A = new THREE.Matrix4().compose(new THREE.Vector3(...g.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rad(g.rotY || 0), 0)), new THREE.Vector3(1, 1, 1));
    const N = delta.clone().multiply(A); const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); N.decompose(pos, q, s); g.pos = [pos.x, pos.y, pos.z]; g.rotY = deg(new THREE.Euler().setFromQuaternion(q, 'YXZ').y); }
  gStart = null; moved.forEach(({ p }) => rebuildPart(p)); emit('changed'); emit('selection'); }

// ---------- undo ----------
const undo = [], redo = [];
const snap = () => JSON.stringify({ parts: ED.piece.parts, groups: ED.piece.groups, anims: ED.piece.anims || null });
export function pushUndo() { if (!ED.piece) return; undo.push(snap()); if (undo.length > 80) undo.shift(); redo.length = 0; }
function restore(s) { const o = JSON.parse(s); ED.piece.parts = o.parts; ED.piece.groups = o.groups; if (o.anims) ED.piece.anims = o.anims; else delete ED.piece.anims; ED.sel.forEach(id => { if (!partById(id)) ED.sel.delete(id); }); PAINT.clear(); if (ME.editing()) ME.reload(); rebuildAll(); emit('selection'); emit('changed'); emit('editsel'); emit('undo'); }
export function doUndo() { if (!undo.length) return; ME.clearLast(); redo.push(snap()); restore(undo.pop()); }
export function doRedo() { if (!redo.length) return; ME.clearLast(); undo.push(snap()); restore(redo.pop()); }

// ---------- editing ops ----------
export function addPart(shape, at) { pushUndo(); const p = { id: uid(), shape, p: { ...SHAPES[shape].params }, pos: at || [0, 0, 0], rot: [0, 0, 0], mat: { tex: 'stone_l', h: 0, s: 0, v: 0, map: 'auto' }, cap: null, name: SHAPES[shape].label, tags: [] };
  ED.piece.parts.push(p); addMesh(p); setSelection([p.id]); emit('changed'); return p; }
export function instancePrefab(pf, pos = [0, 0, 0], rotY = 0, opts = {}) {
  if (!opts.noUndo) pushUndo(); const gid = uid(); const A = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rad(rotY), 0)), new THREE.Vector3(1, 1, 1));
  const ids = []; const single = pf.parts.length === 1 && !opts.forceGroup;
  for (const d of pf.parts) { const M = A.clone().multiply(partMatrix({ pos: d.pos, rot: d.rot })); const P = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); M.decompose(P, q, s);
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); const part = JSON.parse(JSON.stringify(d)); part.id = uid(); part.pos = [P.x, P.y, P.z].map(v => +v.toFixed(4)); part.rot = [e.x, e.y, e.z].map(v => +deg(v).toFixed(3));
    if (!single) part.group = gid; delete part.paint; ED.piece.parts.push(part); if (!opts.noMesh) addMesh(part); ids.push(part.id); }
  if (!single) ED.piece.groups[gid] = { prefab: pf.id, name: pf.name, cat: pf.cat, pos, rotY, optional: !!pf.optional };
  if (!opts.noMesh) { setSelection(ids); emit('changed'); } return { gid, ids };
}
export function deleteSelection() { if (!ED.sel.size) return; pushUndo(); const ids = new Set(ED.sel); ED.piece.parts = ED.piece.parts.filter(p => !ids.has(p.id)); ids.forEach(id => PAINT.delete(id));
  for (const gid of Object.keys(ED.piece.groups)) if (!ED.piece.parts.some(p => p.group === gid)) delete ED.piece.groups[gid]; ED.sel.clear(); rebuildAll(); emit('selection'); emit('changed'); }
export function duplicateSelection(offset = [ED.grid.cell / 4, 0, 0]) { const parts = selectedParts(); if (!parts.length) return; pushUndo(); const map = {}; const ids = [];
  for (const p of parts) { const c = JSON.parse(JSON.stringify(p)); c.id = uid(); c.pos = c.pos.map((v, i) => +(v + offset[i]).toFixed(4));
    if (c.group) { if (!map[c.group]) { map[c.group] = uid(); const g = ED.piece.groups[c.group]; if (g) ED.piece.groups[map[c.group]] = { ...g, pos: g.pos.map((v, i) => v + offset[i]) }; } c.group = map[c.group]; }
    const pe = PAINT.get(p.id); if (pe) c.paint = { sig: pe.sig, W: pe.W, png: pe.canvas.toDataURL() };
    ED.piece.parts.push(c); addMesh(c); ids.push(c.id); }
  setSelection(ids); emit('changed'); }
export function mirrorSelection(axis = 0) { const parts = selectedParts(); if (!parts.length) return; pushUndo();
  for (const p of parts) { p.pos[axis] = -p.pos[axis]; if (axis === 0) { p.rot[1] = -p.rot[1]; p.rot[2] = -p.rot[2]; } else { p.rot[1] = 180 - p.rot[1]; p.rot[0] = -p.rot[0]; } rebuildPart(p); }
  for (const gid of new Set(parts.map(p => p.group).filter(Boolean))) { const g = ED.piece.groups[gid]; if (g) { g.pos[axis] = -g.pos[axis]; g.rotY = axis === 0 ? -g.rotY : 180 - g.rotY; } }
  emit('changed'); emit('selection'); }
export function groupSelection() { const parts = selectedParts(); if (parts.length < 2) return; pushUndo(); const gid = uid(); const b = new THREE.Box3(); parts.forEach(p => b.expandByObject(meshes.get(p.id)));
  const c = b.getCenter(new THREE.Vector3()); parts.forEach(p => p.group = gid); ED.piece.groups[gid] = { prefab: null, name: 'Group', cat: 'custom', pos: [c.x, b.min.y, c.z], rotY: 0 }; emit('changed'); emit('selection'); }
export function ungroupSelection() { const parts = selectedParts(); if (!parts.length) return; pushUndo(); parts.forEach(p => delete p.group);
  for (const gid of Object.keys(ED.piece.groups)) if (!ED.piece.parts.some(p => p.group === gid)) delete ED.piece.groups[gid]; emit('changed'); emit('selection'); }
export function applyShader(shId, ids) { pushUndo(); for (const id of ids) { const p = partById(id); if (!p || p.shape === 'mesh') continue; if (shId) p.mat.shader = shId; else delete p.mat.shader; rebuildPart(p); } emit('changed'); emit('selection'); }
export function refreshShader(shId) { if (!ED.piece) return; for (const p of ED.piece.parts) if (!shId || (effectiveShader(p) || {}).id === shId || (capShader(p) || {}).id === shId) rebuildPart(p); }
export function applyTexture(texId, ids, slot = 'main') { pushUndo(); for (const id of ids) { const p = partById(id); if (!p || (p.shape === 'mesh' && (slot === 'cap' || !isKitAsset(p)))) continue; if (TEX[texId]?.category === 'Car paint' && isKitAsset(p) && p.name !== 'car paint') continue; if (slot === 'cap') p.cap = texId; else p.mat.tex = texId; rebuildPart(p); } emit('changed'); emit('selection'); }
// prefab -> local parts relative to an anchor (used by "save selection as prefab")
export function selectionAsPrefabParts() { const parts = selectedParts(); if (!parts.length) return null; const b = new THREE.Box3(); parts.forEach(p => b.expandByObject(meshes.get(p.id)));
  const c = b.getCenter(new THREE.Vector3()); return parts.map(p => { const d = JSON.parse(JSON.stringify(p)); delete d.id; delete d.group; delete d.paint; d.pos = [p.pos[0] - c.x, p.pos[1] - b.min.y, p.pos[2] - c.z]; return d; }); }

// ---------- drag & drop from the libraries ----------
let dragBox = null;
function dragHover(e) { if (dragBox) { scene.remove(dragBox); dragBox = null; } if (!e) { emit('status', null); return; }
  const types = [...e.dataTransfer.types]; const isSh = types.includes('text/whisk-shader'); if (!types.includes('text/whisk-tex') && !isSh) return; const h = pick(e);
  if (!h) { emit('status', isSh ? 'Drop the shader onto a part' : 'Drop the texture onto a part'); return; } const ids = e.shiftKey && h.part.group ? groupMembers(h.part.group) : [h.part.id];
  const b = new THREE.Box3(); ids.forEach(id => { const m = meshes.get(id); if (m) b.expandByObject(m); }); dragBox = new THREE.Box3Helper(b, 0xffa040); dragBox.material.depthTest = false; dragBox.renderOrder = 20; scene.add(dragBox);
  emit('status', `Release to apply to “${h.part.name || 'part'}”${ids.length > 1 ? ' and its group' : ''} · Shift = whole group · Alt = top faces only`); }
function onDrop(e) { e.preventDefault(); dragHover(null); if (ED.level) return; const tex = e.dataTransfer.getData('text/whisk-tex'), pf = e.dataTransfer.getData('text/whisk-prefab'), shd = e.dataTransfer.getData('text/whisk-shader'); const h = pick(e);
  if (shd) { if (!h) { emit('toast', 'Drop the shader onto a part'); return; } if (h.part.shape === 'mesh') { emit('toast', 'Imported meshes keep their own material - shaders work on Whisk shapes'); return; }
    let ids = [h.part.id]; if (e.shiftKey && h.part.group) ids = groupMembers(h.part.group); else if (ED.sel.has(h.part.id) && ED.sel.size > 1) ids = [...ED.sel];
    applyShader(shd, ids); emit('toast', `Shader "${shaderById(shd)?.name || shd}" on ${ids.length} part${ids.length > 1 ? 's' : ''}`); return; }
  if (tex) { if (!h) { emit('toast', 'Drop the texture onto a part'); return; }
    let ids = [h.part.id]; if (e.shiftKey && h.part.group) ids = groupMembers(h.part.group); else if (ED.sel.has(h.part.id) && ED.sel.size > 1) ids = [...ED.sel];
    const fi = h.object.geometry.userData.faceOfVertex[h.face.a]; const role = buildFaces(h.part.shape, h.part.p)[fi]?.role;
    applyTexture(tex, ids, (e.altKey || (role === 'top' && h.part.cap)) ? 'cap' : 'main');
    emit('toast', `Applied "${TEX[tex]?.name || tex}" to ${ids.length} part${ids.length > 1 ? 's' : ''}${e.altKey ? ' (top faces)' : ''}`); return; }
  if (pf) { const pref = prefabById(pf); if (!pref) return; placePrefabAt(pref, h, e); } }
export function placePrefabAt(pref, h, e) {
  const snap = (v, s) => s ? Math.round(v / s) * s : v; let pos, rotY = 0;
  const facade = !/Bodies|Grid tiles|Props|Roof/.test(pref.cat);
  if (h) { const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    if (Math.abs(n.y) < 0.5 && facade) { rotY = Math.round(deg(Math.atan2(n.x, n.z)) / 15) * 15; const t = new THREE.Vector3(Math.cos(rad(rotY)), 0, -Math.sin(rad(rotY)));
      const p = h.point.clone(); const along = snap(p.dot(t), ED.snap); const base = p.clone().sub(t.clone().multiplyScalar(p.dot(t))).add(t.clone().multiplyScalar(along)); base.y = snap(p.y - 0.2, ED.snap);
      pos = [base.x, base.y, base.z]; }
    else pos = [snap(h.point.x, ED.snap), h.point.y, snap(h.point.z, ED.snap)]; }
  else { const g = e ? groundPoint(e) : new THREE.Vector3(); const big = /Bodies|Grid tiles/.test(pref.cat); const s = big ? ED.grid.cell / (ED.grid.cell >= 4 ? 2 : 1) : ED.snap; pos = [snap(g.x, s), 0, snap(g.z, s)]; }
  instancePrefab(pref, pos.map(v => +v.toFixed(4)), rotY);
}

// ---------- texture paint ----------
// brush footprint: shape + size (1..8) -> list of [dx, dy] texel offsets (pixel-perfect, centred on the texel under the cursor)
const STAR = (() => { const P = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.45 : 1; P.push([Math.cos(a) * r, Math.sin(a) * r]); } return P; })();
const inPoly2 = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
export function brushOffsets(shape = 'square', size = 1) { const r = size - 1, out = []; if (r <= 0) return [[0, 0]]; const R = r + 0.5;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = dx / R, y = dy / R; let on;
    switch (shape) { case 'circle': on = dx * dx + dy * dy <= R * R - 0.3; break; case 'diamond': on = Math.abs(dx) + Math.abs(dy) <= r; break;
      case 'cross': on = dx === 0 || dy === 0; break; case 'tri': on = inPoly2(x, y, [[0, -1.05], [1.05, 0.95], [-1.05, 0.95]]); break; case 'star': on = inPoly2(x, y, STAR); break; default: on = true; }
    if (on) out.push([dx, dy]); } return out.length ? out : [[0, 0]]; }
// texel of the paint layer under a hit: { pe, uw, fi, rect, x, y, x0, y0, x1, y1 }
function paintTexel(h, create) { const part = h.part; if (!h.uv1 || part.shape === 'mesh') return null; const uw = h.object.userData.uw; const pe = paintEntry(part, uw, create); if (!pe && create) return null;
  const W = uw.W; const fi = h.object.geometry.userData.faceOfVertex[h.face.a]; const rect = uw.faces[fi]; const x0 = rect.rect[0] + 1, y0 = rect.rect[1] + 1;
  const x = Math.min(x0 + rect.g.nu - 1, Math.max(x0, Math.floor(h.uv1.x * W))), y = Math.min(y0 + rect.g.nv - 1, Math.max(y0, Math.floor((1 - h.uv1.y) * W)));
  return { pe, uw, fi, rect, W, x, y, x0, y0, x1: x0 + rect.g.nu - 1, y1: y0 + rect.g.nv - 1 }; }
let lastPaint = null;
function paintAt(h, e) {
  const part = h.part; if (!h.uv1 || part.shape === 'mesh') { if (part.shape === 'mesh') emit('toast', 'Imported meshes cannot be painted - paint on Whisk parts'); return; }
  const T = paintTexel(h, true); if (!T) return; const { pe, uw, fi, rect, W, x, y } = T;
  const mats = h.object.material; mats.forEach(m => { if (m.userData.u) { m.userData.u.uPaint.value = pe.tex; m.userData.u.uHasPaint.value = 1; } });
  const { tool, size, color } = ED.brush;
  if (tool === 'pick') { const ff = buildFaces(part.shape, part.p)[fi]; const fm = faceMaterial(part, ff.role, ff); const D = pe.img.data, q = (y * W + x) * 4; let c;
    if (D[q + 3] > 1) c = [D[q], D[q + 1], D[q + 2]]; else { const p = rect.g; const u = (x - T.x0 + .5), v = (y - T.y0 + .5);
      const uu = p.mode === 'fit' ? p.umin + u / p.nu * p.du : p.u0 + u / p.p, ww = p.mode === 'fit' ? p.wmax - v / p.nv * p.dw : p.w1 - v / p.p;
      const ppm = fm.te.w / fm.te.tile; const tx = p.mode === 'fit' ? Math.min(fm.te.w - 1, Math.floor((uu - p.umin) / p.du * fm.te.w)) : ((Math.floor(uu * ppm) % fm.te.w) + fm.te.w) % fm.te.w;
      const ty = p.mode === 'fit' ? Math.min(fm.te.h - 1, Math.floor((p.wmax - ww) / p.dw * fm.te.h)) : fm.te.h - 1 - (((Math.floor(ww * ppm) % fm.te.h) + fm.te.h) % fm.te.h);
      const TD = fm.te.data.data, k = (ty * fm.te.w + tx) * 4; c = [TD[k], TD[k + 1], TD[k + 2]]; }
    ED.brush.color = '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); ED.brush.cut = false; emit('brush'); return; }
  const [cr, cg, cb] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)); const D = pe.img.data; const cut = !!ED.brush.cut && tool !== 'erase';
  const set = (xx, yy) => { if (xx < T.x0 || yy < T.y0 || xx > T.x1 || yy > T.y1) return; const q = (yy * W + xx) * 4;
    if (tool === 'erase') D[q + 3] = 0; else if (cut) { D[q] = D[q + 1] = D[q + 2] = 0; D[q + 3] = 1; } else { D[q] = cr; D[q + 1] = cg; D[q + 2] = cb; D[q + 3] = 255; } };
  if (tool === 'fill') { for (let yy = T.y0; yy <= T.y1; yy++) for (let xx = T.x0; xx <= T.x1; xx++) set(xx, yy); }
  else { const offs = brushOffsets(ED.brush.shape, size); const dab = (cx, cy) => offs.forEach(([dx, dy]) => set(cx + dx, cy + dy));
    // continuous strokes: fill the gap since the last event when we stay on the same face
    if (e && e.type === 'pointermove' && lastPaint && lastPaint.part === part.id && lastPaint.fi === fi) { let x0 = lastPaint.x, y0 = lastPaint.y; const dx = Math.abs(x - x0), dy = -Math.abs(y - y0), sx = x0 < x ? 1 : -1, sy = y0 < y ? 1 : -1; let err = dx + dy;
      for (let g = 0; g < 4096; g++) { dab(x0, y0); if (x0 === x && y0 === y) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } } }
    else dab(x, y); }
  lastPaint = { part: part.id, fi, x, y };
  pe.ctx.putImageData(pe.img, 0, 0); pe.tex.needsUpdate = true; pe.dirty = part;
}
// pixel-exact preview of the texels the brush will paint (outline on the face)
let brushGhost = null;
function paintPreview(h) { if (brushGhost) { scene.remove(brushGhost); brushGhost.geometry.dispose(); brushGhost = null; } if (!h || !ED.paint || ED.brush.tool === 'pick') return;
  const T = paintTexel(h, false); if (!T) return; const g = T.rect.g; const M = h.object.matrix;
  const offs = ED.brush.tool === 'fill' ? (() => { const o = []; for (let yy = T.y0; yy <= T.y1; yy++) for (let xx = T.x0; xx <= T.x1; xx++) o.push([xx - T.x, yy - T.y]); return o; })() : brushOffsets(ED.brush.shape, ED.brush.size);
  const cell = new Set(); offs.forEach(([dx, dy]) => { const xx = T.x + dx, yy = T.y + dy; if (xx >= T.x0 && yy >= T.y0 && xx <= T.x1 && yy <= T.y1) cell.add(xx + ',' + yy); });
  const cu = (i) => g.mode === 'fit' ? g.umin + i / g.nu * g.du : g.u0 + i / g.p, cw = (j) => g.mode === 'fit' ? g.wmax - j / g.nv * g.dw : g.w1 - j / g.p;
  const P = (i, j) => g.t.clone().multiplyScalar(cu(i)).addScaledVector(g.b, cw(j)).addScaledVector(g.n, g.d + 0.004).applyMatrix4(M); const pts = [];
  for (const k of cell) { const [xx, yy] = k.split(',').map(Number); const i = xx - T.x0, j = yy - T.y0;
    if (!cell.has((xx) + ',' + (yy - 1))) pts.push(P(i, j), P(i + 1, j)); if (!cell.has(xx + ',' + (yy + 1))) pts.push(P(i, j + 1), P(i + 1, j + 1));
    if (!cell.has((xx - 1) + ',' + yy)) pts.push(P(i, j), P(i, j + 1)); if (!cell.has((xx + 1) + ',' + yy)) pts.push(P(i + 1, j), P(i + 1, j + 1)); }
  const geo = new THREE.BufferGeometry().setFromPoints(pts); brushGhost = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: ED.brush.tool === 'erase' ? 0xff5a50 : 0xffffff, depthTest: false, transparent: true, opacity: 0.95 }));
  brushGhost.renderOrder = 40; scene.add(brushGhost); }
function commitPaint() { for (const [id, pe] of PAINT) if (pe.dirty) { const part = partById(id); if (part) part.paint = { sig: pe.sig, W: pe.W, png: pe.canvas.toDataURL() }; pe.dirty = null; } emit('changed'); }
export function clearPaint(ids) { pushUndo(); ids.forEach(id => { PAINT.delete(id); const p = partById(id); if (p) { delete p.paint; rebuildPart(p); } }); emit('changed'); }
export function setPaintMode(on) { if (on) ME.exit(); ED.paint = on; if (!on) paintPreview(null); attachGizmo(); renderer.domElement.style.cursor = on ? 'crosshair' : ''; emit('paintmode', on); }

// ---------- bake preview ----------
let bakeObj = null;
export function setBakePreview(mesh) {
  if (bakeObj) { scene.remove(bakeObj); bakeObj = null; } ED.bakePreview = mesh;
  if (mesh) { const m = mesh.clone(); const raw = (x) => { const y = new THREE.MeshBasicMaterial({ map: x.map.clone(), alphaTest: x.alphaTest, side: x.side, transparent: x.transparent, depthWrite: x.depthWrite }); y.map.colorSpace = THREE.NoColorSpace; y.map.needsUpdate = true; return y; }; m.material = Array.isArray(mesh.material) ? mesh.material.map(raw) : raw(mesh.material); bakeObj = m; scene.add(m); }
  root.visible = !mesh; for (const h of helpers.values()) h.visible = !mesh; if (mesh) tctl.detach(); else attachGizmo(); emit('bakepreview', !!mesh);
}
// ---------- thumbnails ----------
let thumbR = null; const thumbCache = new Map();
export function thumbnail(parts, key, size = 112) {
  if (key && thumbCache.has(key)) return thumbCache.get(key);
  if (!thumbR) { thumbR = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, alpha: true }); thumbR.outputColorSpace = THREE.LinearSRGBColorSpace; }
  thumbR.setSize(size, size); const sc = new THREE.Scene(); const g = new THREE.Group(); sc.add(g);
  parts.forEach(p => { try { g.add(buildPartMesh({ id: 't', ...p, rot: p.rot || [0, 0, 0], pos: p.pos || [0, 0, 0] }, true)); } catch (e) { } });
  g.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(g); if (box.isEmpty()) return '';
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2 || 1;
  const cam = new THREE.OrthographicCamera(-r, r, r, -r, -100, 100); const dir = new THREE.Vector3(Math.SQRT1_2 * Math.cos(rad(33)), Math.sin(rad(33)), Math.SQRT1_2 * Math.cos(rad(33)));
  cam.position.copy(c).addScaledVector(dir, 20); cam.lookAt(c); thumbR.setClearColor(0x000000, 0); thumbR.render(sc, cam);
  const url = thumbR.domElement.toDataURL(); g.traverse(o => o.geometry && o.geometry.dispose()); if (key) thumbCache.set(key, url); return url;
}
export function setBackground(hex) { if (scene) scene.background = new THREE.Color(hex); }
// ---------- Blender-style G / R / S: the selection follows the mouse; X / Y / Z lock an axis (press again = the part's own axis),
// type a number for an exact value, Ctrl inverts snapping, click / Enter confirms, Esc / right-click cancels ----------
let XF = null; const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]; const AXC = [0xff5a50, 0x7ccf3c, 0x4f8cff];
export const xfActive = () => !!XF;
export function xfStart(kind, mouse) {
  if (XF) return false; const editing = ME.editing(); if (editing ? !ME.EM.sel.size : !ED.sel.size) { emit('toast', 'Select something first'); return false; }
  setMode(kind); if (!tctl.object) attachGizmo(); if (!tctl.object) return false; pivot.updateMatrixWorld();
  const api = editing ? { start: ME.gizmoStart, move: ME.gizmoMove, end: ME.gizmoEnd } : { start: gizmoStart, move: gizmoMove, end: gizmoEnd };
  tctl.mode = kind; api.start(); orbit.enabled = false;
  XF = { kind, api, P: pivot.position.clone(), Q: pivot.quaternion.clone(), S: pivot.scale.clone(), axis: -1, local: false, OQ: (editing && ME.normalOrientation()) || pivot.quaternion.clone(), editing, typed: '', mouse0: mouse ? [mouse.clientX, mouse.clientY] : null, last: mouse ? [mouse.clientX, mouse.clientY] : null, ctrl: false, line: null };
  xfStatus(); return true; }
function xfDir() { if (XF.axis < 0) return null; const d = AX[XF.axis].clone(); if (XF.local) d.applyQuaternion(XF.OQ); else if (XF.kind === 'scale' && !XF.editing) d.applyQuaternion(XF.Q); return d; }
function screenOf(p) { const r = renderer.domElement.getBoundingClientRect(); const v = p.clone().project(camera); return [(v.x + 1) / 2 * r.width + r.left, (1 - v.y) / 2 * r.height + r.top]; }
function rayAt(x, y) { const r = renderer.domElement.getBoundingClientRect(); raycaster.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera); return raycaster.ray.clone(); }
function xfMove(e) { if (!XF) return; if (!XF.mouse0) XF.mouse0 = [e.clientX, e.clientY]; XF.last = [e.clientX, e.clientY]; XF.ctrl = e.ctrlKey; xfApply(); }
function xfSnapOn(kind) { const on = ED.snapOn && (kind === 'translate' ? ED.snapMove : kind === 'rotate' ? ED.snapRotate : ED.snapScale); return XF.ctrl ? !on : on; }
function xfApply() {
  const k = XF.kind, [mx, my] = XF.last || XF.mouse0 || [0, 0], [x0, y0] = XF.mouse0 || [mx, my]; const typed = XF.typed !== '' && !isNaN(+XF.typed) ? +XF.typed : null; const dir = xfDir();
  pivot.position.copy(XF.P); pivot.quaternion.copy(XF.Q); pivot.scale.copy(XF.S);
  if (k === 'translate') { let off = new THREE.Vector3();
    if (typed !== null) off = (dir || AX[0]).clone().multiplyScalar(typed);
    else { const r0 = rayAt(x0, y0), r1 = rayAt(mx, my);
      if (dir) { const s = (r) => { const w0 = XF.P.clone().sub(r.origin); const a = dir.dot(dir), b = dir.dot(r.direction), c = r.direction.dot(r.direction), d = dir.dot(w0), ee = r.direction.dot(w0); const den = a * c - b * b; return Math.abs(den) < 1e-6 ? 0 : (b * ee - c * d) / den; };
        off = dir.clone().multiplyScalar(s(r1) - s(r0)); }
      else { const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), XF.P); const a = new THREE.Vector3(), b = new THREE.Vector3(); if (r0.intersectPlane(pl, a) && r1.intersectPlane(pl, b)) off = b.sub(a); }
      if (xfSnapOn('translate') && ED.snap) off.set(...off.toArray().map(v => Math.round(v / ED.snap) * ED.snap)); }
    pivot.position.copy(XF.P).add(off); XF.val = dir ? off.dot(dir) : off.length(); }
  else if (k === 'rotate') { const [px, py] = screenOf(XF.P); let ang = typed !== null ? typed : -THREE.MathUtils.radToDeg(Math.atan2(my - py, mx - px) - Math.atan2(y0 - py, x0 - px));
    const view = camera.getWorldDirection(new THREE.Vector3()).negate(); let axis = dir || view; if (typed === null && dir && axis.dot(view) < 0) ang = -ang;
    if (typed === null && xfSnapOn('rotate')) ang = Math.round(ang / ED.rotSnap) * ED.rotSnap; pivot.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(axis.normalize(), rad(ang)).multiply(XF.Q)); XF.val = ang; }
  else { const [px, py] = screenOf(XF.P); const d0 = Math.max(4, Math.hypot(x0 - px, y0 - py)); let f = typed !== null ? typed : Math.hypot(mx - px, my - py) / d0;
    if (typed === null && xfSnapOn('scale') && (XF.editing || ED.scaleSnapMode === 'factor')) f = Math.max(ED.scaleSnap, Math.round(f / ED.scaleSnap) * ED.scaleSnap); f = Math.max(0.01, f);
    const sc = XF.axis < 0 ? new THREE.Vector3(f, f, f) : new THREE.Vector3(1, 1, 1).setComponent(XF.axis, f); XF.val = f;
    if (XF.editing && XF.axis >= 0) { // edit mode: scale along a global or normal axis (can't be expressed by the pivot's own scale)
      const R = new THREE.Matrix4().makeRotationFromQuaternion(XF.local ? XF.OQ : new THREE.Quaternion()); const D = new THREE.Matrix4().makeTranslation(XF.P.x, XF.P.y, XF.P.z).multiply(R).multiply(new THREE.Matrix4().makeScale(sc.x, sc.y, sc.z)).multiply(R.clone().invert()).multiply(new THREE.Matrix4().makeTranslation(-XF.P.x, -XF.P.y, -XF.P.z));
      ME.applyDelta(D); xfLine(); xfStatus(); return; }
    pivot.scale.copy(XF.S).multiply(sc); }
  pivot.updateMatrixWorld(); XF.api.move(); xfLine(); xfStatus(); }
function xfLine() { if (XF.line) { scene.remove(XF.line); XF.line = null; } const d = xfDir(); if (!d) return; const g = new THREE.BufferGeometry().setFromPoints([XF.P.clone().addScaledVector(d, -200), XF.P.clone().addScaledVector(d, 200)]);
  XF.line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: AXC[XF.axis], depthTest: false, transparent: true, opacity: 0.9 })); XF.line.renderOrder = 30; scene.add(XF.line); }
function xfStatus() { const n = { translate: 'Move', rotate: 'Rotate', scale: 'Scale' }[XF.kind]; const ax = XF.axis < 0 ? (XF.kind === 'rotate' ? 'view axis' : 'free') : (XF.local ? (XF.editing ? 'normal ' : 'local ') : (XF.kind === 'scale' && !XF.editing ? 'local ' : 'global ')) + 'XYZ'[XF.axis];
  const v = XF.typed !== '' ? XF.typed + ' (typed)' : XF.val === undefined ? '' : XF.kind === 'translate' ? XF.val.toFixed(3) + ' m' : XF.kind === 'rotate' ? XF.val.toFixed(1) + '°' : '×' + XF.val.toFixed(2);
  emit('status', `${n} · ${ax} ${v} · X / Y / Z lock an axis (press twice = ${XF.editing ? 'normal' : 'local'} axis, three times = free) · type a number · Ctrl ${xfSnapOn(XF.kind) ? 'turns snapping off' : 'snaps'} · click/Enter OK · Esc cancel`); }
export function xfKey(e) { if (!XF) return false; const k = e.key.toLowerCase();
  if (k === 'enter') { xfEnd(true); return true; } if (k === 'escape') { xfEnd(false); return true; }
  if (k === 'x' || k === 'y' || k === 'z') { const a = 'xyz'.indexOf(k); if (XF.axis === a && !XF.local) XF.local = true; else if (XF.axis === a) { XF.axis = -1; XF.local = false; } else { XF.axis = a; XF.local = false; } xfApply(); return true; }
  if (k === 'g' || k === 'r' || k === 's') { const kind = { g: 'translate', r: 'rotate', s: 'scale' }[k]; if (kind !== XF.kind) { const m = XF.last; xfEnd(false); xfStart(kind, m ? { clientX: m[0], clientY: m[1] } : null); } return true; }
  if (/^[0-9.\-]$/.test(e.key)) { XF.typed += e.key; xfApply(); return true; } if (k === 'backspace') { XF.typed = XF.typed.slice(0, -1); xfApply(); return true; }
  if (k === 'control') { XF.ctrl = true; xfApply(); return true; } return true; }
export function xfKeyUp(e) { if (XF && e.key === 'Control') { XF.ctrl = false; xfApply(); } }
function xfEnd(ok) { if (!XF) return; const x = XF; if (x.line) scene.remove(x.line);
  if (!ok) { pivot.position.copy(x.P); pivot.quaternion.copy(x.Q); pivot.scale.copy(x.S); pivot.updateMatrixWorld(); x.api.move(); }
  XF = null; x.api.end(); if (!ok) { const u = undo.pop(); if (POSE && POSE.active() && POSE.keying() && u) restore(u); } orbit.enabled = true; emit('status', null); }
// ---------- navigation gizmo (top right, like Blender): click an axis to look along it in orthographic ----------
let NAV = null;
function initNavGizmo(container) { const el = document.createElement('div'); el.id = 'navGizmo'; el.title = 'Click an axis for that orthographic view (X = right, Y = top, Z = front; the small circles = the opposite side). Click the middle for the 2.5D iso view.';
  el.innerHTML = '<svg viewBox="-50 -50 100 100" width="96" height="96"></svg>'; container.appendChild(el); NAV = { el, svg: el.firstChild, key: '' };
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); const t = e.target.closest('[data-ax]'); if (t) viewAxis(t.dataset.ax); else { viewPreset(9); setOrtho(true); } }); }
const NAXES = [['x', [1, 0, 0], '#ff5a50'], ['y', [0, 1, 0], '#7ccf3c'], ['z', [0, 0, 1], '#4f8cff']];
function updateNavGizmo() { if (!NAV) return; const q = camera.quaternion.clone().invert(); const pts = [];
  for (const [n, v, c] of NAXES) for (const sg of [1, -1]) { const p = new THREE.Vector3(...v).multiplyScalar(sg).applyQuaternion(q); pts.push({ n, sg, c, x: p.x * 34, y: -p.y * 34, z: p.z }); }
  const key = pts.map(p => p.x.toFixed(1) + p.y.toFixed(1)).join(); if (key === NAV.key) return; NAV.key = key; pts.sort((a, b) => a.z - b.z);
  NAV.svg.innerHTML = '<circle data-iso="1" r="46" fill="#00000030"/>' + pts.map(p => (p.sg > 0 ? `<line x1="0" y1="0" x2="${p.x}" y2="${p.y}" stroke="${p.c}" stroke-width="2.5"/>` : '') +
    `<g data-ax="${p.sg > 0 ? '' : '-'}${p.n}" style="cursor:pointer"><circle cx="${p.x}" cy="${p.y}" r="${p.sg > 0 ? 9 : 7}" fill="${p.sg > 0 ? p.c : p.c + '55'}" stroke="${p.c}" stroke-width="1.5"/>` +
    (p.sg > 0 ? `<text x="${p.x}" y="${p.y + 3.5}" text-anchor="middle" font-size="10" font-weight="700" fill="#111">${p.n.toUpperCase()}</text>` : '') + '</g>').join(''); }
export function viewAxis(ax) { const sg = ax.startsWith('-') ? -1 : 1; const n = ax.replace('-', ''); const d = new THREE.Vector3(n === 'x' ? sg : 0, n === 'y' ? sg : 0, n === 'z' ? sg : 0); if (n === 'y') d.z = 0.0001;
  if (camera !== ortho) setOrtho(true); const t = orbit.target; camera.position.copy(t).addScaledVector(d.normalize(), 60); camera.lookAt(t); orbit.update(); emit('view', true); }

// ---------- reference images (off by default; Preferences turns them on). Stored per piece: piece.refs = [{ id, name, png, axis, pos, size, opacity, aligned, locked, hidden }] ----------
const REFG = new THREE.Group(); let REFSEL = null; const refMeshes = new Map();
export const REFAXES = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0] };
export function setRefsEnabled(on) { ED.refsOn = on; buildRefs(); }
export function buildRefs() { for (const m of refMeshes.values()) { REFG.remove(m); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); } refMeshes.clear();
  if (!ED.refsOn || !ED.piece) { if (REFSEL) selectRef(null); return; }
  for (const r of (ED.piece.refs || [])) { const tex = new THREE.TextureLoader().load(r.png, (t) => { t.needsUpdate = true; }); tex.colorSpace = THREE.NoColorSpace;
    const w = r.size * (r.aspect || 1); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, r.size), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: r.opacity ?? 0.5, side: THREE.DoubleSide, depthWrite: false, depthTest: r.onTop === false }));
    m.userData.ref = r; placeRef(m); m.renderOrder = r.onTop === false ? -1 : 50; REFG.add(m); refMeshes.set(r.id, m); }
  if (REFSEL && !refMeshes.has(REFSEL)) selectRef(null); else if (REFSEL) selectRef(REFSEL); }
function placeRef(m) { const r = m.userData.ref; const n = new THREE.Vector3(...REFAXES[r.axis || 'front']); m.position.set(...r.pos); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); if (r.axis === 'top') m.rotateZ(0); }
function updateRefs() { if (!ED.refsOn || !refMeshes.size) return; const view = camera.getWorldDirection(new THREE.Vector3()).negate();
  for (const m of refMeshes.values()) { const r = m.userData.ref; const n = new THREE.Vector3(...REFAXES[r.axis || 'front']); m.visible = !r.hidden && (!r.aligned || (camera === ortho && view.dot(n) > 0.995)); } }
function pickRef(e) { raycaster.setFromCamera(ndc(e), camera); const hits = raycaster.intersectObjects([...refMeshes.values()].filter(m => m.visible && !m.userData.ref.locked), false); return hits.length ? hits[0].object.userData.ref.id : null; }
// select a reference: the gizmo moves it (Scale changes its size); the app shows its settings
export function selectRef(id) { REFSEL = id; if (id) { ED.sel.clear(); refreshHelpers(); const m = refMeshes.get(id); if (m) { tctl.attach(m); tctl.setMode(ED.mode === 'rotate' ? 'translate' : ED.mode); tctl.setSpace('local'); } } else if (tctl.object && tctl.object.userData.ref) tctl.detach(); emit('refsel', id); }
export const selectedRef = () => REFSEL;
export function refChanged(r) { const m = refMeshes.get(r.id); if (!m) return buildRefs(); m.geometry.dispose(); m.geometry = new THREE.PlaneGeometry(r.size * (r.aspect || 1), r.size); m.material.opacity = r.opacity ?? 0.5; m.material.depthTest = r.onTop === false; m.renderOrder = r.onTop === false ? -1 : 50; m.material.needsUpdate = true; placeRef(m); emit('changed'); }
// the gizmo moving a reference
function refGizmo() { const m = tctl.object; if (!m || !m.userData.ref) return false; const r = m.userData.ref; r.pos = [m.position.x, m.position.y, m.position.z].map(v => +v.toFixed(4));
  emit('refsel', r.id); return true; }
function refGizmoEnd() { const m = tctl.object; if (!m || !m.userData.ref) return; const r = m.userData.ref; const k = Math.max(m.scale.x, m.scale.y);
  if (Math.abs(k - 1) > 1e-4) { r.size = +Math.max(0.05, r.size * k).toFixed(3); m.scale.set(1, 1, 1); m.geometry.dispose(); m.geometry = new THREE.PlaneGeometry(r.size * (r.aspect || 1), r.size); } placeRef(m); emit('refsel', r.id); emit('changed'); }
// ---------- Apply transforms (Ctrl+A, like Blender): bake scale / rotation / location into the part's shape ----------
const DIMS = { box: ['w', 'h', 'd'], wedge: ['w', 'h', 'd'], stairs: ['w', 'h', 'd'], roofHip: ['w', 'h', 'd'], roofGable: ['w', 'h', 'd'], pyramid: ['w', 'h', 'd'], roundbox: ['w', 'h', 'd'], arch: ['w', 'h', 'd'], panel: ['w', 'h', null] };
const near = (a, b) => Math.abs(a - b) < 1e-4;
function scaleParams(p, [sx, sy, sz]) { const P = p.p, k = p.shape; const r3 = (v) => +v.toFixed(4);
  if (DIMS[k]) { const [a, b, c] = DIMS[k]; P[a] = r3(P[a] * sx); P[b] = r3(P[b] * sy); if (c) P[c] = r3(P[c] * sz);
    if (k === 'box') { P.bevel = r3((P.bevel || 0) * Math.min(sx, sz)); P.top = r3((P.top || 0) * Math.min(sx, sy, sz)); } if (k === 'roundbox') P.radius = r3(P.radius * Math.min(sx, sy, sz));
    if (k === 'roofHip' || k === 'roofGable') P.over = r3(P.over * Math.min(sx, sz)); return true; }
  if (!near(sx, sz)) return false;
  if (k === 'cyl') { P.r = r3(P.r * sx); P.rTop = r3(P.rTop * sx); P.h = r3(P.h * sy); return true; }
  if (k === 'cone') { P.r = r3(P.r * sx); P.h = r3(P.h * sy); return true; }
  if (k === 'dome') { P.r = r3(P.r * sx); P.squash = r3(P.squash * sy / sx); return true; }
  if ((k === 'sphere' || k === 'torus') && near(sx, sy)) { P.r = r3(P.r * sx); if (k === 'torus') P.R = r3(P.R * sx); return true; }
  return false; }
function toPoly(p, L) { const faces = buildFaces(p.shape, p.p); p.p = { faces: faces.map(f => ({ v: f.v.map(v => { const w = v.clone().applyMatrix4(L); return [w.x, w.y, w.z].map(x => +x.toFixed(4)); }), r: f.role, ...(f.map ? { m: f.map } : {}), ...(f.thin ? { th: 1 } : {}) })) }; p.shape = 'poly'; }
export function applyTransforms(what, ids = [...ED.sel]) {
  const parts = ids.map(partById).filter(Boolean); if (!parts.length) { emit('toast', 'Select the parts to apply first'); return; } pushUndo(); let conv = 0, skip = 0;
  for (const p of parts) { const sc = p.scl || [1, 1, 1]; const doS = what.scale && sc.some(v => !near(v, 1)), doR = what.rot && p.rot.some(v => !near(v, 0)), doL = what.loc && p.pos.some(v => !near(v, 0));
    if (!doS && !doR && !doL) continue;
    if (p.shape === 'mesh') { if (doS && near(sc[0], sc[1]) && near(sc[1], sc[2]) && !doR && !doL) { p.p.scale = +(p.p.scale * sc[0]).toFixed(4); delete p.scl; } else skip++; continue; }
    if (doS && !doR && !doL && p.shape !== 'poly' && scaleParams(p, sc)) { delete p.scl; continue; }
    // vertices get N⁻¹·M, where M is the part's matrix now and N is the matrix it keeps (identity for what is applied)
    const M = partMatrix(p); const N = new THREE.Matrix4().compose(doL ? new THREE.Vector3() : new THREE.Vector3(...p.pos), doR ? new THREE.Quaternion() : new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.rot.map(rad), 'YXZ')), doS ? new THREE.Vector3(1, 1, 1) : new THREE.Vector3(...sc));
    const L = N.clone().invert().multiply(M);
    if (p.shape !== 'poly') conv++; toPoly(p, L); if (doL) p.pos = [0, 0, 0]; if (doR) p.rot = [0, 0, 0]; if (doS) delete p.scl; }
  parts.forEach(p => rebuildPart(p)); emit('changed'); emit('selection');
  emit('toast', 'Applied ' + Object.entries(what).filter(([, v]) => v).map(([k]) => ({ loc: 'location', rot: 'rotation', scale: 'scale' })[k]).join(' + ') + (conv ? ` · ${conv > 1 ? conv + ' parts became editable meshes' : '1 part became an editable mesh'}` : '') + (skip ? ` · ${skip} imported mesh${skip > 1 ? 'es' : ''} skipped (only uniform scale)` : '')); }
export const dropThumb = (key) => thumbCache.delete(key);
export const cachedThumb = (key) => thumbCache.get(key) || null;
export const getRenderer = () => renderer;
