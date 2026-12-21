// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The viewport: a 3D view (Blender/Godot-like: orbit, pan, zoom, move/rotate/scale gizmo, bones) and a 2D view
// (Godot's 2D editor: pixels, Y down, the game window frame), switched with the 2D / 3D buttons like in Godot.
// It shows the document as it is at the playhead: every frame it takes each node's own values, then the current
// animation's tracks on top. It redraws only when something changed, so the computer stays quiet.
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/jsm/controls/OrbitControls.js';
import { TransformControls } from '../vendor/jsm/controls/TransformControls.js';
import { P, on, emit, obj, is2D, currentAnim, animByName, select, checkpoint, markDirty, children, undo } from './core/doc.js';
import { FLAGS3D } from './core/doc.js';
import { evaluate, quatToEuler } from './core/anim.js';
import { instance, imageTexture, blendShapes } from './io/models.js';
import { REST, parseTrack, writeValue, clearParseCache, effectiveValue, swapDefault } from './edit.js';
import { maskOf } from './bodymask.js';
import * as R2 from './rig2d.js';
import * as R3 from './rig3d.js';
import { mirrorName } from './mirrorpose.js';
import { SET } from './bridge.js';

export const VP = { dim: '3d', tool: 'move', space: 'local', grid: true, bones: true, boneStyle: 'octa', snap: false, ortho: false, ready: false, mesh: false, weights: false, ik: true, ikChain: 2, paint: false, boneFront: true, rest: false, hover: false };
let overlay, octx, renderer, dom, scene3, scene2, cam3, camO, cam2, orbit, tctl, tHelper, root3, root2, grid3, grid2, frame2, selBox, sel2, boneHelpers = [];
const E = new Map();               // object id -> { o, group, sig, inst, mesh(2D sprite), loading }
let AXES = null, dirty = true, dragging = false; const ikTarget = new THREE.Object3D();
export const invalidate = () => { dirty = true; };
const ACC = () => getComputedStyle(document.documentElement).getPropertyValue('--acc').trim() || '#bfa226';
const VIEWBG = () => getComputedStyle(document.documentElement).getPropertyValue('--view').trim() || '#3d3d3d';

REST.get = (o, inner) => E.get(o.id)?.inst?.index.get(inner) || null;
REST.blendNames = (o, inner) => { const e = REST.get(o, inner); return e?.node ? meshesOf(e.node).flatMap(m => blendShapes(m)).filter((v, i, a) => a.indexOf(v) === i) : []; };
const meshesOf = (n) => n.isMesh ? [n] : n.children.filter(c => c.isMesh);
export const innerIndex = (o) => E.get(o.id)?.inst?.index || null;
export const instanceClips = (o) => E.get(o.id)?.inst?.clips || [];
export const entryOf = (o) => E.get(o.id) || null;

// ---------------------------------------------------------------- setup
export function initViewport(container) {
  dom = container;
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.outputColorSpace = THREE.SRGBColorSpace;
  dom.appendChild(renderer.domElement); renderer.domElement.tabIndex = 0;
  overlay = document.createElement('canvas'); overlay.className = 'vpover'; dom.appendChild(overlay); octx = overlay.getContext('2d'); initNavGizmo();
  scene3 = new THREE.Scene(); scene2 = new THREE.Scene();
  scene3.add(new THREE.HemisphereLight(0xffffff, 0x444455, 2.2)); const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(3, 6, 4); scene3.add(sun);
  root3 = new THREE.Group(); scene3.add(root3); root2 = new THREE.Group(); scene2.add(root2);
  grid3 = new THREE.GridHelper(20, 20, 0x8a8a8a, 0x555555); grid3.material.transparent = true; grid3.material.opacity = 0.55; scene3.add(grid3);
  const ax = AXES = new THREE.AxesHelper(1.2); ax.material.depthTest = false; ax.renderOrder = 2; scene3.add(ax);
  cam3 = new THREE.PerspectiveCamera(40, 1, 0.02, 1000); cam3.position.set(3.2, 2.4, 4.4);
  camO = new THREE.OrthographicCamera(-4, 4, 3, -3, -500, 500);
  cam2 = new THREE.OrthographicCamera(-600, 600, 400, -400, -10000, 10000); cam2.position.z = 1000;
  orbit = new OrbitControls(cam3, renderer.domElement); orbit.target.set(0, 0.9, 0); orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
  orbit.zoomToCursor = true; orbit.enableDamping = false; orbit.addEventListener('change', () => { if (VP.ortho) syncOrtho(); if (VP.lockCam && LOCK.moving) { cam3.updateMatrixWorld(); lockWrite(); } invalidate(); }); orbit.update();
  orbit.addEventListener('start', () => { if (!VP.lockCam) return; LOCK.moving = true; checkpoint('Move camera (locked to view)'); });
  orbit.addEventListener('end', () => { if (!VP.lockCam || !LOCK.moving) return; LOCK.moving = false; LOCK.dist = Math.max(0.5, cam3.position.distanceTo(orbit.target)); markDirty('anim'); emit('keys'); emit('props'); });
  tctl = new TransformControls(cam3, renderer.domElement); tctl.setSize(0.9); tHelper = tctl.getHelper(); scene3.add(tHelper);
  tctl.addEventListener('dragging-changed', (e) => { orbit.enabled = !e.value; dragging = e.value; if (e.value) checkpoint('Transform'); else { markDirty('anim'); emit('keys'); emit('props'); } });
  tctl.addEventListener('objectChange', () => gizmoChanged());
  tctl.addEventListener('change', invalidate);
  selBox = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color(ACC())); selBox.visible = false; scene3.add(selBox);
  sel2 = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ACC(), depthTest: false })); sel2.renderOrder = 1e9; sel2.visible = false; scene2.add(sel2);
  grid2 = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x777777, transparent: true, opacity: 0.35, depthTest: false })); grid2.renderOrder = -1e9; scene2.add(grid2);
  frame2 = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x7aa7ff, depthTest: false })); frame2.renderOrder = 1e9 - 1; scene2.add(frame2);
  new ResizeObserver(resize).observe(dom); resize();
  wirePointer(); on('change', () => { syncSoon(); }); on('time', invalidate); on('select', () => { VP.allBones = false; attachGizmo(); invalidate(); });
  on('theme', () => { selBox.material.color.set(ACC()); sel2.material.color.set(ACC()); invalidate(); });
  loop(); VP.ready = true;
}
function resize() { const w = dom.clientWidth || 1, h = dom.clientHeight || 1; renderer.setSize(w, h, false); const dp = devicePixelRatio || 1; overlay.width = w * dp; overlay.height = h * dp; overlay.style.width = w + 'px'; overlay.style.height = h + 'px'; octx.setTransform(dp, 0, 0, dp, 0, 0); renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px'; cam3.aspect = w / h; cam3.updateProjectionMatrix(); syncOrtho(); view2(); invalidate(); }
let frames = 0;
function loop() {
  requestAnimationFrame(loop);
  if (!dirty || !dom.offsetParent) return; dirty = false; frames++;
  applyPose(); if (VP.lockCam && !LOCK.moving) syncLock(); if (VP.dim === '2d') orderSprites(true); updateSelection(); const hid = soloHide(); const lcg = VP.lockCam && E.get(VP.lockCam)?.cam; if (lcg) { lcg.visible = false; hid.push(lcg); }
  renderer.setClearColor(VIEWBG());
  octx.clearRect(0, 0, overlay.width, overlay.height);
  const look = VP.lookCam && E.get(VP.lookCam) ? sceneCamera(VP.lookCam, (dom.clientWidth || 1) / (dom.clientHeight || 1)) : null; if (B3.size && VP.dim === '3d') update3D(look && look.isPerspectiveCamera ? look : VP.ortho ? camO : cam3);
  if (look && look.isPerspectiveCamera && VP.dim === '3d') { grid3.visible = false; const cg = E.get(VP.lookCam).cam, th = tHelper.visible, hv = [AXES, selBox].filter(x => x?.visible); hv.forEach(x => { x.visible = false; }); if (cg) cg.visible = false; tHelper.visible = false; for (const h of boneHelpers) if (h.visible) { h.visible = false; hv.push(h); } for (const e of E.values()) if (e.shapes?.visible) { e.shapes.visible = false; hv.push(e.shapes); }
    renderer.render(scene3, look); if (cg) cg.visible = true; tHelper.visible = th; for (const h of hv) h.visible = true; }
  else if (look && VP.dim === '2d') { const sz = new THREE.Vector2(); renderer.getSize(sz); look.left = -sz.x / 2; look.right = sz.x / 2; look.top = sz.y / 2; look.bottom = -sz.y / 2; look.updateProjectionMatrix(); drawGrid2(); renderer.render(scene2, look); }
  else if (VP.dim === '2d') { drawGrid2(); renderer.render(scene2, cam2); drawRigOverlay(); } else if (MK) { grid3.visible = VP.grid; renderer.render(scene3, VP.ortho ? camO : cam3); drawMarkers(); } else { grid3.visible = VP.grid; renderer.render(scene3, VP.ortho ? camO : cam3); if (AJ) drawJoints(); if (B3.size && !look) drawRigOverlay(); }   /* 2D actors placed in 3D show their bones too */
  for (const g of hid) g.visible = true;
  updateNavGizmo();
}
// ---------------------------------------------------------------- the orientation gizmo (top right of the 3D view), as in Whisk
// X = right (red), Y = up (green), Z = front (blue); the small circles are the opposite sides. Click an axis for that
// orthographic view; click the middle to go back to perspective.
let NAV = null;
const NAXES = [['x', [1, 0, 0], '#ff5a50'], ['y', [0, 1, 0], '#7ccf3c'], ['z', [0, 0, 1], '#4f8cff']];
function initNavGizmo() {
  const el = document.createElement('div'); el.id = 'navGizmo'; el.title = 'Click an axis for that orthographic view (X = right, Y = top, Z = front; the small circles = the opposite side). Click the middle for perspective.';
  el.innerHTML = '<svg viewBox="-50 -50 100 100" width="96" height="96"></svg>'; dom.appendChild(el); NAV = { el, svg: el.firstChild, key: '' };
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); const t = e.target.closest('[data-ax]');
    if (t) { const ax = t.dataset.ax, opp = ax.startsWith('-'); viewAxis({ x: 'right', y: 'top', z: 'front' }[ax.replace('-', '')], opp); } else { setOrtho(false); } invalidate(); });
}
function updateNavGizmo() {
  if (!NAV) return; NAV.el.hidden = VP.dim !== '3d'; if (NAV.el.hidden) return;
  const q = activeCamera().quaternion.clone().invert(), pts = [];
  for (const [n, v, c] of NAXES) for (const sg of [1, -1]) { const p = new THREE.Vector3(...v).multiplyScalar(sg).applyQuaternion(q); pts.push({ n, sg, c, x: p.x * 34, y: -p.y * 34, z: p.z }); }
  const key = pts.map(p => p.x.toFixed(1) + p.y.toFixed(1)).join(); if (key === NAV.key) return; NAV.key = key; pts.sort((a, b) => a.z - b.z);
  NAV.svg.innerHTML = '<circle data-iso="1" r="46" fill="#00000030"/>' + pts.map(p => (p.sg > 0 ? `<line x1="0" y1="0" x2="${p.x}" y2="${p.y}" stroke="${p.c}" stroke-width="2.5"/>` : '') +
    `<g data-ax="${p.sg > 0 ? '' : '-'}${p.n}" style="cursor:pointer"><circle cx="${p.x}" cy="${p.y}" r="${p.sg > 0 ? 9 : 7}" fill="${p.sg > 0 ? p.c : p.c + '55'}" stroke="${p.c}" stroke-width="1.5"/>` +
    (p.sg > 0 ? `<text x="${p.x}" y="${p.y + 3.5}" text-anchor="middle" font-size="10" font-weight="700" fill="#111">${p.n.toUpperCase()}</text>` : '') + '</g>').join('');
}
export const activeCamera = () => VP.dim === '2d' ? cam2 : VP.ortho ? camO : cam3;
export function setDim(d) { VP.dim = d; if (P.doc) { P.doc.dim = d; if (P.doc.objects.some(o => o.in3d)) sync(); } tctl.camera = activeCamera(); orbit.enabled = d === '3d'; attachGizmo(); view2(); invalidate(); emit('dim', d); }
export function setTool(t) { VP.tool = t; attachGizmo(); invalidate(); emit('tool', t); }
export function setOrtho(on) { VP.ortho = on; syncOrtho(); tctl.camera = activeCamera(); invalidate(); }
function syncOrtho() {
  if (!camO) return; const d = cam3.position.distanceTo(orbit.target), h = d * Math.tan(THREE.MathUtils.degToRad(cam3.fov / 2)), w = h * cam3.aspect;
  camO.left = -w; camO.right = w; camO.top = h; camO.bottom = -h; camO.position.copy(cam3.position); camO.quaternion.copy(cam3.quaternion); camO.updateProjectionMatrix();
}

// ---------------------------------------------------------------- document -> scene
let syncT = null;
function syncSoon() { if (syncT) return; syncT = Promise.resolve().then(() => { syncT = null; sync(); }); }
// a character added to the open project (import, + Add, a kit) opens isolated in the Kits view, ready to work on; opening a
// project, undo and redo do not count
let KNOWN = null, KDOC = null;
function noticeNew() { const tops = P.doc.objects.filter(o => !o.parent && isCharacter(o)).map(o => o.id);
  if (KDOC !== P.doc || !KNOWN || P.restoring) { KNOWN = new Set(tops); KDOC = P.doc; return; }
  const fresh = tops.filter(id => !KNOWN.has(id)); tops.forEach(id => KNOWN.add(id)); if (fresh.length && SET.isolate_new !== false) setSolo(fresh[fresh.length - 1]); }
