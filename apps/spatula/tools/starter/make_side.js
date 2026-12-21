// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The 2D side-view humanoid starter pack and its test character, "Ratchet": a chibi platformer hero (red cap and shirt, blue
// overalls, white gloves, brown shoes) made of primitive shapes, one picture per body part named after its bone. Built in the
// http dev build: auto-rigged with Auto-rig 2D (side, chibi), then the clips are written on the standard side bones (Hips, Torso,
// Head, Thigh/Shin/Foot F|B, UpperArm/ForeArm/Hand F|B), so they fit any character made with Auto-rig 2D (side).
// Conventions (Godot, Y down, facing right): + rotation = clockwise. Legs: - = swing forward, + shin = knee bend. Arms: - = swing
// forward/up, - forearm = elbow bend. Torso/Head: + = lean forward. The upper arms stay within about 95° so their ends stay hidden.
const H = 256;   // Ratchet's height in pixels; the clips' few Hips offsets are written for this height
const C = { cap: '#d8262b', shirt: '#d8262b', blue: '#2a56c6', skin: '#f6c08f', glove: '#ffffff', shoe: '#6b3a1e', hair: '#5a2e12', dark: '#1b1b1b', btn: '#f4d23c' };
const shade = (hex, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
// parts: [name, box [x0, y0, x1, y1] in units of H (x across, 0 = middle, + = forward; y from the top), draw(ctx, k = colour shade)]
function parts() {
  const rr = (x, x0, y0, x1, y1, r, fill) => { x.fillStyle = fill; x.beginPath(); x.roundRect(x0, y0, x1 - x0, y1 - y0, r); x.fill(); x.lineWidth = 0.008; x.strokeStyle = C.dark; x.stroke(); };
  const el = (x, cx, cy, rx, ry, fill, line = true) => { x.fillStyle = fill; x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, 7); x.fill(); if (line) { x.lineWidth = 0.008; x.strokeStyle = C.dark; x.stroke(); } };
  const arm = (s, dx, k) => [[`UpperArm${s}`, [dx - 0.045, 0.475, dx + 0.045, 0.63], (x) => rr(x, dx - 0.04, 0.48, dx + 0.04, 0.625, 0.035, shade(C.shirt, k))],
    [`ForeArm${s}`, [dx - 0.045, 0.575, dx + 0.055, 0.705], (x) => rr(x, dx - 0.035, 0.58, dx + 0.045, 0.7, 0.03, shade(C.shirt, k))],
    [`Hand${s}`, [dx - 0.04, 0.665, dx + 0.075, 0.77], (x) => el(x, dx + 0.017, 0.716, 0.05, 0.047, shade(C.glove, k))]];
  const leg = (s, dx, k) => [[`Thigh${s}`, [dx - 0.06, 0.675, dx + 0.06, 0.86], (x) => rr(x, dx - 0.055, 0.68, dx + 0.055, 0.855, 0.04, shade(C.blue, k))],
    [`Shin${s}`, [dx - 0.055, 0.815, dx + 0.055, 0.955], (x) => rr(x, dx - 0.048, 0.82, dx + 0.048, 0.95, 0.035, shade(C.blue, k))],
    [`Foot${s}`, [dx - 0.065, 0.91, dx + 0.14, 1.0], (x) => el(x, dx + 0.035, 0.955, 0.095, 0.042, shade(C.shoe, k))]];
  return [
    ['Ratchet', [-0.16, 0.45, 0.16, 0.75], (x) => { rr(x, -0.15, 0.46, 0.15, 0.74, 0.1, C.shirt); x.save(); x.beginPath(); x.roundRect(-0.15, 0.46, 0.3, 0.28, 0.1); x.clip();
      x.fillStyle = C.blue; x.fillRect(-0.16, 0.6, 0.32, 0.2); x.fillRect(0.02, 0.5, 0.1, 0.12); x.restore(); el(x, 0.07, 0.6, 0.017, 0.017, C.btn); }],
    ...leg('B', -0.02, 0.72), ...arm('B', -0.03, 0.72),
    ['Head', [-0.25, 0, 0.27, 0.51], (x) => { el(x, -0.11, 0.33, 0.08, 0.1, C.hair); el(x, 0, 0.3, 0.18, 0.185, C.skin);
      el(x, -0.03, 0.31, 0.035, 0.045, shade(C.skin, 0.92)); el(x, 0.1, 0.26, 0.022, 0.042, C.dark, false); el(x, 0.105, 0.248, 0.008, 0.012, '#fff', false);
      x.fillStyle = C.cap; x.beginPath(); x.ellipse(-0.01, 0.17, 0.19, 0.15, 0, Math.PI, 0); x.closePath(); x.fill(); x.stroke();
      x.beginPath(); x.ellipse(0.13, 0.17, 0.13, 0.03, 0, 0, 7); x.fill(); x.stroke(); el(x, 0.02, 0.1, 0.04, 0.04, '#fff');
      x.fillStyle = C.hair; x.beginPath(); x.ellipse(0.1, 0.39, 0.075, 0.03, 0, 0, Math.PI); x.fill(); el(x, 0.175, 0.33, 0.062, 0.055, C.skin); }],
    ...leg('F', 0.02, 1), ...arm('F', 0.03, 1)];
}
async function png(draw, box) { const w = Math.ceil((box[2] - box[0]) * H), h = Math.ceil((box[3] - box[1]) * H), c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.scale(H, H); x.translate(-box[0], -box[1]); draw(x); const b = await new Promise(r => c.toBlob(r, 'image/png')); return { bytes: new Uint8Array(await b.arrayBuffer()), w, h, c }; }

