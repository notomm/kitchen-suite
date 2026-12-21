// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Unreal extras (Diffuser 0.13 update 6), written next to the usual export and used by import_to_unreal.py:
//   shaders  - Godot shaders translated to HLSL (gd2hlsl.js): the script builds a Material with Custom nodes for each;
//              untranslatable ones keep the glTF material (base colour + texture) with the reason in the report
//   niagara  - GPUParticles3D as live Niagara systems: one NiagaraActor per effect using the Diffuser template
//              (/Game/Diffuser/Templates/NS_DiffuserParticles, built once from the build sheet) with its User parameters
//              set from Godot's ParticleProcessMaterial values; anything the template can't do stays baked
// The baked caches are always written too, so a missing template, or Export › Unreal › Particles: Baked, falls back to them.
import * as THREE from 'three';
import { P, node, nodes } from '../doc.js';
import { shaderCode } from '../whisk/fx.js';
import { TEX } from '../whisk/textures.js';
import { effectiveProps } from '../graph.js';
import { spriteTexture, curveAt, rampAt } from '../particles.js';
import { spritePNG } from '../sprites.js';
import { exportNames, canvasPNG, rgbaPNG, worldMatrix, exportAnim } from './common.js';
import { translate } from './gd2hlsl.js';
import { shaderSlots } from './scene3.js';

export const NIAGARA_TEMPLATE = '/Game/Diffuser/Templates/NS_DiffuserParticles';
const SW = (v) => [v[0], v[2], v[1]];                 // Godot (x, y, z) -> Unreal (x, z, y): Y-up -> Z-up, as the glTF / Alembic imports
const CM = (v, k = 100) => SW(v).map((x) => +(x * k).toFixed(4));
const r4 = (x) => +(+x).toFixed(5);
const lin = (hex) => { const c = new THREE.Color(hex || '#ffffff'); c.convertSRGBToLinear(); return [r4(c.r), r4(c.g), r4(c.b)]; };
const uname = (x) => String(x).replace(/[^A-Za-z0-9_]+/g, '_');   // Unreal asset names (no spaces, dots, brackets…)
const solidPNG = (r, g, b, a = 255) => rgbaPNG(4, 4, new Uint8Array(64).map((_, i) => [r, g, b, a][i % 4]));

// ---------- shaders ----------
// call after buildExportScene (it records each shader node's material slot name)
export async function unrealShaders(report = []) {
  const list = []; const files = {}; const defaults = {}; const seen = new Set();
  for (const n of Object.values(nodes())) {
    const sh = n.type === 'MeshInstance3D' && n.props.material?.shader; if (!sh) continue;
    const code = shaderCode(sh, { unlit: !!sh.unlit }); const r = translate(code);
    const slot = shaderSlots.get(n.id); if (!slot) continue;
    if (seen.has(slot)) { report.push(['convert', n.name, `Shares the material slot "${slot}" with another shader node: Unreal gets one material for both (rename the shader to keep them apart).`]); continue; }
    seen.add(slot);
    if (!r.ok) { report.push(['convert', n.name, `Its Godot shader stays as base colour and texture in Unreal: ${r.reason}.`]); continue; }
    const textures = [];
    for (const t of r.textures) {
      let file = null;
      // the node's texture goes to the first sampler2D that isn't black by default (as in the Godot export)
      const first = r.textures.find((x) => x.fallback !== 'black');
      if (sh.texture && first === t && TEX[sh.texture]?.img) { file = `shaders/${uname(slot)}_${t.uniform}.png`; files[file] = await canvasPNG(TEX[sh.texture].img); }
      if (!file) { file = `shaders/default_${t.fallback}.png`; defaults[t.fallback] = true; }
      textures.push({ ...t, file });
    }
    list.push({ slot, node: n.name, blend: r.blend, shading: r.shading, two_sided: r.twoSided, params: r.params, textures, pixel: r.pixel, vertex: r.vertex });
    report.push(['convert', n.name, `Its Godot shader becomes an Unreal material with HLSL Custom nodes (${r.blend}${r.shading === 'unlit' ? ', unlit' : ''}${r.vertex ? ', vertex motion as World Position Offset' : ''})${r.notes.length ? ': ' + r.notes.join('; ') : ''}.`]);
  }
  if (defaults.white) files['shaders/default_white.png'] = await solidPNG(255, 255, 255);
  if (defaults.black) files['shaders/default_black.png'] = await solidPNG(0, 0, 0);
  if (defaults.normal) files['shaders/default_normal.png'] = await solidPNG(128, 128, 255);
  return { list, files };
}