export function sync() {
  if (!P.doc) return; clearParseCache(); const live = new Set(); noticeNew();
  for (const o of P.doc.objects) {
    live.add(o.id); let e = E.get(o.id); const sig = sigOf(o);
    if (!e || e.sig !== sig) { if (e) disposeEntry(e); e = { o, sig, group: new THREE.Group(), inst: null, mesh: null }; e.group.userData.objId = o.id; E.set(o.id, e); build(e); }
    e.o = o;
    if (o.type === 'sprite') { e.inst = o.rig?.bones?.length ? { index: R2.rigIndex(o.rig), clips: [] } : null; if (e.mesh && (e.meshVer || 0) !== (o.rig?.mesh?.ver || 0)) spriteGeometry(e); }
  }
  for (const [id, e] of E) if (!live.has(id)) { disposeEntry(e); E.delete(id); }
  // parents (2D under the 2D root, 3D under the 3D root)
  for (const e of E.values()) { const par = e.o.parent && E.get(e.o.parent); const want = par ? par.group : is2D(e.o) ? board3(e) || root2 : root3; if (e.group.parent !== want) want.add(e.group); }
  for (const [id, b] of B3) if (!E.has(id) || !board3(E.get(id))) { b.outer.removeFromParent(); B3.delete(id); flags3(E.get(id), null); }
  orderSprites(); attachGizmo(); invalidate();
}
function disposeEntry(e) { e.group.removeFromParent(); e.group.traverse(n => { if (n.geometry && !n.userData.shared) n.geometry.dispose?.(); }); dropBoneHelper(e); }
async function build(e) {
  const o = e.o;
  if (o.type === 'model' && o.asset) {
    e.loading = true;
    try { const inst = await instance(o.asset, o.piece, o.applied); if (E.get(o.id) !== e) return; R3.prepareImported(inst, o); if (o.rig3d?.bones?.length) R3.applyRig(inst, o.rig3d); if (o.boneMap) inst.index.boneMap = o.boneMap; e.inst = inst; e.group.add(inst.root); inst.root.traverse(n => { if (n.isMesh) n.userData.objId = o.id; });
      makeBoneHelper(e); clearParseCache(); emit('instance', o.id); }
    catch (err) { emit('toast', `Could not load “${o.name}”: ${err.message}`, 'warn'); }
    e.loading = false; invalidate();
  }
  if (o.type === 'camera3d' || o.type === 'camera2d') buildCamera(e);
  if (o.type === 'gridmap' && o.asset) await buildGridMap(e);
  if (o.type === 'sprite' && o.asset) {
    try { const tex = await imageTexture(o.asset); if (E.get(o.id) !== e) return;
      const w = tex.userData.w, h = tex.userData.h; const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      e.mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); e.mesh.userData.objId = o.id; e.mesh.userData.size = [w, h]; e.mesh.matrixAutoUpdate = false; spriteGeometry(e); e.group.add(e.mesh); orderSprites(); invalidate(); }
    catch (err) { emit('toast', err.message, 'warn'); }
  }
}
// ---------------------------------------------------------------- Director: cameras and Whisk levels (GridMap)
const GIZ = 0xe8c547;
function buildCamera(e) {
  const g = new THREE.Group(); g.userData.gizmo = true; const lm = new THREE.LineBasicMaterial({ color: GIZ, depthTest: e.o.type === 'camera3d' });
  if (e.o.type === 'camera3d') {   // a little camera body and its view cone, looking down -Z like Godot's Camera3D
    const w = 0.24, h = 0.135, d = 0.4, P0 = [0, 0, 0], c = [[-w, h, -d], [w, h, -d], [w, -h, -d], [-w, -h, -d]], seg = [];
    for (const q of c) seg.push(P0, q); for (let i = 0; i < 4; i++) seg.push(c[i], c[(i + 1) % 4]); seg.push([-w * 0.5, h + 0.02, -d], [0, h + 0.1, -d], [0, h + 0.1, -d], [w * 0.5, h + 0.02, -d]);
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg.map(v => new THREE.Vector3(...v))), lm));
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.2), new THREE.MeshBasicMaterial({ color: GIZ, transparent: true, opacity: 0.55 })); body.position.z = 0.1; body.userData.objId = e.o.id; g.add(body);
  } else {   // a Camera2D: the frame it shows (the project's canvas size, divided by its zoom), centred on it
    const [cw, ch] = P.doc?.view?.canvas || [1152, 648]; const f = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-cw / 2, ch / 2], [cw / 2, ch / 2], [cw / 2, -ch / 2], [-cw / 2, -ch / 2]].map(([x, y]) => new THREE.Vector3(x, y, 0))), lm);
    f.renderOrder = 1e9; const hit = new THREE.Mesh(new THREE.CircleGeometry(14, 16), new THREE.MeshBasicMaterial({ color: GIZ, transparent: true, opacity: 0.6, depthTest: false })); hit.renderOrder = 1e9; hit.userData.objId = e.o.id; g.add(f, hit); e.frame = f;
  }
  e.group.add(g); e.cam = g;
}
async function buildGridMap(e) {   // a Whisk level: its pieces on the grid (cell (x, y, z) at ((x + .5) cx, y cy, (z + .5) cz), turned in steps of 90°)
  const o = e.o, [cx, cy, cz] = o.cell || [2, 1, 2], tpl = new Map();
  for (const c of Object.values(o.cells || {})) if (!tpl.has(c.p)) { try { const inst = await instance(o.asset, c.p); tpl.set(c.p, inst.root); } catch { tpl.set(c.p, null); } }
  if (E.get(o.id) !== e) return; const g = new THREE.Group();
  for (const [k, c] of Object.entries(o.cells || {})) { const t = tpl.get(c.p); if (!t) continue; const [x, y, z] = k.split(',').map(Number); const m = t.clone(); m.position.set((x + 0.5) * cx, y * cy, (z + 0.5) * cz); m.rotation.y = (c.r || 0) * Math.PI / 2;
    m.traverse(n => { if (n.isMesh) n.userData.objId = o.id; }); g.add(m); }
  e.group.add(g); invalidate();
}
/** a scene camera as a three.js camera (its animated pose and field of view / zoom right now) */
function sceneCamera(id, aspect) {
  const e = E.get(id), o = e?.o; if (!o) return null; e.group.updateWorldMatrix(true, false); const p = PV.get(id)?.props || o.props;
  if (o.type === 'camera3d') { const c = new THREE.PerspectiveCamera(p.fov || 50, aspect, 0.05, 2000); e.group.matrixWorld.decompose(c.position, c.quaternion, new THREE.Vector3()); c.updateMatrixWorld(true); return c; }
  const [cw, ch] = P.doc?.view?.canvas || [1152, 648], z = p.zoom || [1, 1], c = new THREE.OrthographicCamera(-cw / 2, cw / 2, ch / 2, -ch / 2, -5000, 5000), pos = p.position || [0, 0]; c.zoom = z[0] || 1; c.position.set(pos[0], -pos[1], 1000); c.updateProjectionMatrix(); c.updateMatrixWorld(true); return c;
}
function canvasCamera() { const [cw, ch] = P.doc?.view?.canvas || [1152, 648], c = new THREE.OrthographicCamera(-cw / 2, cw / 2, ch / 2, -ch / 2, -5000, 5000); c.position.set(cw / 2, -ch / 2, 1000); c.updateProjectionMatrix(); c.updateMatrixWorld(true); return c; }
// ---------------------------------------------------------------- a 2D actor placed in the 3D scene (o.in3d): Godot's Sprite3D
// showing a SubViewport with the actor. Its own board hangs under its Node3D anchor: 1 px = pixel_size m, the actor's point
// `origin` (canvas px) at the anchor, with the Sprite3D flags (billboard, Y-billboard, no depth test, fixed size, alpha cut,
// double sided...). In the 2D view the actor is back on the canvas, editable as usual.
export { FLAGS3D };
const B3 = new Map(); VP.force3 = null;   // null: in 3D only in the 3D view; true / false while rendering a shot
function board3(e) { const o = e?.o, f = o && !o.parent && is2D(o) && o.in3d, an = f && E.get(f.anchor); if (!an || !(VP.force3 ?? VP.dim === '3d')) return null;
  let b = B3.get(o.id); if (!b) { b = { outer: new THREE.Group(), inner: new THREE.Group() }; b.outer.add(b.inner); B3.set(o.id, b); }
  if (b.outer.parent !== an.group) an.group.add(b.outer); if (!f.fixed_size) b.outer.scale.setScalar(f.pixel_size || 0.01); const org = f.origin || [0, 0]; b.inner.position.set(-org[0], org[1], 0); return b.inner; }
/** the flags on the actor's pictures (null = back to plain 2D) */
function flags3(e, f) { if (!e) return; const sig = f ? JSON.stringify(f) : ''; if (e.f3 === sig) return; e.f3 = sig;
  e.group.traverse(n => { if (!n.isMesh || !n.material || n.userData.gizmo) return; const m = n.material;
    m.depthTest = f ? !f.no_depth_test : false; m.depthWrite = false;   /* the parts of one actor lie in one plane: they are drawn in their 2D order (like the flat SubViewport picture in Godot), the 3D world still hides them */ m.alphaTest = f && /discard|prepass/.test(f.alpha_cut) ? 0.5 : 0; m.alphaHash = !!f && f.alpha_cut === 'hash';
    m.side = !f || f.double_sided ? THREE.DoubleSide : THREE.FrontSide; if (m.map) { const nf = f && f.texture_filter === 'nearest' ? THREE.NearestFilter : THREE.LinearFilter; if (m.map.magFilter !== nf) { m.map.magFilter = nf; m.map.needsUpdate = true; } }
    m.needsUpdate = true; }); }
const _bq = new THREE.Quaternion(), _bp = new THREE.Vector3(), _bc = new THREE.Vector3(), _bs = new THREE.Vector3();
/** one-sided: each part shows its front to the board's front (+Z), whatever way its triangles were wound or it is flipped */
const _fa = new THREE.Vector3(), _fb = new THREE.Vector3(), _fc = new THREE.Vector3(), _fi = new THREE.Matrix4();
function faceFront(e, outer) { outer.updateWorldMatrix(true, true); _fi.copy(outer.matrixWorld).invert();
  e.group.traverse(n => { if (!n.isMesh || !n.material || n.userData.gizmo) return; const g = n.geometry, pos = g.attributes.position, ix = g.index; if (!pos || pos.count < 3) return;
    const i0 = ix ? ix.getX(0) : 0, i1 = ix ? ix.getX(1) : 1, i2 = ix ? ix.getX(2) : 2, M = new THREE.Matrix4().multiplyMatrices(_fi, n.matrixWorld);
    _fa.fromBufferAttribute(pos, i0).applyMatrix4(M); _fb.fromBufferAttribute(pos, i1).applyMatrix4(M).sub(_fa); _fc.fromBufferAttribute(pos, i2).applyMatrix4(M).sub(_fa);
    const side = _fb.x * _fc.y - _fb.y * _fc.x >= 0 ? THREE.FrontSide : THREE.BackSide; if (n.material.side !== side) { n.material.side = side; n.material.needsUpdate = true; } }); }
/** each frame: billboards turn to the camera, fixed-size boards keep their size on screen */
function update3D(cam) { for (const [id, b] of B3) { const e = E.get(id); if (!e || !b.outer.parent) continue; const f = { ...FLAGS3D, ...e.o.in3d }; flags3(e, f);
  const an = b.outer.parent; an.updateWorldMatrix(true, false); an.matrixWorld.decompose(_bp, _bq, _bs); let k = (f.pixel_size || 0.01);
  if (f.fixed_size) k *= _bc.setFromMatrixPosition(cam.matrixWorld).distanceTo(_bp) * (cam.isPerspectiveCamera ? 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) : 1) / 2;
  b.outer.scale.set(k / (_bs.x || 1), k / (_bs.y || 1), k / (_bs.z || 1));
  if (!f.double_sided) faceFront(e, b.outer);
  if (f.billboard === 'on' || f.billboard === 'y') { const cq = new THREE.Quaternion(); cam.matrixWorld.decompose(_bc, cq, new THREE.Vector3());
    if (f.billboard === 'y') { const d = _bc.clone().sub(_bp); const yaw = Math.atan2(d.x, d.z); cq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw); }
    b.outer.quaternion.copy(_bq.clone().invert().multiply(cq)); } else b.outer.quaternion.identity(); } }
/** the world-space box of an object as drawn now (for placing things), or null */
export function worldBox(id) { const e = E.get(id); if (!e) return null; applyPose(); for (const x of E.values()) if (is2D(x.o)) apply2D(x, PV.get(x.o.id).props); e.group.updateWorldMatrix(true, true); const b = new THREE.Box3().setFromObject(e.group); return b.isEmpty() ? null : b; }
/**
 * Director: one finished frame as the chosen cameras see it, w × h pixels; mode '3d' (cam3; 2D actors placed in 3D included)
 * or '2d' (cam2). No grid, gizmos, bones or selection. Returns the canvas
 * (read it at once: the viewport takes it back).
 */
export function renderShot(w, h, { cam3 = null, cam2 = null, mode = '3d', bg = null } = {}) {
  if (mode.length > 2) mode = mode.startsWith('2d') && mode !== '2d3d' ? '2d' : '3d';   /* the old four modes */
  applyPose(); for (const e of E.values()) if (is2D(e.o)) apply2D(e, PV.get(e.o.id).props);
  const hide = []; const off = (n) => { if (n && n.visible) { n.visible = false; hide.push(n); } };
  off(grid3); off(grid2); off(frame2); off(selBox); off(sel2); off(tHelper); off(AXES); off(camHelper); boneHelpers.forEach(off); for (const e of E.values()) { off(e.cam); off(e.shapes); if (!e.o.parent && soloHidden(e.o.id) && !SOLO.id) off(e.group); }   /* the open cutscene's cast only (the kit view is off in the Director) */
  const keep = new THREE.Vector2(); renderer.getSize(keep); const pr = renderer.getPixelRatio(), ac = renderer.autoClear;
  renderer.setPixelRatio(1); renderer.setSize(w, h, false); renderer.setClearColor(bg || VIEWBG()); renderer.autoClear = true;
  try {
    const c3 = (cam3 && sceneCamera(cam3, w / h)) || cam3Default(w / h), c2 = (cam2 && sceneCamera(cam2, w / h)) || canvasCamera();
    if (P.doc.objects.some(o => o.in3d)) { VP.force3 = mode === '3d'; sync(); if (VP.force3) { c3.updateMatrixWorld(); update3D(c3); } }
    if (c2.isOrthographicCamera) { const [cw, ch] = P.doc?.view?.canvas || [1152, 648], a = w / h; if (a > cw / ch) { c2.left = -ch * a / 2; c2.right = ch * a / 2; } else { c2.top = cw / a / 2; c2.bottom = -cw / a / 2; } c2.updateProjectionMatrix(); }
    if (mode === '2d') { orderSprites(true); renderer.render(scene2, c2); } else renderer.render(scene3, c3);
    const out = document.createElement('canvas'); out.width = w; out.height = h; out.getContext('2d').drawImage(renderer.domElement, 0, 0, w, h); return out;
  } finally { if (VP.force3 !== null) { VP.force3 = null; sync(); } renderer.autoClear = ac; renderer.setPixelRatio(pr); renderer.setSize(keep.x, keep.y, false); for (const n of hide) n.visible = true; resize(); invalidate(); }
}
const cam3Default = (aspect) => { const c = cam3.clone(); c.aspect = aspect; c.updateProjectionMatrix(); return c; };
/** look through a scene camera in the viewport (null = the free view again) */
export function lookThrough(id) { if (id && VP.lockCam) VP.lockCam = null; VP.lookCam = id || null; orbit.enabled = !VP.lookCam && VP.dim === '3d'; invalidate(); emit('lookcam', VP.lookCam); }
// Lock Camera to View (Blender): the view is the Camera3D, and orbiting, panning and zooming the view move that camera (keyed
// with autokey like any move). The view stays on the camera while the timeline plays it.
const LOCK = { moving: false, dist: 5, saved: null };
export function lockCamera(id) {
  const o = id && P.doc.objects.find(x => x.id === id); if (o && o.type !== 'camera3d') return false;
  if (o && !VP.lockCam) LOCK.saved = { p: cam3.position.clone(), q: cam3.quaternion.clone(), t: orbit.target.clone(), fov: cam3.fov };
  VP.lockCam = o ? id : null; if (o) { VP.lookCam = null; if (VP.dim !== '3d') setDim('3d'); if (VP.ortho) setOrtho(false); syncLock(); orbit.enabled = true; }
  else if (LOCK.saved) { cam3.position.copy(LOCK.saved.p); cam3.quaternion.copy(LOCK.saved.q); orbit.target.copy(LOCK.saved.t); cam3.fov = LOCK.saved.fov; cam3.updateProjectionMatrix(); orbit.update(); LOCK.saved = null; }
  invalidate(); emit('lookcam', VP.lockCam); return true;
}
const _ls = new THREE.Vector3(), _lf = new THREE.Vector3();
function syncLock() { const e = E.get(VP.lockCam); if (!e) { VP.lockCam = null; return; } e.group.updateWorldMatrix(true, false); e.group.matrixWorld.decompose(cam3.position, cam3.quaternion, _ls);
  const fov = PV.get(VP.lockCam)?.props.fov ?? e.o.props.fov ?? 50; if (cam3.fov !== fov) { cam3.fov = fov; cam3.updateProjectionMatrix(); }
  _lf.set(0, 0, -1).applyQuaternion(cam3.quaternion); orbit.target.copy(cam3.position).addScaledVector(_lf, LOCK.dist); }
function lockWrite() { const e = E.get(VP.lockCam); if (!e) return; const par = e.group.parent; par.updateWorldMatrix(true, false);
  const m = new THREE.Matrix4().copy(par.matrixWorld).invert().multiply(cam3.matrixWorld), p = new THREE.Vector3(), q = new THREE.Quaternion(); m.decompose(p, q, _ls);
  const t = { obj: e.o, inner: '' }; writeValue(t, 'position', p.toArray().map(v => +v.toFixed(5))); writeValue(t, 'quaternion', q.toArray().map(v => +v.toFixed(6))); }
