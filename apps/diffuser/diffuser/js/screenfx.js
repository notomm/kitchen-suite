// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Screen shaders (0.13): Godot post-processing shaders on the whole picture, previewed in Material
// shading and in renders, exported to Godot as they are. Two kinds, as in Godot:
//  - canvas_item shaders that read hint_screen_texture (a full-screen ColorRect): after tone mapping,
//    on the picture as the screen shows it;
//  - spatial shaders on a full-screen quad (POSITION = vec4(VERTEX.xy, 1.0, 1.0)): before tone mapping,
//    on the linear picture, with hint_depth_texture in Godot 4.3's convention (reversed Z, 1 = near).
// Plus the World's Adjustments (Godot's Environment › Adjustments: brightness, contrast, saturation).
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { P, node, checkpoint, markDirty } from './doc.js';
import { parseGdshader, prepareUserCode, findFunction, COMMON_HDR, FRAG_OUT, FX } from './whisk/fx.js';
import { texture as imageTexture } from './pbr.js';

// ---------- licences of imported shaders (godotshaders.com's four, and the rest) ----------
export const SHADER_LICENSES = {
  cc0: { label: 'CC0 (public domain)', tip: 'No conditions: use it anywhere.' },
  mit: { label: 'MIT', tip: 'Keep the copyright and licence notice with the shader (Diffuser writes it into the exported file and CREDITS.txt).' },
  gpl3: { label: 'GNU GPL v3', warn: 'GPL v3: a game that ships this shader must make the shader\'s source available under the GPL. Check that fits your game before you release it.' },
  shadertoy: { label: 'Shadertoy port', warn: 'A Shadertoy port keeps the original shader\'s licence: unless its author chose another, that is CC BY-NC-SA 3.0, which forbids commercial use and requires crediting the original author. Check the original on shadertoy.com.' },
  other: { label: 'Other / not stated', warn: 'The licence isn\'t known: check the shader\'s page before you ship it.' },
};
export function licenseOf(text) {
  const t = String(text || '');
  if (/shadertoy/i.test(t)) return 'shadertoy';
  if (/\bCC0\b|public domain/i.test(t)) return 'cc0';
  if (/\bGPL\b|GNU General Public/i.test(t)) return 'gpl3';
  if (/\bMIT\b/.test(t)) return 'mit';
  return 'other';
}
// the attribution line written above an exported shader and in CREDITS.txt
export function creditLine(s) {
  const src = s?.source || {}; const L = SHADER_LICENSES[src.license] || SHADER_LICENSES.other;
  return [`"${src.title || s?.name || 'Shader'}"`, src.author ? `by ${src.author}` : '', `(${L.label})`, src.url ? src.url : ''].filter(Boolean).join(' ');
}

