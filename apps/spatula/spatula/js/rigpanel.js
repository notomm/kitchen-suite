// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Rig panel (Rigging workspace): Mixamo-style auto-rig with markers, skeleton + weights, limb IK, Auto-Loop,
// Floor Snapping / Foot Lock, retargeting between skeletons and the Mixamo helper (no unofficial Mixamo APIs:
// you download from mixamo.com in your browser, Spatula imports the files and retargets them in one click).
import { $, $$, esc, toast, fileDialog, NATIVE, choose } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, selected, obj, checkpoint, markDirty, currentAnim, objectPath, uniqueAnimName, deleteObject, BLOBS, anims, ownerOf } from './core/doc.js';
import { autoLoop } from './core/anim.js';
import * as R3 from './rig3d.js';
import * as F2D from './mocap2d.js';
const topOf = (o) => { let c = o; while (c.parent && obj(c.parent)) c = obj(c.parent); return c; };
import { entryOf, startMarkers, stopMarkers, markerState, startJoints, stopJoints, jointState, setJointSym, jointOps, setMarkerSym, setMarkerHighlight, VP, invalidate, BRUSH, resetPaint, setTool } from './viewport.js';
import { importFiles } from './io/import.js';
import { faceSection } from './face.js';
import { applyTransform, transformed, rotateApplied } from './io/models.js';
import { parseTrack } from './edit.js';