// Godot draw order: tree order, shifted by z_index (relative to the parent's)
function orderSprites(quiet) {
  let i = 0; const walk = (list, z) => { for (const o of list) { const e = E.get(o.id); const zz = z + (effectiveValue({ obj: o, inner: '' }, 'z_index') || 0); if (e?.mesh) e.mesh.renderOrder = zz * 100000 + (i++); walk(children(o.id).filter(is2D), zz); } };
  walk(P.doc.objects.filter(o => !o.parent && is2D(o)), 0); if (!quiet) invalidate();
}
// a sprite is a flat picture, or (once it has a puppet mesh) the triangulated mesh that its 2D bones bend
function spriteGeometry(e) {
  const o = e.o, [w, h] = e.mesh.userData.size; let geo;
  if (R2.hasMesh(o)) { const m = o.rig.mesh, n = m.verts.length / 2, uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = m.verts[i * 2] / w; uv[i * 2 + 1] = 1 - m.verts[i * 2 + 1] / h; }
    geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); geo.setIndex(m.tris.slice()); e.mesh.userData.rigged = true; }
  else { geo = new THREE.PlaneGeometry(w, h); e.mesh.userData.rigged = false; }
  e.mesh.geometry.dispose(); e.mesh.geometry = geo; e.meshVer = o.rig?.mesh?.ver || 0; invalidate();
}
export const spriteImage = (o) => E.get(o.id)?.mesh?.material.map?.image || null;
export function refreshSprite(o) { const e = E.get(o.id); if (e?.mesh) { e.o = o; spriteGeometry(e); } }
function makeBoneHelper(e) {
  if (!e.inst) return; let any = false; e.inst.root.traverse(n => { if (n.isBone) any = true; }); if (!any) return;
  dropBoneHelper(e); const h = new THREE.SkeletonHelper(e.inst.root); h.material.depthTest = false; h.material.transparent = true; h.renderOrder = 5; scene3.add(h); h.userData.objId = e.o.id; boneHelpers.push(h); e.helper = h;
  makeBoneShapes(e);
}
// ---------------------------------------------------------------- bone shapes (Blender's Octahedral / Stick display). Each bone is a solid
// shape from its joint to its tail (the child it points at), with a ball on the joint; the selected bone is mustard. They draw over the
// model, and clicking anywhere along one selects it (pick()). VP.boneStyle: 'octa' | 'stick' | 'lines' (the thin SkeletonHelper only).
const BONE_GEO = {
  joints: new THREE.CylinderGeometry(0.02, 0.02, 1, 6, 1).translate(0, 0.5, 0),
  octa: (() => { const w = 0.1, g = new THREE.BufferGeometry(), v = [[0, 0, 0], [w, 0.1, w], [w, 0.1, -w], [-w, 0.1, -w], [-w, 0.1, w], [0, 1, 0]];
    const f = [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4], [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1]]; g.setAttribute('position', new THREE.Float32BufferAttribute(f.flat().flatMap(i => v[i]), 3)); g.computeVertexNormals(); return g; })(),
  stick: new THREE.CylinderGeometry(0.035, 0.035, 1, 8, 1).translate(0, 0.5, 0),
};
const JOINT_GEO = new THREE.SphereGeometry(1, 12, 8);
const JOINT_HV = new THREE.Color(0xffd23f), BONE_COL = new THREE.Color(0xd9d2c3), BONE_SEL = new THREE.Color(0xbfa226), JOINT_COL = new THREE.Color(0x6f6658);
function tailOf(n) { // the child bone this one points at: the one most along the bone's own +Y (Blender's head→tail axis)
  let best = null, bs = -Infinity; for (const c of n.children) { if (!c.isBone) continue; const p = c.position, l = p.length() || 1, s = p.y / l + l * 1e-3; if (s > bs) { bs = s; best = c; } } return best; }