// ---------- Niagara ----------
// why an effect stays baked (null = the template can do it)
export function niagaraBlocker(n) {
  const p = effectiveProps(n.props), M = p.process, D = p.draw || {};
  if (D.mesh && D.mesh !== 'QuadMesh') return `${D.mesh} particles (the template draws sprites)`;
  if (D.blobby) return 'Merge into liquid';
  if (M.collision_mode && M.collision_mode !== 'disabled') return 'collisions';
  if (M.attractor_interaction_enabled && Object.values(nodes()).some((a) => /^GPUParticlesAttractor/.test(a.type) && a.visible !== false)) return 'attractors';
  if ((p.material?.refraction || 0) > 0) return 'refraction';
  const anim = exportAnim(); if (anim?.tracks.some((t) => t.node === n.id && t.enabled !== false && /^(pm|particles):/.test(t.prop || ''))) return 'timeline keys (its baked cache plays the keyed properties exactly)';
  return null;
}
const SHAPES = { point: 0, sphere: 1, sphere_surface: 2, box: 3, ring: 4 };
/** the Niagara description of each effect, the textures it needs, and which ones stay baked */
export async function unrealNiagara(report = []) {
  const names = exportNames(); const systems = []; const files = {};
  for (const n of Object.values(nodes())) {
    if (n.type !== 'GPUParticles3D' || n.visible === false) continue;
    const why = niagaraBlocker(n);
    if (why) { report.push(['bake', n.name, `Stays a baked Geometry Cache in Unreal: the Niagara template has no ${why}.`]); continue; }
    const p = effectiveProps(n.props), M = p.process, D = p.draw || {}, MA = p.material || {};
    const s = Math.max(0.01, p.speed_scale ?? 1); const L = Math.max(0.001, p.lifetime) / s;
    const N = Math.max(1, Math.round(p.amount * (p.amount_ratio ?? 1))); const e = Math.min(1, Math.max(0, p.explosiveness || 0));
    const name = uname(names.get(n.id));
    // where: the node's world position and rotation (the emitter's), in Unreal's axes and centimetres
    const W = worldMatrix(n.id); const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); W.decompose(pos, q, sc);
    const m3 = new THREE.Matrix4().makeRotationFromQuaternion(q).elements;   // swap the basis: R' = S R S (S swaps Y and Z)
    const Rg = [[m3[0], m3[4], m3[8]], [m3[1], m3[5], m3[9]], [m3[2], m3[6], m3[10]]]; const S = [0, 2, 1];
    const Ru = new THREE.Matrix4().set(...[0, 1, 2].flatMap((i) => [...[0, 1, 2].map((j) => Rg[S[i]][S[j]]), 0]), 0, 0, 0, 1);
    const qu = new THREE.Quaternion().setFromRotationMatrix(Ru);
    if (Math.abs(sc.x - 1) + Math.abs(sc.y - 1) + Math.abs(sc.z - 1) > 0.01) report.push(['convert', n.name, 'Niagara: the node\'s scale is not applied (emission shapes use their own sizes).']);
    // textures: the sprite (atlas of frames) and the colour ramp (256×1, sRGB, alpha)
    const key = MA.texture || 'soft'; const atlas = `particles/${uname(key)}.png`;
    if (!files[atlas]) files[atlas] = /^(px|sprite):/.test(key) ? await spritePNG(key) : await canvasPNG(spriteTexture(key).image);
    const ramp = `particles/${name}_ramp.png`; const px = new Uint8Array(256 * 4); const o4 = [1, 1, 1, 1];
    for (let i = 0; i < 256; i++) { rampAt(M.color_ramp, i / 255, o4); for (let k = 0; k < 4; k++) px[i * 4 + k] = Math.round(Math.min(1, Math.max(0, o4[k])) * 255); }
    files[ramp] = await rgbaPNG(256, 1, px);
    const albedo = new THREE.Color(MA.albedo || '#ffffff'), base = new THREE.Color(M.color || '#ffffff'); base.multiply(albedo);
    const color = lin('#' + base.getHexString());
    const dir = new THREE.Vector3(...(M.direction || [1, 0, 0])); if (dir.lengthSq() < 1e-8) dir.set(1, 0, 0); dir.normalize();
    const ax = new THREE.Vector3(...(M.emission_ring_axis || [0, 0, 1])); if (ax.lengthSq() < 1e-8) ax.set(0, 0, 1); ax.normalize();
    const sizeQ = D.size || [0.2, 0.2];
    const sc4 = [0, 1 / 3, 2 / 3, 1].map((t) => r4(curveAt(M.scale_curve, t)));
    const hf = Math.max(1, MA.particles_anim_h_frames || 1), vf = Math.max(1, MA.particles_anim_v_frames || 1);
    const rate = (N * (1 - e)) / L, burst = Math.round(N * e);
    const tsc = (1 / Math.max(0.01, M.turbulence_noise_scale ?? 9)) * 2.2 / 100;   // per centimetre
    // fixed bounds (GPU sim): how far a particle can get in its lifetime, from the emission shape and the motion
    const reach = Math.max(M.emission_sphere_radius ?? 1, M.emission_ring_radius ?? 1, ...(M.emission_box_extents || [1, 1, 1])) + Math.hypot(...(M.emission_shape_offset || [0, 0, 0]))
      + (Math.max(Math.abs(M.initial_velocity_max || 0), Math.abs(M.initial_velocity_min || 0)) * s + Math.max(Math.abs(M.linear_accel_max || 0), Math.abs(M.radial_accel_max || 0), Math.abs(M.tangential_accel_max || 0)) * s * s * L * 0.5 + (M.turbulence_enabled ? (M.turbulence_noise_strength ?? 1) : 0)) * L
      + 0.5 * Math.hypot(...(M.gravity || [0, 0, 0])) * s * s * L * L + Math.max(...sizeQ) * Math.max(M.scale_max ?? 1, ...((M.scale_curve || []).map((q) => q[1] || 0)));
    const B = Math.min(100000, Math.max(50, reach * 100 * 1.25));
    systems.push({
      name, label: n.name + ' (Niagara)', node: n.name, cache: names.get(n.id) + '_cache', bounds: [[-B, -B, -B], [B, B, B]], location: CM(pos.toArray()), blend: p.material?.blend === 'add' ? 'additive' : 'translucent',
      atlas, ramp, nearest: /^px:/.test(key) || (MA.pixel_snap || 0) > 0, columns: hf, rows: vf, brightness: r4(Math.max(1, MA.emission_energy ?? 1)),
      ints: { BurstCount: burst, LoopCount: p.one_shot ? 1 : 1000000 },
      floats: { SpawnRate: r4(p.emitting === false ? 0 : rate), LoopDuration: r4(L) },
      vec4: {
        Life: [r4(L * (1 - (p.lifetime_randomness || 0))), r4(L), MA.particles_anim_loop === false ? 0 : 1, hf * vf],
        Shape: [SHAPES[M.emission_shape] ?? 0, r4((M.emission_sphere_radius ?? 1) * 100), r4((M.emission_ring_radius ?? 1) * 100), r4((M.emission_ring_inner_radius ?? 0) * 100)],
        RingAxis: [...SW(ax.toArray()).map(r4), r4((M.emission_ring_height ?? 1) * 100)],
        Orient: [r4(qu.x), r4(qu.y), r4(qu.z), r4(qu.w)],
        Direction: [...SW(dir.toArray()).map(r4), r4(M.spread ?? 45)],
        Velocity: [r4((M.initial_velocity_min || 0) * 100 * s), r4((M.initial_velocity_max || 0) * 100 * s), r4(M.flatness || 0), M.particle_flag_align_y ? 1 : 0],
        Accel: [r4((M.linear_accel_min || 0) * 100 * s * s), r4((M.linear_accel_max || 0) * 100 * s * s), r4((M.radial_accel_min || 0) * 100 * s * s), r4((M.radial_accel_max || 0) * 100 * s * s)],
        Accel2: [r4((M.tangential_accel_min || 0) * 100 * s * s), r4((M.tangential_accel_max || 0) * 100 * s * s), r4((M.damping_min || 0) * 100 * s * s), r4((M.damping_max || 0) * 100 * s * s)],
        Rotation: [r4(M.angle_min || 0), r4(M.angle_max || 0), r4((M.angular_velocity_min || 0) * s), r4((M.angular_velocity_max || 0) * s)],
        Size: [r4(sizeQ[0] * 100), r4(sizeQ[1] * 100), r4(M.scale_min ?? 1), r4(M.scale_max ?? 1)],
        ScaleCurve: sc4,
        Hue: [r4(M.hue_variation_min || 0), r4(M.hue_variation_max || 0), 0, 0],
        Turbulence: [M.turbulence_enabled ? r4(M.turbulence_noise_strength ?? 1) : 0, r4(tsc), r4(M.turbulence_influence_min ?? 0.1), r4(M.turbulence_influence_max ?? 0.1)],
        TurbulenceSpeed: [...CM(M.turbulence_noise_speed || [0, 0, 0], tsc * 100 * s), r4(M.turbulence_noise_speed_random ?? 0.2)],
        Anim: [r4((M.anim_speed_min || 0)), r4((M.anim_speed_max || 0)), r4(M.anim_offset_min || 0), r4(M.anim_offset_max || 0)],
      },
      vec3: { ShapeOffset: CM(M.emission_shape_offset || [0, 0, 0]), BoxExtents: SW(M.emission_box_extents || [1, 1, 1]).map((x) => r4(x * 100)), Gravity: CM(M.gravity || [0, -9.8, 0], 100 * s * s) },
      color: { Color: [...color, 1] },
    });
    const notes = [];
    if (p.preprocess > 0) notes.push(`pre-process ${p.preprocess} s isn't carried (set Warmup Time on the system if needed)`);
    if (p.fixed_fps > 0 && p.fixed_fps < 30) notes.push(`runs at Unreal's frame rate, not the stepped ${p.fixed_fps} FPS look`);
    if (M.turbulence_enabled) notes.push('turbulence uses the template\'s own noise (same strength and scale, different pattern)');
    if (M.hue_variation_min || M.hue_variation_max) notes.push('hue variation is approximated');
    if ((MA.pixel_snap || 0) > 0) notes.push('no pixel snap (sprites are point-filtered)');
    if (MA.unshaded === false) notes.push('sprites draw unlit');
    if (p.randomness) notes.push('spawn randomness isn\'t carried');
    report.push(['convert', n.name, `A live Niagara system (Diffuser template)${notes.length ? ': ' + notes.join('; ') : ''}. Its baked Geometry Cache is imported too, as a fallback.`]);
  }
  return { systems, files, template: NIAGARA_TEMPLATE };
}

