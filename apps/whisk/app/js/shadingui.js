// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - "Shading" workspace: shader list, preset forms, gdshader code editor, visual node editor, texture bindings, masks, spritesheets,
// godotshaders.com browser and the Godot / Unreal / Blender views of a shader.
import { TEX, saveTexture, CATEGORIES } from './textures.js';
import { ENGINES, ENGINE_MAT, nodeLabel, portLabel } from './fx.js';
import { FX, PRESETS, NODE_TYPES, newShader, shaderCode, shaderById, setShaderLibrary, textureUniforms, guessBindings, checkCompile, makeMask, bakeShaderFrame,
  convertible, effectiveShader, parseGodotShadersList, parseGodotShaderPage, fxChanged, nodeParamName, graphBindings, refreshFxTextures } from './fx.js';

let D = null; // deps from app.js
let CUR = null; let VIEW = 'godot'; let ERR = null; let dirtyT = null; let previewT = null;
export function initShading(deps) { D = deps; }
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const lib = () => { const C = D && D.COL(); if (!C) return []; C.shaders = C.shaders || []; setShaderLibrary(C.shaders); return C.shaders; };
export const currentShader = () => CUR && shaderById(CUR);
export function selectShader(id) { CUR = id; render(); }
const texOptions = (val) => { const groups = {}; for (const t of Object.values(TEX)) { if (t.scope === 'temp' || t.id.endsWith('__emis')) continue; (groups[t.category] = groups[t.category] || []).push(t); }
  return `<option value="@part" ${val === '@part' ? 'selected' : ''}>◆ the part's own texture</option><option value="@part_emis" ${val === '@part_emis' ? 'selected' : ''}>◆ the part's glow map</option>` +
    Object.entries(groups).map(([c, l]) => `<optgroup label="${D.esc(c)}">${l.map(t => `<option value="${t.id}" ${t.id === val ? 'selected' : ''}>${D.esc(t.name)}</option>`).join('')}</optgroup>`).join(''); };
function samplePart() { const sel = D.E.selectedParts().find(p => p.shape !== 'mesh'); if (sel) return sel; const sh = currentShader(); const piece = D.ED.piece;
  return (sh && piece && piece.parts.find(p => (effectiveShader(p) || {}).id === sh.id)) || (piece && piece.parts.find(p => p.shape !== 'mesh')) || { id: 'x', mat: { tex: 'conveyor' } }; }

// ---------------- the shader list (also shown in the Textures tab) ----------------
export function shaderSwatches() { const list = lib(); if (!list.length) return '';
  return `<div class="sect sm">Shaders (drag onto a part)</div><div class="grid tex">${list.map(s => `<div class="sw tx shsw" draggable="true" data-sh="${s.id}" title="${D.esc(s.name)} · ${s.kind === 'preset' ? PRESETS[s.preset]?.name : s.kind === 'nodes' ? 'node shader' : 'gdshader code'} - drag onto a part"><i class="fxic">${s.kind === 'preset' ? PRESETS[s.preset]?.icon || 'fx' : s.kind === 'nodes' ? '⧉' : '{ }'}</i><span>${D.esc(s.name)}</span></div>`).join('')}</div>`; }
export function wireSwatches(el) { $$('.shsw', el).forEach(d => { d.ondragstart = (e) => { e.dataTransfer.setData('text/whisk-shader', d.dataset.sh); e.dataTransfer.effectAllowed = 'copy'; };
  d.onclick = () => { const ids = D.E.selectedParts().map(p => p.id); if (ids.length) { D.E.applyShader(d.dataset.sh, ids); D.toast('Shader applied to ' + ids.length + ' part(s)'); } else { D.useWorkspace('Shading'); selectShader(d.dataset.sh); } };
  d.oncontextmenu = (e) => { e.preventDefault(); D.menu(e, [['Edit in the Shading workspace', () => { D.useWorkspace('Shading'); selectShader(d.dataset.sh); }], ['Apply to selected parts', () => assign(d.dataset.sh)], ['Duplicate', () => duplicate(d.dataset.sh)], ['Delete', () => remove(d.dataset.sh)]]); }; }); }
function assign(id) { const ids = D.E.selectedParts().filter(p => p.shape !== 'mesh').map(p => p.id); if (!ids.length) return D.toast('Select one or more parts first (or drag the shader onto a part)', 'warn'); D.E.applyShader(id, ids); D.toast('Shader on ' + ids.length + ' part(s)'); }
function duplicate(id) { const s = shaderById(id); if (!s) return; const c = JSON.parse(JSON.stringify(s)); c.id = 'sh_' + Date.now().toString(36); c.name = s.name + ' copy'; lib().push(c); CUR = c.id; changed(); }
async function remove(id) { const s = shaderById(id); if (!s || !await D.confirmBox(`Delete shader “${s.name}”? Parts using it go back to their texture.`)) return;
  const C = D.COL(); C.shaders = C.shaders.filter(x => x.id !== id); setShaderLibrary(C.shaders); for (const pc of C.pieces) for (const p of pc.parts) if (p.mat && p.mat.shader === id) delete p.mat.shader; if (CUR === id) CUR = null; D.E.refreshShader(null); changed(); }
