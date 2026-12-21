// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Face panel (a dockable panel like Inspector or Rig: Window ▸ Face, drag its tab anywhere): big sliders for the selected
// character's face (mood, mouth, eyes, brows) that make a whole pose; left and right eyes, brows and mouth corners can be
// linked. Key pose writes it at the playhead; with Auto-key on, every change keys. Without a character with face controls it
// just says so. It is added next to the Rig panel the first time a character gets (or is selected with) face controls.
import { $, $$, esc, toast, SET, setSetting } from './ui.js';
import { ic } from './icons.js';
import { P, on, obj, selected, checkpoint, currentAnim } from './core/doc.js';
import * as LY from './layout.js';
import { faceInfo, setFace, PRESETS } from './face.js';

// sliders: [id, label, min, max, group, linked pair]
const M = [
  ['anger', 'Angry', 0, 1, 'Mood'], ['joy', 'Happy', 0, 1, 'Mood'], ['sad', 'Sad', 0, 1, 'Mood'], ['surprise', 'Surprised', 0, 1, 'Mood'],
  ['open', 'Mouth open', 0, 1, 'Mouth'], ['cornerL', 'Smile ↔ frown L', -1, 1, 'Mouth', 'corners'], ['cornerR', 'Smile ↔ frown R', -1, 1, 'Mouth', 'corners'],
  ['shape', 'Pucker ↔ wide', -1, 1, 'Mouth'], ['side', 'Jaw right ↔ left', -1, 1, 'Mouth'],
  ['eyeL', 'Left eye closed ↔ wide', -1, 1, 'Eyes', 'eyes'], ['eyeR', 'Right eye closed ↔ wide', -1, 1, 'Eyes', 'eyes'], ['lookH', 'Look right ↔ left', -1, 1, 'Eyes'], ['lookV', 'Look down ↔ up', -1, 1, 'Eyes'],
  ['browL', 'Left brow down ↔ up', -1, 1, 'Brows', 'brows'], ['browR', 'Right brow down ↔ up', -1, 1, 'Brows', 'brows'], ['inner', 'Worried (inner up)', 0, 1, 'Brows']];
const PAIR = { corners: ['cornerL', 'cornerR', 'Smile ↔ frown'], eyes: ['eyeL', 'eyeR', 'Eyes closed ↔ wide'], brows: ['browL', 'browR', 'Brows down ↔ up'] };
/** the slider values → a face state (the 52 ARKit controls, 0–1) */
export function macroState(m) {
  const st = {}, add = (k, v) => { if (v > 0) st[k] = Math.min(1, (st[k] || 0) + v); }, g = (k) => +m[k] || 0;
  for (const [k, p] of [['anger', 'Angry'], ['joy', 'Smile'], ['sad', 'Sad'], ['surprise', 'Surprised']]) if (g(k)) for (const [s, w] of Object.entries(PRESETS.find(x => x.name === p).k)) add(s, w * g(k));
  add('jawOpen', g('open')); add('jawLeft', g('side')); add('jawRight', -g('side'));
  add('mouthStretchLeft', g('shape')); add('mouthStretchRight', g('shape')); add('mouthPucker', -g('shape')); add('mouthFunnel', -0.4 * g('shape'));
  for (const [S, c, e, b] of [['Left', 'cornerL', 'eyeL', 'browL'], ['Right', 'cornerR', 'eyeR', 'browR']]) {
    add('mouthSmile' + S, g(c)); add('cheekSquint' + S, 0.4 * g(c)); add('mouthFrown' + S, -g(c));
    add('eyeBlink' + S, -g(e)); add('eyeWide' + S, g(e)); add('browOuterUp' + S, g(b)); add('browInnerUp', 0.25 * g(b)); add('browDown' + S, -g(b)); }
  add('eyeLookOutLeft', g('lookH')); add('eyeLookInRight', g('lookH')); add('eyeLookInLeft', -g('lookH')); add('eyeLookOutRight', -g('lookH'));
  for (const S of ['Left', 'Right']) { add('eyeLookUp' + S, g('lookV')); add('eyeLookDown' + S, -g('lookV')); }
  add('browInnerUp', g('inner'));
  return st;
}

