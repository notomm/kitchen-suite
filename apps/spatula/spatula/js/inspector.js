// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Inspector: the selected node's properties (Godot names), each with a key button like Godot's,
// the selected keys (time, value, easing) when you click keys in the timeline, and the project when nothing is selected.
// Animated properties are tinted with the accent colour; a filled key button means "there is a key at the playhead".
import { $, $$, esc, toast, menu, ask, SET, fileDialog } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, obj, selected, objectPath, is2D, GODOT_TYPE, checkpoint, markDirty, renameObject, currentAnim, trackById, anims, BLOBS, FLAGS3D } from './core/doc.js';
import { quatToEuler, eulerToQuat, findKey, EASES, TRACK_TYPES, sortKeys, coerce } from './core/anim.js';
import { propsOf, propDef, effectiveValue, writeValue, insertKey, findTrack, hasKeyNow, REST, swapOptions } from './edit.js';
import * as F from './faces.js';
import { NATIVE } from './bridge.js';
import { selectedKeyObjects } from './timeline.js';
import { PLUGINS } from './plugins.js';
import * as R2 from './rig2d.js';
import { spriteImage, refreshSprite, VP, invalidate, renamePaths } from './viewport.js';
const APPLYX = {}; import('./io/models.js').then(m => { APPLYX.transformed = m.transformed; APPLYX.apply = m.applyTransform; });

let el = null, editing = false;
export function initInspector(host) {
  el = host; el.classList.add('insp');
  let pend = 0; const re = () => { if (editing || pend) return; pend = requestAnimationFrame(() => { pend = 0; render(); }); };
  on('select', re); on('change', re); on('time', re); on('props', re); on('keysel', re); on('instance', re); on('keys', re);
  render();
}
const num = (v, d = 3) => Number.isFinite(+v) ? +(+v).toFixed(d) : 0;
const vfmt = (v) => Array.isArray(v) ? '(' + v.map(x => num(x, 3)).join(', ') + ')' : typeof v === 'number' ? String(num(v, 4)) : String(v);