function changed(rebuild = true) { D.scheduleSave(); fxChanged(); if (rebuild && CUR) { clearTimeout(dirtyT); dirtyT = setTimeout(() => { D.E.refreshShader(CUR); checkNow(); }, 140); } render(); }
function add(sh) { lib().push(sh); CUR = sh.id; D.scheduleSave(); fxChanged(); render(); const ids = D.E.selectedParts().filter(p => p.shape !== 'mesh').map(p => p.id);
  if (ids.length) { D.E.applyShader(sh.id, ids); D.toast(`“${sh.name}” applied to the selected part${ids.length > 1 ? 's' : ''}`); } else D.toast('Drag the shader onto a part (it is in the list and in the Textures tab)'); checkNow(); }
export function newMenu(e) { D.menu(e, [['— Presets (animated textures) —', null, '', true], ...Object.entries(PRESETS).map(([k, p]) => [p.icon + '  ' + p.name, () => add(newShader('preset', k))]), null,
  ['Spritesheet from an image…', importSpritesheet], ...(FX.lang === 'godot' ? [['Code shader (.gdshader)', () => add(newShader('code'))], ['Node shader (visual)', () => add(newShader('nodes'))]] : [['Node material (' + ENGINES[FX.lang] + ' nodes)', () => add(newShader('nodes'))], ['Code shader (.gdshader, Godot only)', () => add(newShader('code'))]]), ['Open a .gdshader file…', openGdshaderFile], null,
  ['Browse godotshaders.com…', openBrowser]]); }

// the engine you work for + what happens when you export elsewhere
let LASTLANG = null;
function langBanner() { const L = FX.lang || 'godot'; if (LASTLANG !== L) { LASTLANG = L; VIEW = L; } if (D.settings && D.settings().fxBannerOk === L) return ''; /* dismissed until the preference changes */ const others = Object.keys(ENGINES).filter(k => k !== L).map(k => ENGINE_MAT[k]).join(' or ');
  return `<div class="fx-lang"><span>Shaders for <b>${ENGINES[L]}</b>${L !== 'godot' ? ' (nodes use ' + ENGINES[L] + ' names; they are stored as a .gdshader inside Whisk for the live preview)' : ''}. Change it in <a href="#" id="fxLangPref">Preferences › Shaders</a>.
    Exporting to ${D.esc(others)} still works, but Whisk has to convert the material and the result may not match: work in the shader language of the engine you ship with.</span><button class="primary" id="fxLangOk" title="Hide this message (it comes back if you change the shader preference)">I understand</button></div>`; }
// ---------------- dock ----------------
export function render() { const el = $('#fxWS'); if (!el || !document.body.classList.contains('fxws')) return; const list = lib(); if (CUR && !shaderById(CUR)) CUR = null; if (!CUR && list.length) CUR = list[0].id; const sh = currentShader();
  el.innerHTML = `<div class="fx-side"><div class="row"><button class="primary" id="fxNew" title="New shader: presets, code, nodes, spritesheet">＋ New ▾</button><button id="fxBrowse" title="Find shaders on godotshaders.com">godotshaders.com</button></div>
     <div class="fx-list">${list.map(s => `<div class="fx-item ${s.id === CUR ? 'on' : ''}" draggable="true" data-sh="${s.id}"><i>${s.kind === 'preset' ? PRESETS[s.preset]?.icon || 'fx' : s.kind === 'nodes' ? '⧉' : '{ }'}</i><span>${D.esc(s.name)}</span><em>${usage(s.id)}</em></div>`).join('') || '<div class="muted">No shaders yet. ＋ New gives you ready-made animated textures (conveyor, holo glow, spritesheet…), a code editor or a node editor.</div>'}</div>
     <div class="hint">Drag a shader onto a part in the 3D view (or select parts and press “Use on selection”).</div></div>
   <div class="fx-main">${langBanner()}${sh ? editorHTML(sh) : '<div class="fx-empty"><b>Shading</b><p>Shaders animate textures and make glowing / hologram materials. They are Godot <code>.gdshader</code> materials: Godot exports keep them as they are, Blender and Unreal get node versions of the presets, everything else is baked.</p></div>'}</div>`;
  $('#fxNew').onclick = (e) => newMenu(e.currentTarget.getBoundingClientRect ? { clientX: e.currentTarget.getBoundingClientRect().left, clientY: e.currentTarget.getBoundingClientRect().bottom + 2 } : e);
  $('#fxBrowse').onclick = openBrowser; $('#fxLangOk') && ($('#fxLangOk').onclick = async () => { await D.setSetting('fxBannerOk', FX.lang || 'godot'); render(); }); $('#fxLangPref') && ($('#fxLangPref').onclick = (e) => { e.preventDefault(); D.openPrefs && D.openPrefs('shaders'); });
  $$('.fx-item', el).forEach(d => { d.onclick = () => { CUR = d.dataset.sh; render(); checkNow(); }; d.ondragstart = (e) => { e.dataTransfer.setData('text/whisk-shader', d.dataset.sh); e.dataTransfer.effectAllowed = 'copy'; };
    d.oncontextmenu = (e) => { e.preventDefault(); D.menu(e, [['Use on selected parts', () => assign(d.dataset.sh)], ['Duplicate', () => duplicate(d.dataset.sh)], ['Delete', () => remove(d.dataset.sh)]]); }; });
  if (sh) wireEditor(el, sh);
  el.onkeydown = (e) => e.stopPropagation(); }