// ---------- what a shader is for ----------
const hasHint = (info, re) => info.uniforms.some((u) => u.hints.some((x) => re.test(x)));
// -> { type, role: 'screen-canvas' | 'screen-spatial' | 'mesh' | 'canvas' | 'sky' | 'other', depth, normal, godot3 }
export function classifyShader(code) {
  const info = parseGdshader(code); const g3 = isGodot3(code);
  const screen = hasHint(info, /hint_screen_texture/) || /\bSCREEN_TEXTURE\b/.test(code);
  const quad = /POSITION\s*=\s*vec4\s*\(\s*VERTEX\s*\.\s*xy/.test(code);
  let role = 'other';
  if (info.type === 'canvas_item') role = screen ? 'screen-canvas' : 'canvas';
  else if (info.type === 'spatial') role = screen && quad ? 'screen-spatial' : (hasHint(info, /hint_depth_texture/) && quad ? 'screen-spatial' : 'mesh');
  else if (info.type === 'sky') role = 'sky';
  return { type: info.type, role, depth: hasHint(info, /hint_depth_texture/) || /\bDEPTH_TEXTURE\b/.test(code), normal: hasHint(info, /hint_normal_roughness_texture/), godot3: g3, uniforms: info.uniforms };
}
export const ROLE_LABEL = { 'screen-canvas': 'Screen shader (2D, after tone mapping)', 'screen-spatial': 'Screen shader (3D quad, before tone mapping)', mesh: 'Material shader (spatial)', canvas: 'canvas_item shader (2D sprites)', sky: 'Sky shader', other: 'Other shader type' };

// ---------- Godot 3 -> Godot 4 ----------
export const isGodot3 = (code) => /\bhint_(color|albedo|black|white|black_albedo|aniso)\b|\bSCREEN_TEXTURE\b|\bDEPTH_TEXTURE\b|\bWORLD_MATRIX\b|\bCAMERA_MATRIX\b|\bINV_CAMERA_MATRIX\b|\bNORMALMAP\b|\bTRANSMISSION\b/.test(code);
// renames what changed; returns { code, changes, risky }. Depth maths written for Godot 3's OpenGL depth can't be fixed by renaming.
export function convertGodot3(code) {
  const changes = []; let c = code;
  const sub = (re, to, what) => { if (re.test(c)) { c = c.replace(re, to); changes.push(what); } };
  sub(/\bhint_black_albedo\b/g, 'source_color, hint_default_black', 'hint_black_albedo → source_color, hint_default_black');
  sub(/\bhint_(color|albedo)\b/g, 'source_color', 'hint_color / hint_albedo → source_color');
  sub(/\bhint_black\b/g, 'hint_default_black', 'hint_black → hint_default_black');
  sub(/\bhint_white\b/g, 'hint_default_white', 'hint_white → hint_default_white');
  sub(/\bhint_aniso\b/g, 'hint_anisotropy', 'hint_aniso → hint_anisotropy');
  sub(/\bWORLD_MATRIX\b/g, 'MODEL_MATRIX', 'WORLD_MATRIX → MODEL_MATRIX');
  sub(/\bINV_CAMERA_MATRIX\b/g, 'VIEW_MATRIX', 'INV_CAMERA_MATRIX → VIEW_MATRIX');
  sub(/\bCAMERA_MATRIX\b/g, 'INV_VIEW_MATRIX', 'CAMERA_MATRIX → INV_VIEW_MATRIX');
  sub(/\bNORMALMAP\b/g, 'NORMAL_MAP', 'NORMALMAP → NORMAL_MAP');
  sub(/\bTRANSMISSION\b/g, 'BACKLIGHT', 'TRANSMISSION → BACKLIGHT');
  const decl = (name, hint, what) => {
    if (!new RegExp(`\\b${name}\\b`).test(c)) return;
    const u = name.toLowerCase(); c = c.replace(new RegExp(`\\b${name}\\b`, 'g'), u);
    const st = /\bshader_type\s+\w+\s*;/.exec(c); const at = st ? st.index + st[0].length : 0;
    c = c.slice(0, at) + `\nuniform sampler2D ${u} : ${hint}, filter_linear_mipmap;` + c.slice(at); changes.push(what);
  };
  decl('SCREEN_TEXTURE', 'hint_screen_texture', 'SCREEN_TEXTURE → a uniform with hint_screen_texture');
  decl('DEPTH_TEXTURE', 'hint_depth_texture', 'DEPTH_TEXTURE → a uniform with hint_depth_texture');
  const risky = /depth_texture/.test(c) && /\*\s*2\.0\s*-\s*1\.0/.test(c);
  return { code: c, changes, risky };
}

// ---------- gdshader -> a full-screen GLSL pass ----------
const VS = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export function toScreenGLSL(code) {
  const info = parseGdshader(code); const canvas = info.type === 'canvas_item';
  if (!canvas && info.type !== 'spatial') throw new Error(`A "${info.type}" shader can't run on the screen (only canvas_item and spatial).`);
  const special = {};
  for (const u of info.uniforms) {
    if (u.hints.some((x) => /hint_screen_texture/.test(x))) special[u.name] = '_gdScreen';
    else if (u.hints.some((x) => /hint_depth_texture/.test(x))) special[u.name] = '_gdDepth';
    else if (u.hints.some((x) => /hint_normal_roughness_texture/.test(x))) special[u.name] = '_gdNormRough';
  }
  let { c } = prepareUserCode(code);
  for (const [n, to] of Object.entries(special)) c = c.replace(new RegExp(`\\buniform\\s+sampler2D\\s+${n}\\s*;`), '').replace(new RegExp(`\\b${n}\\b`, 'g'), to);
  // the pass draws its own full-screen triangle pair: the vertex function goes
  const vf = findFunction(c, 'vertex'); if (vf) c = c.slice(0, vf.start) + c.slice(vf.start, vf.end).replace(/[^\n]/g, ' ') + c.slice(vf.end);
  c = c.replace(/\bvoid\s+fragment\s*\(\s*\)/, 'void _gdFragment()');
  const hasF = /\b_gdFragment\s*\(\s*\)\s*\{/.test(c);
  const writesAlpha = !canvas && /\bALPHA\s*[-+*/]?=(?!=)/.test(c);
  const hdr = `${COMMON_HDR}layout(location = 0) out highp vec4 _gdOut;
in vec2 vUv;
uniform sampler2D _gdScreen; uniform sampler2D _gdDepth; uniform sampler2D _gdNormRough; uniform sampler2D _gdWhite;
uniform mat4 _gdProj; uniform mat4 _gdInvProj; uniform mat4 _gdView; uniform mat4 _gdInvView; uniform vec3 _gdCamPos;
${FRAG_OUT.filter((d) => !/ TANGENT$| BINORMAL$/.test(d)).map((d) => d + ';').join(' ')}
vec2 SCREEN_UV; vec2 UV; vec2 UV2; vec4 FRAGCOORD; vec2 SCREEN_PIXEL_SIZE; vec2 TEXTURE_PIXEL_SIZE; vec4 COLOR; vec2 POINT_COORD; bool FRONT_FACING; vec3 TANGENT; vec3 BINORMAL;
${canvas ? 'vec2 VERTEX; vec3 NORMAL; vec4 SPECULAR_SHININESS; vec2 SHADOW_VERTEX; bool AT_LIGHT_PASS; vec4 REGION_RECT; vec3 LIGHT_VERTEX_2D;' : 'vec3 VERTEX; vec3 NORMAL; vec3 VIEW;'}
#define TEXTURE _gdWhite
#define SCREEN_TEXTURE _gdScreen
#define DEPTH_TEXTURE _gdDepth
`;
  const main = `
void main() {
  SCREEN_UV = vUv; UV = vUv; UV2 = vUv; FRAGCOORD = gl_FragCoord; SCREEN_PIXEL_SIZE = 1.0 / max(_gdRes, vec2(1.0)); VIEWPORT_SIZE = _gdRes; TEXTURE_PIXEL_SIZE = vec2(1.0); POINT_COORD = vec2(0.5); FRONT_FACING = true;
  MODEL_MATRIX = mat4(1.0); VIEW_MATRIX = _gdView; INV_VIEW_MATRIX = _gdInvView; PROJECTION_MATRIX = _gdProj; INV_PROJECTION_MATRIX = _gdInvProj; MODELVIEW_MATRIX = _gdView;
  CAMERA_POSITION_WORLD = _gdCamPos; CAMERA_DIRECTION_WORLD = -normalize(_gdInvView[2].xyz); EXPOSURE = 1.0; OUTPUT_IS_SRGB = ${canvas ? 'true' : 'false'}; VIEW_INDEX = 0;
  vec4 _scr = texture(_gdScreen, vUv);
  ${canvas ? `COLOR = vec4(1.0); VERTEX = gl_FragCoord.xy; NORMAL = vec3(0.0, 0.0, 1.0);
  ${hasF ? '_gdFragment();' : ''}
  _gdOut = vec4(mix(_scr.rgb, COLOR.rgb, clamp(COLOR.a, 0.0, 1.0)), _scr.a);` : `ALBEDO = vec3(1.0); ALPHA = 1.0; EMISSION = vec3(0.0); COLOR = vec4(1.0); NORMAL = vec3(0.0, 0.0, 1.0); VIEW = vec3(0.0, 0.0, 1.0); VERTEX = vec3(0.0); DEPTH = gl_FragCoord.z;
  ${hasF ? '_gdFragment();' : ''}
  vec3 _c = ALBEDO + EMISSION;
  _gdOut = vec4(${writesAlpha ? 'mix(_scr.rgb, _c, clamp(ALPHA, 0.0, 1.0))' : '_c'}, _scr.a);`}
}`;
  return { vertexShader: VS, fragmentShader: hdr + c + main, info, canvas, headerLines: hdr.split('\n').length - 1 };
}

// ---------- the World's screen effects ----------
export const screenList = (w = P.doc.world) => (w.screen_fx || []);
export const adjustOn = (w = P.doc.world) => !!w.adjust?.enabled && (Math.abs((w.adjust.brightness ?? 1) - 1) > 1e-3 || Math.abs((w.adjust.contrast ?? 1) - 1) > 1e-3 || Math.abs((w.adjust.saturation ?? 1) - 1) > 1e-3);
const stageOf = (e) => (e.role === 'screen-spatial' ? 'spatial' : 'canvas');
export function screenActive(stage, w = P.doc.world) {
  const any = screenList(w).some((e) => e.enabled !== false && stageOf(e) === stage);
  return any || (stage === 'canvas' && adjustOn(w));
}
export const needsDepth = (w = P.doc.world) => screenList(w).some((e) => e.enabled !== false && e.role === 'screen-spatial' && e.depth);

const ADJ_FS = `uniform sampler2D map; uniform vec3 adj; in vec2 vUv; layout(location = 0) out highp vec4 outC;
void main() { vec4 c = texture(map, vUv); vec3 col = c.rgb * adj.x; col = mix(vec3(0.5), col, adj.y); col = mix(vec3(dot(vec3(1.0), col) * 0.33333), col, adj.z); outC = vec4(col, c.a); }`;
const DEPTH_FS = `uniform sampler2D map; in vec2 vUv; layout(location = 0) out highp vec4 outC; void main() { outC = vec4(1.0 - texture(map, vUv).r); }`;
const COPY_FS = `uniform sampler2D map; in vec2 vUv; layout(location = 0) out highp vec4 outC; void main() { outC = texture(map, vUv); }`;
// Godot 4.3+'s projection: Vulkan depth range [0, 1], reversed (1 at the near plane)
const REV = new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -0.5, 0.5, 0, 0, 0, 1);

const pass = (fs, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false });
let WHITE = null; const white = () => { if (!WHITE) { WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); WHITE.needsUpdate = true; } return WHITE; };
let BLACK = null; const black = () => { if (!BLACK) { BLACK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); BLACK.needsUpdate = true; } return BLACK; };