export function render() {
  if (!el || !P.doc) return; const ks = selectedKeyObjects(); let h = '';
  if (ks.length) h += keySection(ks);
  const o = selected();
  if (o) h += nodeSection(o, P.sel.inner || ''); else if (!ks.length) h += projectSection();
  h += PLUGINS.panels.map((p, i) => `<div class="sect sm" title="From the plug-in ${esc(p.plugin)}">${ic('puzzle', 12)} ${esc(p.title)}</div><div class="plg" data-plg="${i}"></div>`).join('');
  el.innerHTML = h; wire(o, ks);
  $$('[data-plg]', el).forEach(d => { try { PLUGINS.panels[+d.dataset.plg].render(d, P.sel); } catch (e) { d.textContent = 'Plug-in error: ' + e.message; } });
}
// ---------------------------------------------------------------- the selected keys
function keySection(ks) {
  const one = ks.length === 1 ? ks[0] : null; const tr = one?.tr, k = one?.k;
  let h = `<div class="sect" data-doc="keys">${ic('key-round', 13)} ${ks.length === 1 ? 'Key' : ks.length + ' keys'}<span class="spacer"></span><button class="ghost icb" data-kdel title="Delete the selected keys (Del)">${ic('trash-2', 13)}</button></div>`;
  if (one) {
    h += `<div class="hint">${esc(TRACK_TYPES[tr.type].label)} · <code>${esc(tr.path)}</code></div><div class="props">`;
    h += `<label class="prop"><span>Time</span><input type="number" step="0.01" min="0" data-k="t" value="${num(k.t, 4)}"></label>`;
    if ('v' in k && tr.type !== 'bezier') h += valueEditor('kv', tr.vt, k.v);
    if (tr.type === 'bezier') h += `<label class="prop"><span>Value</span><input type="number" step="0.01" data-k="v" value="${num(k.v, 4)}"></label>
      <label class="prop"><span>In handle</span><span class="vec"><input type="number" step="0.01" data-h="in0" value="${num(k.in[0])}"><input type="number" step="0.01" data-h="in1" value="${num(k.in[1])}"></span></label>
      <label class="prop"><span>Out handle</span><span class="vec"><input type="number" step="0.01" data-h="out0" value="${num(k.out[0])}"><input type="number" step="0.01" data-h="out1" value="${num(k.out[1])}"></span></label>
      <label class="prop"><span>Handle mode</span><select data-k="mode">${['free', 'balanced', 'mirrored'].map(m => `<option ${k.mode === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>`;
    if (tr.type === 'method') h += `<label class="prop"><span>Method</span><input data-k="method" value="${esc(k.method || '')}"></label><label class="prop"><span>Arguments</span><input data-k="args" value="${esc(JSON.stringify(k.args || []))}" title="A JSON list, e.g. [1, &quot;hit&quot;, true]"></label>`;
    if (tr.type === 'audio') { const aud = Object.entries(P.doc.assets).filter(([, a]) => a.kind === 'audio');
      h += `<label class="prop"><span>Stream</span><select data-k="stream"><option value="">(none)</option>${aud.map(([id, a]) => `<option value="${id}" ${k.stream === id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <label class="prop"><span>Start offset</span><input type="number" step="0.01" min="0" data-k="start" value="${num(k.start || 0)}"></label><label class="prop"><span>End offset</span><input type="number" step="0.01" min="0" data-k="end" value="${num(k.end || 0)}"></label>`; }
    if (tr.type === 'animation') h += `<label class="prop"><span>Animation</span><select data-k="anim"><option value="[stop]">[stop]</option>${anims().filter(a => !a.cutscene).map(a => `<option ${k.anim === a.name ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label class="prop" title="Cross-fade from the clip before over this many seconds (Godot: play(clip, blend)); 0 = a hard switch"><span>Blend</span><input type="number" min="0" step="0.05" data-k="blend" value="${num(k.blend || 0, 3)}"> <em>s</em></label>`;
    h += '</div>';
  }
  if (ks.some(o => 'e' in o.k)) { const e = one ? one.k.e ?? 1 : ks[0].k.e ?? 1;
    h += `<div class="props"><label class="prop" data-doc="easing" title="Godot's transition: how the value moves from this key to the next. 1 = linear, 2 = ease in, 0.5 = ease out, -2 = ease in-out, 0 = hold."><span>Easing</span><input type="number" step="0.1" data-ease value="${num(e)}"></label></div>
      <div class="eases">${EASES.map(([v, l]) => `<button data-ep="${v}" class="${Math.abs((e) - v) < 1e-6 ? 'on' : ''}" title="${l} (${v})">${easeSvg(v)}<span>${l}</span></button>`).join('')}</div>`; }
  return h;
}
function easeSvg(c) { const pts = []; for (let i = 0; i <= 16; i++) { const x = i / 16; let y; if (c > 0) y = c < 1 ? 1 - Math.pow(1 - x, 1 / c) : Math.pow(x, c); else if (c < 0) y = x < 0.5 ? Math.pow(x * 2, -c) * 0.5 : (1 - Math.pow(1 - (x - 0.5) * 2, -c)) * 0.5 + 0.5; else y = 0; pts.push(`${(x * 22 + 1).toFixed(1)},${(23 - y * 22).toFixed(1)}`); }
  return `<svg width="24" height="24" viewBox="0 0 24 24"><polyline points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`; }

// ---------------------------------------------------------------- the selected node
/** a 2D actor placed in the 3D scene, on the actor and on its anchor (the Sprite3D in Godot): its flags, right here */
const in3dActor = (o) => o.in3d ? o : P.doc.objects.find(x => x.in3d?.anchor === o.id) || null;
function in3dSection(o, inner) {
  const a = !inner && in3dActor(o); if (!a) return ''; const f = { ...FLAGS3D, ...a.in3d }, sel = (k, opts) => `<select data-f3="${k}">${opts.map(([v, l]) => `<option value="${v}" ${f[k] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`, chk = (k, l, t) => `<label class="chk" title="${t}"><input type="checkbox" data-f3="${k}" ${f[k] ? 'checked' : ''}> ${l}</label>`;
  return `<div class="sect sm" data-doc="director-3dflags">${ic('box', 13)} Sprite3D (in the 3D scene)<span class="spacer"></span><button class="ghost icb" data-f3copy title="Copy these flags (paste them on other 2D actors: right-click ▸ Paste 3D flags)">${ic('clipboard-copy', 12)}</button></div>
    <div class="hint">${o === a ? `On its anchor “${esc(P.doc.objects.find(x => x.id === a.in3d.anchor)?.name || '?')}” in 3D` : `Shows the 2D actor “${esc(a.name)}”`}.</div><div class="props">
    <label class="prop"><span>Billboard</span>${sel('billboard', [['off', 'Disabled'], ['on', 'Enabled'], ['y', 'Y-Billboard']])}</label>
    <label class="prop"><span>Alpha cut</span>${sel('alpha_cut', [['off', 'Disabled'], ['discard', 'Discard'], ['prepass', 'Opaque Pre-Pass'], ['hash', 'Alpha Hash']])}</label>
    <label class="prop"><span>Filter</span>${sel('texture_filter', [['linear', 'Linear'], ['nearest', 'Nearest']])}</label>
    <label class="prop"><span>Pixel size</span><input type="number" min="0.0001" step="0.0005" data-f3="pixel_size" value="${f.pixel_size}"></label>
    <label class="prop"><span>Render priority</span><input type="number" step="1" data-f3="render_priority" value="${f.render_priority}"></label></div>
    <div class="row wrap">${chk('double_sided', 'Double sided', 'Visible from behind too')}${chk('no_depth_test', 'No depth test', 'Drawn over everything')}${chk('fixed_size', 'Fixed size', 'The same size on screen at any distance')}${chk('shaded', 'Shaded', 'Lit by the scene lights (in Godot; the viewport shows it unlit)')}${chk('cast_shadow', 'Cast shadow', 'In Godot')}</div>`;
}
function nodeSection(o, inner) {
  const t = { obj: o, inner }; const ent = inner ? REST.get(o, inner) : null;
  const kind = inner ? (ent?.kind === 'bone2d' ? 'Bone2D' : ent?.kind === 'bone' ? 'Bone' : ent?.kind === 'mesh' ? 'MeshInstance3D' : ent?.kind === 'skeleton' ? 'Skeleton3D' : 'Node3D') : GODOT_TYPE[o.type];
  let h = `<div class="sect" data-doc="inspector">${ic(inner ? (ent?.kind === 'bone' || ent?.kind === 'bone2d' ? 'bone' : 'box') : is2D(o) ? (o.type === 'sprite' ? 'image' : 'circle-dot') : o.type === 'model' ? 'box' : 'axis-3d', 14)} ${esc(kind)}</div>`;
  if (!inner) h += `<label class="prop"><span>Name</span><input data-name value="${esc(o.name)}" title="The node's name: animation tracks use it in their path (they follow when you rename)"></label>`;
  else h += `<div class="hint"><code>${esc(objectPath(o) + '/' + inner)}</code>${ent ? '' : ' · not loaded'}</div>`;
  if (!inner && o.type === 'model') { const a = P.doc.assets[o.asset]; h += `<div class="hint">${ic('package', 12)} ${esc(a?.name || 'missing file')}${o.piece ? ' · Whisk piece' : ''}</div>`; }
  if (!inner && o.type === 'sprite') { const a = P.doc.assets[o.asset]; h += `<div class="hint">${ic('image', 12)} ${esc(a?.name || 'missing picture')} ${a?.meta?.w ? `· ${a.meta.w}×${a.meta.h} px` : ''}</div>`; }
  h += rigSection(o, inner, ent) + facesSection(o, inner, ent) + followSection(o, inner) + in3dSection(o, inner);
  const props = propsOf(t); if (!props.length) return h + `<div class="hint">${ent?.kind === 'skeleton' && is2D(o) ? 'Skeleton2D holds the bones of this puppet: select a bone (click it in the viewport) to pose and key it.' : ent?.kind === 'skeleton' ? 'The skeleton holds the bones: select a bone (in the Scene panel, or double-click it in the viewport) to pose and key it.' : 'Nothing to animate here.'}</div>`;
  const anim = currentAnim();
  h += `<div class="sect sm">${is2D(o) && !inner ? 'Transform 2D · CanvasItem' : 'Transform'}<span class="spacer"></span>${is2D(o) && props.includes('scale') ? `<button class="ghost icb" data-flip="0" title="Flip X: mirror left ↔ right (scale X × −1, like Godot; keyed if scale is animated)" data-doc="flip-2d">${ic('flip-horizontal-2', 13)} Flip X</button><button class="ghost icb" data-flip="1" title="Flip Y: mirror up ↕ down (scale Y × −1)" data-doc="flip-2d">${ic('flip-vertical-2', 13)} Flip Y</button>` : ''}${o.type === 'model' && !inner && APPLYX.transformed?.(o) ? `<button class="ghost icb" data-applyx data-doc="apply-transform" title="Make the model's rotation and scale part of the mesh itself (its new rest: rotation 0, scale 1). Do it before rigging, so the skeleton faces the way the model does">${ic('check-check', 13)} Apply</button>` : ''}<button class="ghost icb" data-keyall title="Insert keys for position, rotation and scale at the playhead (K)">${ic('key-round', 13)} Key all</button></div><div class="props">`;
  let blends = false;
  for (const p of props) {
    if (p.startsWith('blend:') && !blends) { blends = true; h += `</div><div class="sect sm" data-doc="blend-shapes">Blend shapes</div><div class="props">`; }
    const d = propDef(t, p); if (!d) continue; const tr = findTrack(anim, t, p), v = effectiveValue(t, p);
    const kb = `<button class="kbtn ${tr ? 'anim' : ''} ${hasKeyNow(tr) ? 'keyed' : ''}" data-key="${esc(p)}" title="${tr ? (hasKeyNow(tr) ? 'Key at the playhead: click to update it with the current value' : 'Animated: click to add a key at the playhead') : 'Insert a key: creates the track in the current animation'}${anim ? '' : ' (make an animation first)'}">${ic('key-round', 12)}</button>`;
    h += `<div class="prop ${tr ? 'animated' : ''} ${d.adv ? 'adv' : ''}" data-p="${esc(p)}"><span class="pl" title="Drag left/right to change the value">${esc(d.label)}</span>${editorFor(p, d, v, t)}${kb}</div>`;
  }
  h += '</div>';
  if (anim && props.some(p => findTrack(anim, t, p))) h += `<div class="hint">${ic('info', 12)} Tinted properties are animated in “${esc(anim.name)}”: changing them writes a key at the playhead.</div>`;
  return h;
}
function editorFor(p, d, v, t) {
  if (p === 'expression') return `<span class="vec"><select data-s title="Which expression shows (one at a time)">${swapOptions(t).map(x => `<option value="${esc(x.value)}" ${x.value === v ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></span>`;
  if (d.vt === 'quat') { const e = quatToEuler(v || [0, 0, 0, 1]); return `<span class="vec">${e.map((x, i) => `<input type="number" step="1" data-c="${i}" value="${num(x, 2)}" title="${'XYZ'[i]} rotation in degrees">`).join('')}</span>`; }
  if (d.vt === 'vec2' || d.vt === 'vec3') return `<span class="vec">${(v || []).map((x, i) => `<input type="number" step="${d.unit === 'px' ? 1 : 0.01}" data-c="${i}" value="${num(x, 4)}" title="${'XYZ'[i]}">`).join('')}</span>`;
  if (d.vt === 'color') { const c = v || [1, 1, 1, 1]; const hex = '#' + c.slice(0, 3).map(x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
    return `<span class="vec"><input type="color" data-col value="${hex}"><input type="number" min="0" max="1" step="0.05" data-c="3" value="${num(c[3], 3)}" title="Alpha (see-through)"></span>`; }
  if (d.vt === 'bool') return `<span class="vec"><input type="checkbox" data-b ${v ? 'checked' : ''}></span>`;
  if (d.vt === 'int') return `<span class="vec"><input type="number" step="1" data-n value="${Math.round(v || 0)}"></span>`;
  if (p.startsWith('blend:')) return `<span class="vec"><input type="range" min="0" max="1" step="0.01" data-n value="${num(v, 3)}"><em>${num(v, 2)}</em></span>`;
  const shown = d.deg ? (v || 0) * 180 / Math.PI : v; return `<span class="vec"><input type="number" step="${d.deg ? 1 : 0.01}" data-n value="${num(shown, 3)}"></span>`;
}
function valueEditor(key, vt, v) {
  if (vt === 'quat') { const e = quatToEuler(v); return `<label class="prop"><span>Value (°)</span><span class="vec">${e.map((x, i) => `<input type="number" step="1" data-kq="${i}" value="${num(x, 2)}">`).join('')}</span></label>`; }
  if (Array.isArray(v)) return `<label class="prop"><span>Value</span><span class="vec">${v.map((x, i) => `<input type="number" step="0.01" data-kc="${i}" value="${num(x, 4)}">`).join('')}</span></label>`;
  if (vt === 'bool') return `<label class="prop"><span>Value</span><span class="vec"><input type="checkbox" data-kb ${v ? 'checked' : ''}></span></label>`;
  return `<label class="prop"><span>Value</span><input ${vt === 'string' ? '' : 'type="number" step="0.01"'} data-k="v" value="${esc(typeof v === 'number' ? num(v, 4) : v)}"></label>`;
}
// ---------------------------------------------------------------- follow a bone: a node inside a 2D puppet moves with one of its bones
function followSection(o, inner) {
  const par = !inner && is2D(o) && o.parent ? obj(o.parent) : null; if (!par?.rig?.bones?.length) return '';
  return `<div class="sect sm" data-doc="follow-bone">${ic('bone', 13)} Follow a bone</div><label class="prop" title="Moves with this bone of ${esc(par.name)} (Godot: a RemoteTransform2D under the Bone2D). Its own transform is its place relative to the bone's rest pose."><span>Bone</span><span class="vec"><select data-follow><option value="">(none)</option>${par.rig.bones.map(b => `<option ${o.follow === b.name ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></span></label>`;
}
function wireFollow(o) { const sel = $('[data-follow]', el); if (sel) sel.onchange = () => commit('Follow a bone', () => { if (sel.value) o.follow = sel.value; else delete o.follow; emit('objects'); }); }
// ---------------------------------------------------------------- facial elements: swap group (2D node) / face plane (mesh in a model)
function facesSection(o, inner, ent) {
  if (!inner && is2D(o)) {
    const n = P.doc.objects.filter(c => c.parent === o.id).length; if (!o.swap && (n < 2 || o.type !== 'node2d')) return '';   // offered on groups (Node2D)
    return `<div class="sect sm" data-doc="expressions">${ic('smile', 13)} Facial elements</div><label class="chk" title="Its children are expressions: only one shows at a time, picked with Expression (keyable)"><input type="checkbox" data-swap ${o.swap ? 'checked' : ''}> Swap group</label>`
      + (o.swap ? `<div class="hint">${n} expression${n === 1 ? '' : 's'}: the children of ${esc(o.name)}. Pick one with <b>Expression</b> below, and key it to swap faces over time.</div>` : '');
  }
  if (!inner || o.type !== 'model' || ent?.kind !== 'mesh') return '';
  const slot = o.faces?.[inner];
  let h = `<div class="sect sm" data-doc="expressions">${ic('smile', 13)} Face plane</div>`;
  if (!slot) return h + `<div class="hint">A face plane swaps this mesh's picture: one picture per expression, picked with <b>Expression</b> (keyable).</div><div class="row"><button data-face-make>${ic('smile-plus', 13)} Make it a face plane</button></div>`;
  h += `<div class="faceopts">${slot.options.map((x, i) => `<div class="row faceopt"><img data-fimg="${esc(x.asset)}" alt=""><input data-fname="${i}" value="${esc(x.name)}" title="The expression's name (its keys follow)"><button class="ghost icb" data-fdel="${i}" title="Remove this expression">${ic('x', 12)}</button></div>`).join('')}</div>`;
  return h + `<div class="row"><button data-face-add>${ic('image-plus', 13)} Add pictures…</button></div>`;
}
function wireFaces(o) {
  const t = { obj: o, inner: P.sel?.inner || '' };
  const sw = $('[data-swap]', el); if (sw) sw.onchange = () => { try { commit(sw.checked ? 'Make a swap group' : 'Stop the swap group', () => F.makeSwapGroup(o, sw.checked)); emit('objects'); } catch (e) { sw.checked = false; toast(e.message, 'warn'); } };
  const pick = async () => { const f = await fileDialog({ mode: 'open', multi: true, title: 'Expression pictures', filters: [['Pictures', ['png', 'webp', 'jpg', 'jpeg']]] }); if (f.cancel || f.unsupported) return null;
    const files = []; if (f.files) for (const x of f.files) files.push({ name: x.name, bytes: new Uint8Array(await x.arrayBuffer()) }); else for (const p of f.paths) files.push({ name: p.split(/[\\/]/).pop(), bytes: await NATIVE.readFile(p) }); return files; };
  const mk = $('[data-face-make]', el); if (mk) mk.onclick = async () => { checkpoint('Make a face plane'); try { await F.makeFacePlane(o, t.inner); markDirty('objects'); emit('props'); } catch (e) {
    if (!/no picture/.test(e.message)) return toast(e.message, 'warn'); const files = await pick(); if (!files?.length) return; try { await F.makeFacePlane(o, t.inner, { pictures: files }); markDirty('objects'); emit('props'); } catch (e2) { toast(e2.message, 'warn'); } } };
  const ad = $('[data-face-add]', el); if (ad) ad.onclick = async () => { const files = await pick(); if (!files?.length) return; checkpoint('Add expressions'); await F.addFacePictures(o, t.inner, files); markDirty('objects'); emit('props'); };
  const slot = o.faces?.[t.inner];
  $$('[data-fname]', el).forEach(i => i.onchange = () => commit('Rename an expression', () => { i.value = F.renameFaceOption(o, t.inner, slot.options[+i.dataset.fname].name, i.value); emit('keys'); }));
  $$('[data-fdel]', el).forEach(b => b.onclick = () => commit('Remove an expression', () => { F.removeFaceOption(o, t.inner, slot.options[+b.dataset.fdel].name); emit('keys'); }));
  $$('[data-fimg]', el).forEach(img => { const bytes = BLOBS.get(img.dataset.fimg); if (bytes) img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/png' })); img.onload = () => URL.revokeObjectURL(img.src); });
}
// ---------------------------------------------------------------- 2D puppet (mesh + bones), for a Sprite2D and its Bone2D nodes
function rigSection(o, inner, ent) {
  if (o.type !== 'sprite') return '';
  if (inner && ent?.kind === 'bone2d') { const rig = o.rig, b = rig.bones.find(x => x.id === ent.boneId); if (!b) return ''; const par = b.parent && rig.bones.find(x => x.id === b.parent);
    return `<div class="sect sm" data-doc="rig-2d">${ic('bone', 13)} Bone (rest pose)</div><div class="props">
      <label class="prop"><span>Name</span><input data-rb="name" value="${esc(b.name)}" title="The Bone2D's name: tracks follow when you rename it"></label>
      <label class="prop"><span>Length</span><input type="number" min="2" step="1" data-rb="length" value="${num(b.length, 1)}"></label>
      <label class="prop adv"><span>Rest angle</span><input type="number" step="1" data-rb="rot" value="${num(b.rotation * 180 / Math.PI, 2)}" title="The bone's rest rotation in degrees (Bone tool: drag the tail)"></label></div>
      <div class="hint">${par ? `Child of <b>${esc(par.name)}</b>${b.connected ? ' (connected)' : ''}` : 'Root bone'} · drag the bone to rotate it, drag its tail for IK (Ctrl = the other one).</div>
      <div class="row wrap"><button data-rg="resetpose">${ic('rotate-ccw', 13)} Reset pose</button><button data-rg="delbone" class="danger">${ic('trash-2', 13)} Delete bone</button></div>`; }
  if (inner) return '';
  const m = o.rig?.mesh, nb = o.rig?.bones?.length || 0;
  if (!m) return `<div class="sect sm" data-doc="rig-2d">${ic('bone', 13)} Puppet</div><div class="hint">Bend this picture with bones, like Blender bones driving After Effects' Puppet Warp: Spatula turns it into a mesh, you draw bones on it, and the picture bends with them.</div>
    <div class="row wrap"><button class="primary" data-rg="make">${ic('grid-2x2', 13)} Make puppet mesh</button><button data-rg="bonetool">${ic('bone', 13)} Bone tool (B)</button></div>`;
  return `<div class="sect sm" data-doc="rig-2d">${ic('bone', 13)} Puppet<span class="spacer"></span><button class="ghost icb" data-rg="bonetool" title="Draw bones on the picture (B)">${ic('bone', 13)} Bone tool</button></div>
    <div class="hint">${m.verts.length / 2} points · ${m.tris.length / 3} triangles · ${nb} bone${nb === 1 ? '' : 's'}</div><div class="props">
    <label class="prop" title="Size of the mesh cells in pixels: smaller = smoother bends, more points"><span>Mesh detail</span><span class="vec"><input type="range" min="3" max="48" step="1" data-rm="cell" value="${m.cell}"><em>${m.cell} px</em></span></label>
    <label class="prop adv" title="Grow the mesh past the edge of the pixels (soft edges, shadows)"><span>Expand</span><span class="vec"><input type="range" min="0" max="10" step="1" data-rm="expand" value="${m.expand}"><em>${m.expand} px</em></span></label>
    <label class="prop" title="How softly the bones blend into each other at the joints"><span>Smooth weights</span><span class="vec"><input type="range" min="0" max="12" step="1" data-rm="smooth" value="${o.rig.smooth ?? 3}"><em>${o.rig.smooth ?? 3}</em></span></label></div>
    <label class="chk"><input type="checkbox" data-rg="auto" ${o.rig.auto !== false ? 'checked' : ''}> <span>Bind weights automatically when bones change</span></label>
    <div class="row wrap"><button data-rg="bind">${ic('magnet', 13)} Bind weights</button><button data-rg="mesh" class="${VP.mesh ? 'on' : ''}">${ic('grid-2x2', 13)} Show mesh</button><button data-rg="weights" class="${VP.weights ? 'on' : ''}" title="Colour the picture by the selected bone's weight (blue = none, red = full)">${ic('flame', 13)} Weights</button><button data-rg="remove" class="danger">${ic('trash-2', 13)} Remove puppet</button></div>`;
}

// ---------------------------------------------------------------- nothing selected: the project
function projectSection() {
  const d = P.doc, cv = d.view?.canvas || [1152, 648];
  return `<div class="sect" data-doc="projects">${ic('folder-open', 14)} Project</div><div class="props">
    <label class="prop"><span>Name</span><input data-pj="name" value="${esc(d.name)}"></label>
    <label class="prop" title="Frames per second: used to show time in frames"><span>FPS</span><input type="number" min="1" step="1" data-pj="fps" value="${d.fps}"></label>
    <label class="prop" title="The game window in the 2D view (Godot's default is 1152 × 648)" data-doc="view-2d"><span>2D window</span><span class="vec"><input type="number" min="16" step="1" data-cv="0" value="${cv[0]}"><input type="number" min="16" step="1" data-cv="1" value="${cv[1]}"></span></label>
    </div><div class="hint">${d.objects.length} node${d.objects.length === 1 ? '' : 's'} · ${d.anims.length} animation${d.anims.length === 1 ? '' : 's'} · ${Object.keys(d.assets).length} file${Object.keys(d.assets).length === 1 ? '' : 's'}</div>
    <div class="hint">${ic('mouse-pointer-click', 12)} Click a node in the viewport or in the Scene panel to see its properties here.</div>`;
}

// ---------------------------------------------------------------- events
function commit(label, fn) { checkpoint(label); fn(); markDirty('props'); emit('props'); }
function wireIn3d(o) { const a = o && in3dActor(o); if (!a) return;
  $$('[data-f3]', el).forEach(i => i.onchange = () => commit('Sprite3D flags', () => { const k = i.dataset.f3; a.in3d[k] = i.type === 'checkbox' ? i.checked : i.type === 'number' ? (k === 'render_priority' ? Math.round(+i.value || 0) : Math.max(0.0001, +i.value || 0.01)) : i.value; markDirty('objects'); }));
  const c = $('[data-f3copy]', el); if (c) c.onclick = async () => (await import('./director.js')).copyFlags(a); }
function wire(o, ks) { wireIn3d(o);
  $$('input,select', el).forEach(i => { i.addEventListener('focus', () => editing = true); i.addEventListener('blur', () => { editing = false; setTimeout(render, 0); }); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); e.stopPropagation(); }); });
  // project
  $$('[data-pj]', el).forEach(i => i.onchange = () => commit('Project', () => { if (i.dataset.pj === 'name') P.doc.name = i.value.trim() || 'Untitled'; else P.doc.fps = Math.max(1, Math.round(+i.value || 30)); emit('title'); }));
  $$('[data-cv]', el).forEach(i => i.onchange = () => commit('2D window', () => { const c = (P.doc.view.canvas ||= [1152, 648]); c[+i.dataset.cv] = Math.max(16, Math.round(+i.value || 16)); emit('view'); }));
  // keys
  if (ks.length) {
    const one = ks.length === 1 ? ks[0] : null;
    $('[data-kdel]', el).onclick = () => emit('delete-keys');
    $$('[data-k]', el).forEach(i => i.onchange = () => commit('Edit key', () => { const k = one.k, f = i.dataset.k;
      if (f === 't') { k.t = Math.max(0, +i.value || 0); sortKeys(one.tr); P.selKeys = [{ track: one.tr.id, t: k.t }]; }
      else if (f === 'v') k.v = one.tr.vt === 'string' ? i.value : +i.value || 0; else if (f === 'args') { try { const a = JSON.parse(i.value); k.args = Array.isArray(a) ? a : [a]; } catch { toast('Arguments must be a JSON list, like [1, "hit"]', 'warn'); } }
      else if (f === 'start' || f === 'end') k[f] = Math.max(0, +i.value || 0); else if (f === 'blend') { const b = Math.max(0, +i.value || 0); if (b) k.blend = b; else delete k.blend; } else k[f] = i.value; emit('keys'); }));
    $$('[data-kc]', el).forEach(i => i.onchange = () => commit('Edit key', () => { one.k.v[+i.dataset.kc] = +i.value || 0; emit('keys'); }));
    $$('[data-kq]', el).forEach(i => i.onchange = () => commit('Edit key', () => { const e = quatToEuler(one.k.v); e[+i.dataset.kq] = +i.value || 0; one.k.v = eulerToQuat(e); emit('keys'); }));
    $$('[data-kb]', el).forEach(i => i.onchange = () => commit('Edit key', () => { one.k.v = i.checked; emit('keys'); }));
    $$('[data-h]', el).forEach(i => i.onchange = () => commit('Bezier handle', () => { const [hh, c] = [i.dataset.h.slice(0, -1), +i.dataset.h.slice(-1)]; one.k[hh][c] = hh === 'in' && c === 0 ? Math.min(0, +i.value || 0) : hh === 'out' && c === 0 ? Math.max(0, +i.value || 0) : +i.value || 0; emit('keys'); }));
    const ease = $('[data-ease]', el); if (ease) ease.onchange = () => commit('Easing', () => ks.forEach(x => { if ('e' in x.k) x.k.e = +ease.value; }));
    $$('[data-ep]', el).forEach(b => b.onclick = () => commit('Easing', () => ks.forEach(x => { if ('e' in x.k) x.k.e = +b.dataset.ep; })));
  }
  if (!o) return; const t = { obj: o, inner: P.sel.inner || '' };
  wireRig(o, t.inner); wireFaces(o); wireFollow(o);
  const nm = $('[data-name]', el); if (nm) nm.onchange = () => commit('Rename', () => renameObject(o, nm.value));
  const ka = $('[data-keyall]', el); if (ka) ka.onclick = () => emit('insert-keys');
  const ax = $('[data-applyx]', el); if (ax) ax.onclick = () => { checkpoint('Apply rotation & scale'); try { APPLYX.apply(o); markDirty('objects'); emit('props'); toast(`${o.name}: rotation and scale applied (its new rest)`); } catch (err) { toast(err.message, 'warn'); } };
  $$('[data-flip]', el).forEach(b => b.onclick = () => { const i = +b.dataset.flip; commit(i ? 'Flip Y' : 'Flip X', () => { const v = [...effectiveValue(t, 'scale')]; v[i] = -v[i]; if (writeValue(t, 'scale', v) === 'key') emit('keys'); }); });
  $$('.prop[data-p]', el).forEach(row => {
    const p = row.dataset.p, d = propDef(t, p);
    const read = () => {
      if (d.vt === 'quat') return eulerToQuat($$('[data-c]', row).map(i => +i.value || 0));
      if (d.vt === 'vec2' || d.vt === 'vec3') return $$('[data-c]', row).map(i => +i.value || 0);
      if (d.vt === 'color') { const hx = $('[data-col]', row).value; return [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16) / 255).concat(+$('[data-c]', row).value); }
      if (d.vt === 'bool') return $('[data-b]', row).checked;
      if (d.vt === 'string') return $('[data-s]', row).value;
      const v = +$('[data-n]', row).value || 0; return d.deg ? v * Math.PI / 180 : v;
    };
    const put = () => { const how = writeValue(t, p, read()); if (how === 'key') emit('keys'); };
    $$('input,select', row).forEach(i => { i.onchange = () => commit(d.label, put); if (i.type === 'range' || i.type === 'color') i.oninput = () => { if (!i._cp) { checkpoint(d.label); i._cp = 1; } put(); markDirty('props'); const em = i.nextElementSibling; if (em?.tagName === 'EM') em.textContent = (+i.value).toFixed(2); }; });
    $('[data-key]', row).onclick = () => { if (!currentAnim()) return toast('Make an animation first (Animation panel › Animation ▾ › New)', 'warn'); commit('Insert key', () => insertKey(t, p)); emit('keys'); };
    $('[data-key]', row).oncontextmenu = (e) => { e.preventDefault(); const tr = findTrack(currentAnim(), t, p); if (!tr) return;
      menu(e, [['Remove the key at the playhead', () => commit('Remove key', () => { const i = findKey(tr, P.time, 1e-3); if (i >= 0) tr.keys.splice(i, 1); emit('keys'); }), '', !hasKeyNow(tr), false, 'trash-2'],
        ['Remove the whole track', () => commit('Remove track', () => { const a = currentAnim(); a.tracks = a.tracks.filter(x => x !== tr); }), '', false, false, 'x']]); };
    // drag a label to scrub the value, like Blender and After Effects
    const lab = $('.pl', row); if (lab && !['bool', 'color'].includes(d.vt) && !p.startsWith('blend:')) lab.onpointerdown = (e) => {
      const inputs = $$('input[type=number]', row); if (!inputs.length) return; e.preventDefault(); lab.setPointerCapture(e.pointerId); const x0 = e.clientX, start = inputs.map(i => +i.value || 0); let moved = false;
      const stepv = d.unit === 'px' ? 1 : d.vt === 'quat' || d.deg ? 0.5 : 0.01;
      lab.onpointermove = (ev) => { const dx = ev.clientX - x0; if (!moved && Math.abs(dx) < 3) return; if (!moved) { checkpoint(d.label); moved = true; editing = true; } inputs.forEach((i, k) => i.value = +(start[k] + dx * stepv * (ev.shiftKey ? 0.1 : 1)).toFixed(4)); put(); markDirty('props'); };
      lab.onpointerup = () => { lab.onpointermove = null; lab.onpointerup = null; editing = false; if (moved) { emit('props'); render(); } };
    };
  });
}

function wireRig(o, inner) {
  const rig = o.rig, img = () => spriteImage(o);
  const remesh = (cell, expand) => { const im = img(); if (!im) return toast('The picture is still loading', 'warn'); R2.makePuppet(o, im, cell, expand); refreshSprite(o); };
  $$('[data-rg]', el).forEach(b => { const k = b.dataset.rg; (b.type === 'checkbox' ? (f) => b.onchange = f : (f) => b.onclick = f)(() => {
    if (k === 'make') commit('Make puppet mesh', () => remesh());
    if (k === 'bonetool') emit('set-tool', 'bone');
    if (k === 'bind') commit('Bind weights', () => R2.bindWeights(o));
    if (k === 'auto') commit('Auto weights', () => { rig.auto = b.checked; if (b.checked) R2.bindWeights(o); });
    if (k === 'mesh') { VP.mesh = !VP.mesh; invalidate(); render(); }
    if (k === 'weights') { VP.weights = !VP.weights; invalidate(); render(); if (VP.weights && !inner) toast('Select a bone to see its weights'); }
    if (k === 'remove') commit('Remove puppet', () => { delete o.rig; if (o.nodes) for (const key of Object.keys(o.nodes)) if (key.startsWith(R2.SKEL)) delete o.nodes[key]; refreshSprite(o); });
    if (k === 'resetpose') commit('Reset pose', () => { if (o.nodes) delete o.nodes[inner]; });
    if (k === 'delbone') { const b2 = R2.boneByPath(rig, inner); if (!b2) return; commit('Delete bone', () => { const before = R2.allBonePaths(rig); const path = before.get(b2.id); R2.deleteBone(o, b2); renamePaths(o, before);
      const base = objectPath(o) + '/' + path; for (const a of P.doc.anims) a.tracks = a.tracks.filter(tr => !(tr.path === base || tr.path.startsWith(base + ':'))); P.sel.inner = ''; emit('select'); }); }
  }); });
  $$('[data-rm]', el).forEach(i => { i.oninput = () => { const em = i.nextElementSibling; if (em) em.textContent = i.value + (i.dataset.rm === 'smooth' ? '' : ' px'); };
    i.onchange = () => commit('Puppet mesh', () => { if (i.dataset.rm === 'smooth') { rig.smooth = +i.value; R2.bindWeights(o); } else remesh(i.dataset.rm === 'cell' ? +i.value : rig.mesh.cell, i.dataset.rm === 'expand' ? +i.value : rig.mesh.expand); }); });
  $$('[data-rb]', el).forEach(i => i.onchange = () => { const b = R2.boneByPath(rig, inner); if (!b) return; commit('Edit bone', () => { const before = R2.allBonePaths(rig);
    if (i.dataset.rb === 'name') { const was = b.name; b.name = R2.uniqueBoneName({ bones: rig.bones.filter(x => x !== b) }, i.value.trim() || b.name); for (const c of P.doc.objects) if (c.parent === o.id && c.follow === was) c.follow = b.name; }
    if (i.dataset.rb === 'length') { b.length = Math.max(2, +i.value || b.length); for (const c of rig.bones) if (c.parent === b.id && c.connected) c.position = [b.length, 0]; }
    if (i.dataset.rb === 'rot') b.rotation = (+i.value || 0) * Math.PI / 180;
    if (rig.auto !== false) R2.bindWeights(o); renamePaths(o, before); P.sel.inner = R2.bonePath(rig, b); }); });
}