// ---------- the template's HLSL (Slang-checked; Niagara GPU sim: loops and branches are fine there) ----------
export const NIAGARA_SPAWN_HLSL = String.raw`// Diffuser Spawn — inputs: UniqueID (int), Shape, RingAxis, Orient, Direction, Velocity, Life, Rotation, Size, Color, Hue, Anim (float4), ShapeOffset, BoxExtents (float3)
// outputs: OutPosition, OutVelocity (float3), OutLifetime, OutSpriteRotation (float), OutSpriteSize (float2), OutColor, OutRnd, OutAnim (float4), OutVisibilityTag (int)
float R[16];
uint st = (uint)UniqueID * 747796405u + 2891336453u;
for (int k = 0; k < 16; k++) {
  st = st * 747796405u + 2891336453u;
  uint w = ((st >> ((st >> 28u) + 4u)) ^ st) * 277803737u; w = (w >> 22u) ^ w;
  R[k] = (float)(w & 0x00FFFFFFu) / 16777216.0;
}
float3 p = float3(0, 0, 0);
int shape = (int)round(Shape.x);
if (shape == 1) { // sphere volume (cube-root radius = uniform)
  float u = R[0] * 2 - 1, th = R[1] * 6.2831853, s = sqrt(max(0, 1 - u * u));
  p = float3(s * cos(th), s * sin(th), u) * Shape.y * pow(R[2], 1.0 / 3.0);
} else if (shape == 2) { // sphere surface
  float u = R[0] * 2 - 1, th = R[1] * 6.2831853, s = sqrt(max(0, 1 - u * u));
  p = float3(s * cos(th), s * sin(th), u) * Shape.y;
} else if (shape == 3) { // box
  p = (float3(R[0], R[1], R[2]) * 2 - 1) * BoxExtents;
} else if (shape == 4) { // ring
  float3 ax = normalize(RingAxis.xyz + float3(0, 0, 1e-6));
  float3 t1 = cross(float3(0, 0, 1), ax); if (dot(t1, t1) < 1e-6) t1 = float3(1, 0, 0); t1 = normalize(t1);
  float3 t2 = cross(ax, t1);
  float th = R[0] * 6.2831853, rr = sqrt(R[1] * (Shape.z * Shape.z - Shape.w * Shape.w) + Shape.w * Shape.w);
  p = t1 * cos(th) * rr + t2 * sin(th) * rr + ax * (R[2] - 0.5) * RingAxis.w;
}
p += ShapeOffset;
// Godot's spread / flatness maths
float spread = radians(Direction.w);
float a1 = (R[3] * 2 - 1) * spread, a2 = (R[4] * 2 - 1) * spread * (1 - Velocity.z);
float dyz2 = cos(a2) / max(0.0001, sqrt(abs(cos(a2))));
float3 sd = float3(sin(a1) * dyz2, sin(a2), cos(a1) * dyz2);
float3 dn = normalize(Direction.xyz + float3(1e-6, 0, 0));
float3 bn = cross(float3(0, 0, 1), dn); if (length(bn) < 1e-4) bn = float3(0, 1, 0); bn = normalize(bn);
float3 nr = cross(bn, dn);
float3 v = (bn * sd.x + nr * sd.y + dn * sd.z) * lerp(Velocity.x, Velocity.y, R[5]);
// the emitter's rotation (quaternion)
float3 q = Orient.xyz;
p = p + 2 * cross(q, cross(q, p) + Orient.w * p);
v = v + 2 * cross(q, cross(q, v) + Orient.w * v);
OutPosition = p;
OutVelocity = v;
OutLifetime = lerp(Life.y, Life.x, R[6]);
OutSpriteRotation = lerp(Rotation.x, Rotation.y, R[7]);
OutSpriteSize = Size.xy * lerp(Size.z, Size.w, R[8]);
// hue variation: rotate the colour around the grey axis
float hv = lerp(Hue.x, Hue.y, R[9]) * 3.14159265;
float3 c = Color.rgb;
if (hv != 0) { float3 k3 = float3(0.57735, 0.57735, 0.57735); c = max(0, c * cos(hv) + cross(k3, c) * sin(hv) + k3 * dot(k3, c) * (1 - cos(hv))); }
OutColor = float4(c, Color.a);
OutRnd = float4(R[10], R[11], R[12], R[13]);      // linear accel, radial, tangential, damping picks
OutAnim = float4(lerp(Anim.x, Anim.y, R[14]), lerp(Anim.z, Anim.w, R[15]), lerp(Rotation.z, Rotation.w, R[7]), R[9]);
OutVisibilityTag = Velocity.w > 0.5 ? 1 : 0;   // 1: the velocity-aligned renderer draws it (Godot: Align Y to velocity)
`;
export const NIAGARA_UPDATE_HLSL = String.raw`// Diffuser Update — inputs: Position, Velocity, Gravity3 (float3), NormalizedAge, DeltaTime, Time, SpriteRotation (float), BaseSize (float2), Rnd, AnimRnd, Accel, Accel2, Turbulence, TurbulenceSpeed, ScaleCurve, LifeU (float4)
// outputs: OutPosition, OutVelocity, OutAlignment (float3), OutSpriteRotation (float), OutSpriteSize (float2), OutDynamic (float4)
float dt = DeltaTime;
float3 vel = Velocity;
float3 f = Gravity3;
float vl = length(vel);
float lin = lerp(Accel.x, Accel.y, Rnd.x);
if (lin != 0 && vl > 0) f += vel / vl * lin;
float dl = length(Position);
float rad = lerp(Accel.z, Accel.w, Rnd.y);
if (rad != 0 && dl > 0) f += Position / dl * rad;
float tng = lerp(Accel2.x, Accel2.y, Rnd.z);
if (tng != 0 && dl > 0) {
  float3 gn = length(Gravity3) > 0 ? normalize(Gravity3) : float3(0, 0, -1);
  float3 c = -cross(Position / dl, gn);   // minus: Unreal's axes are left-handed
  if (length(c) > 0) f += normalize(c) * tng;
}
vel += f * dt;
float damp = lerp(Accel2.z, Accel2.w, Rnd.w);
if (damp > 0) { float sp = length(vel); float ns = sp - damp * dt; vel = ns <= 0 ? float3(0, 0, 0) : vel * (ns / sp); }
if (Turbulence.x > 0) { // a divergence-free (ABC) flow in place of Godot's curl noise
  float3 x = Position * Turbulence.y + TurbulenceSpeed.xyz * Time + AnimRnd.w * TurbulenceSpeed.w * 3.0;
  float3 n = float3(sin(x.z) + cos(x.y), sin(x.x) + cos(x.z), sin(x.y) + cos(x.x));
  float nl = max(length(n), 1e-4);
  float vm = max(length(vel), Turbulence.x * 50.0);
  float infl = saturate(lerp(Turbulence.z, Turbulence.w, AnimRnd.w) * Turbulence.x);
  vel = lerp(vel, n / nl * vm * (1 + (1 - infl) * 0.2), infl);
}
OutVelocity = vel;
OutPosition = Position + vel * dt;
OutSpriteRotation = SpriteRotation + AnimRnd.z * dt;
// scale curve (4 samples)
float t3 = saturate(NormalizedAge) * 3.0; int i0 = min(2, (int)floor(t3));
float s0 = i0 == 0 ? ScaleCurve.x : (i0 == 1 ? ScaleCurve.y : ScaleCurve.z);
float s1 = i0 == 0 ? ScaleCurve.y : (i0 == 1 ? ScaleCurve.z : ScaleCurve.w);
OutSpriteSize = BaseSize * lerp(s0, s1, t3 - i0);
// flip-book frame (Godot: anim speed 1 = one pass through the sheet per lifetime)
float fr = AnimRnd.y + saturate(NormalizedAge) * AnimRnd.x;
fr = LifeU.z > 0.5 ? frac(fr) : clamp(fr, 0, 0.9999);
OutDynamic = float4(floor(fr * LifeU.w), saturate(NormalizedAge), 0, 0);
float3 al = length(vel) > 1e-4 ? normalize(vel) : float3(0, 0, 1);
OutAlignment = al;
`;
// the sprite material's Custom node (made by import_to_unreal.py)
export const SPRITE_MATERIAL_HLSL = String.raw`float cols = max(1.0, Columns), rows = max(1.0, Rows);
float fr = clamp(floor(DynX + 0.001), 0.0, cols * rows - 1.0);
float2 cell = float2(fmod(fr, cols), floor(fr / cols));
float4 s = Atlas.Sample(AtlasSampler, (cell + frac(UV)) / float2(cols, rows));
float4 r = Ramp.SampleLevel(RampSampler, float2(saturate(DynY) * (255.0 / 256.0) + 0.5 / 256.0, 0.5), 0);
float4 c = s * r * float4(PColor.rgb, PAlpha);
Alpha = saturate(c.a);
return c.rgb * Brightness * (Additive > 0.5 ? c.a : 1.0);
`;

