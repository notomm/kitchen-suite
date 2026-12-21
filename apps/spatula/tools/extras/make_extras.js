// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The extra characters' .skit files (spatula/assets/extras), ready like Spat: each base mesh auto-rigged (fingers included) with the
// Realistic Humanoid starter animations retargeted onto it and kept on the floor. Run in the http dev build with
// tools/extras/make_extras.txt (shotcam.py); needs tools/extras/build/base-mesh-*.glb (make_basemeshes.py) and the starter packs.
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return 'data:application/octet-stream;base64,' + btoa(s); };
export async function makeExtras() {
  const D_ = window.spatulaDebug, K = await import('/js/kits.js'), V = await import('/js/viewport.js'), R3 = await import('/js/rig3d.js'), out = {};
  const pack = K.readKit(new Uint8Array(await (await fetch('/_test/starter/spatula-starter-humanoid.sanim')).arrayBuffer()));
  for (const g of ['male', 'female']) {
    D_.P.dirty = false; await D_.A.newProject('3d'); D_.P.doc.objects.splice(0);
    await D_.importBytes([{ name: `Base mesh ${g}.glb`, bytes: new Uint8Array(await (await fetch(`/_test/extras_build/base-mesh-${g}.glb`)).arrayBuffer()) }]); await wait(2500);
    let o = D_.P.doc.objects.find(x => x.type === 'model'); await D_.MCP.auto_rig({ path: o.name, fingers: true }); await wait(3000);
    o = D_.P.doc.objects.find(x => x.type === 'model'); const res = await K.applyPack(pack, o, { mode: 'auto' }); const e = V.entryOf(o);
    for (const n of res.names) { const a = D_.P.doc.anims.find(x => x.name === n); if (a) { R3.groundClip(e, a); a.name = a.name.replace(/^Starter /, ''); a.owner = o.id; } }
    out[g] = { bones: o.rig3d.bones.length, clips: D_.P.doc.anims.filter(a => a.owner === o.id).map(a => a.name) };
    window['__' + g] = b64(K.makeCharacterKit([o], { name: `Base mesh ${g} (MakeHuman, CC0)` }));
  }
  return out;
}