let W = null, OID = null, SIG = '';
const target = () => { let o = selected(); while (o?.parent && obj(o.parent)) o = obj(o.parent); return o?.type === 'model' && faceInfo(o).mode !== 'none' ? o : null; };
const anyFace = () => (P.doc?.objects || []).some(o => o.type === 'model' && !o.parent && faceInfo(o).mode !== 'none');
const SHOWN = new Set();
/** put the Face panel in the layout (next to Rig) and bring it to the front */
export const showFacePanel = () => LY.showPanel('face', true);
export function initFacePanel(el) { W = el; const re = () => sync(); for (const ev of ['select', 'instance', 'change', 'solo']) on(ev, re); on('keys', () => OID && refresh(obj(OID))); sync(); }
function sync() {
  if (!W) return; const o = target();
  // the first time a character with a face is selected (or gets its face rig), the panel joins the layout by itself
  if (o && !SHOWN.has(o.id)) { SHOWN.add(o.id); if (!LY.visiblePanels?.().includes('face')) setTimeout(showFacePanel, 0); }
  if (!o) { OID = null; const msg = anyFace() ? 'Select a character with a facial rig to use the Face panel.' : 'No character in the scene has a facial rig. Select a 3D character and use Rig ▸ Face (blend shapes are found by themselves; without them, Add face bones).';
    if (SIG !== msg) { SIG = msg; W.innerHTML = `<div class="facepanel empty" data-doc="face-editor"><div class="hint center">${ic('smile', 26)}<br>${esc(msg)}</div></div>`; } return; }
  const sig = o.id + '|' + JSON.stringify(links(o)) + '|' + faceInfo(o).mode; if (sig !== SIG) { SIG = sig; OID = o.id; draw(o); } else refresh(o);
}
const mac = (o) => ((o.face ||= {}).macro ||= {}), links = (o) => ((o.face ||= {}).link ||= { corners: true, eyes: true, brows: true });
function draw(o) {
  const L = links(o), groups = {}; const f = faceInfo(o);
  for (const r of M) { const pair = r[5]; if (pair && L[pair]) { if (r[0] !== PAIR[pair][0]) continue; (groups[r[4]] ||= []).push([pair, PAIR[pair][2], r[2], r[3], pair]); } else (groups[r[4]] ||= []).push(r); }
  W.innerHTML = `<div class="facepanel" data-doc="face-editor"><div class="fwhead">${ic('smile', 14)} <b>${esc(o.name)}</b></div>
    <div class="fwbody">${f.mode === 'bones' ? '<div class="hint">Bone face rig (no blend shapes).</div>' : ''}
    ${Object.entries(groups).map(([gname, rows]) => `<div class="sect xs">${gname}${['Mouth', 'Eyes', 'Brows'].includes(gname) ? (() => { const pk = { Mouth: 'corners', Eyes: 'eyes', Brows: 'brows' }[gname]; return `<button class="ghost icb fwlink ${L[pk] ? 'on' : ''}" data-fwlink="${pk}" title="${L[pk] ? 'Linked: left and right move together (click to set them apart)' : 'Left and right apart (click to link them)'}" aria-pressed="${!!L[pk]}">${ic(L[pk] ? 'link' : 'unlink', 12)}</button>`; })() : ''}</div>` +
      rows.map(([id, label, min, max]) => `<label class="prop fwrow" title="${esc(label)} · arrows step, double-click resets"><span>${esc(label)}</span><span class="vec"><input type="range" min="${min}" max="${max}" step="0.01" data-fw="${id}" aria-label="${esc(label)}"><input type="number" min="${min}" max="${max}" step="0.05" data-fwn="${id}" aria-label="${esc(label)} value"></span></label>`).join('')).join('')}
    </div><div class="fwfoot"><button class="primary" data-fwkey title="Key every face control at the playhead">${ic('key-round', 13)} Key pose</button>
      <label class="tiny" title="Auto-key (same as the timeline's record button): every change keys at the playhead"><input type="checkbox" data-fwauto ${SET.autokey ? 'checked' : ''}> Auto-key</label>
      <span class="spacer"></span><button class="ghost" data-fwreset title="Back to the neutral face (all sliders 0)">${ic('rotate-ccw', 13)} Reset</button></div></div>`;
  wire(o); refresh(o);
}
function refresh(o) { if (!W || !o) return; const m = mac(o), L = links(o), val = (id) => PAIR[id] ? (+m[PAIR[id][0]] || 0) : (+m[id] || 0);
  $$('[data-fw]', W).forEach(i => { if (document.activeElement !== i) i.value = val(i.dataset.fw); }); $$('[data-fwn]', W).forEach(i => { if (document.activeElement !== i) i.value = +val(i.dataset.fwn).toFixed(2); });
  const a = $('[data-fwauto]', W); if (a) a.checked = !!SET.autokey; const k = $('[data-fwkey]', W); if (k) { k.disabled = !currentAnim(); k.title = currentAnim() ? `Key every face control at ${P.time.toFixed(2)} s in “${currentAnim().name}”` : 'Open or make an animation to key the pose'; } void L; }
function apply(o, key = false) { return setFace(o, macroState(mac(o)), { key }); }
function wire(o) {
  const set = (id, v) => { const m = mac(o); v = Math.max(-1, Math.min(1, +v || 0)); if (PAIR[id]) { m[PAIR[id][0]] = m[PAIR[id][1]] = v; } else m[id] = v; apply(o); refresh(o); };
  let dragging = false;
  $$('[data-fw]', W).forEach(i => { i.onpointerdown = () => { dragging = true; checkpoint('Face pose'); }; i.onchange = () => { dragging = false; };
    i.oninput = () => { if (!dragging) checkpoint('Face pose'); set(i.dataset.fw, i.value); }; i.ondblclick = () => { checkpoint('Face pose'); set(i.dataset.fw, 0); }; i.onkeydown = (e) => e.stopPropagation(); });
  $$('[data-fwn]', W).forEach(i => { i.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); }; i.onchange = () => { checkpoint('Face pose'); set(i.dataset.fwn, i.value); }; });
  $$('[data-fwlink]', W).forEach(b => b.onclick = () => { const L = links(o), k = b.dataset.fwlink; L[k] = !L[k]; if (L[k]) { const m = mac(o), [a, c] = PAIR[k]; m[c] = m[a] = +m[a] || 0; apply(o); } SIG = ''; sync(); });
  $('[data-fwkey]', W).onclick = () => { if (!currentAnim()) return toast('Open or make an animation first', 'warn'); checkpoint('Key face pose'); apply(o, true); toast(`Face pose keyed at ${P.time.toFixed(2)} s`); };
  $('[data-fwauto]', W).onchange = (e) => { setSetting('autokey', e.target.checked); toast(e.target.checked ? 'Auto-key on: changes write keys at the playhead' : 'Auto-key off'); };
  $('[data-fwreset]', W).onclick = () => { checkpoint('Reset face'); o.face.macro = {}; apply(o); refresh(o); };
}