// The build sheet: how to make the template once, by hand (Niagara modules can't be created from Python)
const T = (rows) => rows.map((r) => '| ' + r.join(' | ') + ' |').join('\n');
export const NIAGARA_USER_PARAMS = [
  ['SpawnRate', 'float', '10', 'particles per second (Godot: amount × (1 − explosiveness) / lifetime)'],
  ['BurstCount', 'int', '0', 'particles at the start of each loop (amount × explosiveness)'],
  ['LoopCount', 'int', '1000000', '1 for One Shot'],
  ['LoopDuration', 'float', '1', 'lifetime ÷ speed scale, seconds'],
  ['Life', 'Vector4', '(1, 1, 1, 1)', 'lifetime min, lifetime max, animation loops (1/0), frames in the sheet'],
  ['Shape', 'Vector4', '(0, 100, 100, 0)', 'shape (0 point, 1 sphere, 2 sphere surface, 3 box, 4 ring), sphere radius, ring radius, ring inner radius (cm)'],
  ['ShapeOffset', 'Vector', '(0, 0, 0)', 'emission shape offset (cm)'],
  ['BoxExtents', 'Vector', '(100, 100, 100)', 'box half sizes (cm)'],
  ['RingAxis', 'Vector4', '(0, 0, 1, 100)', 'ring axis, ring height (cm)'],
  ['Orient', 'Vector4', '(0, 0, 0, 1)', 'the emitter node\'s rotation (quaternion x, y, z, w)'],
  ['Direction', 'Vector4', '(1, 0, 0, 45)', 'direction, spread (degrees)'],
  ['Velocity', 'Vector4', '(0, 0, 0, 0)', 'initial speed min, max (cm/s), flatness, align to velocity (1/0)'],
  ['Gravity', 'Vector', '(0, 0, -980)', 'cm/s²'],
  ['Accel', 'Vector4', '(0, 0, 0, 0)', 'linear accel min, max, radial accel min, max (cm/s²)'],
  ['Accel2', 'Vector4', '(0, 0, 0, 0)', 'tangential accel min, max, damping min, max'],
  ['Rotation', 'Vector4', '(0, 0, 0, 0)', 'angle min, max, angular velocity min, max (degrees)'],
  ['Size', 'Vector4', '(20, 20, 1, 1)', 'quad width, height (cm), scale min, max'],
  ['ScaleCurve', 'Vector4', '(1, 1, 1, 1)', 'scale over life at 0, ⅓, ⅔, 1'],
  ['Color', 'Linear Color', '(1, 1, 1, 1)', 'colour (linear)'],
  ['Hue', 'Vector4', '(0, 0, 0, 0)', 'hue variation min, max'],
  ['Turbulence', 'Vector4', '(0, 0.01, 0.1, 0.1)', 'strength (0 = off), noise scale (per cm), influence min, max'],
  ['TurbulenceSpeed', 'Vector4', '(0, 0, 0, 0.2)', 'noise speed (xyz), speed random'],
  ['Anim', 'Vector4', '(0, 0, 0, 0)', 'flip-book speed min, max, offset min, max'],
  ['Material', 'Material Interface', 'M_DiffuserSprite_Translucent', 'set per effect by the import script'],
];
const SPAWN_PINS = { in: [['UniqueID', 'int', 'Particles.UniqueID'], ...['Shape', 'RingAxis', 'Orient', 'Direction', 'Velocity', 'Life', 'Rotation', 'Size', 'Hue', 'Anim'].map((k) => [k, 'Vector4', 'User.' + k]), ['Color', 'Linear Color', 'User.Color'], ['ShapeOffset', 'Vector', 'User.ShapeOffset'], ['BoxExtents', 'Vector', 'User.BoxExtents']],
  out: [['OutPosition', 'Vector', 'Particles.Position'], ['OutVelocity', 'Vector', 'Particles.Velocity'], ['OutLifetime', 'float', 'Particles.Lifetime'], ['OutSpriteRotation', 'float', 'Particles.SpriteRotation'], ['OutSpriteSize', 'Vector2D', 'Particles.SpriteSize and Particles.DiffuserSize (new, Vector2D)'], ['OutColor', 'Linear Color', 'Particles.Color'], ['OutRnd', 'Vector4', 'Particles.DiffuserRnd (new)'], ['OutAnim', 'Vector4', 'Particles.DiffuserAnim (new)'], ['OutVisibilityTag', 'int', 'Particles.VisibilityTag']] };