export class ScreenFX {
  constructor(renderer) { this.r = renderer; this.quad = new FullScreenQuad(null); this.mats = new Map(); this.rt = []; this.depthRT = null; this.errors = new Map(); this.adj = pass(ADJ_FS, { map: { value: null }, adj: { value: new THREE.Vector3(1, 1, 1) } }); this.dmat = pass(DEPTH_FS, { map: { value: null } }); this.copy = pass(COPY_FS, { map: { value: null } }); }
  // one material per shader code; null (and an error) when it doesn't compile
  material(e) {
    const key = e.code; let m = this.mats.get(key);
    if (m === undefined) {
      try {
        const g = toScreenGLSL(e.code);
        const uniforms = { TIME: FX.time, _gdRes: { value: new THREE.Vector2(1, 1) }, _gdScreen: { value: null }, _gdDepth: { value: black() }, _gdNormRough: { value: black() }, _gdWhite: { value: white() },
          _gdProj: { value: new THREE.Matrix4() }, _gdInvProj: { value: new THREE.Matrix4() }, _gdView: { value: new THREE.Matrix4() }, _gdInvView: { value: new THREE.Matrix4() }, _gdCamPos: { value: new THREE.Vector3() } };
        for (const u of g.info.uniforms) if (!uniforms[u.name] && !/hint_(screen|depth|normal_roughness)_texture/.test(u.hints.join(','))) uniforms[u.name] = { value: null };
        m = pass(g.fragmentShader, uniforms); m.userData = { info: g.info, canvas: g.canvas, headerLines: g.headerLines }; this.setUniforms(m, e, 4, 4, null);
        const err = this.check(m); if (err) { this.errors.set(key, err); m.dispose(); m = null; } else this.errors.delete(key);
      } catch (err) { this.errors.set(key, { message: err.message, line: 0 }); m = null; }
      this.mats.set(key, m);
    }
    return m;
  }
  check(mat) {
    const r = this.r; let err = null; const prev = r.debug.onShaderError, was = r.debug.checkShaderErrors; r.debug.checkShaderErrors = true;
    r.debug.onShaderError = (gl, program, vs, fs) => { const log = (gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(program) || '').trim(); const mm = /ERROR:\s*\d+:(\d+):\s*(.*)/.exec(log);
      const src = gl.getShaderSource(fs).split('\n'); const start = src.findIndex((l) => l.startsWith('#define PI 3.14159')) + mat.userData.headerLines;
      err = { message: (mm ? mm[2] : log.split('\n')[0] || 'Shader error').replace(/'_gdFragment'/g, "'fragment'").replace(/_gd(Screen|Depth)/g, 'the screen texture'), line: mm ? Math.max(0, +mm[1] - start) : 0 }; };
    const t = new THREE.WebGLRenderTarget(4, 4); const p0 = r.getRenderTarget();
    try { this.quad.material = mat; r.setRenderTarget(t); this.quad.render(r); } catch (e) { err = err || { message: e.message, line: 0 }; } finally { r.setRenderTarget(p0); r.debug.onShaderError = prev; r.debug.checkShaderErrors = was; t.dispose(); }
    return err;
  }
  errorOf(e) { this.material(e); return this.errors.get(e.code) || null; }
  setUniforms(m, e, W, H, camera) {
    const U = m.uniforms; U._gdRes.value.set(W, H);
    if (camera) { camera.updateMatrixWorld(); U._gdProj.value.multiplyMatrices(REV, camera.projectionMatrix); U._gdInvProj.value.copy(U._gdProj.value).invert(); U._gdView.value.copy(camera.matrixWorldInverse); U._gdInvView.value.copy(camera.matrixWorld); U._gdCamPos.value.setFromMatrixPosition(camera.matrixWorld); }
    const lin = !m.userData.canvas;
    for (const u of m.userData.info.uniforms) {
      if (!U[u.name] || /hint_(screen|depth|normal_roughness)_texture/.test(u.hints.join(','))) continue;
      let v = e.params?.[u.name]; if (v === undefined || v === null) v = u.def;
      const color = u.hints.some((x) => /source_color/.test(x));
      if (/^sampler2D$/.test(u.type)) { U[u.name].value = (typeof v === 'string' && v.startsWith('img:') && imageTexture(v, { srgb: color })) || (u.hints.some((x) => /hint_default_black|hint_default_transparent/.test(x)) ? black() : white()); continue; }
      if (/^(float|int|uint)$/.test(u.type)) U[u.name].value = +v || 0;
      else if (u.type === 'bool') U[u.name].value = !!v;
      else { const m2 = /^[iu]?vec([234])$/.exec(u.type); if (!m2) continue; const n = +m2[1]; let a = Array.isArray(v) ? v.slice(0, n) : Array(n).fill(0); while (a.length < n) a.push(n === 4 && a.length === 3 ? 1 : 0);
        if (color && lin) a = a.map((x, i) => (i < 3 ? (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4) : x));
        U[u.name].value = n === 2 ? new THREE.Vector2(...a) : n === 3 ? new THREE.Vector3(...a) : new THREE.Vector4(...a); }
    }
  }
  target(i, W, H, type) { let t = this.rt[i]; if (!t || t.width !== W || t.height !== H || t.texture.type !== type) { t?.dispose(); t = this.rt[i] = new THREE.WebGLRenderTarget(W, H, { type }); } return t; }
  draw(mat, dst) { const r = this.r; const p0 = r.getRenderTarget(); this.quad.material = mat; r.setRenderTarget(dst); this.quad.render(r); r.setRenderTarget(p0); }
  // runs every enabled effect of one stage on src's picture; the result goes to dst (a target, or the screen with null).
  // Returns false (and draws nothing) when the stage has nothing to do.
  run(stage, src, dst, camera, { depthTexture = null } = {}) {
    const W = src.width, H = src.height, w = P.doc.world;
    const list = screenList(w).filter((e) => e.enabled !== false && stageOf(e) === stage).map((e) => [e, this.material(e)]).filter(([, m]) => m);
    const adj = stage === 'canvas' && adjustOn(w);
    if (!list.length && !adj) return false;
    let depth = black();
    if (stage === 'spatial' && depthTexture && list.some(([e]) => e.depth)) {
      if (!this.depthRT || this.depthRT.width !== W || this.depthRT.height !== H) { this.depthRT?.dispose(); this.depthRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); }
      this.dmat.uniforms.map.value = depthTexture; this.draw(this.dmat, this.depthRT); depth = this.depthRT.texture;
    }
    const type = src.texture.type; let cur = src.texture; let k = 0;
    const steps = list.length + (adj ? 1 : 0);
    const out = (i) => (i === steps - 1 ? dst : this.target(k++ % 2, W, H, type));
    list.forEach(([e, m], i) => { this.setUniforms(m, e, W, H, camera); m.uniforms._gdScreen.value = cur; m.uniforms._gdDepth.value = depth; const d = out(i); this.draw(m, d); cur = d ? d.texture : null; });
    if (adj) { const a = w.adjust; this.adj.uniforms.adj.value.set(a.brightness ?? 1, a.contrast ?? 1, a.saturation ?? 1); this.adj.uniforms.map.value = cur; this.draw(this.adj, dst); }
    return true;
  }
  // in place: runs the stage and copies the result back into src (keeps src's depth for what follows)
  runInPlace(stage, src, camera, opts) {
    const tmp = this.target(2, src.width, src.height, src.texture.type);
    if (!this.run(stage, src, tmp, camera, opts)) return false;
    this.copy.uniforms.map.value = tmp.texture; this.draw(this.copy, src); return true;
  }
  dispose() { for (const m of this.mats.values()) m?.dispose(); this.mats.clear(); for (const t of this.rt) t?.dispose(); this.depthRT?.dispose(); this.quad.dispose(); }
}
// a new screen effect from code (classified; Godot 3 converted when asked)
export function newScreenEffect(code, { name = null, source = null } = {}) {
  const k = classifyShader(code);
  const title = name || source?.title || (/\/\/\s*(.{3,60})/.exec(code)?.[1]?.trim()) || 'Screen shader';
  return { id: 'sfx_' + Math.random().toString(36).slice(2, 9), name: title.slice(0, 60), code, role: k.role, depth: k.depth, enabled: true, params: {}, source: source || null };
}