/** Ratchet: the root picture is the body; every other part is a child picture named after its bone */
export async function makeRatchet(D_, { single = false } = {}) {
  const Doc = await import('/js/core/doc.js'), IM = await import('/js/io/import.js'), list = parts();
  if (single) {   // one flat picture of the whole character (to test the puppet-warp path)
    const all = await png((x) => { for (const [, , d] of list) d(x); }, [-0.26, 0, 0.28, 1.0]); const r = await IM.importFiles([{ name: 'Ratchet flat.png', bytes: all.bytes }], { flat: true });
    const f = Doc.P.doc.objects.find(o => o.id === r.made[r.made.length - 1]); Doc.P.doc.assets[f.asset].meta.pixel = false; return f; }
  const [rootName, rb, rd] = list[0], root = await png(rd, rb), r = await IM.importFiles([{ name: rootName + '.png', bytes: root.bytes }], { flat: true });
  const o = Doc.P.doc.objects.find(x => x.id === r.made[r.made.length - 1]); o.name = 'Ratchet'; Doc.P.doc.assets[o.asset].meta.pixel = false; const rc = [(rb[0] + rb[2]) / 2, (rb[1] + rb[3]) / 2];
  for (const [name, box, draw] of list.slice(1)) { const p = await png(draw, box), id = IM.addAsset(name + '.png', 'png', p.bytes, { w: p.w, h: p.h, pixel: false });
    const c = Doc.addObject(Doc.makeObject('sprite', name, { asset: id }), o.id); c.props.position = [+(((box[0] + box[2]) / 2 - rc[0]) * H).toFixed(2), +(((box[1] + box[3]) / 2 - rc[1]) * H).toFixed(2)];
    c.props.z_index = /B$/.test(name) ? -1 : name === 'Head' ? 1 : /Arm|Hand/.test(name) ? 2 : 0; }
  Doc.markDirty('objects'); return o;
}