const UPDATE_PINS = { in: [['Position', 'Vector', 'Particles.Position'], ['Velocity', 'Vector', 'Particles.Velocity'], ['Gravity3', 'Vector', 'User.Gravity'], ['NormalizedAge', 'float', 'Particles.NormalizedAge'], ['DeltaTime', 'float', 'Engine.DeltaTime'], ['Time', 'float', 'Engine.Time'], ['SpriteRotation', 'float', 'Particles.SpriteRotation'], ['BaseSize', 'Vector2D', 'Particles.DiffuserSize'], ['Rnd', 'Vector4', 'Particles.DiffuserRnd'], ['AnimRnd', 'Vector4', 'Particles.DiffuserAnim'], ['Accel', 'Vector4', 'User.Accel'], ['Accel2', 'Vector4', 'User.Accel2'], ['Turbulence', 'Vector4', 'User.Turbulence'], ['TurbulenceSpeed', 'Vector4', 'User.TurbulenceSpeed'], ['ScaleCurve', 'Vector4', 'User.ScaleCurve'], ['LifeU', 'Vector4', 'User.Life']],
  out: [['OutPosition', 'Vector', 'Particles.Position'], ['OutVelocity', 'Vector', 'Particles.Velocity'], ['OutAlignment', 'Vector', 'Particles.SpriteAlignment'], ['OutSpriteRotation', 'float', 'Particles.SpriteRotation'], ['OutSpriteSize', 'Vector2D', 'Particles.SpriteSize'], ['OutDynamic', 'Vector4', 'Particles.DynamicMaterialParameter']] };
