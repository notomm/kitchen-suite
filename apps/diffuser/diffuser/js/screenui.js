// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// World panel (0.13): Adjustments, Screen shaders and the Sky shader, and the dialog that adds or edits
// a Godot shader with its source and license. godotshaders.com browsing lives in gsbrowser.js.
import { $, $$, h, esc, icon, menu, toast, confirmBox, openDialog, numField, section } from './ui.js';
import { S } from './state.js';
import { P, node, checkpoint, markDirty } from './doc.js';
import { bridge } from './bridge.js';
import { addImage } from './pbr.js';
import { SHADER_LICENSES, ROLE_LABEL, classifyShader, convertGodot3, isGodot3, addShader, creditLine } from './screenfx.js';
import { screenFxErrors } from './viewport.js';

export const openPage = (url) => { if (/^https?:\/\//.test(url)) (bridge.openExternal ? bridge.openExternal(url) : window.open(url, '_blank', 'noopener')); };
const hex = (a) => '#' + a.slice(0, 3).map((x) => Math.round(Math.max(0, Math.min(1, +x || 0)) * 255).toString(16).padStart(2, '0')).join('');
const unhex = (s, a4) => { const v = [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255); return a4 != null ? [...v, a4] : v; };
const range = (hints) => { const m = /hint_range\s*\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*(?:,\s*([-\d.e]+))?\s*\)/.exec(hints.join(',')); return m ? { min: +m[1], max: +m[2], step: m[3] ? +m[3] : null } : null; };

export function screenSections(host) {
  const W = P.doc.world;
  // ---------- Adjustments ----------
  const A = W.adjust || { enabled: false, brightness: 1, contrast: 1, saturation: 1 };
  const adj = h(`<div>
    <div class="prop"><label data-tip="Godot's Environment › Adjustments: brightness, contrast and saturation of the finished picture (after tone mapping).">Adjustments</label><label><input type="checkbox" data-adj="enabled" ${A.enabled ? 'checked' : ''}>On</label><span></span></div>
    ${['brightness', 'contrast', 'saturation'].map((k) => `<div class="prop ${A.enabled ? '' : 'dim'}"><label>${k[0].toUpperCase() + k.slice(1)}</label><input data-adjn="${k}" value="${A[k] ?? 1}"><span></span></div>`).join('')}</div>`);
  $('[data-adj=enabled]', adj).onchange = (e) => { checkpoint(); W.adjust = { ...A, enabled: e.target.checked }; markDirty(); };
  for (const inp of $$('[data-adjn]', adj)) numField(inp, { step: 0.01, min: 0, max: 8, decimals: 2, onStart: () => checkpoint(), onChange: (v) => { W.adjust = { ...A, ...(W.adjust || {}), enabled: true, [inp.dataset.adjn]: v }; markDirty('doc-soft'); }, onEnd: () => markDirty() });
  host.appendChild(section('Adjustments', adj, { doc: 'world-adjust', open: !!A.enabled }));

  // ---------- Screen shaders ----------
  const list = W.screen_fx || [];
  const sb = h(`<div><div class="muted" style="font-size:.9em;margin-bottom:6px">Godot post-processing shaders on the whole picture, in order. They show in Material shading and in renders, and export to Godot as they are.</div><div data-list></div>
    <button data-a="add" style="width:100%;justify-content:center;margin-top:6px">${icon('plus')}Add a shader…</button></div>`);
  const L = $('[data-list]', sb);
  list.forEach((e, i) => L.appendChild(effectRow(e, i, list)));
  if (!list.length) L.appendChild(h('<div class="muted" style="font-size:.9em;padding:4px 0">None yet.</div>'));
  $('[data-a=add]', sb).onclick = (ev) => addMenu(ev);
  host.appendChild(section('Screen shaders', sb, { doc: 'screen-shaders' }));

  // ---------- Sky shader ----------
  if (W.sky_shader) {
    const sk = W.sky_shader; const lic = SHADER_LICENSES[sk.source?.license];
    const k = h(`<div><div class="row" style="gap:6px"><b class="grow">${esc(sk.name)}</b><button class="icon" data-a="edit" data-tip="Edit the code.">${icon('code')}</button><button class="icon" data-a="del" data-tip="Remove the sky shader.">${icon('trash-2')}</button></div>
      ${sk.source ? `<div class="muted" style="font-size:.88em">${esc(creditLine(sk))}</div>` : ''}${lic?.warn ? `<div class="warn-t" style="font-size:.88em">${esc(lic.warn)}</div>` : ''}
      <div class="muted" style="font-size:.88em;margin-top:4px">Godot draws it as the sky (a Sky with this ShaderMaterial). Diffuser's viewport and renders keep the Background above; Unreal gets the Background, not the shader.</div></div>`);
    $('[data-a=del]', k).onclick = () => { checkpoint(); delete W.sky_shader; markDirty(); };
    $('[data-a=edit]', k).onclick = () => shaderDialog({ code: sk.code, name: sk.name, source: sk.source, onSave: (r) => { checkpoint(); W.sky_shader = { ...sk, code: r.code, name: r.name, source: r.source }; markDirty(); } });
    host.appendChild(section('Sky shader', k, { doc: 'screen-shaders' }));
  }
}

function effectRow(e, i, list) {
  const W = P.doc.world; const err = screenFxErrors(e); const k = classifyShader(e.code); const lic = SHADER_LICENSES[e.source?.license];
  const row = h(`<div class="sfx-row" style="border:1px solid var(--line);border-radius:6px;padding:6px;margin-bottom:6px">
    <div class="row" style="gap:6px"><input type="checkbox" data-a="on" ${e.enabled !== false ? 'checked' : ''} data-tip="Turn this effect on or off.">
      <b class="grow" style="min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(e.name)}</b>
      <span class="badge ${e.role === 'screen-spatial' ? 'convert' : 'native'}" data-tip="${esc(ROLE_LABEL[e.role])}">${e.role === 'screen-spatial' ? '3D' : '2D'}</span>
      <button class="icon" data-a="more" data-tip="Edit, move, remove.">${icon('ellipsis')}</button></div>
    ${err ? `<div class="warn-t" style="font-size:.88em;margin-top:4px">${err.line ? `Line ${err.line}: ` : ''}${esc(err.message)}</div>` : ''}
    ${e.source ? `<div class="muted" style="font-size:.86em;margin-top:3px">${esc(creditLine(e))}</div>` : ''}
    ${lic?.warn ? `<div class="warn-t" style="font-size:.86em">${esc(lic.warn)}</div>` : ''}
    ${e.source?.converted?.length ? `<div class="warn-t" style="font-size:.86em">Converted from Godot 3 (${esc(e.source.converted.join('; '))}). I will convert it, but I can't assure it will work.${e.source.convertedRisky ? ' Its depth maths was written for Godot 3 and may need fixing.' : ''}</div>` : ''}
    ${k.normal ? '<div class="warn-t" style="font-size:.86em">It reads the normal-roughness buffer, which Diffuser\'s preview doesn\'t have (it gets black). Godot gives it the real one.</div>' : ''}
    <div data-params></div></div>`);
  $('[data-a=on]', row).onchange = (ev) => { checkpoint(); e.enabled = ev.target.checked; W.screen_fx = [...list]; markDirty(); };
  $('[data-a=more]', row).onclick = (ev) => menu(ev, [
    ['Edit code…', () => shaderDialog({ code: e.code, name: e.name, source: e.source, onSave: (r) => { checkpoint(); Object.assign(e, { code: r.code, name: r.name, source: r.source, role: classifyShader(r.code).role === 'screen-spatial' ? 'screen-spatial' : 'screen-canvas', depth: classifyShader(r.code).depth }); W.screen_fx = [...list]; markDirty(); } }), '', false, false, 'code'],
    ['Move up', () => move(-1), '', i === 0, false, 'arrow-big-up'], ['Move down', () => move(1), '', i === list.length - 1, false, 'arrow-down'],
    ['Reset parameters', () => { checkpoint(); e.params = {}; W.screen_fx = [...list]; markDirty(); }, '', !Object.keys(e.params || {}).length, false, 'rotate-ccw'],
    ...(e.source?.url ? [['Open its page', () => openPage(e.source.url), '', false, false, 'link']] : []),
    null, ['Remove', () => { checkpoint(); list.splice(i, 1); W.screen_fx = [...list]; markDirty(); }, '', false, false, 'trash-2']]);
  const move = (d) => { checkpoint(); const j = i + d; list.splice(i, 1); list.splice(j, 0, e); W.screen_fx = [...list]; markDirty(); };
  // parameters: the shader's uniforms, as Godot's Inspector shows them
  const P2 = $('[data-params]', row);
  for (const u of k.uniforms) {
    if (/hint_(screen|depth|normal_roughness)_texture/.test(u.hints.join(','))) continue;
    const val = e.params?.[u.name] ?? u.def; const set = (v, soft) => { e.params = { ...(e.params || {}), [u.name]: v }; W.screen_fx = [...list]; markDirty(soft ? 'doc-soft' : 'doc'); };
    const label = u.name.replace(/_/g, ' ');
    const color = u.hints.some((x) => /source_color/.test(x));
    let r = null;
    if (/^(float|int|uint)$/.test(u.type)) {
      r = h(`<div class="prop"><label title="${esc(u.name)}">${esc(label)}</label><input value="${+val || 0}"><span></span></div>`); const rg = range(u.hints);
      numField($('input', r), { step: rg?.step || (u.type === 'float' ? 0.01 : 1), min: rg ? rg.min : -1e6, max: rg ? rg.max : 1e6, decimals: u.type === 'float' ? 3 : 0, onStart: () => checkpoint(), onChange: (v) => set(v, true), onEnd: () => markDirty() });
    } else if (u.type === 'bool') {
      r = h(`<div class="prop"><label>${esc(label)}</label><label><input type="checkbox" ${val ? 'checked' : ''}>On</label><span></span></div>`); $('input', r).onchange = (ev) => { checkpoint(); set(ev.target.checked); };
    } else if (/^vec[34]$/.test(u.type) && color) {
      const a = Array.isArray(val) ? val : [1, 1, 1, 1];
      r = h(`<div class="prop"><label>${esc(label)}</label><input type="color" value="${hex(a)}"><span></span></div>`); let started = false;
      $('input', r).oninput = (ev) => { if (!started) { checkpoint(); started = true; } set(unhex(ev.target.value, u.type === 'vec4' ? (a[3] ?? 1) : null), true); };
      $('input', r).onchange = () => { started = false; markDirty(); };
    } else if (/^[iu]?vec[234]$/.test(u.type)) {
      const n = +u.type.slice(-1); const a = Array.isArray(val) ? val.slice() : Array(n).fill(0);
      r = h(`<div class="prop"><label>${esc(label)}</label><div class="row" style="gap:3px">${Array.from({ length: n }, (_, j) => `<input data-j="${j}" value="${a[j] ?? 0}" style="width:44px">`).join('')}</div><span></span></div>`);
      for (const inp of $$('input', r)) numField(inp, { step: u.type.startsWith('vec') ? 0.01 : 1, decimals: u.type.startsWith('vec') ? 3 : 0, onStart: () => checkpoint(), onChange: (v) => { a[+inp.dataset.j] = v; set(a.slice(), true); }, onEnd: () => markDirty() });
    } else if (u.type === 'sampler2D') {
      const imgs = Object.values(P.doc.assets).filter((x) => x.kind === 'image');
      r = h(`<div class="prop"><label data-tip="A texture of the project (Assets), or a new image file.">${esc(label)}</label><select><option value="">${u.hints.some((x) => /default_black/.test(x)) ? 'Black' : 'White'} (default)</option>${imgs.map((x) => `<option value="img:${x.id}" ${val === 'img:' + x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}<option value="+">Open an image…</option></select><span></span></div>`);
      $('select', r).onchange = async (ev) => {
        let v = ev.target.value;
        if (v === '+') { const f = (await bridge.openFiles({ title: 'Open an image', filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }], multiple: false }))[0]; if (!f) { markDirty(); return; } v = addImage(f.name, f.data); }
        checkpoint(); set(v || null);
      };
    } else r = h(`<div class="prop dim"><label>${esc(label)}</label><span class="muted" style="font-size:.88em">${esc(u.type)}${u.array ? '[]' : ''}: set in Godot</span><span></span></div>`);
    P2.appendChild(r);
  }
  return row;
}