/** the side-view clips on an auto-rigged (side) character o */
export function sideClips(o, Doc) {
  const { objectPath, addAnim } = Doc, A = window.__animMod, bp = window.__bonePath, deg = Math.PI / 180, made = [];
  const bone = (n) => { const b = o.rig.bones.find(x => x.name === n); return { base: objectPath(o) + '/' + bp(o.rig, b), b }; };
  const track = (a, path, vt, keys) => { const tr = A.newTrack('value', path, vt, { interp: 'cubic' }); for (const [t, v] of keys) A.setKey(tr, t, v); a.tracks.push(tr); };
  const rot = (a, n, keys) => { const { base, b } = bone(n); track(a, base + ':rotation', 'float', keys.map(([t, d]) => [t, +(b.rotation + d * deg).toFixed(5)])); };
  const hip = (a, keys) => { const { base, b } = bone('Hips'); track(a, base + ':position', 'vec2', keys.map(([t, dx, dy]) => [t, [+(b.position[0] + dx).toFixed(2), +(b.position[1] + dy).toFixed(2)]])); };
  // a leg: [t, thigh, shin, foot extra]; the foot stays level unless told otherwise
  const leg = (a, s, keys) => { rot(a, 'Thigh' + s, keys.map(k => [k[0], k[1]])); rot(a, 'Shin' + s, keys.map(k => [k[0], k[2]])); rot(a, 'Foot' + s, keys.map(k => [k[0], -(k[1] + k[2]) + (k[3] || 0)])); };
  const arm = (a, s, keys) => { rot(a, 'UpperArm' + s, keys.map(k => [k[0], k[1]])); rot(a, 'ForeArm' + s, keys.map(k => [k[0], k[2]])); rot(a, 'Hand' + s, keys.map(k => [k[0], k[3] || 0])); };
  const clip = (name, length, loop) => { const a = addAnim(name, { length, loop: loop ? 'linear' : 'none', step: 0.05 }); made.push(name); return a; };
  // a walk cycle from its two legs: the back leg is the front one half a cycle later
  const cyc = (keys, T) => keys.map(([t, ...v]) => [((t + T / 2) % T), ...v]).sort((p, q) => p[0] - q[0]).concat([]);
  const loopK = (keys, T) => { const k = keys.slice(); if (k[0][0] !== 0) { const last = k[k.length - 1]; k.unshift([0, ...last.slice(1)]); } if (k[k.length - 1][0] !== T) k.push([T, ...k[0].slice(1)]); return k; };

  let a = clip('Idle', 2, true);
  rot(a, 'Torso', [[0, 0], [1, 2], [2, 0]]); rot(a, 'Head', [[0, 0], [1, -2], [2, 0]]); hip(a, [[0, 0, 0], [1, 0, 1.5], [2, 0, 0]]);
  arm(a, 'F', [[0, -4, -12], [1, -1, -16], [2, -4, -12]]); arm(a, 'B', [[0, 4, -12], [1, 7, -16], [2, 4, -12]]);
  leg(a, 'F', [[0, -4, 4], [1, -6, 9], [2, -4, 4]]); leg(a, 'B', [[0, 4, 4], [1, 5, 9], [2, 4, 4]]);

  const T = 0.8, wl = [[0, -26, 6], [0.2, -6, 8], [0.4, 22, 14, 10], [0.6, 4, 50, 8], [0.8, -26, 6]];
  a = clip('Walk', T, true); leg(a, 'F', wl); leg(a, 'B', loopK(cyc(wl.slice(0, -1), T), T));
  arm(a, 'F', [[0, 22, -14], [0.4, -26, -30], [0.8, 22, -14]]); arm(a, 'B', [[0, -26, -30], [0.4, 22, -14], [0.8, -26, -30]]);
  hip(a, [[0, 0, 3], [0.2, 0, -2], [0.4, 0, 3], [0.6, 0, -2], [0.8, 0, 3]]); rot(a, 'Torso', [[0, 5], [0.2, 3], [0.4, 5], [0.6, 3], [0.8, 5]]); rot(a, 'Head', [[0, -3], [0.4, -3], [0.8, -3]]);

  const R = 0.5, rl = [[0, -42, 20], [0.125, -15, 30], [0.25, 30, 30, 15], [0.375, -5, 100, 10], [0.5, -42, 20]];
  a = clip('Run', R, true); leg(a, 'F', rl); leg(a, 'B', loopK(cyc(rl.slice(0, -1), R), R));
  arm(a, 'F', [[0, 45, -70], [0.25, -55, -95], [0.5, 45, -70]]); arm(a, 'B', [[0, -55, -95], [0.25, 45, -70], [0.5, -55, -95]]);
  hip(a, [[0, 0, 5], [0.125, 0, -4], [0.25, 0, 5], [0.375, 0, -4], [0.5, 0, 5]]); rot(a, 'Torso', [[0, 13], [0.125, 10], [0.25, 13], [0.375, 10], [0.5, 13]]); rot(a, 'Head', [[0, -9], [0.5, -9]]);

  // Jump: crouch, push off, then the classic pose (front fist up, back arm back, front knee up); the game moves the character
  a = clip('Jump', 0.5, false);
  leg(a, 'F', [[0, 0, 0], [0.1, -35, 65], [0.2, 5, 5, 25], [0.32, -60, 75, 15], [0.5, -60, 75, 15]]);
  leg(a, 'B', [[0, 0, 0], [0.1, -30, 60], [0.2, 8, 5, 25], [0.32, 12, 35, 20], [0.5, 12, 35, 20]]);
  arm(a, 'F', [[0, 0, -10], [0.1, 35, -20], [0.2, -80, -40], [0.32, -95, -55, -10], [0.5, -95, -55, -10]]);
  arm(a, 'B', [[0, 0, -10], [0.1, 40, -20], [0.2, 30, -10], [0.32, 40, -25], [0.5, 40, -25]]);
  hip(a, [[0, 0, 0], [0.1, 0, 14], [0.2, 0, -4], [0.32, 0, 0], [0.5, 0, 0]]); rot(a, 'Torso', [[0, 0], [0.1, 14], [0.2, -4], [0.32, 2], [0.5, 2]]); rot(a, 'Head', [[0, 0], [0.1, -8], [0.2, 4], [0.5, 0]]);

  a = clip('Fall', 0.6, true);
  arm(a, 'F', [[0, -75, -35], [0.3, -88, -45], [0.6, -75, -35]]); arm(a, 'B', [[0, -60, -30], [0.3, -72, -40], [0.6, -60, -30]]);
  leg(a, 'F', [[0, -25, 35, 15], [0.3, -30, 45, 15], [0.6, -25, 35, 15]]); leg(a, 'B', [[0, 18, 45, 15], [0.3, 12, 35, 15], [0.6, 18, 45, 15]]);
  rot(a, 'Torso', [[0, -4], [0.6, -4]]); rot(a, 'Head', [[0, -6], [0.3, -10], [0.6, -6]]);

  a = clip('Land', 0.4, false);
  leg(a, 'F', [[0, -25, 35], [0.07, -45, 85], [0.25, -12, 20], [0.4, -4, 4]]); leg(a, 'B', [[0, 18, 45], [0.07, -35, 85], [0.25, 0, 18], [0.4, 4, 4]]);
  arm(a, 'F', [[0, -70, -35], [0.07, -25, -45], [0.25, -8, -18], [0.4, -4, -12]]); arm(a, 'B', [[0, -55, -30], [0.07, 25, -30], [0.25, 8, -15], [0.4, 4, -12]]);
  hip(a, [[0, 0, 0], [0.07, 0, 18], [0.25, 0, 3], [0.4, 0, 0]]); rot(a, 'Torso', [[0, -4], [0.07, 16], [0.25, 4], [0.4, 0]]); rot(a, 'Head', [[0, -6], [0.07, -10], [0.4, 0]]);

  // Crouch: goes down and holds (play it while the button is held)
  a = clip('Crouch', 0.25, false);
  leg(a, 'F', [[0, 0, 0], [0.25, -70, 125]]); leg(a, 'B', [[0, 0, 0], [0.25, -55, 120]]);
  arm(a, 'F', [[0, 0, -10], [0.25, -30, -60]]); arm(a, 'B', [[0, 0, -10], [0.25, -15, -60]]);
  hip(a, [[0, 0, 0], [0.25, -4, 30]]); rot(a, 'Torso', [[0, 0], [0.25, 18]]); rot(a, 'Head', [[0, 0], [0.25, -14]]);

  // Punch with the front arm: wind up, strike straight ahead (the arm level, 90° forward), recover
  a = clip('Punch', 0.45, false);
  arm(a, 'F', [[0, 0, -12], [0.1, 30, -100], [0.17, -88, -4], [0.3, -88, -4], [0.45, 0, -12]]); arm(a, 'B', [[0, 0, -12], [0.1, -20, -40], [0.17, 30, -30], [0.3, 30, -30], [0.45, 0, -12]]);
  rot(a, 'Torso', [[0, 0], [0.1, -6], [0.17, 12], [0.3, 12], [0.45, 0]]); rot(a, 'Head', [[0, 0], [0.17, -8], [0.45, 0]]);
  leg(a, 'F', [[0, 0, 0], [0.17, -18, 18], [0.3, -18, 18], [0.45, 0, 0]]); leg(a, 'B', [[0, 0, 0], [0.17, 15, 8], [0.3, 15, 8], [0.45, 0, 0]]);
  hip(a, [[0, 0, 0], [0.17, 0, 4], [0.45, 0, 0]]);

  a = clip('Hurt', 0.45, false);
  rot(a, 'Torso', [[0, 0], [0.06, -18], [0.25, -10], [0.45, 0]]); rot(a, 'Head', [[0, 0], [0.06, -16], [0.25, -6], [0.45, 0]]);
  arm(a, 'F', [[0, 0, -12], [0.06, -50, -40], [0.25, -30, -30], [0.45, 0, -12]]); arm(a, 'B', [[0, 0, -12], [0.06, -40, -40], [0.25, -20, -30], [0.45, 0, -12]]);
  leg(a, 'F', [[0, 0, 0], [0.06, -20, 15], [0.45, 0, 0]]); leg(a, 'B', [[0, 0, 0], [0.06, 10, 15], [0.45, 0, 0]]); hip(a, [[0, 0, 0], [0.06, -6, 3], [0.45, 0, 0]]);
  for (const n of made) { const x = Doc.P.doc.anims.find(y => y.name === n); if (x) x.owner = o.id; }
  return made;
}

/** the whole thing: Ratchet, rigged, animated; returns { o, made } */
export async function makeSide(D_) {
  const Doc = await import('/js/core/doc.js'), R2 = await import('/js/rig2d.js'), AR = await import('/js/autorig2d.js'), V = await import('/js/viewport.js');
  window.__animMod = await import('/js/core/anim.js'); window.__bonePath = R2.bonePath;
  const o = await makeRatchet(D_); await new Promise(r => setTimeout(r, 800));
  const img = V.entryOf(o)?.mesh?.material?.map?.image; const res = AR.autoRig2D(o, img, { view: 'side', chibi: true }); Doc.markDirty('objects'); Doc.markDirty('rig');
  const made = sideClips(o, Doc); Doc.markDirty('anims'); return { o, made, parts: res.parts };
}