const usage = (id) => { const n = (D.ED.piece?.parts || []).filter(p => (effectiveShader(p) || {}).id === id).length; return n ? n + ' part' + (n > 1 ? 's' : '') : ''; };
function bindingsHTML(sh) { if (sh.kind === 'preset') { const pr = PRESETS[sh.preset]; const b = { ...pr.bind, ...sh.bind }; return Object.keys(pr.bind).map(u => bindRow(u, b[u])).join(''); }
  if (sh.kind === 'nodes') return ''; const b = guessBindings(sh.code || '', sh.bind); const tus = textureUniforms(sh.code || ''); return tus.length ? tus.map(u => bindRow(u.name, b[u.name] || '')).join('') : '<div class="muted">No sampler2D uniforms in this shader.</div>'; }
const bindRow = (u, v) => `<label class="bind"><span title="uniform sampler2D ${u}">${u}</span><select data-bind="${u}"><option value="">(nothing - black)</option>${texOptions(v)}</select><button class="ghost" data-mask="${u}" title="Make a black / white mask from a texture (for glow, holo cracks…)">mask…</button></label>`;
function editorHTML(sh) { const pr = sh.kind === 'preset' ? PRESETS[sh.preset] : null;
  const kind = pr ? 'preset · ' + pr.name : sh.kind === 'nodes' ? 'visual nodes' : 'gdshader code';
  const head = `<div class="fx-bar"><input id="fxName" value="${D.esc(sh.name)}" title="Shader name"><span class="tag">${D.esc(kind)}</span>
     <label class="chk" title="Unshaded like Whisk's baked look (Godot render_mode unshaded). Untick for lit materials with real emission / glow."><input type="checkbox" id="fxUnlit" ${sh.unlit !== false ? 'checked' : ''}> unshaded</label>
     <div class="spacer"></div><button id="fxUse" title="Put this shader on the selected parts">Use on selection</button><button id="fxSave" title="Save the .gdshader file">Save .gdshader…</button>
     <button id="fxPause" title="Pause / play shader time (TIME)">${FX.paused ? '▶' : '⏸'}</button><canvas id="fxPrev" width="64" height="64" title="Preview on the selected part's texture"></canvas></div>
     ${sh.source ? `<div class="hint">From <a href="#" id="fxSrc">${D.esc(sh.source.url || sh.source.site)}</a>${sh.source.author ? ' by ' + D.esc(sh.source.author) : ''} · license: ${D.esc(sh.source.license || '?')} - keep the credit if you ship it.</div>` : ''}
     ${pr ? `<div class="muted">${D.esc(pr.desc)}</div>` : ''}${autoLine(sh)}`;
  const tabs = `<div class="seg fx-tabs">${[['godot', 'Godot .gdshader'], ['unreal', 'Unreal'], ['blender', 'Blender / PBR']].map(([k, n]) => `<button data-view="${k}" class="${VIEW === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  let body = '';
  if (pr) body = `<div class="fx-cols"><div class="fx-form">${pr.params.map(p => paramRow(p, { ...Object.fromEntries(pr.params.map(q => [q.k, q.def])), ...sh.params }[p.k])).join('')}
      <div class="sect sm">Textures</div>${bindingsHTML(sh)}<button id="fxToCode" class="ghost" title="Copy into a code shader you can edit freely">Edit as code…</button></div>
     <div class="fx-out">${tabs}<pre class="code ro" id="fxOut"></pre></div></div>`;
  else if (sh.kind === 'code') body = `<div class="fx-cols"><div class="fx-code"><div class="code-wrap"><div class="gutter" id="fxGut"></div><textarea id="fxCode" spellcheck="false">${D.esc(sh.code || '')}</textarea></div><div id="fxErr" class="fx-err"></div></div>
     <div class="fx-form narrow"><div class="sect sm">Textures</div>${bindingsHTML(sh)}<div class="sect sm">Export</div>${tabs}<pre class="code ro small" id="fxOut"></pre></div></div>`;
  else body = `<div class="fx-cols"><div class="fx-nodes" id="fxNodes"></div><div class="fx-form narrow"><div class="row"><button id="fxAddNode">＋ Add node ▾</button><button id="fxToCode" class="ghost">Convert to code…</button></div><div id="fxErr" class="fx-err"></div>${tabs}<pre class="code ro small" id="fxOut"></pre></div></div>`;
  return head + body; }
function autoLine(sh) { const tf = D.COL().texFx || {}; const ts = Object.keys(tf).filter(k => tf[k] === sh.id && TEX[k]);
  return `<div class="hint">${ts.length ? `Automatic on every part with these textures: ${ts.map(k => `<span class="tag">${D.esc(TEX[k].name)}</span>`).join(' ')}. ` : ''}Right-click a texture in the Textures tab ▸ <i>Animate with a shader</i> to make a texture always use a shader; a part's own Shader setting wins.</div>`; }
// preset settings shown inline in the Inspector's material card
export function paramsHTML(sh) { const pr = sh && sh.kind === 'preset' && PRESETS[sh.preset]; if (!pr) return ''; const vals = { ...Object.fromEntries(pr.params.map(q => [q.k, q.def])), ...sh.params }; return pr.params.map(p => paramRow(p, vals[p.k])).join(''); }
export function wireParams(el, sh) { let t = null; const upd = () => { clearTimeout(t); t = setTimeout(() => { D.E.refreshShader(sh.id); D.scheduleSave(); }, 90); };
  el.querySelectorAll('[data-pk]').forEach(c => { const set = () => { sh.params = sh.params || {}; sh.params[c.dataset.pk] = c.type === 'checkbox' ? c.checked : (c.type === 'range' || c.type === 'number') ? +c.value : c.value; };
    c.oninput = () => { set(); const n = el.querySelector(`[data-pn="${c.dataset.pk}"]`); if (n) n.value = c.value; upd(); }; c.onchange = () => { set(); upd(); }; });
  el.querySelectorAll('[data-pn]').forEach(n => n.onchange = () => { sh.params[n.dataset.pn] = +n.value; const r = el.querySelector(`[data-pk="${n.dataset.pn}"]`); if (r) r.value = n.value; upd(); }); }