function makeBoneShapes(e) {
  // an auto-rigged end bone (hand, foot tip, head top) points where the auto-rig put its tail (its bones are not turned, so +Y would be straight up)
  const rb = new Map((e.o.rig3d?.bones || []).map(b => [b.name, b]));
  const list = [...e.inst.index].filter(([, x]) => x.kind === 'bone').map(([key, x]) => { const t = tailOf(x.node), b = !t && rb.get(x.node.name); return { key, node: x.node, tail: t, tailLocal: b ? b.tail.map((v, i) => v - b.head[i]) : null }; }); if (!list.length) return;
  const style = ['stick', 'joints'].includes(VP.boneStyle) ? VP.boneStyle : 'octa', mat = () => new THREE.MeshLambertMaterial({ depthTest: false, transparent: true, opacity: 0.9 });
  const bones = new THREE.InstancedMesh(BONE_GEO[style], mat(), list.length), wire = new THREE.InstancedMesh(BONE_GEO[style], new THREE.MeshBasicMaterial({ color: 0x241b12, wireframe: true, depthTest: false, transparent: true, opacity: 0.55 }), list.length);
  const joints = new THREE.InstancedMesh(JOINT_GEO, mat(), list.length); const g = new THREE.Group(); g.add(bones, wire, joints);
  for (const m of [bones, wire, joints]) { m.renderOrder = 6; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
  for (let i = 0; i < list.length; i++) { bones.setColorAt(i, BONE_COL); joints.setColorAt(i, JOINT_COL); }
  g.userData = { list, bones, wire, joints, style, sel: null }; scene3.add(g); e.shapes = g;
}
const _h = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);
/** where each bone runs this frame (world space): [{ key, head, tail, len }] */
function boneSegments(e) {
  const out = []; if (!e.shapes) return out; for (const b of e.shapes.userData.list) { b.node.updateWorldMatrix(true, false); const head = new THREE.Vector3().setFromMatrixPosition(b.node.matrixWorld); let tail;
    if (b.tail) { b.tail.updateWorldMatrix(false, false); tail = new THREE.Vector3().setFromMatrixPosition(b.tail.matrixWorld); }
    else if (b.tailLocal) tail = new THREE.Vector3(...b.tailLocal).applyMatrix4(b.node.matrixWorld);
    if (!tail || tail.distanceTo(head) < 1e-5) { const pl = b.node.parent?.isBone ? head.distanceTo(new THREE.Vector3().setFromMatrixPosition(b.node.parent.matrixWorld)) : 0.1;
      tail = head.clone().add(new THREE.Vector3(0, 1, 0).transformDirection(b.node.matrixWorld).multiplyScalar(Math.max(0.02, pl * 0.45))); }
    out.push({ key: b.key, head, tail, len: head.distanceTo(tail) }); } return out;
}
function updateBoneShapes(e) {
  const g = e.shapes; if (!g) return; const want = ['stick', 'joints'].includes(VP.boneStyle) ? VP.boneStyle : 'octa';
  if (g.userData.style !== want) { dropBoneShapes(e); makeBoneShapes(e); return updateBoneShapes(e); }
  g.visible = VP.bones && VP.dim === '3d' && VP.boneStyle !== 'lines' && e.group.visible; if (!g.visible) return;
  for (const m of g.children) m.material.depthTest = !VP.boneFront;   // In Front (X-Ray) off: the mesh hides the bones behind it
  const { bones, wire, joints, list } = g.userData, segs = boneSegments(e), sel = P.sel?.id === e.o.id ? P.sel.inner : null;
  segs.forEach((s, i) => { _d.subVectors(s.tail, s.head); const len = Math.max(1e-5, _d.length()); _q.setFromUnitVectors(_up, _d.divideScalar(len));
    _m.compose(s.head, _q, _s.set(len, len, len)); bones.setMatrixAt(i, _m); wire.setMatrixAt(i, _m);
    const hv = g.userData.style === 'joints', r = hv ? Math.max(0.012, len * 0.16) : Math.max(0.006, len * (g.userData.style === 'stick' ? 0.06 : 0.07)); _m.compose(s.head, _q, _s.set(r, r, r)); joints.setMatrixAt(i, _m);
    bones.setColorAt(i, s.key === sel ? BONE_SEL : BONE_COL); joints.setColorAt(i, s.key === sel ? BONE_SEL : hv ? JOINT_HV : JOINT_COL); });
  for (const m of [bones, wire, joints]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
}
function dropBoneShapes(e) { const g = e.shapes; if (!g) return; g.removeFromParent(); for (const m of g.children) m.material.dispose(); e.shapes = null; }
/** the skeleton drawing goes with its model: when the model is rebuilt (rig added / undone), deleted, or the project changes */
function dropBoneHelper(e) { dropBoneShapes(e); const h = e.helper; if (!h) return; h.removeFromParent(); h.geometry.dispose(); h.material.dispose(); boneHelpers = boneHelpers.filter(x => x !== h); e.helper = null; }

// ---------------------------------------------------------------- pose: own values + the animation at the playhead
const PV = new Map();   // obj id -> { props: {}, inner: Map(key -> {}) }
export function poseValue(o, inner, prop) { const p = PV.get(o.id); if (!p) return undefined; return inner ? p.inner.get(inner)?.[prop] : p.props[prop]; }
function applyPose() {
  if (!P.doc) return; PV.clear();
  // Rest view shows the rest pose itself: bone moves made without keys are left out (they stay, and show again outside Rest view)
  for (const e of E.values()) { const o = e.o; const inner = new Map(); if (o.nodes) for (const [k, v] of Object.entries(o.nodes)) { if (VP.rest && e.inst?.index?.get(k)?.kind === 'bone') continue; inner.set(k, { ...v, blend: { ...(v.blend || {}) } }); } PV.set(o.id, { props: { ...o.props }, inner }); }
  const put = (pt, v) => {
    const pv = PV.get(pt.obj.id); if (!pv) return; if (pt.deg) v = v * Math.PI / 180;
    let tgt = pv.props; if (pt.inner) { if (!pv.inner.has(pt.inner)) pv.inner.set(pt.inner, { blend: {} }); tgt = pv.inner.get(pt.inner); }
    if (pt.prop.startsWith('blend:')) { (tgt.blend ||= {})[pt.prop.slice(6)] = v; return; }
    if (pt.comp >= 0) { const base = Array.isArray(tgt[pt.prop]) ? tgt[pt.prop].slice() : pt.inner ? (REST.get(pt.obj, pt.inner)?.rest?.[pt.prop] || [0, 0, 0]).slice() : [0, 0, 0, 1]; base[pt.comp] = v; tgt[pt.prop] = base; }
    else tgt[pt.prop] = v;
  };
  // the Animation Tree preview plays several animations at once with weights (state cross-fades, blend spaces)
  const layers = VP.rest ? [] : VP.layers ? VP.layers() : null;   // Rest view: no animation, the bind pose
  if (layers) {
    const acc = new Map();
    for (const L of layers) { const a = typeof L.anim === 'object' ? L.anim : animByName(L.anim); if (!a) continue; const vals = evaluate(a, L.t);
      // a Body-Mask layer: the overlay only on the masked parts; the base everywhere except what the overlay drives there
      const fm = L.mask?.noFace ? maskOf(P.doc.tree?.owner, '@face') : null;
      const ms = L.mask?.bone ? maskOf(P.doc.tree?.owner, L.mask.bone) : null, taken = ms && L.mask.side === 'base' ? new Set((animByName(L.mask.other)?.tracks || []).filter(t => ms.has(parseTrack(t))).map(t => t.path)) : null;
      for (const tr of a.tracks) { if (!vals.has(tr.id)) continue; const pt = parseTrack(tr); if (!pt) continue; if (ms && (L.mask.side === 'overlay' ? !ms.has(pt) : taken.has(tr.path))) continue; if (fm && fm.has(pt)) continue; const k = pt.obj.id + '|' + pt.inner + '|' + pt.prop + '|' + pt.comp;
        let e = acc.get(k); if (!e) acc.set(k, e = { pt, v: null, w: 0 }); e.v = blendAdd(e.v, vals.get(tr.id), L.w, e.w, pt.prop === 'quaternion'); e.w += L.w; } }
    for (const e of acc.values()) put(e.pt, e.v);
  } else {
    // Director: the clips that a cutscene plays on its actors (animation tracks) go first; the cutscene's own keys win
    // (cross-fading clips are weighted; the face lane comes after the body clips and wins on the face)
    const faceOwn = new Set();   // what a playing face clip drives: the cutscene's own keys there do not hold the face still
    for (const lane of ['body', 'face']) { const acc = new Map();
      for (const L of VP.under ? VP.under() : []) { if ((L.lane || 'body') !== lane) continue; const a = typeof L.anim === 'object' ? L.anim : animByName(L.anim); if (!a) continue; const vals = evaluate(a, L.t), w = L.w ?? 1;
        for (const tr of a.tracks) { if (!vals.has(tr.id)) continue; const pt = parseTrack(tr); if (!pt) continue; const k = pt.obj.id + '|' + pt.inner + '|' + pt.prop + '|' + pt.comp;
          if (lane === 'face') faceOwn.add(tr.type + '|' + tr.path); let e = acc.get(k); if (!e) acc.set(k, e = { pt, v: null, w: 0 }); e.v = blendAdd(e.v, vals.get(tr.id), w, e.w, pt.prop === 'quaternion'); e.w += w; } }
      for (const e of acc.values()) put(e.pt, e.v); }
    const anim = currentAnim(); const vals = evaluate(anim, P.time);
    if (anim) for (const tr of anim.tracks) { if (!vals.has(tr.id)) continue; const pt = parseTrack(tr); if (pt && !(VP.skip && !pt.inner && VP.skip.has(pt.obj.id)) && !faceOwn.has(tr.type + '|' + tr.path)) put(pt, vals.get(tr.id)); }   // VP.skip: an actor being performed (Director) follows the input, not its old keys
  }
  for (const e of E.values()) {
    const o = e.o, pv = PV.get(o.id), p = pv.props; e.group.visible = p.visible !== false && swapShown(o);
    if (o.type === 'camera2d' && e.frame) { const z = p.zoom || [1, 1]; e.frame.scale.set(1 / (z[0] || 1), 1 / (z[1] || 1), 1); }
    if (is2D(o)) { apply2D(e, p); continue; }
    e.group.position.fromArray(p.position || [0, 0, 0]); e.group.quaternion.fromArray(p.quaternion || [0, 0, 0, 1]); e.group.scale.fromArray(p.scale || [1, 1, 1]);
    if (e.inst) for (const [key, ent] of e.inst.index) {
      if (!ent.node) continue; const ov = pv.inner.get(key), r = ent.rest; const n = ent.node;
      if (!(dragging && tctl.object === n)) { n.position.fromArray(ov?.position || r.position); n.quaternion.fromArray(ov?.quaternion || r.quaternion); n.scale.fromArray(ov?.scale || r.scale); }
      if (ent.kind !== 'bone') n.visible = ov?.visible !== false;
      if (ov?.blend) for (const m of meshesOf(n)) { const d = m.morphTargetDictionary; if (!d) continue; for (const [nm, i] of Object.entries(d)) m.morphTargetInfluences[i] = ov.blend[nm] ?? 0; }
    }
    if (e.inst && o.faces) for (const [key, slot] of Object.entries(o.faces)) applyFace(e.inst.index.get(key)?.node, slot, pv.inner.get(key)?.expression ?? swapDefault({ obj: o, inner: key }));
  }
  for (const h of boneHelpers) h.visible = VP.bones && VP.dim === '3d' && VP.boneStyle === 'lines';   // the thin lines only in the Lines style (with the solid shapes they looked like a second skeleton)
  for (const e of E.values()) updateBoneShapes(e);
  // weight colours of the selected bone (3D skinned meshes)
  for (const e of E.values()) { if (!e.inst || is2D(e.o)) continue; const ent = P.sel?.id === e.o.id && P.sel.inner ? e.inst.index.get(P.sel.inner) : null; const want = VP.weights && ent?.kind === 'bone' ? ent.node.name : VP.weights && VP.allBones && P.sel?.id === e.o.id && !P.sel.inner && e.o.rig3d?.bones?.length ? '*' : null;
    if (e.wv !== want) { R3.showWeights(e.inst, want, R2.heat); e.wv = want; } }
  // modulate goes down to the children (Godot's modulate, not self_modulate)
  const mod = (o, parentM) => { const e = E.get(o.id); const m = (PV.get(o.id)?.props.modulate || [1, 1, 1, 1]).map((v, i) => v * parentM[i]); if (e?.mesh) { e.mesh.material.color.setRGB(m[0], m[1], m[2], THREE.SRGBColorSpace); e.mesh.material.opacity = m[3]; } for (const c of children(o.id)) if (is2D(c)) mod(c, m); };
  for (const o of P.doc.objects) if (!o.parent && is2D(o)) mod(o, [1, 1, 1, 1]);
}
/** weighted running mean of track values (quaternions with slerp, booleans and text from the heavier layer) */
// ---------------------------------------------------------------- facial elements: swap groups (2D) and face planes (3D)
/** a child of a 2D swap group shows only while it is the group's expression */
function swapShown(o) {
  const par = o.parent ? obj(o.parent) : null; if (!par?.swap || !is2D(par)) return true;
  const ex = PV.get(par.id)?.props.expression ?? swapDefault({ obj: par }); return o.name === ex;
}
const faceTex = new Map();     // asset id -> texture (glTF layout: no Y flip), or a Promise while it loads
function faceTexture(id) {
  const t = faceTex.get(id); if (t) return t instanceof Promise ? null : t;
  faceTex.set(id, imageTexture(id).then(src => { const c = src.clone(); c.flipY = false; c.needsUpdate = true; faceTex.set(id, c); invalidate(); return c; }, () => { faceTex.delete(id); return null; })); return null;
}
/** wait until every face-plane picture of the project is loaded (spritesheets render frames right away) */
export async function facesReady() {
  const ids = P.doc.objects.flatMap(o => Object.values(o.faces || {}).flatMap(s => s.options.map(x => x.asset))).filter(Boolean);
  for (const id of ids) faceTexture(id); await Promise.all(ids.map(id => faceTex.get(id)).filter(t => t instanceof Promise));
}
function applyFace(node, slot, name) {
  if (!node || !slot.options?.length) return; const opt = slot.options.find(x => x.name === name) || slot.options[0];
  for (const x of slot.options) faceTexture(x.asset);           // load them all, so swapping never waits
  const tex = faceTexture(opt.asset); if (!tex) return;
  for (const mesh of meshesOf(node)) { if (Array.isArray(mesh.material) || !mesh.material) continue;
    if (!mesh.userData.faceMat) { mesh.material = mesh.material.clone(); mesh.userData.faceMat = true; }   // this instance only
    if (mesh.material.map !== tex) { mesh.material.map = tex; mesh.material.needsUpdate = true; } }
}
function blendAdd(prev, v, w, wsum, quat) {
  if (prev === null || wsum <= 0) return v; const f = w / (wsum + w);
  if (quat) { const a = new THREE.Quaternion(...prev), b = new THREE.Quaternion(...v); return a.slerp(b, f).toArray(); }
  if (Array.isArray(v)) return prev.map((x, i) => x + (v[i] - x) * f); if (typeof v === 'number') return prev + (v - prev) * f; return w > wsum ? v : prev;
}
function apply2D(e, p) {
  const g = e.group; const pos = p.position || [0, 0]; g.position.set(pos[0], -pos[1], 0); g.rotation.set(0, 0, -(p.rotation || 0)); const s = p.scale || [1, 1]; g.scale.set(s[0], s[1], 1);
  // a node that follows a bone of its parent puppet (Godot: a RemoteTransform2D under that Bone2D): the bone's move from its
  // rest pose is applied on top of the node's own transform
  const D = followDelta(e); g.matrixAutoUpdate = !D;
  if (D) { const F = R2.M2.mul(D, R2.M2.trs(pos, p.rotation || 0, s)); g.matrix.set(F[0], -F[2], 0, F[4], -F[1], F[3], 0, -F[5], 0, 0, 1, 0, 0, 0, 0, 1); g.matrixWorldNeedsUpdate = true; }
  if (e.mesh && e.mesh.userData.rigged) {
    // puppet mesh: skin the vertices with the posed bones (skeleton space = the node's space, Y down)
    const pv = PV.get(e.o.id), rig = e.o.rig; const pose = (b) => { const k = R2.bonePath(rig, b), ov = pv.inner.get(k) || {}; return { position: ov.position || b.position, rotation: ov.rotation ?? b.rotation, scale: ov.scale || b.scale || [1, 1] }; };
    const pts = R2.skin({ ...e.o, props: p }, pose), pos = e.mesh.geometry.attributes.position; for (let i = 0; i < pts.length / 2; i++) pos.setXYZ(i, pts[i * 2], -pts[i * 2 + 1], 0); pos.needsUpdate = true; e.mesh.geometry.computeBoundingSphere(); e.mesh.geometry.computeBoundingBox();
    const sb = P.sel?.id === e.o.id && P.sel.inner ? R2.boneByPath(rig, P.sel.inner) : null, wv = VP.weights && sb, col = e.mesh.geometry.attributes.color; const mt = e.mesh.material; if (mt.vertexColors !== !!wv) { mt.vertexColors = !!wv; mt.userData.tex ||= mt.map; mt.map = wv ? null : mt.userData.tex; mt.needsUpdate = true; }
    if (wv) { const bi = rig.bones.indexOf(sb); for (let i = 0; i < col.count; i++) { const ws = rig.weights[i] || []; let v = 0; for (let k = 0; k < ws.length; k += 2) if (ws[k] === bi) v = ws[k + 1]; const [r, g, b2] = R2.heat(v); col.setXYZ(i, r, g, b2); } col.needsUpdate = true; }
    e.mesh.matrix.makeScale(p.flip_h ? -1 : 1, p.flip_v ? -1 : 1, 1); e.mesh.matrixWorldNeedsUpdate = true;
  } else if (e.mesh) {
    const [w, h] = e.mesh.userData.size, off = p.offset || [0, 0], c = p.centered !== false;
    const ox = off[0] + (c ? 0 : w / 2), oy = off[1] + (c ? 0 : h / 2), sk = p.skew || 0;
    // Godot's Transform2D with skew, in three's Y-up space: the sprite's own drawing is sheared
    const fh = p.flip_h ? -1 : 1, fv = p.flip_v ? -1 : 1; const m = new THREE.Matrix4().set(fh, Math.sin(sk) * fv, 0, ox, 0, Math.cos(sk) * fv, 0, -oy, 0, 0, 1, 0, 0, 0, 0, 1);
    e.mesh.matrix.copy(m); e.mesh.matrixWorldNeedsUpdate = true;
  }
}

// ---------------------------------------------------------------- selection + gizmo
function targetNode() {
  if (!P.sel) return null; const e = E.get(P.sel.id); if (!e) return null;
  if (P.sel.inner) { const ent = e.inst?.index.get(P.sel.inner); return ent?.node || null; }
  return e.group;
}
function attachGizmo() {
  if (!tctl) return; if (MK) { tctl.detach(); return; }
  if (AJ) { const px = VP.tool !== 'select' && VP.tool !== 'bone' ? ajProxy() : null; if (!px) { tctl.detach(); return; } tctl.camera = activeCamera(); tctl.attach(px); tctl.setMode('translate'); tctl.setSpace('world'); if (tHelper.parent !== scene3) { tHelper.removeFromParent(); scene3.add(tHelper); } const snap = VP.snap; tctl.setTranslationSnap(snap ? (+SET.snap3d || 0.1) : null); return; }
  const n = targetNode(); const o = P.sel && obj(P.sel.id);
  if (!n || VP.tool === 'select' || VP.tool === 'bone' || (o && is2D(o) !== (VP.dim === '2d'))) { tctl.detach(); return; }
  if (VP.dim === '3d' && VP.tool === 'move' && VP.ik && n.isBone && n.parent?.isBone && n.parent.parent?.isBone) { n.updateMatrixWorld(true); n.getWorldPosition(ikTarget.position); if (!ikTarget.parent) scene3.add(ikTarget); ikTarget.userData.bone = n; tctl.camera = activeCamera(); tctl.attach(ikTarget); tctl.setMode('translate'); tctl.setSpace('world'); tctl.showX = tctl.showY = tctl.showZ = true; return; }
  tctl.camera = activeCamera(); tctl.attach(n); tctl.setMode({ move: 'translate', rotate: 'rotate', scale: 'scale' }[VP.tool] || 'translate');
  tctl.setSpace(VP.dim === '2d' ? 'local' : VP.space);
  const two = VP.dim === '2d'; tctl.showZ = !two; tctl.showX = !(two && VP.tool === 'rotate'); tctl.showY = !(two && VP.tool === 'rotate'); if (two && VP.tool === 'rotate') tctl.showZ = true;
  const snap = VP.snap; tctl.setTranslationSnap(snap ? (two ? (+SET.snap2d || 8) : (+SET.snap3d || 0.1)) : null); tctl.setRotationSnap(snap ? THREE.MathUtils.degToRad(+SET.snapdeg || 15) : null); tctl.setScaleSnap(snap ? 0.1 : null);
  if (two) { tHelper.removeFromParent(); scene2.add(tHelper); } else if (tHelper.parent !== scene3) { tHelper.removeFromParent(); scene3.add(tHelper); }
  if (SHIFT && !two && VP.tool === 'rotate') tctl.setRotationSnap(Math.PI / 2);
}
// Shift held while rotating in 3D: the rotate gizmo snaps in 90° steps (to turn a model to face the right way)
let SHIFT = false;
function shiftSnap(on) { if (SHIFT === on) return; SHIFT = on; if (!tctl || VP.dim !== '3d' || VP.tool !== 'rotate') return;
  tctl.setRotationSnap(on ? Math.PI / 2 : VP.snap ? THREE.MathUtils.degToRad(+SET.snapdeg || 15) : null); }
addEventListener('keydown', (e) => { if (e.key === 'Shift') shiftSnap(true); }); addEventListener('keyup', (e) => { if (e.key === 'Shift') shiftSnap(false); }); addEventListener('blur', () => shiftSnap(false));
// ---------------------------------------------------------------- G: grab (Blender). Moves what the gizmo holds with the mouse, in
// the screen's plane: X / Y / Z keep it on that axis, click or Enter confirms, Esc or right-click cancels. On the end bone of a
// 3D chain with IK on, it grabs the IK target, so the chain follows (the same as dragging the gizmo).
let GRAB = null;
export const grabbing = () => !!GRAB;
export const startGrab = () => startModal('grab');
/**
 * Blender's G / R / S: move, rotate or scale what the gizmo holds with the mouse, until a click (or Enter) confirms and Esc or a
 * right-click cancels. X / Y / Z (2D: X / Y) lock an axis (press again to unlock). Grab moves in the screen's plane, Rotate turns
 * around the view axis (or the locked axis) by the angle around the object, Scale by the distance to the object. On the end
 * bone of a 3D limb with IK on, Grab drags the IK target (the same as the gizmo).
 */
export function startModal(mode = 'grab') {
  if (GRAB) return true; if (!P.sel) return false; const want = { grab: 'move', rotate: 'rotate', scale: 'scale' }[mode], prevTool = VP.tool;
  if (VP.tool !== want) { VP.tool = want; attachGizmo(); }
  const n = tctl.object; if (!n) { if (prevTool !== VP.tool) { VP.tool = prevTool; attachGizmo(); } return false; }
  const cam = activeCamera(); n.updateMatrixWorld(true); const p0 = n.getWorldPosition(new THREE.Vector3()), normal = cam.getWorldDirection(new THREE.Vector3());
  GRAB = { n, mode, prevTool, p0, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, p0), start: null, sm: null, axis: null, local0: n.position.clone(), q0: n.getWorldQuaternion(new THREE.Quaternion()), s0: n.scale.clone(), num: '', last: null };
  const two = VP.dim === '2d', label = { grab: 'Grab', rotate: 'Rotate', scale: 'Scale' }[mode];
  checkpoint(label); orbit.enabled = false; dom.style.cursor = mode === 'grab' ? 'move' : 'crosshair';
  emit('toast', `${label}: move the mouse · ${two ? 'X / Y' : 'X / Y / Z'} lock an axis · type a number (${mode === 'rotate' ? 'degrees' : mode === 'scale' ? 'factor' : 'distance'}; Backspace fixes it) · click or Enter to confirm · Esc or right-click to cancel`);
  const ray = (e) => { const r = renderer.domElement.getBoundingClientRect(); const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), cam); return rc.ray.intersectPlane(GRAB.plane, new THREE.Vector3()); };
  const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  const centre = () => { const r = renderer.domElement.getBoundingClientRect(), v = GRAB.p0.clone().project(cam); return [(v.x + 1) / 2 * r.width + r.left, (1 - v.y) / 2 * r.height + r.top]; };
  const move = (e) => { if (GRAB.num) return;
    if (mode === 'grab') { const hit = ray(e); if (!hit) return; if (!GRAB.start) { GRAB.start = hit; return; }
      let d = hit.clone().sub(GRAB.start); if (GRAB.axis) { const a = new THREE.Vector3(...AX[GRAB.axis]); d = a.multiplyScalar(d.dot(a)); }
      const w = GRAB.p0.clone().add(d); if (n.parent) n.parent.worldToLocal(w); n.position.copy(w); }
    else { const [cx, cy] = centre(); if (!GRAB.sm) { GRAB.sm = [e.clientX, e.clientY]; return; } const [sx, sy] = GRAB.sm;
      if (mode === 'rotate') { const ang = Math.atan2(e.clientY - cy, e.clientX - cx) - Math.atan2(sy - cy, sx - cx);
        const axis = GRAB.axis && !two ? new THREE.Vector3(...AX[GRAB.axis]) : normal.clone().negate(); const sign = GRAB.axis && !two && axis.dot(normal) > 0 ? 1 : -1;
        const wq = new THREE.Quaternion().setFromAxisAngle(axis, sign * ang).multiply(GRAB.q0), pq = n.parent ? n.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion(); n.quaternion.copy(pq.invert().multiply(wq)); }
      else { const f = Math.max(0.01, Math.hypot(e.clientX - cx, e.clientY - cy) / Math.max(4, Math.hypot(sx - cx, sy - cy))); n.scale.copy(GRAB.s0); if (GRAB.axis) n.scale[GRAB.axis] *= f; else n.scale.multiplyScalar(f); } }
    n.updateMatrixWorld(true); gizmoChanged(); invalidate(); };
  // a typed value (Blender): grab = distance along the locked axis (X if none), rotate = degrees about the locked axis (the view's if
  // none), scale = factor (on the locked axis, or all)
  const typed = () => { const v = parseFloat(GRAB.num); if (!Number.isFinite(v)) { emit('toast', `${label}${GRAB.axis ? ' ' + GRAB.axis.toUpperCase() : ''}: ${GRAB.num || 'type a number'}`); return; }
    if (mode === 'grab') { const a = new THREE.Vector3(...AX[GRAB.axis || 'x']); if (two && (GRAB.axis || 'x') === 'y') a.y = -1; const w = GRAB.p0.clone().addScaledVector(a, v); if (n.parent) n.parent.worldToLocal(w); n.position.copy(w); }
    else if (mode === 'rotate') { const axis = GRAB.axis && !two ? new THREE.Vector3(...AX[GRAB.axis]) : two ? new THREE.Vector3(0, 0, -1) : normal.clone().negate(); const wq = new THREE.Quaternion().setFromAxisAngle(axis, v * Math.PI / 180).multiply(GRAB.q0), pq = n.parent ? n.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion(); n.quaternion.copy(pq.invert().multiply(wq)); }
    else { n.scale.copy(GRAB.s0); if (GRAB.axis) n.scale[GRAB.axis] *= v; else n.scale.multiplyScalar(v); }
    n.updateMatrixWorld(true); gizmoChanged(); invalidate(); emit('toast', `${label}${GRAB.axis ? ' ' + GRAB.axis.toUpperCase() : ''}: ${GRAB.num}${mode === 'rotate' ? '°' : ''}`); };
  // the locked axis, drawn through the object like Blender (X red, Y green, Z blue)
  const axisLine = () => { if (GRAB.line) { GRAB.line.parent?.remove(GRAB.line); GRAB.line.geometry.dispose(); GRAB.line = null; } if (!GRAB.axis) return invalidate();
    const a = new THREE.Vector3(...AX[GRAB.axis]).multiplyScalar(two ? 100000 : 1000), c = { x: 0xe5484d, y: 0x6ccf4f, z: 0x4f8fe5 }[GRAB.axis];
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([GRAB.p0.clone().sub(a), GRAB.p0.clone().add(a)]), new THREE.LineBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: 0.85 }));
    l.renderOrder = 999; (two ? scene2 : scene3).add(l); GRAB.line = l; invalidate(); };
  const end = (ok) => { removeEventListener('pointermove', move, true); removeEventListener('pointerdown', down, true); removeEventListener('keydown', key, true); removeEventListener('contextmenu', ctx, true);
    const g = GRAB; if (g.line) { g.line.parent?.remove(g.line); g.line.geometry.dispose(); } GRAB = null; orbit.enabled = VP.dim === '3d'; dom.style.cursor = '';
    if (!ok) { if (undo()) P.redo.pop(); } else { markDirty('anim'); emit('keys'); emit('props'); }
    if (g.prevTool !== VP.tool) { VP.tool = g.prevTool; emit('tool', VP.tool); } attachGizmo(); invalidate(); };
  const down = (e) => { e.preventDefault(); e.stopPropagation(); end(e.button === 0); };
  const ctx = (e) => { e.preventDefault(); e.stopPropagation(); };
  // while a transform runs every key belongs to it (Delete or Backspace fix the typed number, they never delete the object)
  const key = (e) => { const k = e.key.toLowerCase(); e.preventDefault(); e.stopImmediatePropagation();
    if (['x', 'y', 'z'].includes(k)) { if (two && k === 'z') return; GRAB.axis = GRAB.axis === k ? null : k; axisLine(); if (GRAB.num) return typed(); emit('toast', `${label}${GRAB.axis ? ' along ' + GRAB.axis.toUpperCase() : ': free'}`); return; }
    if (/^[0-9]$/.test(k) || (k === '.' && !GRAB.num.includes('.')) || (k === ',' && !GRAB.num.includes('.'))) { GRAB.num += k === ',' ? '.' : k; return typed(); }
    if (k === '-' || k === 'subtract') { GRAB.num = GRAB.num.startsWith('-') ? GRAB.num.slice(1) : '-' + GRAB.num; return typed(); }
    if (k === 'backspace' || k === 'delete') { GRAB.num = GRAB.num.slice(0, -1); if (!GRAB.num) { n.position.copy(GRAB.local0); n.scale.copy(GRAB.s0); const pq = n.parent ? n.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion(); n.quaternion.copy(pq.invert().multiply(GRAB.q0)); n.updateMatrixWorld(true); gizmoChanged(); invalidate(); emit('toast', `${label}: type a number, or move the mouse`); return; } return typed(); }
    if (k === 'escape') end(false); else if (k === 'enter') end(true); };
  addEventListener('pointermove', move, true); addEventListener('pointerdown', down, true); addEventListener('keydown', key, true); addEventListener('contextmenu', ctx, true);
  return true;
}
function gizmoChanged() {
  if (AJ && tctl.object === JPROXY) return ajProxyMoved();
  const n = tctl.object; if (!n || !P.sel) return; const o = obj(P.sel.id); if (!o) return; const t = { obj: o, inner: P.sel.inner || '' };
  if (n === ikTarget) { const bone = ikTarget.userData.bone, e = E.get(o.id); const chain = R3.solveIK3(bone, ikTarget.position.clone(), Math.max(2, +VP.ikChain || 2));
    for (const j of chain) { const key = e.inst.index.byNode.get(j); if (key) writeValue({ obj: o, inner: key }, 'quaternion', j.quaternion.toArray()); } emit('props'); invalidate(); return; }
  if (is2D(o) && !t.inner) {
    if (VP.tool === 'move') writeValue(t, 'position', [n.position.x, -n.position.y]);
    if (VP.tool === 'rotate') writeValue(t, 'rotation', -n.rotation.z);
    if (VP.tool === 'scale') writeValue(t, 'scale', [n.scale.x, n.scale.y]);
  } else {
    if (VP.tool === 'move') writeValue(t, 'position', n.position.toArray());
    if (VP.tool === 'rotate') writeValue(t, 'quaternion', n.quaternion.toArray());
    if (VP.tool === 'scale') writeValue(t, 'scale', n.scale.toArray());
  }
  emit('props'); invalidate();
}
const _b = new THREE.Box3();
function updateSelection() {
  selBox.visible = false; sel2.visible = false; if (!P.sel) return; const e = E.get(P.sel.id); if (!e) return;
  if (is2D(e.o)) {
    if (VP.dim !== '2d' || P.sel.inner) return; const m = e.mesh; let pts;
    if (m && m.userData.rigged && m.geometry.boundingBox) { m.updateMatrixWorld(true); const bb = m.geometry.boundingBox; pts = [[bb.min.x, bb.min.y], [bb.max.x, bb.min.y], [bb.max.x, bb.max.y], [bb.min.x, bb.max.y]].map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(m.matrixWorld)); }
    else if (m) { m.updateMatrixWorld(true); const [w, h] = m.userData.size; pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(m.matrixWorld)); }
    else { e.group.updateMatrixWorld(true); const c = new THREE.Vector3().applyMatrix4(e.group.matrixWorld), r = 10 / cam2.zoom; pts = [[-r, 0], [r, 0], [0, 0], [0, r], [0, -r], [0, 0]].map(([x, y]) => new THREE.Vector3(c.x + x, c.y + y, 0)); }
    sel2.geometry.dispose(); sel2.geometry = new THREE.BufferGeometry().setFromPoints(pts); sel2.visible = true; return;
  }
  if (VP.dim !== '3d') return; const n = targetNode(); if (!n) return; n.updateMatrixWorld(true);
  if (n.isBone || n === ikTarget) { const p = new THREE.Vector3().setFromMatrixPosition(n.matrixWorld), r = 0.04; _b.set(p.clone().subScalar(r), p.clone().addScalar(r)); }
  else _b.setFromObject(n); if (_b.isEmpty()) { const p = new THREE.Vector3().setFromMatrixPosition(n.matrixWorld); _b.set(p.clone().subScalar(0.1), p.clone().addScalar(0.1)); }
  selBox.box.copy(_b); selBox.visible = true;
}

