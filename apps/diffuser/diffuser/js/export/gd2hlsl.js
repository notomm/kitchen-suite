// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Godot spatial shaders (.gdshader) -> Unreal materials (Diffuser 0.13 update 6). The Unreal import script builds a Material
// around one Custom node (HLSL) for the pixel stage and, when vertex() moves the vertices, one for World Position Offset;
// this file translates the code and lists the inputs, parameters and textures the script wires to those nodes.
//
// How the HLSL is laid out (it must compile inside the function Unreal wraps around a Custom node's code):
//   struct GDState  - Godot's built-ins (UV, COLOR, TIME, ALBEDO, ROUGHNESS…), the uniforms, consts and varyings
//   struct GD       - the shader's functions as methods (no nested functions in HLSL); none changes `this`: the state
//                     is an explicit `inout GDState S` argument, so every HLSL compiler accepts it (DXC, FXC, Slang)
//   then the body   - fills S from the node's inputs, runs vertex() (pixel stage: for UV/COLOR/varyings, exact for
//                     per-vertex maths) and fragment(), and writes the outputs.
// Spaces: Unreal is Z-up and centimetres, Godot Y-up and metres: positions are (x, z, y) / 100 (the same swap the glTF
// and Alembic imports make). NORMAL, VIEW and the fragment VERTEX are given in world space (Godot: view space), so dot
// products, fresnel and distances match. Anything without an equivalent makes translate() return ok:false with a reason:
// the export then keeps the material's base colour and texture (the 0.13 behaviour) and says why.
import { parseGdshader } from '../whisk/fx.js';

const TYPES = { vec2: 'float2', vec3: 'float3', vec4: 'float4', ivec2: 'int2', ivec3: 'int3', ivec4: 'int4', uvec2: 'uint2', uvec3: 'uint3', uvec4: 'uint4', bvec2: 'bool2', bvec3: 'bool3', bvec4: 'bool4', float: 'float', int: 'int', uint: 'uint', bool: 'bool', void: 'void' };
const MATS = /\b(mat[234](x[234])?|dmat\w*)\b/;
// Godot built-ins we can supply / read (type, stage-independent); anything else in capitals that the shader didn't declare fails
const BUILTIN = {
  UV: 'float2', UV2: 'float2', COLOR: 'float4', TIME: 'float', VERTEX: 'float3', NORMAL: 'float3', TANGENT: 'float3', BINORMAL: 'float3', VIEW: 'float3', FRAGCOORD: 'float4', SCREEN_UV: 'float2', FRONT_FACING: 'bool',
  NODE_POSITION_WORLD: 'float3', CAMERA_POSITION_WORLD: 'float3', CAMERA_DIRECTION_WORLD: 'float3', POINT_SIZE: 'float', VERTEX_ID: 'int',
  ALBEDO: 'float3', ALPHA: 'float', EMISSION: 'float3', METALLIC: 'float', ROUGHNESS: 'float', SPECULAR: 'float', NORMAL_MAP: 'float3', NORMAL_MAP_DEPTH: 'float', AO: 'float', AO_LIGHT_AFFECT: 'float',
  ALPHA_SCISSOR_THRESHOLD: 'float', ALPHA_HASH_SCALE: 'float', RIM: 'float', RIM_TINT: 'float', CLEARCOAT: 'float', CLEARCOAT_ROUGHNESS: 'float', BACKLIGHT: 'float3', SSS_STRENGTH: 'float',
  gd_WPOS: 'float3', gd_WNRM: 'float3', gd_discard: 'float',
};
const NO_PIN = ['RIM', 'RIM_TINT', 'CLEARCOAT', 'CLEARCOAT_ROUGHNESS', 'BACKLIGHT', 'SSS_STRENGTH', 'AO_LIGHT_AFFECT', 'ALPHA_HASH_SCALE', 'POINT_SIZE'];
// identifiers GLSL allows that HLSL or Unreal's material code reserves
const RESERVED = new Set(['line', 'point', 'triangle', 'lineadj', 'triangleadj', 'input', 'output', 'sample', 'texture', 'half', 'vector', 'matrix', 'string', 'pass', 'technique', 'register', 'packoffset', 'static', 'snorm', 'unorm', 'linear', 'centroid', 'nointerpolation', 'noperspective', 'precise', 'groupshared', 'export', 'cbuffer', 'tbuffer', 'sampler', 'Buffer', 'compile', 'shared', 'globallycoherent', 'min16float', 'dword', 'fixed', 'interface', 'class', 'namespace', 'template', 'typedef', 'row_major', 'column_major', 'View', 'ResolvedView', 'Primitive', 'Parameters', 'Material', 'Frame', 'S', 'gd', 'this']);
const FN_MAP = { mix: 'lerp', fract: 'frac', inversesqrt: 'rsqrt', dFdx: 'ddx', dFdy: 'ddy', dFdxCoarse: 'ddx_coarse', dFdyCoarse: 'ddy_coarse', dFdxFine: 'ddx_fine', dFdyFine: 'ddy_fine', floatBitsToInt: 'asint', floatBitsToUint: 'asuint', intBitsToFloat: 'asfloat', uintBitsToFloat: 'asfloat', roundEven: 'round' };
const CMP = { lessThan: '<', greaterThan: '>', lessThanEqual: '<=', greaterThanEqual: '>=', equal: '==', notEqual: '!=' };
const CONSTS = { PI: '3.141592653589793', TAU: '6.283185307179586', E: '2.718281828459045' };
const UNSUPPORTED_FN = new Set(['texelFetch', 'textureGather', 'textureProj', 'textureGrad', 'textureQueryLod', 'textureQueryLevels', 'packHalf2x16', 'unpackHalf2x16', 'packUnorm2x16', 'unpackUnorm2x16', 'packSnorm2x16', 'unpackSnorm2x16', 'packUnorm4x8', 'unpackUnorm4x8', 'packSnorm4x8', 'unpackSnorm4x8', 'outerProduct', 'transpose', 'determinant', 'inverse', 'matrixCompMult', 'modf', 'frexp', 'ldexp', 'bitfieldExtract', 'bitfieldInsert', 'bitfieldReverse', 'bitCount', 'findLSB', 'findMSB', 'umulExtended', 'imulExtended', 'uaddCarry', 'usubBorrow']);

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));
const srgbToLinear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
class Fail extends Error {}
const fail = (why) => { throw new Fail(why); };