function paramRow(p, v) { const id = 'fp_' + p.k;
  if (p.type === 'bool') return `<label class="chk"><input type="checkbox" data-pk="${p.k}" ${v ? 'checked' : ''}> ${D.esc(p.label)}</label>`;
  if (p.type === 'select') return `<label class="num wide"><span>${D.esc(p.label)}</span><select data-pk="${p.k}">${p.options.map(([k, n]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${D.esc(n)}</option>`).join('')}</select></label>`;
  if (p.type === 'color') return `<label class="num wide"><span>${D.esc(p.label)}</span><input type="color" data-pk="${p.k}" value="${v}"></label>`;
  return `<label class="rs"><span>${D.esc(p.label)}</span><input type="range" id="${id}" min="${p.min}" max="${p.max}" step="${p.step}" value="${v}" data-pk="${p.k}"><input type="number" step="${p.step}" value="${v}" data-pn="${p.k}"></label>`; }
function viewText(sh) { const code = shaderCode(sh, {});
  if (VIEW === 'godot') return code;
  const conv = convertible(sh); const p = sh.kind === 'preset' ? { ...Object.fromEntries(PRESETS[sh.preset].params.map(q => [q.k, q.def])), ...sh.params } : {};
  if (!conv) return `// ${VIEW === 'unreal' ? 'Unreal' : 'Blender'} can't run gdshader code, so this shader is BAKED when you export there:
// the parts get a texture with the shader's first frame (Whisk renders it for you).
// Godot exports keep the real shader.
//
// Tip: the presets (＋ New ▸ Presets) are rebuilt as real ${VIEW === 'unreal' ? 'Unreal material nodes' : 'Blender shader nodes'} instead.`;
  const R = { scroll: { u: `TexCoord ─┐\nTime ─────┴─ Custom HLSL: UV + dir × ${p.speed} × Time${p.pixel ? ' (whole pixels)' : ''} ─→ TextureSample ─→ ${'Emissive (unlit) / Base Color'}`, b: `Texture Coordinate ─→ Vector Math (Add) ←─ Combine XYZ ←─ Value (driver: frame / fps × ${p.speed}${p.pixel ? ', floored to whole pixels' : ''})\n  └─→ Image Texture (Closest) ─→ Principled BSDF / Emission` },
    spritesheet: { u: `Custom HLSL: frame = floor(Time × ${p.fps}) mod ${p.frames || p.cols * p.rows}; UV = (frac(UV) + cell) / (${p.cols}, ${p.rows}) ─→ TextureSample`, b: `Value (frame driver) ─→ Math (floor, modulo) ─→ cell offset ─→ Mapping ─→ Image Texture (Closest)` },
    glowflow: { u: `WorldPosition + Time ─→ Custom HLSL (pixel-stepped wave ${p.spacing} m apart, ${p.speed} m/s, flicker ${p.flicker}) ─→ × glow colour × mask ─→ Emissive`, b: `Geometry Position ─→ dot(direction) − time × ${p.speed} ─→ wave (Math nodes) × glow map ─→ Emission (strength ${p.wave})` },
    hologram: { u: `Additive, unlit, two-sided material: scan lines (WorldPosition.z × ${p.lines}) + Fresnel rim × ${p.rim} ─→ Emissive`, b: `Emission + Transparent (Add Shader) with Layer Weight rim and wave texture scan lines` },
    pulse: { u: `Custom HLSL: lerp(${p.min}, ${p.max}, sine(Time / ${p.period} s)) × glow map ─→ Emissive`, b: `Value (sine driver) ─→ Emission strength × glow map` },
    flicker: { u: `Custom HLSL: random on/off ${p.rate} × per second ─→ × glow map ─→ Emissive`, b: `Value (driver) ─→ Emission strength × glow map` },
    huecycle: { u: `Custom HLSL: hue rotation by Time / ${p.period} s on the ${p.whole ? 'whole texture' : 'glow pixels'}`, b: `Hue/Saturation node (Hue driven by frame) on the ${p.whole ? 'whole texture' : 'glow pixels'}` } }[sh.preset];
  return VIEW === 'unreal' ? `// Unreal Engine 5 - built by whisk_unreal_import.py (Export As ▸ Unreal Engine 5)\n// Material "M_whisk_fx…" (${sh.unlit !== false ? 'Unlit' : 'Default Lit'}):\n\n${R.u}\n\n// Textures are imported with Nearest filtering and no mipmaps.`
    : `# Blender - built when Whisk writes a .blend / .fbx (Export As)\n# Material with Principled BSDF + Emission, images set to "Closest":\n\n${R.b}\n\n# The animation runs on the timeline (scrub or press Space in Blender).`; }