async function addMenu(ev) {
  menu(ev, [
    ['From godotshaders.com…', () => import('./gsbrowser.js').then((m) => m.openShaderBrowser()), '', false, false, 'globe'],
    ['Open a .gdshader file…', async () => {
      const f = (await bridge.openFiles({ title: 'Open a Godot shader', filters: [{ name: 'Godot shaders', extensions: ['gdshader', 'shader', 'gdshaderinc', 'txt'] }], multiple: false }))[0];
      if (f) shaderDialog({ code: new TextDecoder().decode(f.data), name: f.name.replace(/\.\w+$/, ''), source: { title: f.name.replace(/\.\w+$/, ''), license: 'other' }, adding: true });
    }, '', false, false, 'file-text'],
    ['Paste code…', () => shaderDialog({ code: '', name: '', source: null, adding: true }), '', false, false, 'clipboard-paste'],
  ], { below: ev.currentTarget });
}

// add (adding: true) or edit (onSave) a shader: its code, a name, and where it comes from
export function shaderDialog({ code = '', name = '', source = null, adding = false, onSave = null, url = '' } = {}) {
  const src = { title: '', author: '', license: 'other', url: url || '', ...(source || {}) };
  const d = openDialog(`<h3>${adding ? 'Add a Godot shader' : 'Edit the shader'}</h3>
    <div class="prop"><label>Name</label><input data-f="name" value="${esc(name || src.title || '')}" placeholder="What it does"><span></span></div>
    <div class="row" style="gap:8px;align-items:flex-start"><div class="grow">
      <div class="prop"><label>Author</label><input data-f="author" value="${esc(src.author || '')}"><span></span></div>
      <div class="prop"><label data-tip="The license the author gave it. It decides what you may do with it in your game.">License</label><select data-f="license">${Object.entries(SHADER_LICENSES).map(([k, x]) => `<option value="${k}" ${src.license === k ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select><span></span></div>
      <div class="prop"><label>Source page</label><input data-f="url" value="${esc(src.url || '')}" placeholder="https://"><span></span></div></div></div>
    <div data-lic class="warn-t" style="font-size:.9em;margin:4px 0"></div>
    <textarea data-f="code" spellcheck="false" style="width:100%;height:300px;font-family:var(--mono,monospace);font-size:12px;white-space:pre;tab-size:4" placeholder="shader_type canvas_item; …">${esc(code)}</textarea>
    <div data-kind class="muted" style="font-size:.9em;margin-top:4px"></div>
    <div class="btns"><button data-a="no">Cancel</button><button class="primary" data-a="yes">${icon(adding ? 'plus' : 'check')}${adding ? 'Add' : 'Save'}</button></div>`, { wide: true, onKey: (e) => { if (e.key === 'Escape') d.close(); } });
  const C = d.card; const ta = $('[data-f=code]', C);
  const kindLine = () => {
    const c = ta.value; const lic = SHADER_LICENSES[$('[data-f=license]', C).value]; $('[data-lic]', C).textContent = lic.warn || '';
    if (!/shader_type/.test(c)) { $('[data-kind]', C).textContent = 'Paste the shader\'s code (it starts with shader_type).'; return; }
    const k = classifyShader(c); const sel = S.sel.length;
    const where = { 'screen-canvas': 'It goes in the World\'s screen shaders.', 'screen-spatial': 'It goes in the World\'s screen shaders.', sky: 'It becomes the Godot sky.', mesh: sel ? `It goes on the ${sel} selected node(s).` : 'Select the meshes it is for first.', canvas: sel ? `It goes on the ${sel} selected node(s).` : 'Select the meshes it is for first.', other: 'Diffuser can\'t use this kind of shader.' }[k.role];
    $('[data-kind]', C).innerHTML = `<b>${esc(ROLE_LABEL[k.role])}</b>. ${adding ? esc(where) : ''}${k.godot3 ? ' <span class="warn-t">Written for Godot 3: Godot 3 names will be converted to Godot 4. I will convert it, but I can\'t assure it will work.</span>' : ''}`;
  };
  ta.oninput = kindLine; $('[data-f=license]', C).onchange = kindLine; kindLine();
  ta.addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('\t', s, ta.selectionEnd, 'end'); } });
  $('[data-a=no]', C).onclick = () => d.close();
  $('[data-a=yes]', C).onclick = () => {
    let c = ta.value; if (!/shader_type/.test(c)) { toast('That isn\'t a Godot shader: it has no shader_type line.', 'warn'); return; }
    const out = { name: $('[data-f=name]', C).value.trim() || 'Shader', source: { title: $('[data-f=name]', C).value.trim(), author: $('[data-f=author]', C).value.trim(), license: $('[data-f=license]', C).value, url: $('[data-f=url]', C).value.trim() } };
    if (!out.source.author && !out.source.url && out.source.license === 'other') out.source = null;
    try {
      if (adding) {
        const r = addShader(c, { name: out.name, source: out.source, ids: S.sel.slice() });
        toast({ screen: `"${out.name}" is in the World's screen shaders.`, sky: `"${out.name}" is the Godot sky.`, mesh: `"${out.name}" is on ${r.nodes?.length} mesh(es).` }[r.kind] + (r.converted.length ? ' Converted from Godot 3: I will convert it, but I can\'t assure it will work.' : ''));
      } else { if (isGodot3(c)) { const cv = convertGodot3(c); c = cv.code; out.source = { ...(out.source || {}), converted: cv.changes, convertedRisky: cv.risky }; } onSave?.({ ...out, code: c }); }
      d.close();
    } catch (err) { toast(esc(err.message), 'warn'); }
  };
  return d;
}