// ---------------------------------------------------------------- 2D view (pixels, Y down like Godot)
const V2 = { x: 576, y: 324, zoom: 0.8 };
function view2() {
  if (!cam2 || !dom) return; const w = dom.clientWidth || 1, h = dom.clientHeight || 1;
  cam2.left = -w / 2; cam2.right = w / 2; cam2.top = h / 2; cam2.bottom = -h / 2; cam2.zoom = V2.zoom; cam2.position.set(V2.x, -V2.y, 1000); cam2.updateProjectionMatrix();
  const [cw, ch] = P.doc?.view?.canvas || [1152, 648]; frame2.geometry.setFromPoints([[0, 0], [cw, 0], [cw, -ch], [0, -ch]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
}
function drawGrid2() {
  grid2.visible = VP.grid; if (!VP.grid) return; const w = dom.clientWidth / V2.zoom, h = dom.clientHeight / V2.zoom; let step = 64; while (step * V2.zoom < 24) step *= 2; while (step * V2.zoom > 120) step /= 2;
  const x0 = Math.floor((V2.x - w / 2) / step) * step, x1 = V2.x + w / 2, y0 = Math.floor((V2.y - h / 2) / step) * step, y1 = V2.y + h / 2, p = [];
  for (let x = x0; x <= x1; x += step) p.push(x, -y0, 0, x, -y1, 0); for (let y = y0; y <= y1; y += step) p.push(x0, -y, 0, x1, -y, 0);
  grid2.geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); grid2.geometry.computeBoundingSphere();
}
export const view2State = () => ({ ...V2 });
export function zoom2(f, cx, cy) { const r = renderer.domElement.getBoundingClientRect(); const wx = V2.x + ((cx ?? r.left + r.width / 2) - r.left - r.width / 2) / V2.zoom, wy = V2.y + ((cy ?? r.top + r.height / 2) - r.top - r.height / 2) / V2.zoom;
  V2.zoom = Math.max(0.05, Math.min(32, V2.zoom * f)); V2.x = wx - ((cx ?? r.left + r.width / 2) - r.left - r.width / 2) / V2.zoom; V2.y = wy - ((cy ?? r.top + r.height / 2) - r.top - r.height / 2) / V2.zoom; view2(); invalidate(); emit('view'); }

// ---------------------------------------------------------------- the Kits panel's character slots: one character shown, the others hidden
// in the viewport only (drawing and picking). Exports, spritesheets and thumbnails still see every character (bulk export keeps working).
export const SOLO = { id: null };
// the bone styles (2D and 3D), the toolbar button cycles them
export const BONE_STYLES = [['octa', 'Classic (chunky)'], ['stick', 'Lean'], ['joints', 'High-visibility joints'], ['lines', 'Lines']];
export function cycleBoneStyle() { const i = BONE_STYLES.findIndex(([k]) => k === VP.boneStyle); VP.boneStyle = BONE_STYLES[(i + 1) % BONE_STYLES.length][0]; VP.bones = true; invalidate(); emit('tool', VP.tool); return BONE_STYLES.find(([k]) => k === VP.boneStyle)[1]; }
export const isCharacter = (o) => !o.parent && (o.type === 'model' || o.type === 'sprite' || children(o.id).length > 0);
export function setSolo(id) { SOLO.id = id || null; if (SOLO.id && P.sel) { let r = obj(P.sel.id); while (r?.parent) r = obj(r.parent); if (r && r.id !== SOLO.id && isCharacter(r)) select(null); } invalidate(); emit('solo', SOLO.id); }   // a selection inside a hidden character is dropped: edits never go to the wrong one
/** hidden by the kit view (another character is shown alone): never picked in the viewport */
/** a character left out of the open cutscene (its cast), in the Director */
function castOut(r) { const a = P.ws === 'director' && currentAnim(); return !!(a?.cutscene && a.cast && isCharacter(r) && !a.cast.includes(r.id)); }
export function soloHidden(id) { if (!id) return false; let r = obj(id); while (r?.parent) r = obj(r.parent); return !!r && ((SOLO.id && r.id !== SOLO.id && isCharacter(r)) || castOut(r)); }
function soloHide() {
  const out = []; if (SOLO.id && !obj(SOLO.id)) SOLO.id = null; const cast = P.ws === 'director' && currentAnim()?.cutscene && currentAnim().cast; if (!SOLO.id && !cast) return out;
  for (const e of E.values()) if (e.group.visible && isCharacter(e.o) && ((SOLO.id && e.o.id !== SOLO.id) || (cast && !cast.includes(e.o.id)))) { e.group.visible = false; out.push(e.group); if (e.shapes) e.shapes.visible = false; if (e.helper) { e.helper.visible = false; } }
  return out;
}
const sigOf = (o) => o.type + '|' + (o.asset || '') + '.' + (P.doc.assets[o.asset]?.rev || 0) + '|' + (o.piece || '') + '|' + (o.rig3d?.ver || 0) + '.' + (o.rig3d?.pv || 0) + '|' + (o.applied || '') + '|' + (o.skel ? JSON.stringify(o.skel).length + (o.skel.removed ? 'x' : '') + (o.skel.v || 0) : '');
// ---------------------------------------------------------------- weight painting (3D, auto-rigged models). With Paint on and a bone
// selected, left-drag on the skin adds that bone's influence (Ctrl: subtracts, Shift: smooths); the other bones give way so every vertex
// still adds up to 1. The strokes are kept in rig3d.paint (per mesh, per vertex) and replace the computed weights; undo works per stroke.
export const BRUSH = { radius: 40, strength: 0.5, mode: 'add' };
let WP = null;
function paintTarget() {
  const o = P.sel && obj(P.sel.id); if (!o?.rig3d?.bones?.length) return null; const e = E.get(o.id), ent = P.sel.inner ? e?.inst?.index.get(P.sel.inner) : null;
  return ent?.kind === 'bone' ? { o, e, bone: ent.node.name } : VP.allBones && !P.sel.inner ? { o, e, bone: null } : null;
}
function paintDown(ev) {
  const t = paintTarget(); if (!t) { emit('toast', 'Weight painting: select a bone of an auto-rigged model first (click near its joint)'); return false; }
  checkpoint('Paint weights'); WP = { ...t, mode: ev.shiftKey ? 'smooth' : (ev.ctrlKey || ev.metaKey) ? (BRUSH.mode === 'add' ? 'subtract' : 'add') : BRUSH.mode };
  if (!VP.weights) { VP.weights = true; emit('props'); } paintAt(ev); return true;
}
function paintAt(ev) {
  const cam = activeCamera(); ray.setFromCamera(ndc(ev), cam); const meshes = []; WP.e.inst.root.traverse(m => { if (m.isSkinnedMesh && m.visible) meshes.push(m); });
  const h = ray.intersectObjects(meshes, false)[0]; if (!h) return; const r = renderer.domElement.getBoundingClientRect();
  // the whole skeleton selected: a stroke paints the bone that leads where it starts (Shift smooths every bone at once)
  if (!WP.bone && WP.mode !== 'smooth') { const m = h.object, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, i = h.face.a; let best = -1, bw = -1; for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); best = si.getComponent(i, k); }
    WP.bone = m.skeleton.bones[best]?.name; if (!WP.bone) return; emit('toast', `Painting ${WP.bone} (the bone leading where the stroke started)`); }
  const wr = cam.isOrthographicCamera ? BRUSH.radius * (cam.top - cam.bottom) / cam.zoom / r.height : BRUSH.radius * 2 * h.distance * Math.tan(cam.fov * Math.PI / 360) / r.height;
  for (const m of meshes) paintMesh(m, h.point, wr); invalidate();
}
function meshLinks(m) { // welded twins (split at UV seams) and neighbours, by the rest positions
  if (m.userData._links) return m.userData._links; const pos = m.geometry.attributes.position, n = pos.count, v = new THREE.Vector3(), weld = new Map(), wid = new Int32Array(n);
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); const k = v.x.toFixed(4) + ',' + v.y.toFixed(4) + ',' + v.z.toFixed(4); if (!weld.has(k)) weld.set(k, []); weld.get(k).push(i); }
  const groups = [...weld.values()]; groups.forEach((g, gi) => g.forEach(i => wid[i] = gi)); const nb = groups.map(() => new Set()), idx = m.geometry.index ? m.geometry.index.array : Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < idx.length; t += 3) { const a = wid[idx[t]], b = wid[idx[t + 1]], c = wid[idx[t + 2]]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  return (m.userData._links = { wid, groups, nb });
}
function paintMesh(m, c, wr) {
  const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = si.count, bones = m.skeleton.bones, bi = bones.findIndex(b => b.name === WP.bone), mi = m.userData.paintIdx;
  if ((bi < 0 && WP.mode !== 'smooth') || mi === undefined) return; const L = meshLinks(m), rig = WP.o.rig3d, ov = ((rig.paint ||= {})[mi] ||= {}), v = new THREE.Vector3(), col = g.attributes.color;
  const row = (i) => { const r = new Map(); for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > 0) r.set(si.getComponent(i, k), (r.get(si.getComponent(i, k)) || 0) + w); } return r; };
  const pi = bi >= 0 ? bones.indexOf(bones[bi].parent) : -1, done = new Set(), hits = [];
  for (let i = 0; i < n; i++) { const gi = L.wid[i]; if (done.has(gi)) continue; m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); const d = v.distanceTo(c); if (d > wr) continue; done.add(gi); const f = 1 - d / wr; hits.push([i, gi, f * f * (3 - 2 * f)]); }
  for (const [i, gi, fall] of hits) {
    const r = row(i), s = Math.min(1, BRUSH.strength * fall * 0.35);
    if (WP.mode === 'smooth') { const avg = new Map(); let k = 0; for (const j of L.nb[gi]) { for (const [b, w] of row(L.groups[j][0])) avg.set(b, (avg.get(b) || 0) + w); k++; } if (!k) continue;
      for (const b of new Set([...r.keys(), ...avg.keys()])) r.set(b, (r.get(b) || 0) * (1 - s) + (avg.get(b) || 0) / k * s); }
    else { const cur = r.get(bi) || 0, nw = Math.max(0, Math.min(1, cur + (WP.mode === 'add' ? s : -s))); let others = 0; for (const [b, w] of r) if (b !== bi) others += w;
      if (others > 1e-6) { for (const [b, w] of r) if (b !== bi) r.set(b, w * (1 - nw) / others); r.set(bi, nw); }
      else if (nw < 1 && pi >= 0) { r.set(bi, nw); r.set(pi, 1 - nw); } else r.set(bi, 1); }
    const top = [...r].filter(([, w]) => w > 1e-4).sort((p, q) => q[1] - p[1]).slice(0, 4), tot = top.reduce((p, q) => p + q[1], 0) || 1;
    for (const j of L.groups[gi]) { for (let k = 0; k < 4; k++) { si.setComponent(j, k, top[k]?.[0] ?? 0); sw.setComponent(j, k, top[k] ? top[k][1] / tot : 0); }
      ov[j] = top.map(([b, w]) => [bones[b].name, +(w / tot).toFixed(4)]);
      if (col && bi >= 0 && !VP.allBones) { const w = (top.find(([b]) => b === bi)?.[1] || 0) / tot, [cr, cg, cb] = R2.heat(w); col.setXYZ(j, cr, cg, cb); }
      else if (col) { let cr = 0, cg = 0, cb = 0; for (const [b, w] of top) { const c = new THREE.Color().setHSL((b * 0.618034) % 1, 0.75, 0.55); cr += c.r * w / tot; cg += c.g * w / tot; cb += c.b * w / tot; } col.setXYZ(j, cr, cg, cb); } }
  }
  if (hits.length) { si.needsUpdate = true; sw.needsUpdate = true; if (col) col.needsUpdate = true; }
}
function paintUp() { const { o, e } = WP; if (VP.allBones && WP.mode !== 'smooth') WP.bone = null; WP = null; o.rig3d.pv = (o.rig3d.pv || 0) + 1; e.sig = sigOf(o); markDirty('objects'); emit('props'); }
/** forget every painted weight of a model (back to the computed ones) */
export function resetPaint(o) { if (!o?.rig3d?.paint) return false; checkpoint('Reset painted weights'); delete o.rig3d.paint; o.rig3d.pv = (o.rig3d.pv || 0) + 1; markDirty('objects'); emit('props'); return true; }