function wireEditor(el, sh) {
  const out = $('#fxOut', el); if (out) out.textContent = viewText(sh);
  $$('[data-view]', el).forEach(b => b.onclick = () => { VIEW = b.dataset.view; render(); });
  $('#fxName').onchange = (e) => { sh.name = e.target.value || sh.name; changed(false); };
  $('#fxUnlit').onchange = (e) => { sh.unlit = e.target.checked; changed(); };
  $('#fxUse').onclick = () => assign(sh.id);
  $('#fxPause').onclick = () => { FX.paused = !FX.paused; if (!FX.paused) FX.t0 = performance.now() - FX.time.value * 1000; render(); };
  $('#fxSave').onclick = () => D.saveText(D.safeName(sh.name) + '.gdshader', shaderCode(sh, {}));
  $('#fxSrc') && ($('#fxSrc').onclick = (e) => { e.preventDefault(); D.openExternal && D.openExternal(sh.source.url); });
  $('#fxToCode') && ($('#fxToCode').onclick = () => { const c = { ...newShader('code'), name: sh.name + ' (code)', code: shaderCode(sh, {}), bind: sh.kind === 'preset' ? { ...PRESETS[sh.preset].bind, ...sh.bind } : graphBindings(sh.graph), unlit: sh.unlit }; add(c); });
  // preset params
  $$('[data-pk]', el).forEach(c => { const set = () => { sh.params = sh.params || {}; sh.params[c.dataset.pk] = c.type === 'checkbox' ? c.checked : (c.type === 'range' || c.type === 'number') ? +c.value : c.value; };
    c.oninput = () => { set(); const n = $(`[data-pn="${c.dataset.pk}"]`, el); if (n) n.value = c.value; soft(sh); }; c.onchange = () => { set(); changed(); }; });
  $$('[data-pn]', el).forEach(n => n.onchange = () => { sh.params[n.dataset.pn] = +n.value; changed(); });
  // bindings
  $$('[data-bind]', el).forEach(s => s.onchange = () => { sh.bind = sh.bind || {}; sh.bind[s.dataset.bind] = s.value; changed(); });
  $$('[data-mask]', el).forEach(b => b.onclick = () => maskDialog(sh, b.dataset.mask));
  // code
  const ta = $('#fxCode', el); if (ta) { const gut = $('#fxGut', el); const lines = () => { const n = ta.value.split('\n').length; gut.innerHTML = Array.from({ length: n }, (_, i) => `<div class="${ERR && ERR.line === i + 1 ? 'bad' : ''}">${i + 1}</div>`).join(''); gut.scrollTop = ta.scrollTop; };
    lines(); ta.onscroll = () => { gut.scrollTop = ta.scrollTop; };
    ta.oninput = () => { sh.code = ta.value; lines(); clearTimeout(dirtyT); dirtyT = setTimeout(() => { D.scheduleSave(); D.E.refreshShader(sh.id); checkNow(); const o = $('#fxOut'); if (o) o.textContent = viewText(sh); }, 500); };
    ta.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Tab') { e.preventDefault(); const a = ta.selectionStart, b = ta.selectionEnd; ta.setRangeText('\t', a, b, 'end'); ta.oninput(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); D.E.refreshShader(sh.id); checkNow(); render(); } }; showErr(); }
  // nodes
  if (sh.kind === 'nodes') { drawNodes(sh); $('#fxAddNode').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); nodeMenu({ clientX: r.left, clientY: r.bottom + 2 }, sh, 80, 80); }; showErr(); }
  startPreview();
}
let softT = null; function soft(sh) { clearTimeout(softT); softT = setTimeout(() => { D.E.refreshShader(sh.id); const o = $('#fxOut'); if (o) o.textContent = viewText(sh); D.scheduleSave(); }, 90); }
function checkNow() { const sh = currentShader(); if (!sh) return; ERR = checkCompile(D.E.ctx().renderer, sh, samplePart()); showErr(); }
function showErr() { const e = $('#fxErr'); if (!e) return; const sh = currentShader(); e.innerHTML = ERR ? `<b>Error${ERR.line ? ' on line ' + ERR.line : ''}:</b> ${D.esc(ERR.message)}` : sh && sh.kind === 'code' ? '<span class="ok">✔ compiles</span> · Ctrl+Enter = refresh now · built-ins: UV, TIME, COLOR (face shading), VERTEX, NORMAL, VIEW, ALBEDO, ALPHA, EMISSION…' : ERR === null && sh ? '<span class="ok">✔ compiles</span>' : '';
  e.classList.toggle('bad', !!ERR); const g = $('#fxGut'); if (g) $$('div', g).forEach((d, i) => d.classList.toggle('bad', !!ERR && ERR.line === i + 1)); }
// small live preview of the shader on the part's texture (5 fps)
function startPreview() { clearInterval(previewT); previewT = setInterval(() => { const c = $('#fxPrev'); const sh = currentShader(); if (!c || !sh || !document.body.classList.contains('fxws')) { clearInterval(previewT); return; } if (!document.hasFocus()) return;
  try { const fr = bakeShaderFrame(D.E.ctx().renderer, sh, samplePart(), FX.time.value, 32); if (fr) { const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, 64, 64); g.drawImage(fr.canvas, 0, 0, 64, 64); } } catch (e) { } }, 200); }