const pinTable = (P) => T([['Custom HLSL pin', 'Type', 'Map Get / Map Set'], ['---', '---', '---'], ...P.in.map((r) => ['in: ' + r[0], r[1], r[2]]), ...P.out.map((r) => ['out: ' + r[0], r[1], r[2]])]);
export function niagaraBuildSheet() {
  return `# Diffuser Niagara template — build it once per Unreal project

Diffuser exports GPUParticles3D effects as live Niagara systems that all use one template system, with each effect's
settings in the template's **User Parameters**. Unreal's Python can't build Niagara modules, so the template is made by
hand once (about 15 minutes) and every later export reuses it. Until it exists, import_to_unreal.py keeps the baked
Geometry Caches (and tells you so in the Output Log). Export with *Particles: Baked caches* to skip Niagara entirely.

**Asset:** \`${NIAGARA_TEMPLATE}\` (folder Content › Diffuser › Templates), one emitter named **Diffuser**.
Written for Unreal 5.3–5.5 from Epic's documentation; Diffuser can't run Unreal, so this sheet hasn't been tried there yet and other versions may label things slightly differently.

## 1. The system
1. Content Browser › Content › Diffuser › Templates (make the folders). Right-click › **FX › Niagara System** ›
   *New system from selected emitter(s)* › pick the **Empty** emitter (in some versions: *Minimal*) › Finish.
   Name it **NS_DiffuserParticles**. In the System Overview, rename the emitter to **Diffuser**.
2. Select the system (top node) › **System Properties**: Fixed Bounds on, Min (-5000, -5000, -5000), Max (5000, 5000, 5000).
   The import script sets tighter bounds on each placed effect.
3. Select the emitter › **Emitter Properties**: Sim Target **GPUCompute Sim**, **Local Space** on, **Requires Persistent IDs** on,
   Determinism on, Calculate Bounds Mode **Fixed** (bounds as above).
   (GPU sim, because the CPU VM doesn't run loops or branches in Custom HLSL.)

## 2. User Parameters
In the **Parameters** panel › User Exposed › **+**, add these, with these exact names and types:

${T([['Name', 'Type', 'Default', 'Meaning'], ['---', '---', '---', '---'], ...NIAGARA_USER_PARAMS])}

## 3. Emitter Update
- **Emitter State**: Life Cycle Mode *Self*, Loop Behavior **Multiple**, Loop Duration Mode *Fixed*,
  Loop Duration ← **User.LoopDuration**, Loop Count ← **User.LoopCount**, Loop Delay 0.
- **Spawn Rate** (add it): SpawnRate ← **User.SpawnRate**.
- **Spawn Burst Instantaneous** (add it): Spawn Count ← **User.BurstCount**, Spawn Time 0.

(To bind an input to a User parameter: click the input's down arrow › Link Inputs › User › the name.)

## 4. Particle Spawn
Remove *Initialize Particle* if the template has it. **+ › New Scratch Pad Module**, name it **Diffuser Spawn**. In it:
a **Map Get** with the inputs below, a **Custom HLSL** node (add the pins with these names and types; paste
\`niagara/DiffuserSpawn.hlsl\` into its text box), and a **Map Set** writing the outputs. Create the three new
particle attributes (Particles.DiffuserSize, DiffuserRnd, DiffuserAnim) from the Map Set's + menu.

${pinTable(SPAWN_PINS)}

## 5. Particle Update
1. Keep (or add) **Particle State** first: it ages and kills particles.
2. **+ › New Scratch Pad Module** **Diffuser Update** after it, the same way, with \`niagara/DiffuserUpdate.hlsl\`:

${pinTable(UPDATE_PINS)}

Don't add *Solve Forces and Velocity*: Diffuser Update moves the particles itself (a second solver would move them twice).

## 6. Renderers
Two **Sprite Renderers** (the template's one plus a duplicate):

| | Renderer 1 | Renderer 2 |
| --- | --- | --- |
| Material | bind to **User.Material** (Material User Param Binding) | the same |
| Alignment | Unaligned | **Custom Alignment** (Sprite Alignment binding: Particles.SpriteAlignment) |
| Facing Mode | Face Camera | Face Camera |
| Renderer Visibility | **0** | **1** |
| Sub Image Size | 1 × 1 (the material picks the flip-book frame) | 1 × 1 |
| Sort Mode | View Depth | View Depth |

Both read Particles.VisibilityTag (the default binding), so each particle is drawn by one of them: renderer 2 for
effects with *Align Y to velocity*.

## 7. Finish
Compile, save. Run import_to_unreal.py again (or \`reapply_niagara.py\` for scenes already imported): every compatible
effect becomes a Niagara actor named "<effect> (Niagara)", and its Geometry Cache mesh is hidden.

## What the template does and doesn't carry
Carried: amount, lifetime (+ randomness), one shot, explosiveness, speed scale, emission shapes (point, sphere,
sphere surface, box, ring) with offset, direction, spread, flatness, initial velocity, gravity, linear / radial /
tangential acceleration, damping, angle and angular velocity, scale and scale curve, colour, colour ramp, hue variation,
turbulence (Unreal-side noise: same strength and scale, different pattern), flip-book animation, additive or
transparent blending, Align Y to velocity, the node's position and rotation.
Kept as baked Geometry Caches: collisions, attractors, mesh particles (box, sphere), Merge into liquid, refraction, and
effects with keys on the timeline (emitting, amount ratio, speed scale or process properties): the cache plays them exactly.
Not carried: pre-process, fixed FPS, spawn randomness, pixel snap (pixel sprites are point-filtered), lit sprites (drawn unlit).
`;
}