// ---------- tokens ----------
function tokenize(s) {
  const out = []; const re = /\s+|[A-Za-z_]\w*|\d+\.\d*(?:[eE][+-]?\d+)?[fF]?|\.\d+(?:[eE][+-]?\d+)?[fF]?|\d+(?:[eE][+-]?\d+)?[uUfF]?|0[xX][0-9a-fA-F]+[uU]?|<<=|>>=|\+\+|--|&&|\|\||==|!=|<=|>=|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<|>>|[^\s]/g; let m;
  while ((m = re.exec(s))) out.push(m[0]);
  return out;
}
const isId = (t) => /^[A-Za-z_]\w*$/.test(t);
const isWs = (t) => /^\s+$/.test(t);
function matchClose(tk, i, open = '(', close = ')') { let d = 0; for (let j = i; j < tk.length; j++) { if (tk[j] === open) d++; else if (tk[j] === close) { d--; if (d === 0) return j; } } return -1; }
function splitArgs(tk, a, b) {   // tokens a..b (exclusive), top-level comma split -> [[a,b],...]
  const out = []; let d = 0, s = a;
  for (let j = a; j < b; j++) { const t = tk[j]; if (t === '(' || t === '[' || t === '{') d++; else if (t === ')' || t === ']' || t === '}') d--; else if (t === ',' && d === 0) { out.push([s, j]); s = j + 1; } }
  if (b > s && tk.slice(s, b).some((t) => !isWs(t))) out.push([s, b]); return out;
}
const prevSig = (tk, i) => { for (let j = i - 1; j >= 0; j--) if (!isWs(tk[j])) return tk[j]; return null; };
const nextSig = (tk, i) => { for (let j = i + 1; j < tk.length; j++) if (!isWs(tk[j])) return [tk[j], j]; return [null, -1]; };

// ---------- top level ----------
function topLevel(c) {
  const items = []; let i = 0, start = 0, d = 0;
  while (i < c.length) {
    const ch = c[i];
    if (ch === '{' && d === 0 && /=\s*$/.test(c.slice(start, i))) {   // an initialiser list: const T a[n] = { … };
      let j = i, k = 0; for (; j < c.length; j++) { if (c[j] === '{') k++; else if (c[j] === '}') { k--; if (k === 0) break; } }
      i = j + 1; continue;
    }
    if (ch === '{' && d === 0) {
      const head = c.slice(start, i).trim(); let j = i, k = 0;
      for (; j < c.length; j++) { if (c[j] === '{') k++; else if (c[j] === '}') { k--; if (k === 0) break; } }
      const body = c.slice(i + 1, j);
      const sm = /^struct\s+(\w+)$/.exec(head);
      if (sm) { let e = c.indexOf(';', j); if (e < 0) e = j; items.push({ kind: 'struct', name: sm[1], body }); i = e + 1; start = i; continue; }
      const fm = /^(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+)\s*\(([\s\S]*)\)$/.exec(head);
      if (!fm) fail(`can't read "${head.slice(0, 40)}"`);
      items.push({ kind: 'func', ret: fm[1], name: fm[2], params: fm[3].trim(), body }); i = j + 1; start = i; continue;
    }
    if (ch === ';' && d === 0) { const t = c.slice(start, i).trim(); if (t) items.push({ kind: 'decl', text: t }); start = i + 1; }
    i++;
  }
  if (c.slice(start).trim()) fail('the shader ends in the middle of a statement');
  return items;
}