// ---------- adding a shader where it belongs (the World's screen effects, the sky, or meshes) ----------
// target: 'auto' (by what the shader is), 'screen', 'sky' or 'mesh' (then ids: the MeshInstance3D nodes).
// godot3: 'convert' renames Godot 3 names first; anything else leaves the code as it is.
export function addShader(code, { name = null, source = null, target = 'auto', ids = [], godot3 = 'convert' } = {}) {
  let conv = null;
  if (godot3 === 'convert' && isGodot3(code)) { conv = convertGodot3(code); code = conv.code; }
  const k = classifyShader(code); const role = target === 'auto' ? k.role : target === 'screen' ? (k.type === 'canvas_item' ? 'screen-canvas' : 'screen-spatial') : target === 'sky' ? 'sky' : 'mesh';
  const src = source || conv ? { ...(source || {}), ...(conv ? { converted: conv.changes, convertedRisky: conv.risky } : {}) } : null;
  const W = P.doc.world;
  if (role === 'screen-canvas' || role === 'screen-spatial') {
    if (k.type === 'spatial' && !/POSITION\s*=\s*vec4\s*\(\s*VERTEX\s*\.\s*xy/.test(code) && !findFunction(code, 'vertex')) code = code.replace(/(\bshader_type\s+spatial\s*;[^\n]*\n?)/, '$1\n// added by Diffuser: draw on the whole screen\nvoid vertex() { POSITION = vec4(VERTEX.xy, 1.0, 1.0); }\n');
    const e = newScreenEffect(code, { name, source: src }); e.role = role; checkpoint(); W.screen_fx = [...screenList(W), e]; markDirty();
    return { kind: 'screen', effect: e, converted: conv?.changes || [], risky: !!conv?.risky };
  }
  if (role === 'sky') { checkpoint(); W.sky_shader = { name: name || src?.title || 'Sky shader', code, source: src }; markDirty(); return { kind: 'sky', converted: conv?.changes || [], risky: !!conv?.risky }; }
  if (role === 'mesh' || role === 'canvas') {
    const meshes = ids.map((id) => node(id)).filter((n) => n && n.type === 'MeshInstance3D');
    if (!meshes.length) throw new Error(`This is a ${k.type} shader for a mesh: select one or more MeshInstance3D nodes first.`);
    checkpoint(); for (const n of meshes) n.props.material.shader = { kind: 'code', code, unlit: false, texture: n.props.material.shader?.texture || null, source: src, name: name || src?.title || null }; markDirty();
    return { kind: 'mesh', nodes: meshes.map((n) => n.id), converted: conv?.changes || [], risky: !!conv?.risky };
  }
  throw new Error(`"shader_type ${k.type}" shaders (${k.type === 'particles' ? 'particle processing' : k.type === 'fog' ? 'volumetric fog' : 'this kind'}) can't be used in Diffuser: it previews spatial, canvas_item and sky shaders.`);
}