// ---------- the Unreal Python for both (pasted into import_to_unreal.py; reapply_niagara.py runs only the Niagara part) ----------
export const SHADERS_PY = String.raw`
def diffuser_shaders():
    import re
    S = M.get('shaders', [])
    if not S:
        return
    MEL = unreal.MaterialEditingLibrary; MP = unreal.MaterialProperty
    files = sorted(set(t['file'] for s in S for t in s['textures']))
    tools.import_asset_tasks([task(os.path.join(HERE, f), DEST + '/Shaders/Textures') for f in files])
    def texasset(t):
        a = unreal.load_asset(DEST + '/Shaders/Textures/' + os.path.splitext(os.path.basename(t['file']))[0])
        if a:
            try:
                a.set_editor_property('srgb', bool(t.get('srgb', True)))
                if t.get('nearest'): a.set_editor_property('filter', unreal.TextureFilter.TF_NEAREST)
                if t.get('clamp'):
                    a.set_editor_property('address_x', unreal.TextureAddress.TA_CLAMP); a.set_editor_property('address_y', unreal.TextureAddress.TA_CLAMP)
                unreal.EditorAssetLibrary.save_loaded_asset(a)
            except Exception as e:
                unreal.log_warning('Diffuser: shader texture %s: %s' % (t['file'], e))
        return a
    BLEND = {'opaque': 'BLEND_OPAQUE', 'masked': 'BLEND_MASKED', 'translucent': 'BLEND_TRANSLUCENT', 'additive': 'BLEND_ADDITIVE', 'modulate': 'BLEND_MODULATE'}
    COT = {1: 'CMOT_FLOAT1', 2: 'CMOT_FLOAT2', 3: 'CMOT_FLOAT3', 4: 'CMOT_FLOAT4'}
    made = {}
    for SD in S:
        name = 'M_' + SD['slot']
        try:
            m = tools.create_asset(re.sub(r'[^A-Za-z0-9_]+', '_', name), DEST + '/Shaders', unreal.Material, unreal.MaterialFactoryNew())
            m.set_editor_property('blend_mode', getattr(unreal.BlendMode, BLEND.get(SD['blend'], 'BLEND_OPAQUE')))
            if SD['shading'] == 'unlit': m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_UNLIT)
            m.set_editor_property('two_sided', bool(SD.get('two_sided')))
            y = [0]
            def node(cls, x=-900):
                y[0] += 160; return MEL.create_material_expression(m, cls, x, y[0])
            params = dict((p['name'], p) for p in SD['params']); texs = dict((t['name'], t) for t in SD['textures'])
            cache = {}
            def source(inp):
                key = json.dumps({k: v for k, v in inp.items() if k not in ('name', 'pin')}, sort_keys=True)
                if key in cache:
                    return cache[key]
                e = None
                if 'param' in inp:
                    p = params[inp['param']]
                    if p['kind'] == 'scalar':
                        e = node(unreal.MaterialExpressionScalarParameter); e.set_editor_property('default_value', float(p['value']))
                    else:
                        v = list(p['value']) + [0, 0, 0, 1][len(p['value']):]
                        e = node(unreal.MaterialExpressionVectorParameter); e.set_editor_property('default_value', unreal.LinearColor(*[float(x) for x in v[:4]]))
                    e.set_editor_property('parameter_name', p['uniform'])
                elif 'texture' in inp:
                    t = texs[inp['texture']]
                    e = node(unreal.MaterialExpressionTextureObjectParameter); e.set_editor_property('parameter_name', t['uniform'])
                    a = texasset(t)
                    if a: e.set_editor_property('texture', a)
                else:
                    k = inp['node']
                    if k in ('uv0', 'uv1'):
                        e = node(unreal.MaterialExpressionTextureCoordinate); e.set_editor_property('coordinate_index', 0 if k == 'uv0' else 1)
                    else:
                        cls = {'vcolor': 'MaterialExpressionVertexColor', 'time': 'MaterialExpressionTime', 'wpos': 'MaterialExpressionWorldPosition',
                               'campos': 'MaterialExpressionCameraPositionWS', 'objpos': 'MaterialExpressionObjectPositionWS', 'wnormal': 'MaterialExpressionVertexNormalWS',
                               'lpos': 'MaterialExpressionPreSkinnedPosition', 'lnormal': 'MaterialExpressionPreSkinnedNormal', 'screenuv': 'MaterialExpressionScreenPosition',
                               'twosidedsign': 'MaterialExpressionTwoSidedSign'}[k]
                        e = node(getattr(unreal, cls))
                cache[key] = e
                return e
            def custom(stage, code, inputs, outputs, x):
                c = node(unreal.MaterialExpressionCustom, x)
                c.set_editor_property('code', code); c.set_editor_property('description', 'Godot ' + stage + '()')
                c.set_editor_property('output_type', unreal.CustomMaterialOutputType.CMOT_FLOAT3)
                ins = []
                for i in inputs:
                    ci = unreal.CustomInput(); ci.set_editor_property('input_name', i['name']); ins.append(ci)
                c.set_editor_property('inputs', ins)
                outs = []
                for o in outputs:
                    co = unreal.CustomOutput(); co.set_editor_property('output_name', o['name']); co.set_editor_property('output_type', getattr(unreal.CustomMaterialOutputType, COT[o['type']])); outs.append(co)
                if outs: c.set_editor_property('additional_outputs', outs)
                for i in inputs:
                    pin = i.get('pin', '')
                    if i.get('node') == 'screenuv': pin = 'ViewportUV'
                    MEL.connect_material_expressions(source(i), pin, c, i['name'])
                return c
            px = SD['pixel']
            c = custom('fragment', px['code'], px['inputs'], px['outputs'], -400)
            MEL.connect_material_property(c, '', getattr(MP, px['mainTo']))
            for o in px['outputs']:
                MEL.connect_material_property(c, o['name'], getattr(MP, o['to']))
            vx = SD.get('vertex')
            if vx:
                v = custom('vertex', vx['code'], vx['inputs'], [], -400)
                if vx.get('space') == 'local':
                    tr = node(unreal.MaterialExpressionTransform, -150)
                    tr.set_editor_property('transform_source_type', unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_LOCAL)
                    tr.set_editor_property('transform_type', unreal.MaterialVectorCoordTransform.TRANSFORM_WORLD)
                    MEL.connect_material_expressions(v, '', tr, 'Input'); v = tr
                MEL.connect_material_property(v, '', MP.MP_WORLD_POSITION_OFFSET)
            MEL.recompile_material(m); unreal.EditorAssetLibrary.save_loaded_asset(m)
            made[SD['slot']] = m
        except Exception as e:
            unreal.log_warning('Diffuser: shader %s stays a base colour material: %s' % (SD['slot'], e))
    for a in unreal.EditorAssetLibrary.list_assets(DEST + '/Scene', recursive=True):
        mesh = unreal.load_asset(a)
        if not isinstance(mesh, (unreal.StaticMesh, unreal.SkeletalMesh)):
            continue
        try:
            prop = 'static_materials' if isinstance(mesh, unreal.StaticMesh) else 'materials'
            slots = mesh.get_editor_property(prop); changed = False
            for sl in slots:
                nm = str(sl.get_editor_property('material_slot_name'))
                if nm in made:
                    sl.set_editor_property('material_interface', made[nm]); changed = True
            if changed:
                mesh.set_editor_property(prop, slots); unreal.EditorAssetLibrary.save_loaded_asset(mesh)
        except Exception as e:
            unreal.log_warning('Diffuser: shader slots of %s: %s' % (a, e))
`;
export const NIAGARA_PY = String.raw`
def diffuser_sprite_material(blend):
    path = '/Game/Diffuser/Templates/M_DiffuserSprite_' + ('Additive' if blend == 'additive' else 'Translucent')
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.load_asset(path)
    MEL = unreal.MaterialEditingLibrary; MP = unreal.MaterialProperty
    m = tools.create_asset(path.split('/')[-1], '/Game/Diffuser/Templates', unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_ADDITIVE if blend == 'additive' else unreal.BlendMode.BLEND_TRANSLUCENT)
    m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_UNLIT)
    m.set_editor_property('two_sided', True)
    m.set_editor_property('used_with_niagara_sprites', True)
    y = [0]
    def node(cls):
        y[0] += 160; return MEL.create_material_expression(m, cls, -700, y[0])
    white = unreal.load_asset('/Engine/EngineResources/WhiteSquareTexture')
    def tex(nm):
        e = node(unreal.MaterialExpressionTextureObjectParameter); e.set_editor_property('parameter_name', nm)
        if white: e.set_editor_property('texture', white)
        return e
    def scalar(nm, v):
        e = node(unreal.MaterialExpressionScalarParameter); e.set_editor_property('parameter_name', nm); e.set_editor_property('default_value', float(v)); return e
    c = MEL.create_material_expression(m, unreal.MaterialExpressionCustom, -300, 200)
    c.set_editor_property('code', M['niagara']['sprite_hlsl']); c.set_editor_property('description', 'Diffuser sprite')
    c.set_editor_property('output_type', unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    names = ['UV', 'DynX', 'DynY', 'PColor', 'PAlpha', 'Columns', 'Rows', 'Brightness', 'Additive', 'Atlas', 'Ramp']
    ins = []
    for n in names:
        ci = unreal.CustomInput(); ci.set_editor_property('input_name', n); ins.append(ci)
    c.set_editor_property('inputs', ins)
    co = unreal.CustomOutput(); co.set_editor_property('output_name', 'Alpha'); co.set_editor_property('output_type', unreal.CustomMaterialOutputType.CMOT_FLOAT1)
    c.set_editor_property('additional_outputs', [co])
    dyn = node(unreal.MaterialExpressionDynamicParameter); pc = node(unreal.MaterialExpressionParticleColor)
    add = node(unreal.MaterialExpressionConstant); add.set_editor_property('r', 1.0 if blend == 'additive' else 0.0)
    wires = [(node(unreal.MaterialExpressionTextureCoordinate), '', 'UV'), (dyn, 'Param1', 'DynX'), (dyn, 'Param2', 'DynY'), (pc, '', 'PColor'), (pc, 'A', 'PAlpha'),
             (scalar('Columns', 1), '', 'Columns'), (scalar('Rows', 1), '', 'Rows'), (scalar('Brightness', 1), '', 'Brightness'), (add, '', 'Additive'), (tex('Atlas'), '', 'Atlas'), (tex('Ramp'), '', 'Ramp')]
    for e, pin, to in wires:
        if not MEL.connect_material_expressions(e, pin, c, to) and e is dyn:
            MEL.connect_material_expressions(e, {'Param1': 'R', 'Param2': 'G'}[pin], c, to)
    MEL.connect_material_property(c, '', MP.MP_EMISSIVE_COLOR)
    if blend != 'additive': MEL.connect_material_property(c, 'Alpha', MP.MP_OPACITY)
    MEL.recompile_material(m); unreal.EditorAssetLibrary.save_loaded_asset(m)
    return m

def diffuser_niagara():
    NI = M.get('niagara') or {}
    S = NI.get('systems', [])
    if not S:
        return
    if not unreal.EditorAssetLibrary.does_asset_exist(NI['template']):
        unreal.log_warning('Diffuser: %d particle effect(s) can be live Niagara systems, but %s does not exist yet: build it once with "Diffuser_Niagara_Build_Sheet.md" (in the export folder), then run reapply_niagara.py. Until then the baked Geometry Caches are used.' % (len(S), NI['template']))
        return
    template = unreal.load_asset(NI['template'])
    files = sorted(set([s['atlas'] for s in S] + [s['ramp'] for s in S]))
    tools.import_asset_tasks([task(os.path.join(HERE, f), DEST + '/Niagara/Textures') for f in files])
    def texasset(f, nearest, srgb=True, clamp=False):
        a = unreal.load_asset(DEST + '/Niagara/Textures/' + os.path.splitext(os.path.basename(f))[0])
        if a:
            try:
                a.set_editor_property('srgb', srgb)
                if nearest: a.set_editor_property('filter', unreal.TextureFilter.TF_NEAREST)
                if clamp:
                    a.set_editor_property('address_x', unreal.TextureAddress.TA_CLAMP); a.set_editor_property('address_y', unreal.TextureAddress.TA_CLAMP)
                unreal.EditorAssetLibrary.save_loaded_asset(a)
            except Exception as e:
                unreal.log_warning('Diffuser: texture %s: %s' % (f, e))
        return a
    MEL = unreal.MaterialEditingLibrary
    old = [a for a in unreal.EditorLevelLibrary.get_all_level_actors() if a.get_actor_label().endswith(' (Niagara)') and 'diffuser' in [str(t) for t in a.get_editor_property('tags')]]
    for a in old:   # re-running replaces the effects this script placed before
        unreal.EditorLevelLibrary.destroy_actor(a)
    for SD in S:
        try:
            base = diffuser_sprite_material(SD['blend'])
            mi = tools.create_asset('MI_' + SD['name'], DEST + '/Niagara', unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
            MEL.set_material_instance_parent(mi, base)
            at = texasset(SD['atlas'], SD['nearest']); rp = texasset(SD['ramp'], False, True, True)
            if at: MEL.set_material_instance_texture_parameter_value(mi, 'Atlas', at)
            if rp: MEL.set_material_instance_texture_parameter_value(mi, 'Ramp', rp)
            for k, v in (('Columns', SD['columns']), ('Rows', SD['rows']), ('Brightness', SD['brightness'])):
                MEL.set_material_instance_scalar_parameter_value(mi, k, float(v))
            MEL.update_material_instance(mi); unreal.EditorAssetLibrary.save_loaded_asset(mi)
            actor = unreal.EditorLevelLibrary.spawn_actor_from_object(template, unreal.Vector(*SD['location']), unreal.Rotator(0, 0, 0))
            if not actor:
                actor = unreal.EditorLevelLibrary.spawn_actor_from_class(unreal.NiagaraActor, unreal.Vector(*SD['location']))
            actor.set_actor_label(SD['label']); actor.set_editor_property('tags', list(actor.get_editor_property('tags')) + [unreal.Name('diffuser')])
            comp = actor.get_component_by_class(unreal.NiagaraComponent)
            if comp.get_asset() != template: comp.set_asset(template)
            for k, v in SD['floats'].items(): comp.set_variable_float(k, float(v))
            for k, v in SD['ints'].items(): comp.set_variable_int(k, int(v))
            for k, v in SD['vec4'].items(): comp.set_variable_vec4(k, unreal.Vector4(*[float(x) for x in v]))
            for k, v in SD['vec3'].items(): comp.set_variable_vec3(k, unreal.Vector(*[float(x) for x in v]))
            for k, v in SD['color'].items(): comp.set_variable_linear_color(k, unreal.LinearColor(*[float(x) for x in v]))
            comp.set_variable_material('Material', mi)
            b = SD.get('bounds')
            if b:
                try:
                    comp.set_emitter_fixed_bounds('Diffuser', unreal.Box(unreal.Vector(*b[0]), unreal.Vector(*b[1])))
                except Exception as e:
                    unreal.log_warning('Diffuser: bounds of %s: %s' % (SD['label'], e))
            # the baked cache of the same effect would draw it twice: hide it (it stays in the level and the Content Browser)
            for a in unreal.EditorLevelLibrary.get_all_level_actors():
                lb = a.get_actor_label()
                if a is not actor and (lb == SD['cache'] or lb.startswith(SD['cache'] + '_')) and not isinstance(a, unreal.NiagaraActor):
                    a.set_actor_hidden_in_game(True); a.set_is_temporarily_hidden_in_editor(True)
            unreal.log('Diffuser: %s is a live Niagara system.' % SD['label'])
        except Exception as e:
            unreal.log_warning('Diffuser: Niagara %s (its Geometry Cache stays): %s' % (SD['name'], e))
`;
export const REAPPLY_NIAGARA_PY = (header) => `${header}
${NIAGARA_PY}
try:
    diffuser_niagara()
except Exception as e:
    unreal.log_warning('Diffuser: Niagara: %s' % e)
unreal.log('Diffuser: Niagara effects placed again. Save the level.')
`;