// ---------------- node editor ----------------
function drawNodes(sh) { const box = $('#fxNodes'); if (!box) return; const G = sh.graph; G.nodes = G.nodes || []; G.links = G.links || [];
  box.innerHTML = `<svg class="links"></svg>` + G.nodes.map(n => { const T = NODE_TYPES[n.type]; if (!T) return '';
    return `<div class="node ${n.type === 'output' ? 'out' : ''}" data-n="${n.id}" style="left:${n.x}px;top:${n.y}px"><div class="nh" title="${D.esc(T.name)}">${D.esc(nodeLabel(n.type))}${n.type !== 'output' ? '<a data-del title="delete">×</a>' : ''}</div>
      ${(T.fields || []).map(([k, ty, d]) => `<label class="nf"><span>${k}</span>${ty === 'color' ? `<input type="color" data-f="${k}" value="${n.v[k] ?? d}">` : ty === 'tex' ? `<select data-f="${k}">${texOptions(n.v[k] ?? d)}</select>` : `<input ${ty === 'num' ? 'type="number" step="0.05"' : ''} data-f="${k}" value="${D.esc(n.v[k] ?? d)}">`}</label>`).join('')}
      <div class="ports"><div class="ins">${(T.ins || []).map(([k, ty], i) => `<div class="port in" data-pi="${i}"><b class="dot t${ty}"></b>${D.esc(portLabel(n.type, k))}</div>`).join('')}</div><div class="outs">${(T.outs || []).map(([k, ty], i) => `<div class="port out" data-po="${i}">${D.esc(portLabel(n.type, k))}<b class="dot t${ty}"></b></div>`).join('')}</div></div></div>`; }).join('');
  const svg = $('svg', box); const pos = (nid, kind, i) => { const p = $(`.node[data-n="${nid}"] .port.${kind}[data-p${kind === 'in' ? 'i' : 'o'}="${i}"] .dot`, box); if (!p) return null; const r = p.getBoundingClientRect(), b = box.getBoundingClientRect(); return [r.left + r.width / 2 - b.left + box.scrollLeft, r.top + r.height / 2 - b.top + box.scrollTop]; };
  const curve = (a, b) => `M${a[0]},${a[1]} C${a[0] + 60},${a[1]} ${b[0] - 60},${b[1]} ${b[0]},${b[1]}`;
  const drawLinks = (extra = null) => { svg.setAttribute('width', box.scrollWidth); svg.setAttribute('height', box.scrollHeight);
    svg.innerHTML = G.links.map(l => { const a = pos(l.from[0], 'out', l.from[1]), b = pos(l.to[0], 'in', l.to[1]); return a && b ? `<path d="${curve(a, b)}"/>` : ''; }).join('') + (extra ? `<path class="drag" d="${curve(extra[0], extra[1])}"/>` : ''); };
  drawLinks();
  const recompile = () => { D.scheduleSave(); clearTimeout(dirtyT); dirtyT = setTimeout(() => { D.E.refreshShader(sh.id); checkNow(); const o = $('#fxOut'); if (o) o.textContent = viewText(sh); }, 250); };
  $$('.node', box).forEach(el => { const n = G.nodes.find(x => x.id === +el.dataset.n);
    $('.nh', el).onpointerdown = (e) => { if (e.target.dataset.del !== undefined) return; e.preventDefault(); const sx = e.clientX - n.x, sy = e.clientY - n.y; el.setPointerCapture(e.pointerId);
      el.onpointermove = (ev) => { n.x = Math.max(0, ev.clientX - sx); n.y = Math.max(0, ev.clientY - sy); el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; drawLinks(); };
      el.onpointerup = () => { el.onpointermove = el.onpointerup = null; D.scheduleSave(); }; };
    const del = $('[data-del]', el); if (del) del.onclick = () => { G.nodes = G.nodes.filter(x => x !== n); G.links = G.links.filter(l => l.from[0] !== n.id && l.to[0] !== n.id); drawNodes(sh); recompile(); };
    $$('[data-f]', el).forEach(f => { f.onpointerdown = (e) => e.stopPropagation(); f.onchange = () => { n.v[f.dataset.f] = f.type === 'number' ? +f.value : f.value; recompile(); }; });
    $$('.port.in', el).forEach(p => p.onclick = () => { const i = +p.dataset.pi; const k = G.links.length; G.links = G.links.filter(l => !(l.to[0] === n.id && l.to[1] === i)); if (G.links.length !== k) { drawLinks(); recompile(); } });
    $$('.port.out', el).forEach(p => p.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); const i = +p.dataset.po; const a = pos(n.id, 'out', i); const b0 = box.getBoundingClientRect();
      const mv = (ev) => drawLinks([a, [ev.clientX - b0.left + box.scrollLeft, ev.clientY - b0.top + box.scrollTop]]);
      const up = (ev) => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); const t = document.elementFromPoint(ev.clientX, ev.clientY); const tp = t && t.closest('.port.in'); const tn = tp && tp.closest('.node');
        if (tp && tn && +tn.dataset.n !== n.id) { const to = [+tn.dataset.n, +tp.dataset.pi]; G.links = G.links.filter(l => !(l.to[0] === to[0] && l.to[1] === to[1])); G.links.push({ from: [n.id, i], to }); recompile(); } drawLinks(); };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); }); });
  box.oncontextmenu = (e) => { if (e.target.closest('.node')) return; e.preventDefault(); const b = box.getBoundingClientRect(); nodeMenu(e, sh, e.clientX - b.left + box.scrollLeft, e.clientY - b.top + box.scrollTop); };
}
function nodeMenu(e, sh, x, y) { const cats = {}; for (const [k, t] of Object.entries(NODE_TYPES)) { if (t.unique) continue; (cats[t.cat] = cats[t.cat] || []).push([k, t]); }
  const items = []; for (const [c, l] of Object.entries(cats)) { items.push(['— ' + c + ' —', null, '', true]); for (const [k, t] of l) items.push([nodeLabel(k), () => { const G = sh.graph; const id = Math.max(0, ...G.nodes.map(n => n.id)) + 1;
    const v = {}; (t.fields || []).forEach(([fk, , d]) => v[fk] = d); if (v.name) { let nm = v.name, i = 2; while (G.nodes.some(n => n.v && n.v.name === nm)) nm = v.name + '_' + i++; v.name = nm; } G.nodes.push({ id, type: k, x, y, v }); drawNodes(sh); D.E.refreshShader(sh.id); checkNow(); D.scheduleSave(); }]); }
  D.menu(e, items); }