// ---------------------------------------------------------------- mouse
const ray = new THREE.Raycaster();
function wirePointer() {
  const el = renderer.domElement; let down = null, pan = null;
  // G / R / S work while the mouse is over the viewport; a right-click without dragging opens the bone display menu
  el.addEventListener('pointerenter', () => { VP.hover = true; }); el.addEventListener('pointerleave', () => { VP.hover = false; });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    el.focus(); if ((MK && e.button === 0 && markerAt(e)) || (AJ && e.button === 0 && !e.altKey && (jointAt(e) || ajBodyPoint(e)))) { orbit.enabled = false; } down = { x: e.clientX, y: e.clientY, b: e.button };
    if (VP.dim === '2d' && (e.button === 1 || e.button === 2 || (e.button === 0 && (e.altKey || spaceDown)))) { pan = { x: e.clientX, y: e.clientY, vx: V2.x, vy: V2.y }; el.setPointerCapture(e.pointerId); }
    else if (VP.dim === '2d' && e.button === 0 && rigDown(e)) { el.setPointerCapture(e.pointerId); down = null; }
    else if (AJ && e.button === 0 && jointDown(e)) { e.stopImmediatePropagation(); el.setPointerCapture(e.pointerId); down = null; }
    else if (MK && e.button === 0 && markerDown(e)) { e.stopImmediatePropagation(); el.setPointerCapture(e.pointerId); down = null; }
    else if (VP.paint && VP.dim === '3d' && !MK && e.button === 0 && !e.altKey && paintDown(e)) { orbit.enabled = false; el.setPointerCapture(e.pointerId); down = null; }
  });
  el.addEventListener('pointermove', (e) => { if (WP) { paintAt(e); return; } if (MD) { markerMove(e); return; } if (JD || JDRAW) { jointMove(e); return; } if (RD) { rigMove(e); return; } if (pan) { V2.x = pan.vx - (e.clientX - pan.x) / V2.zoom; V2.y = pan.vy - (e.clientY - pan.y) / V2.zoom; view2(); invalidate(); } });
  el.addEventListener('pointerup', (e) => {
    if (WP) { paintUp(); orbit.enabled = true; return; } if (RD) { rigUp(e); return; } if (MD) { MD = null; orbit.enabled = true; emit('markers'); return; } if (JD || JDRAW) { jointUp(); orbit.enabled = true; return; }
    const was = pan; pan = null; if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4, b = down.b; down = null;
    if (moved || dragging || (was && b !== 2)) return;   /* a right-click that did not pan (2D) still opens the menu */
    if (b === 0 && !AJ) pick(e, false); if (b === 2 && !GRAB && !WP && !MK && !AJ) { pick(e, false); emit('viewport-menu', e); }   // right-click: select what is under the mouse, then its menu (with the bone display)
  });
  el.addEventListener('dblclick', (e) => pick(e, true));
  el.addEventListener('wheel', (e) => { if (VP.dim !== '2d') return; e.preventDefault(); zoom2(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
let spaceDown = false; addEventListener('keydown', (e) => { if (e.code === 'Space') spaceDown = true; }); addEventListener('keyup', (e) => { if (e.code === 'Space') spaceDown = false; });
/** where the mouse points on the ground (y = 0) of the 3D view, or null */
export function groundPoint(x, y) { if (VP.dim !== '3d') return null; ray.setFromCamera(ndc({ clientX: x, clientY: y }), VP.ortho ? camO : cam3); const p = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p.toArray() : null; }
export const viewportEl = () => renderer?.domElement;
function ndc(e) { const r = renderer.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
/** click = select the node under the mouse; double-click (or Alt+click) in 3D selects the part or bone inside a model */
function pick(e, deep) { const hid = soloHide(); try { pickIn(e, deep); } finally { for (const g of hid) g.visible = true; } }
function pickIn(e, deep) {
  const cam = activeCamera(); ray.setFromCamera(ndc(e), cam);
  if (VP.dim === '3d' && B3.size) { const hb = boneAt(e.clientX, e.clientY); if (hb) { select(hb.e.o.id, R2.bonePath(hb.e.o.rig, hb.b)); return; } }   // a bone of a 2D actor placed in 3D
  if (VP.dim === '2d') {
    const hb = boneAt(e.clientX, e.clientY); if (hb) { select(hb.e.o.id, R2.bonePath(hb.e.o.rig, hb.b)); return; }
    select(spriteAt(e)); return;
  }
  // bones first (small screen-space targets), when the bones are shown
  if (VP.bones && (deep || e.altKey || (P.sel && obj(P.sel.id)?.type === 'model'))) {
    const r = renderer.domElement.getBoundingClientRect(); let best = null, bd = 12;
    for (const ent of E.values()) { if (!ent.inst || !ent.group.visible) continue; if (!deep && !e.altKey && P.sel?.id !== ent.o.id) continue;
      for (const [key, x] of ent.inst.index) { if (x.kind !== 'bone') continue; const p = new THREE.Vector3().setFromMatrixPosition(x.node.matrixWorld).project(cam); if (p.z > 1) continue;
        const sx = (p.x + 1) / 2 * r.width + r.left, sy = (1 - p.y) / 2 * r.height + r.top, d = Math.hypot(sx - e.clientX, sy - e.clientY); if (d < bd) { bd = d; best = [ent.o.id, key]; } } }
    // with the bone shapes shown, a click anywhere along a bone (not only near its joint) selects it
    if (!best && VP.boneStyle !== 'lines') { let bs = 7; const scr = (v) => { const p = v.clone().project(cam); return p.z > 1 ? null : [(p.x + 1) / 2 * r.width + r.left, (1 - p.y) / 2 * r.height + r.top]; };
      for (const ent of E.values()) { if (!ent.shapes?.visible || soloHidden(ent.o.id)) continue; if (!deep && !e.altKey && P.sel?.id !== ent.o.id) continue;
        for (const s of boneSegments(ent)) { const a = scr(s.head), b = scr(s.tail); if (!a || !b) continue; const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((e.clientX - a[0]) * dx + (e.clientY - a[1]) * dy) / L)), d = Math.hypot(a[0] + t * dx - e.clientX, a[1] + t * dy - e.clientY); if (d < bs) { bs = d; best = [ent.o.id, s.key]; } } } }
    if (best) { select(best[0], best[1]); return; }
  }
  const meshes = []; root3.traverse(n => { if (n.isMesh && n.visible && !soloHidden(n.userData.objId || findObjId(n))) meshes.push(n); });
  const h = ray.intersectObjects(meshes, false)[0]; if (!h) { select(null); return; }
  let n = h.object; const id = n.userData.objId || findObjId(n); if (!id) { select(null); return; }
  if ((deep || e.altKey) && E.get(id)?.inst) { const key = E.get(id).inst.index.byNode.get(n); if (key) { select(id, key); return; } }
  select(id);
}
function spriteAt(e) {
  ray.setFromCamera(ndc(e), cam2); const meshes = [...E.values()].filter(x => x.mesh && x.group.visible && x.mesh.visible && !soloHidden(x.o.id)).map(x => x.mesh);
  const hits = ray.intersectObjects(meshes, false).sort((a, b) => b.object.renderOrder - a.object.renderOrder); const h = hits.find(x => alphaAt(x)); return h ? h.object.userData.objId : null;
}
function findObjId(n) { while (n) { if (n.userData?.objId) return n.userData.objId; n = n.parent; } return null; }
// transparent pixels of a picture do not catch clicks
function alphaAt(hit) {
  const img = hit.object.material.map?.image; if (!img || !hit.uv) return true;
  try { const c = alphaAt.c ||= document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d', { willReadFrequently: true }); x.clearRect(0, 0, 1, 1);
    x.drawImage(img, Math.floor(hit.uv.x * img.width), Math.floor((1 - hit.uv.y) * img.height), 1, 1, 0, 0, 1, 1); return x.getImageData(0, 0, 1, 1).data[3] > 10; } catch { return true; }
}

// ---------------------------------------------------------------- camera helpers
export function frameSelected() {
  if (VP.dim === '2d') { const e = P.sel && E.get(P.sel.id); if (e?.mesh) { const p = new THREE.Vector3().setFromMatrixPosition(e.mesh.matrixWorld); V2.x = p.x; V2.y = -p.y; const [w, h] = e.mesh.userData.size; V2.zoom = Math.min(4, 0.7 * Math.min(dom.clientWidth / w, dom.clientHeight / h)); }
    else { const [cw, ch] = P.doc?.view?.canvas || [1152, 648]; V2.x = cw / 2; V2.y = ch / 2; V2.zoom = Math.min(dom.clientWidth / cw, dom.clientHeight / ch) * 0.9; } view2(); invalidate(); return; }
  const n = targetNode() || root3; _b.setFromObject(n); if (_b.isEmpty()) _b.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
  const c = _b.getCenter(new THREE.Vector3()), r = Math.max(0.3, _b.getSize(new THREE.Vector3()).length() / 2), dir = cam3.position.clone().sub(orbit.target).normalize();
  orbit.target.copy(c); cam3.position.copy(c).addScaledVector(dir, r / Math.sin(THREE.MathUtils.degToRad(cam3.fov / 2)) * 1.05); orbit.update(); invalidate();
}
export function viewAxis(axis, opposite) {
  const d = cam3.position.distanceTo(orbit.target), v = { front: [0, 0, 1], right: [1, 0, 0], top: [0, 1, 0.0001] }[axis].map(x => x * (opposite ? -1 : 1) * d);
  cam3.position.copy(orbit.target).add(new THREE.Vector3(...v)); orbit.update(); setOrtho(true);
}
export function screenshot(w = 0) { invalidate(); applyPose(); renderer.render(VP.dim === '2d' ? scene2 : scene3, activeCamera()); const url = renderer.domElement.toDataURL('image/png'); return w ? url : url; }
export const stats = () => ({ objects: E.size, frames, size: [dom?.clientWidth, dom?.clientHeight] });
export const rotationDeg = (q) => quatToEuler(q);

// ---------------------------------------------------------------- 2D rigging in the viewport: draw bones, pick them, pose them (FK / IK), make them (Bone tool)
/** the camera that draws an entry: a 2D actor placed in the 3D scene is seen by the 3D view */
const in3View = (e) => { let g = e.group; while (g.parent) g = g.parent; return g === scene3; };
const projCam = (e) => in3View(e) ? (VP.ortho ? camO : cam3) : cam2;
function skelToScreen(e, x, y) { const r = renderer.domElement.getBoundingClientRect(); const v = new THREE.Vector3(x, -y, 0).applyMatrix4(e.group.matrixWorld).project(projCam(e)); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; }
function screenToSkel(e, cx, cy) { const r = renderer.domElement.getBoundingClientRect(); const v = new THREE.Vector3(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1, 0).unproject(cam2); v.z = 0; e.group.updateMatrixWorld(true); v.applyMatrix4(new THREE.Matrix4().copy(e.group.matrixWorld).invert()); return [v.x, -v.y]; }
/** the followed bone's posed transform × the inverse of its rest transform (in the parent puppet's space, Y down), or null */
function followDelta(e) {
  const par = e.o.follow && e.o.parent ? E.get(e.o.parent) : null, rig = par?.o.rig; const b = rig?.bones?.find(x => x.name === e.o.follow); if (!b) return null;
  return R2.M2.mul(posedMats(par).get(b.id), R2.M2.inv(R2.worldMats(rig).get(b.id)));
}
function posedMats(e) { const rig = e.o.rig, pv = PV.get(e.o.id); return R2.worldMats(rig, (b) => { const ov = pv?.inner.get(R2.bonePath(rig, b)) || {}; return { position: ov.position || b.position, rotation: ov.rotation ?? b.rotation, scale: ov.scale || b.scale || [1, 1] }; }); }
const rigged = () => [...E.values()].filter(x => x.o.type === 'sprite' && x.mesh && x.o.rig && x.group.visible && !soloHidden(x.o.id) && in3View(x) === (VP.dim === '3d'));
function drawRigOverlay() {
  const acc = ACC(); const selE = P.sel && E.get(P.sel.id);
  for (const e of rigged()) {
    const isSel = selE === e, rig = e.o.rig;
    if (isSel && (VP.mesh || VP.tool === 'bone') && R2.hasMesh(e.o)) { const pos = e.mesh.geometry.attributes.position, idx = e.mesh.geometry.index; if (pos && idx) { e.mesh.updateMatrixWorld(true); const r = renderer.domElement.getBoundingClientRect(), sp = []; const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(e.mesh.matrixWorld).project(projCam(e)); sp.push([(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]); }
      octx.strokeStyle = 'rgba(255,255,255,0.28)'; octx.lineWidth = 1; octx.beginPath(); const I = idx.array; for (let t = 0; t < I.length; t += 3) { const a = sp[I[t]], b = sp[I[t + 1]], c = sp[I[t + 2]]; octx.moveTo(a[0], a[1]); octx.lineTo(b[0], b[1]); octx.lineTo(c[0], c[1]); octx.closePath(); } octx.stroke(); } }
    if (!VP.bones || !rig.bones.length) continue; const W = posedMats(e);
    octx.globalAlpha = VP.boneFront ? 1 : 0.35;   // In Front off (2D): the bones are faint, so the drawing reads
    for (const b of rig.bones) { const M = W.get(b.id), h = skelToScreen(e, ...R2.M2.pt(M, 0, 0)), t = skelToScreen(e, ...R2.M2.pt(M, b.length, 0)); const sel = isSel && P.sel.inner === R2.bonePath(rig, b);
      R2.drawBone(octx, h, t, sel, isSel ? '#e8e8e8' : '#9a9a9a', acc, VP.boneStyle); }
    octx.globalAlpha = 1;
  }
  if (RD?.kind === 'new' && RD.tail) { const h = skelToScreen(RD.e, ...RD.head), t = skelToScreen(RD.e, ...RD.tail); R2.drawBone(octx, h, t, true, '#fff', acc); }
}
/** the bone under the mouse: { e, b, part: 'head' | 'tail' | 'body' } */
function boneAt(cx, cy) {
  if (!VP.bones) return null; const r = renderer.domElement.getBoundingClientRect(), x = cx - r.left, y = cy - r.top; let best = null, bd = 9;
  for (const e of rigged()) { const W = posedMats(e); for (const b of e.o.rig.bones) { const M = W.get(b.id), h = skelToScreen(e, ...R2.M2.pt(M, 0, 0)), t = skelToScreen(e, ...R2.M2.pt(M, b.length, 0));
    const dt = Math.hypot(x - t[0], y - t[1]), dh = Math.hypot(x - h[0], y - h[1]); if (dt < bd) { bd = dt; best = { e, b, part: 'tail' }; } if (dh < bd) { bd = dh; best = { e, b, part: 'head' }; }
    const dx = t[0] - h[0], dy = t[1] - h[1], L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - h[0]) * dx + (y - h[1]) * dy) / L)), d = Math.hypot(x - h[0] - u * dx, y - h[1] - u * dy); if (d < bd - 2) { bd = d; best = { e, b, part: 'body' }; } } }
  return best;
}
let RD = null;    // the current rig drag
const poseOf = (o, b) => { const t = { obj: o, inner: R2.bonePath(o.rig, b) }; return { position: effectiveValue(t, 'position'), rotation: effectiveValue(t, 'rotation'), scale: effectiveValue(t, 'scale') }; };
function rigDown(ev) {
  const hit = boneAt(ev.clientX, ev.clientY);
  if (VP.tool === 'bone') {
    // Bone tool: drag on the selected sprite to draw a bone (from the selected bone's tail = a connected child); drag a head or tail to edit the rest pose
    // Blender-like: drag a tail = extrude a connected child bone; Alt+drag a joint (or drag a root's head) = move that joint in the rest pose
    if (hit && P.sel?.id === hit.e.o.id && ((hit.part === 'head' && (!hit.b.parent || ev.altKey)) || (hit.part === 'tail' && ev.altKey))) { select(hit.e.o.id, R2.bonePath(hit.e.o.rig, hit.b)); checkpoint('Edit bone'); RD = { kind: 'edit', e: hit.e, b: hit.b, part: hit.part, paths: R2.allBonePaths(hit.e.o.rig) }; return true; }
    if (hit && hit.part === 'tail' && P.sel?.id === hit.e.o.id) select(hit.e.o.id, R2.bonePath(hit.e.o.rig, hit.b));
    if (hit && hit.part === 'body' && P.sel?.id === hit.e.o.id) { select(hit.e.o.id, R2.bonePath(hit.e.o.rig, hit.b)); return true; }
    const under = spriteAt(ev); const e = P.sel && E.get(P.sel.id);
    if (under && (!e || under !== e.o.id)) return false;              // a click on another picture selects it
    if (!e || e.o.type !== 'sprite' || !e.mesh) { emit('toast', 'Select a picture (Sprite2D) first, then draw bones on it with the Bone tool'); return true; }
    checkpoint('Add bone'); let made = false; if (!R2.hasMesh(e.o)) { R2.makePuppet(e.o, e.mesh.material.map.image); spriteGeometry(e); applyPose(); made = true; }
    const head = screenToSkel(e, ev.clientX, ev.clientY); let parent = null;
    const selB = P.sel.inner && R2.boneByPath(e.o.rig, P.sel.inner);
    if (selB) { const M = R2.worldMats(e.o.rig).get(selB.id), tl = R2.M2.pt(M, selB.length, 0), ts = skelToScreen(e, ...tl), r = renderer.domElement.getBoundingClientRect();
      if (Math.hypot(ev.clientX - r.left - ts[0], ev.clientY - r.top - ts[1]) < 14) { parent = selB.id; head[0] = tl[0]; head[1] = tl[1]; } else if (ev.shiftKey) parent = selB.id; }
    RD = { kind: 'new', e, head, tail: null, parent, made }; return true;
  }
  if (!hit) return false;
  const o = hit.e.o, key = R2.bonePath(o.rig, hit.b); select(o.id, key); checkpoint('Pose bone');
  const W = posedMats(hit.e), M = W.get(hit.b.id), head = R2.M2.pt(M, 0, 0);
  const ik = hit.part === 'tail' && (VP.ik !== ev.ctrlKey) && hit.b.parent;
  RD = { kind: ik ? 'ik' : hit.part === 'head' && !hit.b.parent ? 'move' : 'fk', e: hit.e, b: hit.b, head, a0: Math.atan2(...screenToSkel(hit.e, ev.clientX, ev.clientY).map((v, i) => v - head[i]).reverse()), r0: poseOf(o, hit.b).rotation, p0: poseOf(o, hit.b).position.slice(), m0: screenToSkel(hit.e, ev.clientX, ev.clientY), parentAng: hit.b.parent ? R2.M2.angle(W.get(hit.b.parent)) : 0 };
  return true;
}
function rigMove(ev) {
  const d = RD, e = d.e, o = e.o, m = screenToSkel(e, ev.clientX, ev.clientY), t = (b) => ({ obj: o, inner: R2.bonePath(o.rig, b) });
  if (d.kind === 'new') { d.tail = m; invalidate(); return; }
  if (d.kind === 'edit') { if (d.part === 'tail') R2.editBone(o, d.b, null, m); else R2.editBone(o, d.b, m, null); if (o.rig.auto !== false) R2.bindWeights(o); invalidate(); return; }
  if (d.kind === 'move') { writeValue(t(d.b), 'position', [d.p0[0] + m[0] - d.m0[0], d.p0[1] + m[1] - d.m0[1]]); }
  if (d.kind === 'fk') { const a = Math.atan2(m[1] - d.head[1], m[0] - d.head[0]); let r = d.r0 + (a - d.a0); if (VP.snap) { const st = (+SET.snapdeg || 15) * Math.PI / 180; r = Math.round(r / st) * st; } writeValue(t(d.b), 'rotation', r); }
  if (d.kind === 'ik') { const rots = R2.solveIK(o.rig, d.b, m, Math.max(2, +VP.ikChain || 2), (b) => poseOf(o, b)); for (const [id, r] of Object.entries(rots)) writeValue(t(o.rig.bones.find(b => b.id === id)), 'rotation', r); }
  emit('props'); invalidate();
}
function rigUp() {
  const d = RD; RD = null; const o = d.e.o;
  if (d.kind === 'new') { if (!d.tail || Math.hypot(d.tail[0] - d.head[0], d.tail[1] - d.head[1]) < 3) { if (d.made) markDirty('rig'); else P.undo.pop(); invalidate(); return; }
    const b = R2.addBone(o, d.head, d.tail, d.parent); markDirty('rig'); select(o.id, R2.bonePath(o.rig, b)); emit('toast', `Bone “${b.name}” added: drag from its tail to chain the next one`); return; }
  if (d.kind === 'edit') { R2.bindWeights(o); renamePaths(o, d.paths); markDirty('rig'); return; }
  markDirty('anim'); emit('keys'); emit('props');
}
/** keep animation tracks pointing at bones whose path changed (rename, delete, new parent) */
export function renamePaths(o, before) {
  const base = objectPathOf(o) + '/'; const now = R2.allBonePaths(o.rig);
  for (const a of P.doc.anims) for (const tr of a.tracks) for (const [id, old] of before) { const nw = now.get(id); if (!nw || nw === old) continue; if (tr.path.startsWith(base + old + ':') || tr.path === base + old) tr.path = base + nw + tr.path.slice((base + old).length); }
  if (o.nodes) { const nn = {}; for (const [k, v] of Object.entries(o.nodes)) { const id = [...before].find(([, old]) => old === k)?.[0]; const nw = id ? now.get(id) : k; if (nw) nn[nw] = v; } o.nodes = nn; }
}
const objectPathOf = (o) => { const parts = []; let c = o; while (c) { parts.unshift(c.name); c = c.parent ? obj(c.parent) : null; } return parts.join('/'); };