/**
 * @param {string} code gdshader
 * @returns {{ok:true, blend, shading, twoSided, params, textures, inputs, pixel, vertex, notes} | {ok:false, reason, notes}}
 */
export function translate(code) {
  const notes = [];
  try { return { ok: true, ...build(code, notes), notes }; }
  catch (e) { if (e instanceof Fail) return { ok: false, reason: e.message, notes }; return { ok: false, reason: 'translation error: ' + e.message, notes }; }
}

function build(code, notes) {
  const info = parseGdshader(code);
  if (info.type !== 'spatial') fail(`"shader_type ${info.type}" isn't a surface shader`);
  const modes = info.modes;
  if (modes.has('skip_vertex_transform')) fail('render_mode skip_vertex_transform (view-space vertices) has no equivalent');
  for (const u of info.uniforms) {
    if (u.array) fail(`uniform arrays (${u.name}) can't be material parameters`);
    if (u.hints.some((h) => /hint_(screen|depth|normal_roughness)_texture/.test(h))) fail(`${u.name} reads the screen or depth buffer (Godot only)`);
    if (!/^(float|int|uint|bool|vec[234]|ivec[234]|sampler2D)$/.test(u.type)) fail(`a ${u.type} uniform (${u.name})`);
  }
  let c = stripComments(code)
    .replace(/\bshader_type\s+\w+\s*;/, '').replace(/\brender_mode\s+[^;]+;/, '').replace(/\bgroup_uniforms\s*[\w.]*\s*;/g, '')
    .replace(/(?:\b(?:global|instance)\s+)?\buniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+\w+\s*(?:\[[^\]]*\])?\s*(?::\s*[^=;]+?)?\s*(?:=\s*[^;]+)?;/g, '')
    .replace(/\b(lowp|mediump|highp)\s+/g, '');
  if (/\b(global|instance)\s+uniform\b/.test(stripComments(code))) notes.push('global / instance uniforms became ordinary material parameters');
  // the two common matrix idioms -> world position / world normal (anything else with matrices fails)
  c = c.replace(/MODEL_MATRIX\s*\*\s*vec4\s*\(\s*VERTEX\s*,\s*1(?:\.0*)?\s*\)/g, 'vec4(gd_WPOS, 1.0)')
    .replace(/mat3\s*\(\s*MODEL_MATRIX\s*\)\s*\*\s*NORMAL\b/g, 'gd_WNRM');
  if (MATS.test(c) || /\b\w+_MATRIX\b/.test(c)) fail('matrix maths (matN or *_MATRIX) has no direct HLSL counterpart here');
  const items = topLevel(c);
  const structs = items.filter((x) => x.kind === 'struct'); const funcs = items.filter((x) => x.kind === 'func'); const decls = items.filter((x) => x.kind === 'decl');
  const userTypes = new Set(structs.map((s) => s.name));
  const typeOf = (t) => TYPES[t] || (userTypes.has(t) ? t : fail(`the type "${t}"`));
  if (funcs.some((f) => f.name === 'light')) notes.push('light() (custom lighting) is left out: Unreal lights it with its own model');
  const helpers = funcs.filter((f) => !['vertex', 'fragment', 'light'].includes(f.name));
  const helperNames = new Set(helpers.map((f) => f.name));
  if (funcs.some((f) => ['vertex', 'fragment'].includes(f.name) && f.ret !== 'void')) fail('vertex() / fragment() must be void');
  const fragF = funcs.find((f) => f.name === 'fragment'), vertF = funcs.find((f) => f.name === 'vertex');
  // state fields: uniforms (not samplers), consts / varyings / globals, built-ins
  const samplers = info.uniforms.filter((u) => u.type === 'sampler2D');
  const fields = new Map(); const inits = [];
  for (const u of info.uniforms) if (u.type !== 'sampler2D') fields.set(u.name, TYPES[u.type]);
  for (const d of decls) {
    let m = /^varying\s+(?:flat\s+|smooth\s+)?(\w+)\s+(\w+)$/.exec(d.text);
    if (m) { fields.set(m[2], typeOf(m[1])); continue; }
    m = /^(?:const\s+)?(\w+)\s+(\w+)\s*(\[\s*\d*\s*\])?\s*=\s*([\s\S]+)$/.exec(d.text);
    if (m) {
      if (m[3]) {   // const float a[3] = {..} / float[3](..)
        const body = /^\{([\s\S]*)\}$/.exec(m[4].trim()) || /^\w+\s*\[\s*\d*\s*\]\s*\(([\s\S]*)\)$/.exec(m[4].trim()); if (!body) fail(`the array ${m[2]}`);
        const el = splitTopText(body[1]); fields.set(m[2], `${typeOf(m[1])}[${el.length}]`); el.forEach((e, i) => inits.push([`${m[2]}[${i}]`, e])); continue;
      }
      fields.set(m[2], typeOf(m[1])); inits.push([m[2], m[4]]); continue;
    }
    m = /^(\w+)\s+(\w+)$/.exec(d.text); if (m) { fields.set(m[2], typeOf(m[1])); continue; }
    fail(`can't read "${d.text.slice(0, 40)}"`);
  }
  const userNames = new Set([...fields.keys(), ...helperNames, ...userTypes, ...samplers.map((s) => s.name)]);
  // built-ins used anywhere (capitals that are not the user's own)
  const used = new Set();
  for (const t of tokenize(c)) if (/^[A-Z][A-Z0-9_]*$/.test(t) && !userNames.has(t) && !CONSTS[t]) { if (!(t in BUILTIN)) fail(`the built-in ${t} (Godot only)`); used.add(t); }
  for (const t of ['gd_WPOS', 'gd_WNRM']) if (c.includes(t)) used.add(t);
  for (const k of Object.keys(BUILTIN)) if (used.has(k)) fields.set(k, BUILTIN[k]);
  for (const k of ['VIEW', 'gd_WPOS', 'ALBEDO', 'ALPHA', 'EMISSION', 'METALLIC', 'ROUGHNESS', 'SPECULAR', 'NORMAL_MAP', 'NORMAL_MAP_DEPTH', 'AO', 'ALPHA_SCISSOR_THRESHOLD', 'COLOR', 'UV', 'VERTEX', 'NORMAL', 'gd_discard']) fields.set(k, BUILTIN[k]);
  for (const k of NO_PIN) if (used.has(k) && writes(c, k)) notes.push(`${k} has no Unreal pin: left out`);
  if (used.has('TANGENT') || used.has('BINORMAL')) notes.push('TANGENT / BINORMAL are approximated (world X / Z axes)');
  if (used.has('VERTEX_ID')) fail('VERTEX_ID');
  if (/\bdiscard\b/.test(c) && helpers.some((f) => /\bdiscard\b/.test(f.body))) fail('discard inside a helper function');

  // ---------- translation of a function for a stage ----------
  const texSig = samplers.map((s) => `Texture2D t_${s.name}, SamplerState t_${s.name}Sampler`).join(', ');
  const texArgs = samplers.map((s) => `t_${s.name}, t_${s.name}Sampler`).join(', ');
  const fn = (f, stage) => {
    const params = []; const locals = new Set(); const locSamplers = new Set();
    for (const p of f.params ? splitTopText(f.params) : []) {
      const m = /^((?:const\s+)?(?:in|out|inout)?\s*)(\w+)\s+(\w+)(\s*\[\s*\d*\s*\])?$/.exec(p.trim()); if (!m) { if (p.trim() === 'void') continue; fail(`the parameter "${p.trim()}"`); }
      if (m[2] === 'sampler2D') { locSamplers.add(m[3]); params.push(`Texture2D ${safe(m[3])}, SamplerState ${safe(m[3])}Sampler`); continue; }
      locals.add(m[3]); params.push(`${m[1].replace(/\bconst\s+/, '')}${typeOf(m[2])} ${safe(m[3])}${m[4] || ''}`);
    }
    // locals declared in the body (type name, type name = , type name[)
    for (const m of f.body.matchAll(/\b(\w+)\s+(\w+)\s*(?=[=;,[)])/g)) if (TYPES[m[1]] || userTypes.has(m[1])) locals.add(m[2]);
    for (const m of f.body.matchAll(/,\s*(\w+)\s*(?==[^=])/g)) locals.add(m[1]);   // float a = 1.0, b = 2.0;
    const body = xlate(tokenize(f.body), { stage, locals, locSamplers, fields, helperNames, samplers, userTypes, typeOf, fname: f.name });
    const sig = [`inout GDState S`, ...params, texSig].filter(Boolean).join(', ');
    return `${f.ret === 'void' ? 'void' : typeOf(f.ret)} ${f.name}(${sig}) {${body}}`;
  };
  const structText = structs.map((s) => `struct ${s.name} {${xlate(tokenize(s.body), { stage: 'ps', locals: new Set(), locSamplers: new Set(), fields: new Map(), helperNames, samplers, userTypes, typeOf, fname: s.name })}};`).join('\n');
  const stateText = `struct GDState {\n${[...fields].map(([k, t]) => { const a = /^(\w+)\[(\d+)\]$/.exec(t); return a ? `  ${a[1]} ${safe(k)}[${a[2]}];` : `  ${t} ${safe(k)};`; }).join('\n')}\n};`;
  const LIB = `  float3 sw(float3 v) { return float3(v.x, v.z, v.y); }
  float2 gd_f2(float x) { return float2(x, x); } float2 gd_f2(float2 v) { return v; } float2 gd_f2(float3 v) { return v.xy; } float2 gd_f2(float4 v) { return v.xy; }
  float3 gd_f3(float x) { return float3(x, x, x); } float3 gd_f3(float3 v) { return v; } float3 gd_f3(float4 v) { return v.xyz; }
  float4 gd_f4(float x) { return float4(x, x, x, x); } float4 gd_f4(float4 v) { return v; }
  int2 gd_i2(int x) { return int2(x, x); } int2 gd_i2(float2 v) { return int2(v); } int3 gd_i3(int x) { return int3(x, x, x); } int3 gd_i3(float3 v) { return int3(v); } int4 gd_i4(int x) { return int4(x, x, x, x); } int4 gd_i4(float4 v) { return int4(v); }
  float gd_mod(float a, float b) { return a - b * floor(a / b); } float2 gd_mod(float2 a, float2 b) { return a - b * floor(a / b); } float2 gd_mod(float2 a, float b) { return a - b * floor(a / b); }
  float3 gd_mod(float3 a, float3 b) { return a - b * floor(a / b); } float3 gd_mod(float3 a, float b) { return a - b * floor(a / b); } float4 gd_mod(float4 a, float4 b) { return a - b * floor(a / b); } float4 gd_mod(float4 a, float b) { return a - b * floor(a / b); }
  int2 gd_texsize(Texture2D t) { uint w, h; t.GetDimensions(w, h); return int2(int(w), int(h)); }`;
  const methods = (stage) => [...helpers.map((f) => fn(f, stage)), vertF ? fn(vertF, stage) : '', stage === 'ps' && fragF ? fn(fragF, stage) : ''].filter(Boolean).map((s) => '  ' + s).join('\n');

  // ---------- inputs, parameters, textures ----------
  const inputs = new Map();   // in_X -> source
  const need = (k, src) => { inputs.set(k, src); return k; };
  const params = []; const textures = [];
  for (const u of info.uniforms) {
    if (u.type === 'sampler2D') continue;
    const n = 'u_' + u.name; const color = u.hints.includes('source_color');
    if (/^(float|int|uint|bool)$/.test(u.type)) { const v = u.def == null ? 0 : (u.def === true ? 1 : u.def === false ? 0 : +u.def); params.push({ name: n, uniform: u.name, kind: 'scalar', value: v }); continue; }
    const k = +u.type.slice(-1); let v = Array.isArray(u.def) ? u.def.slice(0, 4) : [0, 0, 0, 0]; while (v.length < 4) v.push(v.length === 3 ? 1 : 0);
    if (color) v = [srgbToLinear(v[0]), srgbToLinear(v[1]), srgbToLinear(v[2]), v[3]];
    params.push({ name: n, uniform: u.name, kind: 'vector', value: v, size: k });
  }
  for (const s of samplers) {
    const nearest = s.hints.some((h) => /filter_nearest/.test(h)), clamp = s.hints.some((h) => /repeat_disable/.test(h));
    const fallback = s.hints.includes('hint_default_black') ? 'black' : s.hints.some((h) => /hint_normal/.test(h)) ? 'normal' : s.hints.includes('hint_anisotropy') ? 'normal' : 'white';
    textures.push({ name: 't_' + s.name, uniform: s.name, srgb: s.hints.includes('source_color'), nearest, clamp, fallback });
  }
  const needUniforms = () => { for (const p of params) { need(p.name, p.kind === 'scalar' ? { param: p.name } : { param: p.name, pin: '' }); if (p.size === 4) need(p.name + '_a', { param: p.name, pin: 'A' }); } for (const t of textures) need(t.name, { texture: t.name }); };
  const usesAny = (...k) => k.some((x) => used.has(x));
  const fillCommon = (stage) => {
    const L = []; needUniforms();
    if (usesAny('UV') || true) L.push(`S.UV = ${need('in_UV', { node: 'uv0' })};`);
    if (used.has('UV2')) L.push(`S.UV2 = ${need('in_UV2', { node: 'uv1' })};`);
    if (used.has('COLOR')) { need('in_COLOR', { node: 'vcolor', pin: '' }); need('in_COLORA', { node: 'vcolor', pin: 'A' }); L.push('S.COLOR = float4(in_COLOR.rgb, in_COLORA);'); } else L.push('S.COLOR = float4(1.0, 1.0, 1.0, 1.0);');
    if (used.has('TIME')) L.push(`S.TIME = ${need('in_TIME', { node: 'time' })};`);
    if (used.has('gd_WPOS')) L.push(`S.gd_WPOS = gd.sw(${need('in_WPOS', { node: 'wpos' })}) * 0.01;`);
    if (usesAny('CAMERA_POSITION_WORLD')) L.push(`S.CAMERA_POSITION_WORLD = gd.sw(${need('in_CAM', { node: 'campos' })}) * 0.01;`);
    if (usesAny('CAMERA_DIRECTION_WORLD')) L.push('S.CAMERA_DIRECTION_WORLD = normalize(gd.sw(View.ViewForward));');
    if (usesAny('NODE_POSITION_WORLD')) L.push(`S.NODE_POSITION_WORLD = gd.sw(${need('in_OBJ', { node: 'objpos' })}) * 0.01;`);
    if (usesAny('gd_WNRM')) L.push(`S.gd_WNRM = normalize(gd.sw(${need('in_WNRM', { node: 'wnormal' })}));`);
    if (usesAny('TANGENT', 'BINORMAL')) L.push('S.TANGENT = float3(1.0, 0.0, 0.0); S.BINORMAL = float3(0.0, 0.0, 1.0);');
    for (const p of params) { const u = info.uniforms.find((x) => x.name === p.uniform); const t = u.type;
      L.push(`S.${safe(p.uniform)} = ${t === 'bool' ? `(${p.name} > 0.5)` : /^u?int$/.test(t) ? `(${t})round(${p.name})` : t === 'float' ? p.name : /vec4$/.test(t) ? `${TYPES[t]}(${p.name}.rgb, ${p.name}_a)` : /vec3$/.test(t) ? `${TYPES[t]}(${p.name}.rgb)` : `${TYPES[t]}(${p.name}.rg)`};`); }
    for (const [k, e] of inits) L.push(`S.${safe(k).replace(/\[/, '[')} = ${xlate(tokenize(e), { stage, locals: new Set(), locSamplers: new Set(), fields, helperNames, samplers, userTypes, typeOf, fname: 'const', outer: true }).trim()};`);
    return L;
  };
  const defaults = 'S.ALBEDO = float3(1.0, 1.0, 1.0); S.ALPHA = 1.0; S.ROUGHNESS = 1.0; S.SPECULAR = 0.5; S.NORMAL_MAP = float3(0.5, 0.5, 1.0); S.NORMAL_MAP_DEPTH = 1.0; S.AO = 1.0;';
  const head = (stage) => `${structText}\n${stateText}\nstruct GD {\n${LIB}\n${methods(stage)}\n};\nGD gd;\nGDState S = (GDState)0;\n${defaults}\n`;
  const callArgs = (extra = '') => ['S', texArgs].filter(Boolean).join(', ') + extra;
  const localV = () => `S.VERTEX = gd.sw(${need('in_LPOS', { node: 'lpos' })}) * 0.01; S.NORMAL = normalize(gd.sw(${need('in_LNRM', { node: 'lnormal' })}));`;
  const worldV = () => `S.VERTEX = gd.sw(${need('in_WPOS', { node: 'wpos' })}) * 0.01; S.NORMAL = normalize(gd.sw(${need('in_WNRM', { node: 'wnormal' })}));`;

  // ---------- pixel stage ----------
  const W = (k) => writes(c, k);
  const unshaded = modes.has('unshaded');
  const blendAdd = modes.has('blend_add'), blendMul = modes.has('blend_mul'), blendSub = modes.has('blend_sub');
  if (blendSub) notes.push('blend_sub has no Unreal blend mode: translucent instead');
  if (modes.has('cull_front')) notes.push('cull_front became two-sided');
  if (modes.has('depth_test_disabled')) notes.push('depth_test_disabled: set "Disable Depth Test" on the material by hand if you need it');
  const discard = /\bdiscard\b/.test(c); const scissor = W('ALPHA_SCISSOR_THRESHOLD');
  const blend = blendAdd ? 'additive' : blendMul ? 'modulate' : (W('ALPHA') || blendSub || modes.has('blend_premul_alpha')) && !scissor ? 'translucent' : (discard || scissor) ? 'masked' : 'opaque';
  const outs = []; const ps = [head('ps'), ...fillCommon('ps')];
  if (vertF) ps.push(`${modes.has('world_vertex_coords') ? worldV() : localV()} gd.vertex(${callArgs()});   // per-pixel run of vertex(): UV, COLOR and varyings`);
  ps.push(`S.VERTEX = gd.sw(${need('in_WPOS', { node: 'wpos' })} - ${need('in_CAM', { node: 'campos' })}) * 0.01; S.NORMAL = normalize(gd.sw(${need('in_WNRM', { node: 'wnormal' })})); S.VIEW = normalize(-S.VERTEX);`);
  if (used.has('FRAGCOORD')) ps.push('S.FRAGCOORD = Parameters.SvPosition;');
  if (used.has('SCREEN_UV')) ps.push(`S.SCREEN_UV = ${need('in_SUV', { node: 'screenuv' })};`);
  if (used.has('FRONT_FACING')) ps.push(`S.FRONT_FACING = ${need('in_FACE', { node: 'twosidedsign' })} > 0.0;`);
  if (fragF) ps.push(`gd.fragment(${callArgs()});`);
  const main = unshaded ? 'S.ALBEDO + S.EMISSION' : 'S.ALBEDO';
  const mainTo = unshaded || blendAdd ? 'MP_EMISSIVE_COLOR' : 'MP_BASE_COLOR';
  const out = (name, type, to, expr) => { outs.push({ name, type, to }); ps.push(`${name} = ${expr};`); };
  if (!unshaded) {
    if (blendAdd) {} else if (W('EMISSION')) out('o_EMISSION', 3, 'MP_EMISSIVE_COLOR', 'S.EMISSION');
    if (W('METALLIC')) out('o_METALLIC', 1, 'MP_METALLIC', 'S.METALLIC');
    if (W('ROUGHNESS')) out('o_ROUGHNESS', 1, 'MP_ROUGHNESS', 'S.ROUGHNESS');
    if (W('SPECULAR')) out('o_SPECULAR', 1, 'MP_SPECULAR', 'S.SPECULAR');
    if (W('AO')) out('o_AO', 1, 'MP_AMBIENT_OCCLUSION', 'S.AO');
    if (W('NORMAL_MAP')) out('o_NORMAL', 3, 'MP_NORMAL', 'normalize(float3((S.NORMAL_MAP.xy * 2.0 - 1.0) * float2(S.NORMAL_MAP_DEPTH, -S.NORMAL_MAP_DEPTH), S.NORMAL_MAP.z * 2.0 - 1.0))');   // Godot: OpenGL green-up; Unreal: DirectX
  }
  if (blend === 'translucent') out('o_ALPHA', 1, 'MP_OPACITY', `saturate(S.ALPHA)${discard ? ' * (1.0 - S.gd_discard)' : ''}`);
  if (blend === 'masked') out('o_MASK', 1, 'MP_OPACITY_MASK', `(1.0 - S.gd_discard)${scissor ? ' * step(S.ALPHA_SCISSOR_THRESHOLD, S.ALPHA)' : ''}`);
  if (blendAdd && W('ALPHA')) notes.push('blend_add: ALPHA scales nothing in Unreal\'s Additive mode (fold it into the colour)');
  ps.push(`return ${blendAdd ? `(${unshaded ? main : 'S.ALBEDO + S.EMISSION'})${W('ALPHA') ? ' * saturate(S.ALPHA)' : ''}` : main};`);
  const pixelInputs = [...inputs.entries()].map(([name, src]) => ({ name, ...src }));

  // ---------- vertex stage (World Position Offset) ----------
  let vertex = null;
  if (vertF && writes(vertF.body, 'VERTEX')) {
    inputs.clear();
    const vs = [head('vs'), ...fillCommon('vs')];
    const world = modes.has('world_vertex_coords');
    vs.push(world ? worldV() : localV()); vs.push('float3 gd_v0 = S.VERTEX;'); vs.push(`gd.vertex(${callArgs()});`);
    vs.push('return gd.sw(S.VERTEX - gd_v0) * 100.0;');
    vertex = { code: vs.join('\n'), inputs: [...inputs.entries()].map(([name, src]) => ({ name, ...src })), space: world ? 'world' : 'local' };
    if (writes(vertF.body, 'NORMAL')) notes.push('normals changed in vertex() are not carried (Unreal recomputes nothing from World Position Offset)');
  }
  if (vertF && /\bPOSITION\b/.test(vertF.body)) fail('vertex() writes POSITION (clip space)');
  return { blend, shading: unshaded ? 'unlit' : 'lit', twoSided: modes.has('cull_disabled') || modes.has('cull_front'), params, textures, pixel: { code: ps.join('\n'), inputs: pixelInputs, main: 3, mainTo, outputs: outs }, vertex };
}
const safe = (n) => (RESERVED.has(n) ? n + '_g' : n);
function writes(code, k) { return new RegExp(`\\b${k}\\b\\s*(?:\\.[xyzwrgba]+\\s*)?(?:\\[[^\\]]*\\]\\s*)?(=(?!=)|\\+=|-=|\\*=|/=)`).test(code); }
function splitTopText(s) { const out = []; let d = 0, cur = ''; for (const ch of s) { if ('([{'.includes(ch)) d++; if (')]}'.includes(ch)) d--; if (ch === ',' && d === 0) { out.push(cur); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur); return out.map((x) => x.trim()); }

// token-level translation of a statement list / expression
function xlate(tk, ctx) {
  const { stage, locals, locSamplers, fields, helperNames, samplers, userTypes, typeOf } = ctx;
  const isSampler = (n) => locSamplers.has(n) || samplers.some((s) => s.name === n);
  const texName = (n) => (locSamplers.has(n) ? safe(n) : 't_' + n);
  const out = [];
  const range = (a, b) => xlate(tk.slice(a, b), ctx);
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i];
    if (!isId(t)) { out.push(t); continue; }
    const prev = prevSig(tk, i); const [nx, nj] = nextSig(tk, i);
    if (prev === '.') { out.push(/^[stpq]{1,4}$/.test(t) ? t.replace(/s/g, 'x').replace(/t/g, 'y').replace(/p/g, 'z').replace(/q/g, 'w') : t); continue; }
    if (t === 'discard') { out.push('{ S.gd_discard = 1.0; return; }'); if (nx === ';') i = nj; continue; }
    if (t === 'const' && TYPES[nx]) continue;   // HLSL const locals need an initialiser; drop it
    if (UNSUPPORTED_FN.has(t) && nx === '(') fail(`${t}() has no counterpart here`);
    if (nx === '(') {   // calls and constructors
      const close = matchClose(tk, nj); if (close < 0) fail('unbalanced brackets');
      const args = splitArgs(tk, nj + 1, close); const A = args.map(([a, b]) => range(a, b).trim());
      let s = null;
      if (/^(vec|ivec|uvec|bvec)[234]$/.test(t)) { const T = TYPES[t]; if (A.length === 1) s = t.startsWith('i') || t.startsWith('u') ? `gd_i${t.slice(-1)}(${A[0]})` : t.startsWith('b') ? `${T}(${A[0]})` : `gd_f${t.slice(-1)}(${A[0]})`; else s = `${T}(${A.join(', ')})`; }
      else if (t === 'texture' || t === 'textureLod') {
        const sm = A[0]; const nm = tk.slice(args[0][0], args[0][1]).filter((x) => !isWs(x)).join(''); if (!isSampler(nm)) fail('texture() on something that is not a sampler2D');
        const tn = texName(nm); const lod = t === 'textureLod' ? A[2] : stage === 'vs' ? '0.0' : null;
        s = lod != null ? `${tn}.SampleLevel(${tn}Sampler, ${A[1]}, ${lod})` : `${tn}.Sample(${tn}Sampler, ${A[1]}${A[2] ? `, ${A[2]}`.replace(/,\s*(.+)$/, '') : ''})`;
        if (t === 'texture' && A.length > 2 && stage === 'ps') s = `${tn}.SampleBias(${tn}Sampler, ${A[1]}, ${A[2]})`;
        void sm;
      } else if (t === 'textureSize') { const nm = tk.slice(args[0][0], args[0][1]).filter((x) => !isWs(x)).join(''); if (!isSampler(nm)) fail('textureSize() on something that is not a sampler2D'); s = `gd_texsize(${texName(nm)})`; }
      else if (t === 'atan' && A.length === 2) s = `atan2(${A[0]}, ${A[1]})`;
      else if (t === 'mod') s = `gd_mod(${A.join(', ')})`;
      else if (CMP[t]) s = `(${A[0]} ${CMP[t]} ${A[1]})`;
      else if (t === 'not') s = `(!${A[0]})`;
      else if (FN_MAP[t]) s = `${FN_MAP[t]}(${A.join(', ')})`;
      else if (helperNames.has(t)) {   // user functions: the state first, sampler arguments expanded, the uniform textures last
        const AA = args.map(([a, b], k) => { const nm = tk.slice(a, b).filter((x) => !isWs(x)).join(''); return isSampler(nm) ? `${texName(nm)}, ${texName(nm)}Sampler` : A[k]; });
        s = `${t}(${['S', ...AA, ...samplers.map((x) => `t_${x.name}, t_${x.name}Sampler`)].join(', ')})`;
        if (ctx.outer) s = 'gd.' + s;
      } else if (TYPES[t] || userTypes.has(t)) s = `${typeOf(t)}(${A.join(', ')})`;
      else s = `${t}(${A.join(', ')})`;
      if (ctx.outer && /^gd_/.test(s)) s = 'gd.' + s;   // consts are set outside the GD struct
      out.push(s); i = close; continue;
    }
    if (TYPES[t]) { out.push(TYPES[t]); continue; }
    if (userTypes.has(t)) { out.push(t); continue; }
    if (CONSTS[t] && !locals.has(t)) { out.push(CONSTS[t]); continue; }
    if (locals.has(t)) { out.push(safe(t)); continue; }
    if (fields.has(t)) { out.push('S.' + safe(t)); continue; }
    if (isSampler(t)) { out.push(texName(t)); continue; }
    out.push(safe(t));
  }
  return out.join('');
}