// ---------------- masks ----------------
export function maskDialog(sh, uniform) { const m = $('#askModal'); const part = samplePart(); const st = { tex: part.mat?.tex || 'conveyor', source: TEX[part.mat?.tex]?.emis ? 'emission' : 'color', color: '#40f0ff', tol: 70, thr: 0.6, grow: 0 };
  const draw = () => { const te = TEX[st.tex]; m.innerHTML = `<div class="mini wide"><b>Make a mask for “${D.esc(uniform)}”</b>
    <div class="muted">White = where the effect works (the glow flows, the hologram shows…). Saved as a texture of this collection - you can paint it later in the Texture Editor.</div>
    <label class="num wide"><span>From texture</span><select id="mkTex">${texOptions(st.tex).replace(/<option value="@part[^]*?<\/option>/g, '')}</select></label>
    <div class="row"><label class="chk"><input type="radio" name="mks" value="emission" ${st.source === 'emission' ? 'checked' : ''} ${te && te.emis ? '' : 'disabled'}> its glow map${te && te.emis ? '' : ' (none)'}</label><label class="chk"><input type="radio" name="mks" value="color" ${st.source === 'color' ? 'checked' : ''}> pixels close to a colour</label><label class="chk"><input type="radio" name="mks" value="bright" ${st.source === 'bright' ? 'checked' : ''}> bright pixels</label></div>
    ${st.source === 'color' ? `<div class="row"><input type="color" id="mkCol" value="${st.color}"><label class="rs"><span>Tolerance</span><input type="range" id="mkTol" min="0" max="200" value="${st.tol}"></label></div><div class="muted">Tip: click a pixel in the preview to pick its colour.</div>` : ''}
    ${st.source === 'bright' ? `<label class="rs"><span>Threshold</span><input type="range" id="mkThr" min="0" max="1" step="0.02" value="${st.thr}"></label>` : ''}
    <label class="rs"><span>Grow (px)</span><input type="range" id="mkGrow" min="0" max="3" step="1" value="${st.grow}"></label>
    <div class="row mkprev"><canvas id="mkSrc"></canvas><canvas id="mkOut"></canvas></div>
    <div class="row end"><button data-x>Cancel</button><button class="primary" id="mkOk">Save mask & use it</button></div></div>`; m.classList.add('open');
    const tex = TEX[st.tex]; const S = $('#mkSrc', m), O = $('#mkOut', m); const sc = Math.max(1, Math.floor(160 / Math.max(tex.w, tex.h)));
    S.width = O.width = tex.w * sc; S.height = O.height = tex.h * sc; const gs = S.getContext('2d'); gs.imageSmoothingEnabled = false; gs.drawImage(tex.img, 0, 0, S.width, S.height);
    const mk = makeMask(tex, st); const go = O.getContext('2d'); go.imageSmoothingEnabled = false; go.drawImage(mk, 0, 0, O.width, O.height); st.canvas = mk;
    S.onclick = (e) => { const r = S.getBoundingClientRect(); const x = Math.floor((e.clientX - r.left) / sc), y = Math.floor((e.clientY - r.top) / sc); const i = (y * tex.w + x) * 4; const D2 = tex.data.data;
      st.color = '#' + [D2[i], D2[i + 1], D2[i + 2]].map(v => v.toString(16).padStart(2, '0')).join(''); st.source = 'color'; draw(); };
    $('#mkTex', m).onchange = (e) => { st.tex = e.target.value; draw(); }; $$('[name=mks]', m).forEach(r => r.onchange = () => { st.source = r.value; draw(); });
    $('#mkCol', m) && ($('#mkCol', m).onchange = (e) => { st.color = e.target.value; draw(); }); $('#mkTol', m) && ($('#mkTol', m).onchange = (e) => { st.tol = +e.target.value; draw(); });
    $('#mkThr', m) && ($('#mkThr', m).onchange = (e) => { st.thr = +e.target.value; draw(); }); $('#mkGrow', m).onchange = (e) => { st.grow = +e.target.value; draw(); };
    $('[data-x]', m).onclick = () => { m.classList.remove('open'); m.innerHTML = ''; };
    $('#mkOk', m).onclick = async () => { const id = await saveTexture({ name: tex.name + ' mask', category: 'Masks', tile: tex.tile, mode: tex.mode, canvas: st.canvas, scope: 'project' }, D.COL());
      sh.bind = sh.bind || {}; if (sh.kind === 'nodes') { const n = sh.graph.nodes.find(x => x.type === 'texture' && nodeParamName(x) === uniform); if (n) n.v.bind = id; } else sh.bind[uniform] = id;
      m.classList.remove('open'); m.innerHTML = ''; refreshFxTextures(); changed(); D.toast('Mask saved in this collection’s textures and bound to ' + uniform); }; };
  draw(); }