let host = null;
export function initRigPanel(el) { host = el; let pend = 0; const re = () => { if (pend) return; pend = requestAnimationFrame(() => { pend = 0; render(); }); }; for (const ev of ['select', 'change', 'instance', 'markers', 'joints', 'keys']) on(ev, re); render(); }
const bonesOf = (e) => e?.inst ? [...e.inst.index].filter(([, x]) => x.kind === 'bone') : [];
const fpsOf = () => P.doc?.fps || 30;
const animsOf = (o) => P.doc.anims.filter(a => a.tracks.some(t => parseTrack(t)?.obj?.id === o.id));
function render() {
  if (!host || !P.doc) return; const o = selected(), e = o && entryOf(o), mk = markerState(), a = currentAnim(); let h = '';
  const aj = jointState();
  if (aj) {
    const sel = aj.b.find(b => b.name === aj.hi), opts = aj.b.filter(b => sel && b !== sel).map(b => `<option ${sel?.parent === b.name ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
    host.innerHTML = `<div class="sect" data-doc="adjust-joints">${ic('bone', 14)} Edit skeleton: ${esc(aj.o.name)}</div>
      <div class="hint"><b>Drag on the body</b> to draw a bone (it goes inside the body; from the selected joint it continues the chain). <b>Click a dot</b> to select a joint, then drag it, or move it with the Move gizmo or <b>G</b> (X / Y / Z lock, type a number). <b>E</b> extrudes a new bone from the selected joint (its end follows the mouse until you click). <b>Del</b> removes a bone, <b>Ctrl+C / Ctrl+V</b> copy and paste a bone with everything under it, <b>Ctrl+Shift+V</b> pastes it mirrored. <b>Ctrl+Z</b> undoes each step. Alt+drag orbits over the body. Name bones like Mixamo (Hips, Spine, LeftArm…) and packs, mocap and retargeting work on them too.</div>
      <div class="row wrap"><button data-ajadd title="Extrude a new bone from the selected joint (E)">${ic('plus', 14)} Extrude (E)</button><button data-ajdel ${sel ? '' : 'disabled'} title="Delete the selected bone (Del): the bones under it move up to its parent">${ic('trash-2', 14)}</button>
      <button data-ajcopy ${sel ? '' : 'disabled'} title="Copy the selected bone and the bones under it (Ctrl+C)">${ic('copy', 14)}</button><button data-ajpaste title="Paste (Ctrl+V)">${ic('clipboard-paste', 14)} Paste</button><button data-ajflip title="Paste mirrored to the other side, names Left ↔ Right (Ctrl+Shift+V): rig one arm or leg, paste it flipped for the other">${ic('flip-horizontal-2', 14)} Paste flipped</button></div>
      ${(() => { const roots = aj.b.filter(b => !b.parent || !aj.b.some(x => x.name === b.parent)), hips = aj.b.some(b => /^(hips|pelvis|root)$/i.test(b.name));
        const next = !aj.b.length ? 'Start with the hips: drag on the body from the crotch up to the navel.' : !hips && roots.length > 1 ? 'Draw a middle bone for the hips (press Esc first so nothing is selected), name it Hips, then give the other loose bones Hips as their Parent.' : roots.length > 1 ? `${roots.length - 1} bone${roots.length > 2 ? 's are' : ' is'} not connected yet (${roots.slice(1, 4).map(b => esc(b.name)).join(', ')}${roots.length > 4 ? '…' : ''}): select ${roots.length > 2 ? 'each' : 'it'} and choose its Parent below.` : 'One connected skeleton. Add what is missing (select a joint, E), check it from the side, then Bind.';
        return `<div class="xwarn" style="margin:6px 0">${ic('info', 14)} <span><b>${aj.b.length} bone${aj.b.length === 1 ? '' : 's'}.</b> ${next}</span></div>`; })()}
      ${sel ? `<div class="props"><label class="prop"><span>Name</span><input data-ajname value="${esc(sel.name)}"></label><label class="prop"><span>Parent</span><select data-ajpar><option value="">(none: a root bone)</option>${opts}</select></label></div>` : '<div class="muted small">Click a dot to select its bone.</div>'}
      <label class="chk"><input type="checkbox" data-ajap ${aj.ap ? 'checked' : ''}> Auto-parent (new and pasted bones hang under the selected bone)</label>
      <label class="chk"><input type="checkbox" data-ajsym ${aj.sym ? 'checked' : ''}> Mirror (a bone's partner on the other side moves, is added and is deleted with it)</label>
      <div class="row wrap"><button class="primary" data-ajgo ${aj.b.length ? '' : 'disabled'}>${ic('check', 14)} Bind with automatic weights</button><button data-ajx title="Leave Edit skeleton: the bones you placed stay as a draft (come back with B or the bone tool)">Leave</button><button class="ghost" data-ajdrop title="Throw the draft away and go back to the skeleton as it was (undoable)">${ic('trash-2', 14)} Discard changes</button></div>`;
    $('[data-ajsym]', host).onchange = (ev) => setJointSym(ev.target.checked); $('[data-ajap]', host).onchange = (ev) => jointOps.setAutoParent(ev.target.checked); $('[data-ajx]', host).onclick = () => { stopJoints(); render(); };
    $('[data-ajdrop]', host).onclick = () => { const o = aj.o; checkpoint('Discard skeleton draft'); delete o.rigEdit; stopJoints(); markDirty('objects'); render(); };
    $('[data-ajadd]', host).onclick = () => jointOps.add(); $('[data-ajdel]', host).onclick = () => jointOps.del(); $('[data-ajcopy]', host).onclick = () => jointOps.copy(); $('[data-ajpaste]', host).onclick = () => jointOps.paste(false); $('[data-ajflip]', host).onclick = () => jointOps.paste(true);
    const nm = $('[data-ajname]', host); if (nm) nm.onchange = () => { if (!jointOps.rename(nm.value.trim())) { toast('That name is empty or already used', 'warn'); render(); } };
    const pr = $('[data-ajpar]', host); if (pr) pr.onchange = () => jointOps.setParent(pr.value);
    $('[data-ajgo]', host).onclick = () => bindDraft(aj.o); return;
  }
  if (o?.rigEdit && !aj) {   // a skeleton draft not bound yet
    host.innerHTML = `<div class="sect" data-doc="adjust-joints">${ic('bone', 14)} Skeleton draft: ${esc(o.name)}</div><div class="hint">${o.rigEdit.bones.length} bone${o.rigEdit.bones.length === 1 ? '' : 's'} placed in Edit skeleton, not bound to the skin yet.</div>
      <div class="row wrap"><button data-ajcont>${ic('bone', 14)} Continue editing</button><button class="primary" data-ajgo2 ${o.rigEdit.bones.length ? '' : 'disabled'}>${ic('check', 14)} Bind with automatic weights</button><button class="ghost" data-ajdrop2>${ic('trash-2', 14)} Discard</button></div>`;
    $('[data-ajcont]', host).onclick = () => { startJoints(o); render(); }; $('[data-ajgo2]', host).onclick = () => bindDraft(o);
    $('[data-ajdrop2]', host).onclick = () => { checkpoint('Discard skeleton draft'); delete o.rigEdit; markDirty('objects'); render(); }; return;
  }
  if (mk) {
    h = `<div class="sect" data-doc="auto-rig">${ic('person-standing', 14)} Auto-rig: place the markers</div>
      <div class="hint">Drag each marker onto the joint in the front view, like on Mixamo. Left is the character's left (on the right of the screen). The depth is found by itself.</div>
      <div class="mklist">${R3.MARKERS.map(([k, l]) => `<button data-mk="${k}" class="${mk.hi === k ? 'on' : ''}"><i style="background:${k[0] === 'l' ? '#5b9cff' : k[0] === 'r' ? '#e06a5a' : '#e8c44a'}"></i>${esc(l)}</button>`).join('')}</div>
      <div class="row wrap" data-doc="apply-transform" title="Turn the model inside itself until it faces you (the front view), like Mixamo's rotate buttons: the markers are guessed again"><span class="muted">Turn the model:</span><button data-mkr="y,-90">${ic('rotate-ccw', 14)} 90°</button><button data-mkr="y,90">${ic('rotate-cw', 14)} 90°</button><button data-mkr="y,180">180°</button><button data-mkr="x,-90" title="Stand it up (it lies on its back)">${ic('arrow-up-from-line', 14)} Up</button><button data-mkr="x,90" title="Stand it up (it lies on its face)">${ic('arrow-down-from-line', 14)} Up</button></div>
      <label class="chk"><input type="checkbox" data-sym ${mk.sym ? 'checked' : ''}> <span>Symmetry (move one side, the other follows)</span></label>
      <label class="chk"><input type="checkbox" data-fing ${mk.fingers ? 'checked' : ''}> <span title="Found from the shape of each hand: a thumb and four fingers with three bones each, like Mixamo. A hand without separate fingers (a mitten) keeps one bone.">Finger bones (thumb and four fingers, like Mixamo)</span></label>
      <div class="row wrap"><button class="primary" data-mkgo>${ic('bone', 14)} Create the skeleton</button><button data-mkx>Cancel</button></div>`;
    host.innerHTML = h; wireMarkers(mk); return;
  }
  if (((o?.type === 'sprite' && o.asset) || (o?.type === 'node2d' && P.doc.objects.some(c => c.parent === o.id && c.type === 'sprite'))) && !o.rig?.bones?.length) h += `<div class="sect" data-doc="auto-rig-2d">${ic('person-standing', 14)} Auto-rig 2D</div>
      <div class="hint">Builds a humanoid skeleton fitted to the character: a single picture bends with it; a character made of parts (child pictures) gets each part attached to its bone (by name, like “ForeArmF” or “Head”, else the nearest). Move the joints afterwards with the Bone tool (B) if needed. In side view, give the character separate parts (at least the back arm and leg as their own pictures): one flat picture cannot pull the two legs apart. The 2D starter packs fit these bones.</div>
      <div class="props"><label class="prop"><span>View</span><select data-r2v><option value="side">Side (side-scroller, facing right)</option><option value="front">Front</option></select></label>
      <label class="prop"><span>Proportions</span><select data-r2c><option value="1">Chibi (big head, like classic platformers)</option><option value="0">Normal</option></select></label></div>
      <div class="row"><button data-r2go>${ic('bone', 14)} Create the skeleton</button></div>`;
  else if (!o || o.type !== 'model') h += `<div class="hint" data-doc="rigging">${ic('mouse-pointer-click', 12)} Select a 3D model to rig it, or a 2D picture to auto-rig it, or draw 2D bones yourself with the Bone tool (B) in the 2D view.</div>`;
  else if (!e?.inst) h += `<div class="hint">Loading “${esc(o.name)}”…</div>`;
  else {
    const bones = bonesOf(e), map = R3.humanoidMap(e.inst.index), hum = R3.MAIN.filter(c => map[c]).length;
    h += `<div class="sect" data-doc="rigging">${ic('person-standing', 14)} ${esc(o.name)}</div>`;
    if (!bones.length) h += `<div class="hint">This model has no skeleton. <b>Auto-rig</b> builds one like Mixamo does: you place 12 markers (chin, shoulders, elbows, wrists, groin, knees, ankles) and Spatula makes the bones and the skin weights.</div>
      ${transformed(o) ? `<div class="xwarn" data-doc="apply-transform">${ic('rotate-3d', 14)} <span>“${esc(o.name)}” is turned or scaled. Apply it first, so the rig faces the way the model does (front = +Z) and does not come out backwards.</span></div><div class="row"><button data-apply>${ic('check-check', 14)} Apply rotation & scale</button></div>` : ''}
      <div class="row wrap"><button class="primary" data-ar>${ic('wand-sparkles', 14)} Auto-rig…</button><button data-handrig title="Place the bones yourself (E adds a bone, Ctrl+Shift+V pastes one mirrored), then bind the skin with automatic weights">${ic('bone', 14)} Build a skeleton by hand…</button></div>`;
    else {
      h += `<div class="hint">${bones.length} bones · ${hum ? `humanoid: ${hum} of ${R3.MAIN.length} main bones recognised${R3.CANON.some(c => !R3.MAIN.includes(c) && map[c]) ? ` + ${R3.CANON.filter(c => !R3.MAIN.includes(c) && map[c]).length} finger bones` : ""}` : 'not a humanoid skeleton (retarget and foot lock need one)'}${o.rig3d ? ' · made by Auto-rig' : ''}</div>`;
      if (!o.rig3d) h += importedSkelUI(o, hum);
      if (o.rig3d) h += `<div class="props"><label class="prop" title="How softly neighbouring bones blend on the skin"><span>Smooth weights</span><span class="vec"><input type="range" min="0" max="8" step="1" data-sm value="${o.rig3d.smooth ?? 2}"><em>${o.rig3d.smooth ?? 2}</em></span></label></div>
        <div class="row wrap"><button data-arm>${ic('locate-fixed', 14)} Edit markers…</button><button data-adj title="Move joints by hand after auto-rig (say, a finger knuckle in the wrong place), add, remove, copy or mirror bones, then rebind the skin">${ic('bone', 14)} Edit skeleton…</button><button data-arx class="danger">${ic('trash-2', 14)} Remove auto-rig</button></div>
        ${anims().some(x => ownerOf(x) === o.id) ? `<button class="ghost" data-updpacks title="After re-rigging (say, finger bones added): make the animations of every pack this character uses again, for the bones it has now (names stay, Animation Trees keep working)">${ic('refresh-cw', 13)} Update pack animations for this skeleton</button>` : ''}`;
      h += `<div class="row wrap"><button data-wv class="${VP.weights ? 'on' : ''}" title="Colour the skin by the selected bone's influence (blue = none, red = full)">${ic('flame', 14)} Weights</button><button data-ik class="${VP.ik ? 'on' : ''}" title="With the Move tool, a hand or foot bone drags its whole limb (IK); the number is how many bones bend">${ic('route', 14)} IK</button><input type="number" min="2" max="6" data-ikc value="${VP.ikChain}" class="tiny-n" title="IK chain length"></div>`;
      if (o.rig3d) h += `<div class="sect sm" data-doc="weight-paint">${ic('paintbrush', 13)} Weight painting</div>
        <div class="row wrap"><button data-wp class="${VP.paint ? 'on' : ''}" title="Paint the selected bone's influence on the skin: left-drag adds, Ctrl subtracts, Shift smooths, Alt-drag still orbits">${ic('paintbrush', 14)} Paint</button><select data-wpm title="What a stroke does (Ctrl swaps add ↔ subtract, Shift smooths)">${[['add', 'Add'], ['subtract', 'Subtract'], ['smooth', 'Smooth']].map(([k, l]) => `<option value="${k}" ${BRUSH.mode === k ? 'selected' : ''}>${l}</option>`).join('')}</select>${o.rig3d.paint ? `<button data-wpx title="Forget every painted weight and go back to the computed ones">${ic('rotate-ccw', 14)} Reset painted</button>` : ''}</div>
        <div class="props"><label class="prop" title="Brush size on screen"><span>Radius</span><span class="vec"><input type="range" min="5" max="150" step="1" data-wpr value="${BRUSH.radius}"><em>${BRUSH.radius} px</em></span></label>
        <label class="prop" title="How much one pass changes the weights"><span>Strength</span><span class="vec"><input type="range" min="0.05" max="1" step="0.05" data-wps value="${BRUSH.strength}"><em>${BRUSH.strength}</em></span></label></div>
        ${VP.paint ? `<div class="hint">${P.sel?.inner ? 'Drag on the model to paint the selected bone (red = full influence, blue = none). Each stroke is one undo step.' : 'Select a bone first (click near its joint, or in the Scene panel), then drag on the model.'}</div>` : ''}`;
    }
  }
  if (a) {
    h += `<div class="sect sm" data-doc="auto-loop">${ic('repeat', 13)} Auto-Loop · “${esc(a.name)}”</div>
      <div class="props"><label class="prop" title="The last part of the animation that blends into the first pose"><span>Blend</span><span class="vec"><input type="number" min="0" step="0.05" data-blend value="${Math.min(0.3, +(a.length / 4).toFixed(2))}"> s</span></label></div>
      ${o?.type === 'model' && e?.inst && R3.humanoidMap(e.inst.index).Hips ? '<label class="chk"><input type="checkbox" data-inplace> <span>In place (remove the walk’s forward travel)</span></label>' : ''}
      <div class="row"><button data-loop>${ic('repeat', 14)} Make it loop seamlessly</button></div>`;
    if (o?.type === 'model' && e?.inst && R3.humanoidMap(e.inst.index).LeftArm) h += `<div class="sect sm" data-doc="arm-space">${ic('move-horizontal', 13)} Arm space · “${esc(a.name)}”</div>
      <label class="prop" title="Like Mixamo's Character Arm-Space: moves both arms away from (+) or towards (−) the body for the whole animation, so hands stop going through the body or each other on characters with wider hips or chest"><span>Arm space</span><span class="vec"><input type="range" min="-30" max="30" step="1" data-armsp value="${a.armSpace || 0}"><b data-armv>${a.armSpace || 0}°</b></span></label>`;
    { const top = o && o.type !== 'model' ? topOf(o) : null; if (top && F2D.floorable2D(top)) h += `<div class="sect sm" data-doc="floor-lock">${ic('footprints', 13)} Feet on the floor · “${esc(a.name)}”</div>
      <div class="hint">Every frame, the lowest foot of ${esc(top.name)} goes back to where the feet stand at rest (no floating, no sinking): keys on ${esc(top.name)}'s position. Jumps flatten too, so use it on walks, runs and mocap.</div>
      <div class="row"><button data-fl2>${ic('footprints', 14)} Snap the feet to the floor</button></div>`; }
    if (o?.type === 'model' && e?.inst && R3.humanoidMap(e.inst.index).LeftFoot) h += `<div class="sect sm" data-doc="floor-lock">${ic('footprints', 13)} Floor Snapping / Foot Lock</div>
      <label class="chk"><input type="checkbox" data-snap checked> <span>Floor snapping: the lowest foot touches Y = 0 (no sinking, no floating)</span></label>
      <label class="chk"><input type="checkbox" data-lock checked> <span>Foot lock: planted feet stay put (no sliding)</span></label>
      <div class="props adv"><label class="prop" title="A foot counts as planted below this height (share of the character's height)"><span>Contact height</span><span class="vec"><input type="number" min="0.01" max="0.3" step="0.01" data-fh value="0.06"></span></label></div>
      <div class="row"><button data-fl>${ic('footprints', 14)} Fix the feet</button></div>`;
  }
  if (o?.type === 'model' && e?.inst) h += '<div data-faceslot></div>';
  if (o?.type === 'model' && e?.inst && bonesOf(e).length) h += `<div class="sect sm" data-doc="retarget">${ic('git-compare-arrows', 13)} Other skeletons</div>
      <div class="row wrap"><button data-rt>${ic('git-compare-arrows', 14)} Retarget an animation…</button><button data-mx>${ic('download', 14)} Mixamo…</button></div>`;
  host.innerHTML = h; const fsl = $('[data-faceslot]', host); if (fsl) fsl.replaceWith(faceSection(o)); wire(o, e, a);
}
function wireMarkers(mk) {
  $$('[data-mk]', host).forEach(b => b.onclick = () => setMarkerHighlight(b.dataset.mk));
  $('[data-sym]', host).onchange = (ev) => setMarkerSym(ev.target.checked); $('[data-fing]', host).onchange = (ev) => { mk.fingers = ev.target.checked; };
  $('[data-mkx]', host).onclick = () => { stopMarkers(); render(); };
  $$('[data-mkr]', host).forEach(b => b.onclick = async () => { const [ax, d] = b.dataset.mkr.split(','), o = mk.o; checkpoint('Turn the model ' + d + '°'); try { rotateApplied(o, ax, +d); } catch (err) { return toast(err.message, 'warn'); } stopMarkers(); markDirty('objects'); await rigStart(o); });
  $('[data-mkgo]', host).onclick = () => {
    const o = mk.o, e = mk.e; let bones; try { R3.poseAt(e, null, 0); bones = R3.skeletonFromMarkers(e.inst.root, mk.m, { fingers: mk.fingers }); } catch (err) { return toast('Could not build the skeleton: ' + err.message, 'warn'); }
    checkpoint('Auto-rig'); o.rig3d = { markers: JSON.parse(JSON.stringify(mk.m)), sym: mk.sym, fingers: !!mk.fingers, fingerChoice: true, smooth: o.rig3d?.smooth ?? 2, smoothReach: o.rig3d?.smoothReach, bones, ver: (o.rig3d?.ver || 0) + 1 };
    stopMarkers(); markDirty('rig'); const had = anims().some(x => x.pack && ownerOf(x) === o.id) || anims().filter(x => ownerOf(x) === o.id).length > 0;
    toast(`Skeleton made: ${bones.length} bones with Mixamo names, skin weights bound. Select a bone to pose it.`);
    // its animations were made for the old skeleton: offer to make the packs' ones again right away
    if (had) setTimeout(async () => { if ((await choose('Update the animations for the new skeleton?', `${esc(o.name)}'s animations from packs were made for its old bones (new finger bones, for example, would not move). Update makes them again from their packs; names stay, so Animation Trees keep working. You can also do it later: Rig ▸ Update pack animations.`, [['later', 'Later'], ['up', 'Update now', true]])) === 'up') await (await import('./kitpanel.js')).updateCharPacks(o); }, 900);
  };
}
/** start placing the markers once the model is (re)built */
async function rigStart(o) { for (let i = 0; i < 40; i++) { const e = entryOf(o); if (e?.inst && e.sig?.includes(String(o.applied || ''))) break; await new Promise(r => setTimeout(r, 100)); } if (!startMarkers(o)) toast('The model is still loading', 'warn'); render(); }
// Bind: the draft becomes the skeleton and the skin is weighted to it (the auto-rig's automatic weights)
function bindDraft(o) { const bones = o.rigEdit?.bones || []; if (!bones.length) return; if (jointState()) stopJoints(); const had = o.rig3d?.bones?.map(b => b.name).join(',');
  checkpoint(had ? 'Edit skeleton' : 'Build skeleton'); o.rig3d = { ...(o.rig3d || { smooth: 2, manual: true }), bones: JSON.parse(JSON.stringify(bones)), adjusted: true, ver: (o.rig3d?.ver || 0) + 1 }; delete o.rigEdit;
  let lost = false; if (had !== bones.map(b => b.name).join(',') && o.rig3d.paint) { delete o.rig3d.paint; lost = true; } markDirty('rig'); markDirty('objects');
  toast(`Skeleton ${had ? 'changed' : 'made'} (${bones.length} bones) and the skin bound with automatic weights${lost ? '; the hand-painted weights were cleared (the bones changed)' : ''}.`); render(); }
function wire(o, e, a) {
  const b = (q, f) => { const x = $(q, host); if (x) x.onclick = f; };
  b('[data-ar]', async () => { if (transformed(o)) { checkpoint('Apply rotation & scale'); applyTransform(o); markDirty('objects'); toast(`${o.name}: its rotation and scale were applied first, so the skeleton faces the way the model does`); } await rigStart(o); });
  b('[data-handrig]', () => { if (!startJoints(o)) return toast('The model is still loading', 'warn'); render(); });
  b('[data-adj]', () => { if (!startJoints(o)) return toast('The model is still loading', 'warn'); render(); });
  b('[data-r2go]', async () => { const { autoRig2D, adoptParts } = await import('./autorig2d.js'); checkpoint('Auto-rig 2D'); let t = o;
    try { if (o.type === 'node2d') { t = adoptParts(o); markDirty('objects'); await new Promise(r => setTimeout(r, 400)); }
      const img = entryOf(t)?.mesh?.material?.map?.image; if (!img) throw new Error('The picture is still loading: try again in a moment');
      const r = autoRig2D(t, img, { view: $('[data-r2v]', host).value, chibi: $('[data-r2c]', host).value === '1' }); markDirty('objects'); markDirty('rig');
      toast(`Skeleton made: ${r.bones} bones${r.parts.length ? `, ${r.parts.length} parts attached (${r.parts.map(p => p[0] + ' → ' + p[1]).slice(0, 6).join(', ')}${r.parts.length > 6 ? '…' : ''})` : ', the picture bends with them'}. Move joints with the Bone tool (B).`); }
    catch (err) { if (t !== o) { (await import('./core/doc.js')).undo(); P.redo.pop(); } else P.undo.pop(); toast(err.message, 'warn'); } render(); });
  b('[data-updpacks]', async (ev) => { ev.currentTarget.disabled = true; await (await import('./kitpanel.js')).updateCharPacks(o); render(); });
  b('[data-arm]', () => { startMarkers(o, JSON.parse(JSON.stringify(o.rig3d.markers)), o.rig3d.sym); markerState().fingers = o.rig3d.fingerChoice ? o.rig3d.fingers : true; render(); });   // rigs made before 1.11 never offered fingers: on
  b('[data-apply]', () => { checkpoint('Apply rotation & scale'); try { applyTransform(o); markDirty('objects'); emit('props'); toast(`${o.name}: rotation and scale applied (it is now its own front)`); } catch (err) { toast(err.message, 'warn'); } });
  b('[data-arx]', async () => { if ((await choose('Remove the auto-rig?', 'The bones and skin weights go away. Tracks that move those bones stay, but do nothing (Edit ▾ › Clean up removes them).', [['c', 'Cancel'], ['r', 'Remove', true]])) !== 'r') return; checkpoint('Remove auto-rig'); delete o.rig3d; markDirty('rig'); });
  const sm = $('[data-sm]', host); if (sm) { sm.oninput = () => sm.nextElementSibling.textContent = sm.value; sm.onchange = () => { checkpoint('Smooth weights'); o.rig3d.smooth = +sm.value; o.rig3d.ver++; markDirty('rig'); }; }
  b('[data-wp]', () => { VP.paint = !VP.paint; if (VP.paint) { VP.weights = true; if (VP.tool !== 'select') setTool('select'); } invalidate(); render(); });
  b('[data-wpx]', () => { resetPaint(o); render(); });
  const wpm = $('[data-wpm]', host); if (wpm) wpm.onchange = () => { BRUSH.mode = wpm.value; };
  for (const [sel, key, fmt] of [['[data-wpr]', 'radius', v => v + ' px'], ['[data-wps]', 'strength', v => v]]) { const i = $(sel, host); if (i) i.oninput = () => { BRUSH[key] = +i.value; i.nextElementSibling.textContent = fmt(+i.value); }; }
  b('[data-wv]', () => { VP.weights = !VP.weights; invalidate(); render(); if (VP.weights && !P.sel?.inner) toast('Select a bone (Scene panel or double-click it) to see its weights'); });
  b('[data-ik]', () => { VP.ik = !VP.ik; emit('select'); render(); });
  const ikc = $('[data-ikc]', host); if (ikc) ikc.onchange = () => { VP.ikChain = Math.max(2, Math.min(6, +ikc.value || 2)); };
  const asp = $('[data-armsp]', host); if (asp) { asp.oninput = () => { $('[data-armv]', host).textContent = asp.value + '°'; };
    asp.onchange = () => { const v = +asp.value, d = v - (a.armSpace || 0); if (!d) return; checkpoint('Arm space'); R3.armSpace(e, a, d); a.armSpace = v; markDirty('anim'); emit('keys'); }; }
  b('[data-loop]', () => {
    const blend = Math.max(0, +$('[data-blend]', host).value || 0), inPlace = $('[data-inplace]', host)?.checked; const map = e?.inst ? R3.humanoidMap(e.inst.index) : {};
    checkpoint('Auto-Loop'); const n = autoLoop(a, { blend, inPlace: inPlace && map.Hips ? [objectPath(o) + '/' + map.Hips] : [] }); markDirty('anim'); emit('keys'); toast(`“${a.name}” loops seamlessly now (${n} track${n === 1 ? '' : 's'} adjusted)`);
  });
  b('[data-fl2]', () => { const top = topOf(o); checkpoint('Feet on the floor'); try { const n = F2D.floor2D(top, a, { fps: fpsOf() }); markDirty('anim'); emit('keys'); toast(`Feet on the floor in “${a.name}” (${n} frames)`); } catch (err) { P.undo.pop(); toast(err.message, 'warn'); } });
  b('[data-fl]', () => {
    checkpoint('Floor lock'); try { const r = R3.floorLock(e, a, { fps: fpsOf(), snap: $('[data-snap]', host).checked, lock: $('[data-lock]', host).checked, height: +$('[data-fh]', host).value || 0.06 });
      markDirty('anim'); emit('keys'); invalidate(); toast(`Feet fixed over ${r.frames} frames${r.locked ? ` (${r.locked} foot contacts locked)` : ''}`); } catch (err) { P.undo.pop(); toast(err.message, 'warn'); }
  });
  b('[data-skrest]', () => setRest(o, 'shown')); b('[data-skbind]', () => setRest(o, 'bind')); b('[data-skclear]', () => { checkpoint('Clear pose edits'); for (const k of Object.keys(o.nodes || {})) if (e.inst.index.get(k)?.kind === 'bone') delete o.nodes[k]; markDirty('objects'); invalidate(); toast('Pose edits cleared: Rest view shows the rest pose'); });
  b('[data-skdel]', async () => { if ((await choose(`Remove the skeleton of “${o.name}”?`, 'The meshes keep the rest pose as plain meshes and lose their skin and bones (animations that move those bones stop working). Then Auto-rig or Build a skeleton by hand makes a new one. Undo brings it back.', [['c', 'Cancel'], ['r', 'Remove the skeleton', true]])) !== 'r') return;
    checkpoint('Remove the skeleton'); o.skel = { ...(o.skel || {}), removed: true, v: (o.skel?.v || 0) + 1 }; for (const k of Object.keys(o.nodes || {})) if (e.inst.index.get(k)?.kind === 'bone') delete o.nodes[k]; delete o.boneMap; markDirty('objects'); emit('change', 'objects'); toast(`The skeleton of “${o.name}” is gone: Auto-rig… makes a new one`); });
  b('[data-skmap]', () => boneMapDialog(o));
  b('[data-rt]', () => retargetDialog(o)); b('[data-mx]', () => mixamoDialog(o));
}

// ---------------------------------------------------------------- dialogs (in #bigModal, like Preferences)
function modal(html, cls = 'wide') { const m = $('#bigModal'); m.innerHTML = `<div class="mini ${cls}">${html}</div>`; m.classList.add('open'); m.onkeydown = (ev) => { if (ev.key === 'Escape') close(); }; return m; }
function close() { const m = $('#bigModal'); m.classList.remove('open'); m.innerHTML = ''; }
const boneOpts = (e, sel) => '<option value="">—</option>' + bonesOf(e).map(([k, x]) => `<option value="${esc(k)}" ${k === sel ? 'selected' : ''}>${esc(x.label)}</option>`).join('');
/** the part of the Rig panel for a skeleton that came with the file */
function importedSkelUI(o, hum) {
  return `<div class="sect sm" data-doc="imported-skeleton">${ic('bone', 13)} Skeleton from the file</div>
    <div class="hint">Rest view shows the <b>rest pose</b>: the pose the bones were in in the file${o.skel?.rest ? ' (changed here)' : ''}. Retargeting, packs and every export start from it.</div>
    <div class="row wrap"><button data-skrest title="The pose shown now (the imported pose, your bone edits, or the animation at the playhead) becomes the rest pose; the skin is bound again to it">${ic('person-standing', 13)} Shown pose → rest pose</button>
      <button data-skbind title="The pose the mesh was modelled in (its bind pose, often a T- or A-pose) becomes the rest pose">${ic('rotate-ccw', 13)} Bind pose → rest pose</button>
      <button class="ghost" data-skclear title="Forget the bone moves made without keys: Rest view goes back to the rest pose">${ic('eraser', 13)} Clear pose edits</button></div>
    <div class="row wrap"><button data-skmap title="Tell Spatula which bone is the hips, spine, arms, legs… when the names are not recognised: then Retarget, packs, foot lock and mocap work">${ic('list-tree', 13)} Bone map…${hum < R3.MAIN.length ? ` <span class="chip warn">${hum}/${R3.MAIN.length}</span>` : ''}</button>
      <button class="danger" data-skdel title="Take the skeleton away (the meshes keep the rest pose), to rig the model again with Auto-rig or by hand">${ic('trash-2', 13)} Remove the skeleton</button></div>`;
}
/** the rest pose of an imported skeleton: 'shown' = the bones as they are now, 'bind' = as the mesh was modelled */
function setRest(o, how) {
  const e = entryOf(o); if (!e?.inst) return; let rest = {};
  if (how === 'bind') { rest = R3.bindPose(e.inst); if (!rest) return toast(`This file does not say how “${o.name}” was modelled (no bind pose in it): pose it by hand and use Shown pose → rest pose`, 'warn'); }
  else for (const [k, x] of e.inst.index) if (x.kind === 'bone' && x.node) rest[k] = { position: x.node.position.toArray(), quaternion: x.node.quaternion.toArray(), scale: x.node.scale.toArray() };
  if (!Object.keys(rest).length) return toast('No skinned bones to set', 'warn');
  checkpoint('Rest pose'); o.skel = { ...(o.skel || {}), rest, v: (o.skel?.v || 0) + 1 }; for (const k of Object.keys(rest)) delete o.nodes?.[k];
  markDirty('objects'); emit('change', 'objects'); toast(how === 'bind' ? `“${o.name}” rests in the pose it was modelled in` : `The pose shown is now the rest pose of “${o.name}”`);
}
/** which bone is which, for a skeleton whose names are not recognised (kept in o.boneMap) */
function boneMapDialog(o) {
  const e = entryOf(o); if (!e?.inst) return; const map = R3.humanoidMap(e.inst.index);
  const m = modal(`<b class="big">${ic('list-tree', 18)} Bone map of “${esc(o.name)}”</b><div class="muted">Pick the bone of this skeleton for each part (the ones found by name or by the skeleton's shape are filled in). Retarget, packs, foot lock and mocap use this map.</div>
    <table class="bmap"><tr><th>Part</th><th>Bone</th></tr>${R3.CANON.map(c => `<tr><td>${c}${R3.MAIN.includes(c) ? '' : ' <span class="muted">(finger)</span>'}</td><td><select data-bm="${c}">${boneOpts(e, map[c])}</select></td></tr>`).join('')}</table>
    <div class="row end"><button data-x>Cancel</button><button class="primary" data-ok>${ic('check', 14)} Save the map</button></div>`);
  $('[data-x]', m).onclick = close;
  $('[data-ok]', m).onclick = () => { checkpoint('Bone map'); const bm = {}; for (const c of R3.CANON) bm[c] = $(`[data-bm="${c}"]`, m).value || ''; o.boneMap = bm; e.inst.index.boneMap = bm; close(); markDirty('objects'); emit('change', 'objects');
    toast(`Bone map saved: ${R3.MAIN.filter(c => bm[c]).length} of ${R3.MAIN.length} main bones`); };
}
/** Retarget: pick the source model and its animations, check the bone map, bake */
export function retargetDialog(tgt) {
  const te = entryOf(tgt); const sources = P.doc.objects.filter(x => x.type === 'model' && x.id !== tgt.id && bonesOf(entryOf(x)).length && animsOf(x).length);
  if (!sources.length) return toast('Import a model that has animations first (a Mixamo .fbx, a .glb…): its animations can then be retargeted onto this one', 'warn');
  let src = sources[0];
  const draw = () => {
    const se = entryOf(src), sm = R3.humanoidMap(se.inst.index), tm = R3.humanoidMap(te.inst.index);
    const m = modal(`<b class="big">${ic('git-compare-arrows', 18)} Retarget onto “${esc(tgt.name)}”</b>
      <div class="muted">Each bone of “${esc(tgt.name)}” follows the matching bone of the source, corrected for different rest poses (T-pose and A-pose). The Hips travel is scaled by the two characters' hip heights.</div>
      <label class="num wide"><span>Source model</span><select data-src>${sources.map(x => `<option value="${x.id}" ${x === src ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <div class="lbl">Animations</div><div class="alist">${animsOf(src).map((a, i) => `<label class="chk"><input type="checkbox" data-an="${i}" checked> <span>${esc(a.name)} <span class="muted">${a.length.toFixed(2)} s</span></span></label>`).join('')}</div>
      <label class="chk"><input type="checkbox" data-ip> <span>In place (no forward travel)</span></label>
      <details ${Object.keys(sm).length < 10 || Object.keys(tm).length < 10 ? 'open' : ''}><summary>Bone map (${R3.CANON.filter(c => sm[c] && tm[c]).length} of ${R3.CANON.length} matched automatically)</summary>
      <table class="bmap"><tr><th>Bone</th><th>Source</th><th>Target</th></tr>${R3.CANON.map(c => `<tr><td>${c}</td><td><select data-ms="${c}">${boneOpts(se, sm[c])}</select></td><td><select data-mt="${c}">${boneOpts(te, tm[c])}</select></td></tr>`).join('')}</table></details>
      <div class="row end"><button data-x>Cancel</button><button class="primary" data-go>${ic('git-compare-arrows', 14)} Retarget</button></div>`);
    $('[data-src]', m).onchange = (ev) => { src = obj(ev.target.value); draw(); }; $('[data-x]', m).onclick = close;
    $('[data-go]', m).onclick = () => {
      const map = {}; for (const c of R3.CANON) { const s = $(`[data-ms="${c}"]`, m).value, t = $(`[data-mt="${c}"]`, m).value; if (s && t) map[c] = [s, t]; }
      if (!tgt.rig3d) { const bm = {}; for (const c of R3.CANON) bm[c] = $(`[data-mt="${c}"]`, m).value || ''; tgt.boneMap = bm; te.inst.index.boneMap = bm; }   // the target's map is kept for next time
      const list = animsOf(src).filter((_, i) => $(`[data-an="${i}"]`, m).checked); if (!list.length) return toast('Tick at least one animation', 'warn');
      checkpoint('Retarget'); try { for (const a of list) { const out = R3.retarget(se, te, a, { map, name: uniqueAnimName(a.name), fps: fpsOf(), inPlace: $('[data-ip]', m).checked }); P.doc.anims.push(out); P.doc.current = out.name; } }
      catch (err) { P.undo.pop(); return toast('Retarget failed: ' + err.message, 'warn'); }
      close(); markDirty('anim'); emit('keys'); invalidate(); toast(`${list.length} animation${list.length > 1 ? 's' : ''} retargeted onto “${tgt.name}”`);
    };
  };
  draw();
}
/** Mixamo helper: step-by-step instructions, open the site in the browser, import the downloaded files and retarget them in one click */
export function mixamoDialog(tgt) {
  const m = modal(`<b class="big">${ic('download', 18)} Animations from Mixamo</b>
    <div class="muted">Mixamo (by Adobe) has thousands of free character animations. Spatula does not log in or download for you (Mixamo has no public API, and unofficial ones break): you pick and download in your browser, then Spatula imports the files and puts them on “${esc(tgt.name)}”.</div>
    <div class="step"><b>1</b><span>Open mixamo.com and sign in with a free Adobe account. <button class="icb" data-open>${ic('external-link', 13)} Open mixamo.com</button></span></div>
    <div class="step"><b>2</b><span>Choose an animation. For walks and runs tick <b>In Place</b> if your game moves the character itself.</span></div>
    <div class="step"><b>3</b><span>Download with <b>Format: FBX Binary (.fbx)</b>, <b>Skin: Without Skin</b>, <b>Frames per second: 30</b>, Keyframe reduction: none.</span></div>
    <div class="step"><b>4</b><span>Import the files here. Each one is retargeted onto “${esc(tgt.name)}” and becomes an animation named after the file.</span></div>
    <label class="chk"><input type="checkbox" data-rm checked> <span>Remove the imported Mixamo skeletons afterwards (keep only the animations)</span></label>
    <div class="hint">Tip: if “${esc(tgt.name)}” came from Mixamo itself (“With Skin”), its bones already have Mixamo's names and every animation fits perfectly.</div>
    <div class="row end"><button data-x>Close</button><button class="primary" data-imp>${ic('file-input', 14)} Import Mixamo files…</button></div>`);
  $('[data-x]', m).onclick = close; $('[data-open]', m).onclick = () => NATIVE ? NATIVE.openExternal('https://www.mixamo.com') : window.open('https://www.mixamo.com', '_blank');
  $('[data-imp]', m).onclick = async () => {
    const f = await fileDialog({ mode: 'open', multi: true, title: 'Mixamo animations (.fbx)', filters: [['FBX', ['fbx']], ['Models', ['fbx', 'glb', 'gltf']]] }); if (f.cancel || f.unsupported) return;
    const files = []; if (f.files) for (const x of f.files) files.push({ name: x.name, bytes: new Uint8Array(await x.arrayBuffer()) }); else for (const p of f.paths) files.push({ name: p.split(/[\\/]/).pop(), bytes: await NATIVE.readFile(p) });
    const remove = $('[data-rm]', m).checked; close(); await importAndRetarget(tgt, files, remove);
  };
}
/** import animation files and retarget all their animations onto tgt (used by the Mixamo helper and by Claude) */
export async function importAndRetarget(tgt, files, remove = true, { floor = false, tag = null, tagFile = null, replace = false } = {}) {   // floor: each clip floor-safe (R3.groundClip); tag: the pack it comes from; replace: the character's clips to make again (removed first)
  checkpoint('Mixamo import'); const te = entryOf(tgt); let made = [], n = 0;
  // replace: the clips to make again (a list) go first, so the new ones get their names back
  if (Array.isArray(replace) && replace.length) (await import('./animmanage.js')).removeCharClips(tgt, replace);
  try { made = (await importFiles(files)).made; } catch (err) { P.undo.pop(); toast(err.message, 'warn'); return 0; }
  markDirty('objects');
  for (const id of made) { const o = obj(id); if (!o || o.type !== 'model') continue;
    for (let i = 0; i < 100 && !entryOf(o)?.inst; i++) await new Promise(r => setTimeout(r, 100));
    const se = entryOf(o); if (!se?.inst) { toast(`“${o.name}” did not load`, 'warn'); continue; }
    const outs = []; for (const a of animsOf(o)) { try { const out = R3.retarget(se, te, a, { name: uniqueAnimName(a.name + ' (new)'), fps: fpsOf() }); out.wanted = a.name; P.doc.anims.push(out); outs.push(out); n++; } catch (err) { toast(`“${a.name}”: ${err.message}`, 'warn'); } }
    if (remove) { const srcAnims = animsOf(o); P.doc.anims = P.doc.anims.filter(x => !srcAnims.includes(x)); const asset = o.asset; deleteObject(o); if (!P.doc.objects.some(x => x.asset === asset)) { delete P.doc.assets[asset]; BLOBS.delete(asset); } }
    for (const out of outs) { const w = out.wanted; delete out.wanted; out.name = uniqueAnimName(w); if (tag) { out.pack = tag; if (tagFile) out.packFile = tagFile; } P.doc.current = out.name; if (floor && te?.inst) R3.groundClip(te, out); }   // named after the file once the source is gone
  }
  markDirty('anim'); emit('keys'); invalidate(); toast(n ? `${n} animation${n > 1 ? 's' : ''} retargeted onto “${tgt.name}”` : 'No animation was found in those files', n ? '' : 'warn'); return n;
}