// ---------------------------------------------------------------- auto-rig markers (Mixamo-style): drag them in the front view
let MK = null, MD = null;     // { o, e, m: markers, sym, cx }  /  the marker being dragged
export const markerState = () => MK;
export function startMarkers(o, markers, sym = true) {
  const e = E.get(o.id); if (!e?.inst) return false; setDim('3d'); select(o.id);
  // placing markers: the model at rest and the bones hidden (they would cover the body); leaving puts both back as they were
  const prev = MK?.prev || { bones: VP.bones, rest: VP.rest }; VP.bones = false; VP.rest = true; R3.poseAt(e, null, 0);
  R3.freshBounds(e.inst.root); const box = new THREE.Box3().setFromObject(e.inst.root), inv = new THREE.Matrix4().copy(e.inst.root.matrixWorld).invert(), lb = box.clone().applyMatrix4(inv);
  MK = { o, e, prev, m: markers || R3.guessMarkers(lb, e.inst.root), sym, fingers: true, cx: (lb.min.x + lb.max.x) / 2, zc: (box.min.z + box.max.z) / 2 };
  orbit.enableRotate = false; tctl.detach(); viewAxis('front'); frameSelected(); invalidate(); return true;
}
export function stopMarkers() { if (MK?.prev) { VP.bones = MK.prev.bones; VP.rest = MK.prev.rest; emit('tool', VP.tool); } MK = null; orbit.enableRotate = true; orbit.enabled = true; attachGizmo(); invalidate(); }
export function setMarkerSym(on) { if (MK) MK.sym = on; }
// ---------------------------------------------------------------- adjusting the auto-rig's joints by hand ("fix it yourself")
// The model at rest, a dot on every joint (bone heads, and the ends of the last bones): drag one to move it in the view's plane
// (orbit to fix depth from the side). Bones that meet there follow; with Mirror, the other side's joint moves too. Apply rebuilds
// the skin weights for the new joints. Edit markers… makes the skeleton again from the markers (the hand-made changes go away).
// ---------------------------------------------------------------- Edit skeleton (3D, like Blender's edit mode for an armature)
// The draft skeleton lives in the document (o.rigEdit.bones, model space), so undo, saving and leaving the mode keep it; Bind (the Rig
// panel) turns it into the real skeleton. A dot is a joint: click it to select it, drag it, or move it with the Move gizmo or G (axis
// lock and typed numbers work). E extrudes a new bone from the selected joint and its end follows the mouse until a click. Dragging on
// the body draws a bone inside it (at the middle of the body's thickness under the mouse). Mirror: a bone's partner on the other side
// (LeftArm / RightArm, hand.L / hand.R) is made, moved and deleted with it; middle bones stay on the middle line.
let AJ = null, JD = null, JDRAW = null; const JPROXY = new THREE.Object3D();
export const jointState = () => AJ;
const r4 = (v) => v.map(x => +(+x).toFixed(4));
const ajSetB = (list) => { AJ.o.rigEdit.bones = list; AJ.b = list; };
function ajSync() {   // after undo / redo / any change: read the draft back from the document
  if (!AJ) return; const o = obj(AJ.oid); if (!o?.rigEdit) { stopJoints(); return; } AJ.o = o; AJ.b = o.rigEdit.bones; const e = E.get(o.id); if (e?.inst) AJ.e = e;
  if (AJ.hi && !AJ.b.some(b => b.name === AJ.hi)) { AJ.hi = null; AJ.end = null; } attachGizmo(); invalidate(); }
on('change', () => { if (AJ) setTimeout(ajSync, 0); });
export function startJoints(o) {
  const e = E.get(o.id); if (!e?.inst) return false; if (AJ && AJ.oid === o.id) return true;
  if (!o.rig3d?.bones?.length && !o.rigEdit && [...e.inst.index.values()].some(x => x.kind === 'bone')) return false;   // it came with its own skeleton
  if (AJ) stopJoints(); setDim('3d'); select(o.id);
  if (!o.rigEdit) { checkpoint('Edit skeleton'); o.rigEdit = { bones: JSON.parse(JSON.stringify(o.rig3d?.bones || [])) }; }
  const prev = { bones: VP.bones, rest: VP.rest }; VP.bones = false; VP.rest = true; if (o.rig3d?.bones?.length) R3.poseAt(e, null, 0); R3.freshBounds(e.inst.root);
  const lb = new THREE.Box3().setFromObject(e.inst.root).applyMatrix4(new THREE.Matrix4().copy(e.inst.root.matrixWorld).invert());
  AJ = { oid: o.id, o, e, prev, b: o.rigEdit.bones, sym: o.rig3d?.sym !== false, cx: o.rig3d?.markers?.chin?.[0] ?? (lb.min.x + lb.max.x) / 2, hi: null, end: null, ap: true, H: lb.max.y - lb.min.y, y0: lb.min.y, z: (lb.min.z + lb.max.z) / 2 };
  addEventListener('keydown', ajKey, true); attachGizmo(); invalidate(); emit('joints'); return true;
}
/** leave the mode (the draft stays in the document until it is bound or discarded) */
export function stopJoints() { removeEventListener('keydown', ajKey, true); const a = AJ; AJ = null; JD = null; JDRAW = null; JPROXY.removeFromParent();
  if (a?.prev) { VP.bones = a.prev.bones; VP.rest = a.prev.rest; emit('tool', VP.tool); } orbit.enabled = true; attachGizmo(); invalidate(); emit('joints'); }
export const setJointSym = (on) => { if (AJ) AJ.sym = on; };
let AJCLIP = null;
const ajUnique = (n) => { if (!AJ.b.some(b => b.name === n)) return n; const m = /^(.*?)(\.\d{3})?([._][LlRr])?$/.exec(n), base = m[1], suf = m[3] || ''; let i = 1, k; do k = `${base}.${String(i++).padStart(3, '0')}${suf}`; while (AJ.b.some(b => b.name === k)); return k; };
const ajKids = (name) => AJ.b.filter(b => b.parent === name);
const ajDesc = (name) => { const out = [], walk = (n) => { for (const c of ajKids(n)) { out.push(c); walk(c.name); } }; walk(name); return out; };
const ajSel = () => AJ?.b.find(b => b.name === AJ.hi) || null;
const ajFlipName = (n) => mirrorName(n) || (/[._][LlRr]$/.test(n) ? n : n + '.R');
const ajPartner = (b) => { const pn = AJ.sym && mirrorName(b.name); return pn ? AJ.b.find(x => x.name === pn) || null : null; };
const nextName = (s) => { const m = /^(.*?)(\.\d{3})?([._][LlRr])?$/.exec(s.name); return ajUnique(m[1] + '.001' + (m[3] || '')); };
function ajSelect(name, end = 'tail') { AJ.hi = name; AJ.end = name ? end : null; attachGizmo(); emit('joints'); invalidate(); }
/** a new bone from p (model space) to q, under parent; with Mirror on, its partner on the other side too. Returns the new bone. */
function ajNewBone(p, q, parent, name) {
  const off = Math.abs(p[0] - AJ.cx) > 0.015 * AJ.H || Math.abs(q[0] - AJ.cx) > 0.015 * AJ.H, left = (p[0] + q[0]) / 2 > AJ.cx;
  // names: a bone on one side gets a side (.L / .R, so its partner pairs up); a chain keeps its parent's side and name
  let nm = name; if (!nm) { const par = parent && AJ.b.find(b => b.name === parent), m = par && /^(.*?)(\.\d{3})?([._][LlRr])?$/.exec(par.name);
    if (par && (m[3] || /^(Left|Right)/.test(par.name))) nm = nextName(par); else if (off && AJ.sym) nm = 'Bone.' + (left ? 'L' : 'R'); else nm = par ? m[1] + '.001' : AJ.b.length ? 'Bone' : 'Root'; }
  nm = ajUnique(nm);
  const b = { name: nm, parent: parent || null, head: r4(p), tail: r4(q) }; AJ.b.push(b);
  if (AJ.sym && off) { let mn = mirrorName(nm); if (!mn || mn === nm) { b.name = nm = ajUnique(nm + (left ? '.L' : '.R')); mn = mirrorName(nm); } const pp = parent ? (mirrorName(parent) && AJ.b.some(x => x.name === mirrorName(parent)) ? mirrorName(parent) : parent) : null;
    if (!AJ.b.some(x => x.name === mn)) AJ.b.push({ name: mn, parent: pp, head: r4([2 * AJ.cx - p[0], p[1], p[2]]), tail: r4([2 * AJ.cx - q[0], q[1], q[2]]) }); }
  return b; }
export const jointOps = {
  /** E: extrude from the selected joint; its end then follows the mouse (G) until a click */
  add() { if (!AJ) return; const s = ajSel(); if (!s) return emit('toast', 'Drag on the body to draw a bone (or select a joint, then E extrudes from it)');
    checkpoint('Add bone'); const from = AJ.end === 'head' ? s.head : s.tail, d = s.tail.map((x, k) => x - s.head[k]), L = Math.hypot(...d) || 0.05 * AJ.H;
    const nb = ajNewBone(from, from.map((x, k) => x + d[k] / L * 0.03 * AJ.H), AJ.ap ? (AJ.end === 'head' ? s.parent : s.name) : s.parent);
    ajSelect(nb.name, 'tail'); setTimeout(() => { if (AJ) startModal('grab'); }, 0); },
  del() { const s = ajSel(); if (!s) return; checkpoint('Delete bone'); const gone = [s, ajPartner(s)].filter(Boolean);
    for (const g of gone) for (const c of ajKids(g.name)) c.parent = g.parent; ajSetB(AJ.b.filter(b => !gone.includes(b))); ajSelect(s.parent && AJ.b.some(b => b.name === s.parent) ? s.parent : null, 'tail'); },
  copy() { const s = ajSel(); if (!s) return false; AJCLIP = JSON.parse(JSON.stringify([s, ...ajDesc(s.name)])); emit('toast', `Copied ${s.name}${AJCLIP.length > 1 ? ` and ${AJCLIP.length - 1} bone${AJCLIP.length > 2 ? 's' : ''} under it` : ''}`); return true; },
  paste(flip = false) { if (!AJ || !AJCLIP) return false; checkpoint(flip ? 'Paste bones flipped' : 'Paste bones'); const map = new Map(), root = AJCLIP[0], s = ajSel();
    for (const b of AJCLIP) map.set(b.name, ajUnique(flip ? ajFlipName(b.name) : b.name));
    const fx = (p) => flip ? r4([2 * AJ.cx - p[0], p[1], p[2]]) : p.slice(), has = (n) => n && (AJ.b.some(x => x.name === n) || [...map.values()].includes(n));
    for (const b of AJCLIP) { let par = b !== root ? map.get(b.parent) : AJ.ap && s ? s.name : root.parent;
      if (b === root && flip && par && has(mirrorName(par))) par = mirrorName(par);
      AJ.b.push({ name: map.get(b.name), parent: has(par) ? par : null, head: fx(b.head), tail: fx(b.tail) }); }
    ajSelect(map.get(root.name), 'tail'); emit('toast', `Pasted ${map.size} bone${map.size > 1 ? 's' : ''}${flip ? ', mirrored to the other side' : ''}`); return true; },
  // with Mirror on, renaming a side bone renames its partner the mirrored way (LeftUpLeg → RightUpLeg, Thigh.L → Thigh.R), and a
  // parent chosen for one side is chosen for the other side too (its mirrored bone, or the same middle bone)
  rename(nm) { const s = ajSel(); if (!s || !nm || AJ.b.some(b => b !== s && b.name === nm)) return false; const pr = ajPartner(s), mn = pr && mirrorName(nm);
    checkpoint('Rename bone'); const ren = (b, to) => { for (const c of ajKids(b.name)) c.parent = to; b.name = to; };
    ren(s, nm); if (pr && mn && mn !== nm && !AJ.b.some(b => b !== pr && b.name === mn)) ren(pr, mn); AJ.hi = nm; emit('joints'); invalidate(); return true; },
  setParent(pn) { const s = ajSel(); if (!s) return; if (pn && (pn === s.name || ajDesc(s.name).some(b => b.name === pn))) return emit('toast', 'A bone cannot hang under itself or a bone below it'); checkpoint('Parent bone'); const pr = ajPartner(s);
    s.parent = pn || null; if (pr) { const mp = pn && mirrorName(pn); pr.parent = mp && AJ.b.some(b => b.name === mp) ? mp : (pn || null); } emit('joints'); invalidate(); },
  setAutoParent(on) { if (AJ) AJ.ap = on; },
  select(name, end = 'tail') { if (AJ) ajSelect(name, end); },
};
function ajKey(e) { if (!AJ || grabbing() || /input|textarea|select/i.test(document.activeElement?.tagName || '')) return; const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey; let used = true;
  if (k === 'e' && !c) jointOps.add(); else if ((k === 'delete' || k === 'x') && !c) jointOps.del(); else if (k === 'c' && c) used = jointOps.copy(); else if (k === 'v' && c) used = jointOps.paste(e.shiftKey);
  else if (k === 'escape' && AJ.hi) ajSelect(null); else used = false;
  if (used) { e.preventDefault(); e.stopImmediatePropagation(); } }