// ---------------- spritesheets & files ----------------
function importSpritesheet() { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/gif,image/webp,image/jpeg'; inp.onchange = () => { const f = inp.files[0]; if (!f) return;
  const url = URL.createObjectURL(f); const im = new Image(); im.onload = async () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(im, 0, 0); URL.revokeObjectURL(url);
    const guess = im.width >= im.height ? [Math.max(1, Math.round(im.width / im.height)), 1] : [1, Math.max(1, Math.round(im.height / im.width))];
    const ans = await D.promptBox(`Spritesheet “${f.name}” (${im.width} × ${im.height} px): columns × rows?`, guess.join(' x ')); if (ans === null) return; const [cols, rows] = (ans.match(/\d+/g) || guess).map(Number);
    const name = f.name.replace(/\.[^.]+$/, ''); const id = await saveTexture({ name, category: 'Signs & decals', tile: 2, mode: 'decal', canvas: c, scope: 'project' }, D.COL());
    const sh = newShader('preset', 'spritesheet'); sh.name = name + ' (animated)'; sh.params.cols = cols || 1; sh.params.rows = rows || 1; sh.bind = { sheet: id }; add(sh);
    D.toast('Spritesheet saved as a texture (fit to each face). Each face shows one frame.'); }; im.src = url; }; inp.click(); }
function openGdshaderFile() { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.gdshader,.shader,.txt'; inp.onchange = async () => { const f = inp.files[0]; if (!f) return; const code = await f.text();
  const sh = newShader('code'); sh.name = f.name.replace(/\.[^.]+$/, ''); sh.code = code; sh.bind = guessBindings(code); add(sh); }; inp.click(); }

// ---------------- godotshaders.com ----------------
const GS = 'https://godotshaders.com';
async function net(url, as) { const W = window.whisk; if (!W || !W.netGet) throw new Error('The godotshaders.com browser needs the desktop app (paste the code into a code shader instead)'); return W.netGet(url, as); }
export function openBrowser() { const m = $('#bigModal'); const st = { q: 'hologram', list: [], busy: false, err: '' };
  const draw = () => { m.innerHTML = `<div class="mini wide gsb"><b>godotshaders.com</b>
    <div class="muted">Search the community library and import a shader as an editable code shader. Most are CC0 or MIT - the license and author are kept with the shader. Spatial (3D) shaders work best; 2D canvas_item ones are previewed but baked on export.</div>
    <div class="row"><input id="gsQ" value="${D.esc(st.q)}" placeholder="search (hologram, conveyor, water, neon…)"><button class="primary" id="gsGo">Search</button><button id="gsSpatial" title="Newest 3D (spatial) shaders">Browse 3D</button></div>
    <div class="row"><input id="gsUrl" placeholder="…or paste a godotshaders.com/shader/… link"><button id="gsOpen">Import link</button></div>
    ${st.err ? `<div class="hint warnhint">${D.esc(st.err)}</div>` : ''}${st.busy ? '<div class="muted">loading…</div>' : ''}
    <div class="gs-grid">${st.list.map((r, i) => `<div class="gs-item" data-i="${i}"><img data-thumb="${i}" alt=""><span>${D.esc(r.title)}</span><button data-imp="${i}">Import</button></div>`).join('')}</div>
    <div class="row end"><button data-x>Close</button></div></div>`; m.classList.add('open');
    $('[data-x]', m).onclick = () => { m.classList.remove('open'); m.innerHTML = ''; };
    const search = async (url) => { st.busy = true; st.err = ''; draw(); try { st.list = parseGodotShadersList(await net(url)); if (!st.list.length) st.err = 'No shaders found (or the site changed its layout - paste a link instead).'; } catch (e) { st.err = e.message; } st.busy = false; draw(); };
    $('#gsGo', m).onclick = () => { st.q = $('#gsQ', m).value.trim(); if (st.q) search(`${GS}/?s=${encodeURIComponent(st.q)}&post_type=shader`); };
    $('#gsQ', m).onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') $('#gsGo', m).click(); };
    $('#gsSpatial', m).onclick = () => search(`${GS}/shader-type/spatial/`);
    $('#gsOpen', m).onclick = () => { const u = $('#gsUrl', m).value.trim(); if (!/^https:\/\/(www\.)?godotshaders\.com\/shader\//.test(u)) { st.err = 'That is not a godotshaders.com/shader/… link'; draw(); return; } importUrl(u); };
    $$('[data-imp]', m).forEach(b => b.onclick = () => importUrl(st.list[+b.dataset.imp].url));
    $$('img[data-thumb]', m).forEach(async (img) => { const r = st.list[+img.dataset.thumb]; if (!r.thumb) return; try { img.src = await net(r.thumb, 'image'); } catch (e) { } }); };
  const importUrl = async (url) => { st.busy = true; draw(); try { const page = parseGodotShaderPage(await net(url), url); if (!page) throw new Error('Could not find shader code on that page');
      const sh = newShader('code'); sh.name = page.title; sh.code = page.code; sh.bind = guessBindings(page.code); sh.source = { site: 'godotshaders.com', url, author: page.author, license: page.license };
      if (page.type !== 'spatial') D.toast(`This is a “${page.type}” shader: it is previewed on the part, but Godot needs spatial shaders on 3D meshes (it is baked on export).`, 'warn');
      m.classList.remove('open'); m.innerHTML = ''; D.useWorkspace('Shading'); add(sh); }
    catch (e) { st.busy = false; st.err = e.message; draw(); } };
  draw(); }
export { lib as shaderLib };