const ajW = (p) => new THREE.Vector3(...p).applyMatrix4(AJ.e.inst.root.matrixWorld);
const ajM = (w) => w.clone().applyMatrix4(new THREE.Matrix4().copy(AJ.e.inst.root.matrixWorld).invert());
function ajScreen(p) { const r = renderer.domElement.getBoundingClientRect(), v = ajW(p).project(activeCamera()); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height, v.z]; }
function ajList() { const near = (a, q) => Math.hypot(a[0] - q[0], a[1] - q[1], a[2] - q[2]) < 1e-5, out = []; AJ.b.forEach((b, i) => { out.push([i, 'head']); if (!AJ.b.some(c => c.parent === b.name && near(c.head, b.tail))) out.push([i, 'tail']); }); return out; }
function jointAt(ev) { const r = renderer.domElement.getBoundingClientRect(); let best = null, bd = 10; for (const [i, end] of ajList()) { const [x, y, z] = ajScreen(AJ.b[i][end]); if (z > 1) continue; const d = Math.hypot(ev.clientX - r.left - x, ev.clientY - r.top - y); if (d < bd) { bd = d; best = { i, end }; } } return best; }
// the point inside the body under the mouse: halfway between where the ray enters and leaves the skin (null = the mouse is not on it)
function ajBodyPoint(ev) { const cam = activeCamera(); ray.setFromCamera(ndc(ev), cam); const ms = []; AJ.e.inst.root.traverse(m => { if (m.isMesh && m.visible) ms.push(m); });
  const hits = ray.intersectObjects(ms, false); if (!hits.length) return null; const a = hits[0].point;
  // where the ray leaves the body: a ray sent back from beyond, a little past the entry (the skin only answers from its outside)
  const far = a.clone().add(ray.ray.direction.clone().multiplyScalar(0.6 * AJ.H)), back = new THREE.Raycaster(far, ray.ray.direction.clone().negate(), 0, 0.6 * AJ.H);
  const exits = back.intersectObjects(ms, false).map(h => h.point).filter(p => p.distanceTo(a) > 1e-4).sort((p, q) => p.distanceTo(a) - q.distanceTo(a));
  const b = exits[0] || a.clone().add(ray.ray.direction.clone().multiplyScalar(0.02 * AJ.H)); return ajM(a.clone().lerp(b, 0.5)); }
function ajPlanePoint(ev, through) { const cam = activeCamera(); ray.setFromCamera(ndc(ev), cam); const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(cam.getWorldDirection(new THREE.Vector3()), ajW(through)); const w = ray.ray.intersectPlane(pl, new THREE.Vector3()); return w ? ajM(w) : null; }
function jointDown(ev) {
  const j = jointAt(ev); if (j) { JD = { ...j, moved: false }; ajSelect(AJ.b[j.i].name, j.end); return true; }
  // on the body: draw a new bone from here (from the selected joint's end when the press is right on it)
  if (ev.altKey) return false; const p = ajBodyPoint(ev); if (!p) { if (AJ.hi) ajSelect(null); return false; }
  JDRAW = { p: p.toArray(), q: p.toArray() }; return true; }
function ajMove(i, end, p) { const b = AJ.b[i], old = b[end].slice(), near = (a, q) => Math.hypot(a[0] - q[0], a[1] - q[1], a[2] - q[2]) < 1e-5; b[end] = p;
  if (end === 'tail') for (const c of AJ.b) { if (c.parent === b.name && near(c.head, old)) c.head = p.slice(); }
  if (end === 'head') for (const c of AJ.b) { if (c.name === b.parent && near(c.tail, old)) c.tail = p.slice(); if (c !== b && c.parent === b.parent && near(c.head, old)) c.head = p.slice(); } }
function ajMoveSym(i, end, p) { const b = AJ.b[i]; p = r4(p); ajMove(i, end, p); const pr = ajPartner(b);
  if (pr && pr !== b) ajMove(AJ.b.indexOf(pr), end, r4([2 * AJ.cx - p[0], p[1], p[2]])); else if (AJ.sym && !mirrorName(b.name) && Math.abs(b[end][0] - AJ.cx) < 0.01 * AJ.H) b[end][0] = +AJ.cx.toFixed(4); }
function jointMove(ev) {
  if (JDRAW) { const q = ajBodyPoint(ev) || ajPlanePoint(ev, JDRAW.p); if (q) JDRAW.q = q.toArray(); invalidate(); return; }
  const b = AJ.b[JD.i]; if (!JD.moved) { checkpoint('Move joint'); JD.moved = true; } const q = ajPlanePoint(ev, b[JD.end]); if (!q) return; ajMoveSym(JD.i, JD.end, q.toArray()); attachGizmo(); invalidate(); }
function jointUp() {
  if (JDRAW) { const d = JDRAW; JDRAW = null; const L = Math.hypot(...d.q.map((x, k) => x - d.p[k])); if (L < 0.01 * AJ.H) { invalidate(); return; }
    checkpoint('Draw bone'); const s = ajSel(); let p = d.p; const par = AJ.ap && s ? s.name : null; if (s && Math.hypot(...s.tail.map((x, k) => x - p[k])) < 0.03 * AJ.H) p = s.tail.slice();
    const nb = ajNewBone(p, d.q, par); ajSelect(nb.name, 'tail'); return; }
  JD = null; emit('joints'); }
/** the Move gizmo and G move the selected joint (through an empty object placed on it) */
function ajProxy() { if (!AJ?.hi || !AJ.end) return null; const b = ajSel(); if (!b) return null; JPROXY.position.copy(ajW(b[AJ.end])); JPROXY.quaternion.identity(); JPROXY.scale.set(1, 1, 1); if (!JPROXY.parent) scene3.add(JPROXY); JPROXY.updateMatrixWorld(true); return JPROXY; }
function ajProxyMoved() { const b = ajSel(); if (!b) return; JPROXY.updateMatrixWorld(true); ajMoveSym(AJ.b.indexOf(b), AJ.end, ajM(JPROXY.getWorldPosition(new THREE.Vector3())).toArray()); invalidate(); }
function drawJoints() {
  octx.lineWidth = 2; for (const b of AJ.b) { const p = ajScreen(b.head), q = ajScreen(b.tail); octx.strokeStyle = b.name === AJ.hi ? '#ffd34d' : 'rgba(255,255,255,0.65)'; octx.beginPath(); octx.moveTo(p[0], p[1]); octx.lineTo(q[0], q[1]); octx.stroke(); }
  if (JDRAW) { const p = ajScreen(JDRAW.p), q = ajScreen(JDRAW.q); octx.strokeStyle = '#ffd34d'; octx.setLineDash([6, 4]); octx.beginPath(); octx.moveTo(p[0], p[1]); octx.lineTo(q[0], q[1]); octx.stroke(); octx.setLineDash([]); }
  for (const [i, end] of ajList()) { const b = AJ.b[i], [x, y] = ajScreen(b[end]), small = /Hand(Thumb|Index|Middle|Ring|Pinky)/.test(b.name), on = b.name === AJ.hi && end === AJ.end;
    octx.beginPath(); octx.arc(x, y, on ? 8 : small ? 4 : 6, 0, 7); octx.fillStyle = on ? '#ffffff' : /^Left|[._]L$/.test(b.name) ? '#5b9cff' : /^Right|[._]R$/.test(b.name) ? '#e06a5a' : '#e8c44a'; octx.fill(); octx.lineWidth = on ? 3 : 1.5; octx.strokeStyle = on ? '#ffd34d' : '#111'; octx.stroke(); }
  if (!AJ.b.length) { octx.fillStyle = 'rgba(255,255,255,0.85)'; octx.font = '14px sans-serif'; octx.fillText('Drag on the body to draw the first bone (from the hips up, for a character)', 16, 28); }
}
function mkScreen(p) { const r = renderer.domElement.getBoundingClientRect(); const v = new THREE.Vector3(p[0], p[1], 0).applyMatrix4(MK.e.inst.root.matrixWorld); v.z = MK.zc; v.project(activeCamera()); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; }
function mkFromScreen(cx, cy) { const r = renderer.domElement.getBoundingClientRect(); const v = new THREE.Vector3(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1, 0).unproject(activeCamera()); v.z = MK.zc;
  v.applyMatrix4(new THREE.Matrix4().copy(MK.e.inst.root.matrixWorld).invert()); return [+v.x.toFixed(4), +v.y.toFixed(4)]; }
function markerAt(ev) { if (!MK) return null; const r = renderer.domElement.getBoundingClientRect(); let best = null, bd = 12; for (const [k] of R3.MARKERS) { const [x, y] = mkScreen(MK.m[k]), d = Math.hypot(ev.clientX - r.left - x, ev.clientY - r.top - y); if (d < bd) { bd = d; best = k; } } return best; }
function markerDown(ev) { const k = markerAt(ev); if (!k) return false; MD = k; MK.hi = k; return true; }
function markerMove(ev) { const p = mkFromScreen(ev.clientX, ev.clientY); MK.m[MD] = p; const mi = R3.MIRROR[MD]; if (MK.sym && mi) MK.m[mi] = [+(2 * MK.cx - p[0]).toFixed(4), p[1]]; if (MK.sym && !mi) MK.m[MD] = [+MK.cx.toFixed(4), p[1]]; invalidate(); }
export const setMarkerHighlight = (k) => { if (MK) { MK.hi = k; invalidate(); } };
function drawMarkers() {
  const C = (k) => mkScreen(MK.m[k]), line = (a, b) => { const p = C(a), q = C(b); octx.beginPath(); octx.moveTo(...p); octx.lineTo(...q); octx.stroke(); };
  octx.lineWidth = 2; octx.strokeStyle = 'rgba(255,255,255,0.55)'; for (const s of ['l', 'r']) { line(s + 'shoulder', s + 'elbow'); line(s + 'elbow', s + 'wrist'); line('groin', s + 'knee'); line(s + 'knee', s + 'ankle'); line('chin', s + 'shoulder'); }
  octx.font = '12px ' + (getComputedStyle(document.body).fontFamily || 'sans-serif');
  for (const [k, label] of R3.MARKERS) { const [x, y] = C(k), col = k[0] === 'l' ? '#5b9cff' : k[0] === 'r' && k !== 'rshoulder' && k !== 'relbow' && k !== 'rwrist' && k !== 'rknee' && k !== 'rankle' ? '#e8c44a' : k[0] === 'r' ? '#e06a5a' : '#e8c44a';
    octx.beginPath(); octx.arc(x, y, MK.hi === k ? 9 : 7, 0, 7); octx.fillStyle = col; octx.fill(); octx.lineWidth = 2; octx.strokeStyle = '#111'; octx.stroke();
    octx.fillStyle = '#fff'; octx.strokeStyle = 'rgba(0,0,0,0.7)'; octx.lineWidth = 3; const dy = /elbow|knee/.test(k) ? -12 : /wrist|ankle/.test(k) ? 18 : 4; const tx = x + (k[0] === 'r' ? -10 - octx.measureText(label).width : 11); octx.strokeText(label, tx, y + dy); octx.fillText(label, tx, y + dy); }
}

// ---------------------------------------------------------------- offscreen capture (spritesheets): the scene's content only, never the editor's helpers
// The 3D view has no camera of its own in the document; a render camera exists only while a spritesheet is being made (js/spritesheet.js).
const subjectGroup = (id) => { let o = obj(id); while (o?.parent) o = obj(o.parent); return o ? E.get(o.id)?.group : null; };
/** pose the scene with one animation at time t (null anim = rest), without touching the playhead */
function poseWith(anim, t) { const keep = VP.layers; VP.layers = anim ? () => [{ anim, t, w: 1 }] : () => []; try { applyPose(); } finally { VP.layers = keep; } }
/** world bounds of the subject (one top-level node, or everything of that view) over the given times of an animation */
export function captureBounds({ dim, only = null, anim = null, times = [0] }) {
  const root = dim === '2d' ? root2 : root3, subj = only ? subjectGroup(only) : root, box = new THREE.Box3(); if (!subj) return box;
  for (const t of times) { poseWith(anim, t); root.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(subj, true); if (!b.isEmpty()) box.union(b); }
  dirty = true; return box;
}
const RTS = new Map();
const TO_LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const toSRGB = (l) => l >= 1 ? 255 : Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055));
/** render one frame of the subject into w × h RGBA pixels (straight alpha, top row first) */
export function captureFrame({ dim, camera, w, h, anim = null, t = 0, only = null, msaa = true, target = null, bg = null }) {
  poseWith(anim, t);
  const root = dim === '2d' ? root2 : root3, home = root.parent, sc = new THREE.Scene(), hidden = [];
  if (only) { const top = subjectGroup(only); for (const c of root.children) if (c !== top && c.visible) { c.visible = false; hidden.push(c); } }
  sc.add(root);
  if (dim === '3d') {   // light that follows the camera, so every direction of a character is lit the same way
    sc.add(new THREE.HemisphereLight(0xffffff, 0x444455, 2.2)); const key = new THREE.DirectionalLight(0xffffff, 1.7), aim = target || new THREE.Vector3();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), back = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2);
    key.position.copy(aim).addScaledVector(back, 5).addScaledVector(up, 4).addScaledVector(right, -3); key.target.position.copy(aim); sc.add(key, key.target);
  }
  const k = `${w}x${h}x${msaa ? 4 : 0}`; let rt = RTS.get(k);
  if (!rt) { rt = new THREE.WebGLRenderTarget(w, h, { samples: msaa ? 4 : 0, colorSpace: THREE.SRGBColorSpace }); RTS.set(k, rt); if (RTS.size > 6) { const [k0, r0] = RTS.entries().next().value; r0.dispose(); RTS.delete(k0); } }
  const px = new Uint8Array(w * h * 4); const oldClear = renderer.getClearColor(new THREE.Color()), oldA = renderer.getClearAlpha();
  try { renderer.setRenderTarget(rt); renderer.setClearColor(bg ? new THREE.Color(bg) : 0x000000, bg ? 1 : 0); renderer.clear(); renderer.render(sc, camera); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px); }
  finally { renderer.setRenderTarget(null); renderer.setClearColor(oldClear, oldA); for (const c of hidden) c.visible = true; home.add(root); dirty = true; }
  // bottom-up and premultiplied -> top-down and straight. The target blends in linear light and stores sRGB, so the alpha is
  // divided out in linear light (dividing the sRGB values would brighten every soft edge)
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = ((h - 1 - y) * w + x) * 4, d = (y * w + x) * 4, a = px[s + 3];
    out[d + 3] = a; if (a === 255 || a === 0) { out[d] = px[s]; out[d + 1] = px[s + 1]; out[d + 2] = px[s + 2]; } else { const f = 255 / a; for (let c = 0; c < 3; c++) out[d + c] = toSRGB(TO_LIN[px[s + c]] * f); } }
  return out;
}
/** show (or hide with null) the render camera in the 3D view while the spritesheet export is open */
let camHelper = null;
export function showRenderCamera(camera) {
  if (camHelper) { camHelper.removeFromParent(); camHelper.dispose?.(); camHelper = null; }
  if (camera) { camHelper = new THREE.CameraHelper(camera); camHelper.renderOrder = 6; scene3.add(camHelper); }
  dirty = true;
}

// ---------------------------------------------------------------- the view, saved with the project (.spat session)
export function getViewState() { return { orbit: { pos: cam3.position.toArray().map(v => +v.toFixed(4)), target: orbit.target.toArray().map(v => +v.toFixed(4)) }, ortho: VP.ortho, grid: VP.grid, bones: VP.bones, boneStyle: VP.boneStyle, solo: SOLO.id, v2: { ...V2 } }; }
export function setViewState(v) {
  if (!v) return; if (v.orbit?.pos && v.orbit?.target) { cam3.position.fromArray(v.orbit.pos); orbit.target.fromArray(v.orbit.target); orbit.update(); }
  if (v.v2) Object.assign(V2, v.v2); if (typeof v.grid === 'boolean') VP.grid = v.grid; if (typeof v.bones === 'boolean') VP.bones = v.bones; if (BONE_STYLES.some(([k]) => k === v.boneStyle)) VP.boneStyle = v.boneStyle; SOLO.id = v.solo || null; view2(); setOrtho(!!v.ortho); invalidate();
}
