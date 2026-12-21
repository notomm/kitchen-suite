// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// File ▸ Export spritesheet… (Ctrl+Alt+E): the dialog with a live preview. While it is open in 3D, the render camera is shown in
// the viewport; closing the dialog removes it again (the 3D view has no camera of its own).
import { $, $$, esc, toast, NATIVE, SET, setSetting, download } from './ui.js';
import { ic } from './icons.js';
import { P, obj, is2D, selected, markDirty } from './core/doc.js';
import { showRenderCamera, VP } from './viewport.js';
import * as S from './spritesheet.js';
import { FX, newEffect } from './sheetfx.js';
import { zipSync, strToU8 } from '../vendor/jsm/libs/fflate.module.js';

const safe = (s) => String(s || 'sheet').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'sheet';
const joinPath = (dir, rel) => { const sep = dir.includes('\\') ? '\\' : '/'; return dir.replace(/[\\/]+$/, '') + sep + rel; };
/** the settings of the last spritesheet, kept in the project */
export const sheetSettings = () => ({ ...S.DEFAULT_SHEET, ...(SET.sheet || {}), ...(P.doc.spriteSheet || {}) });

export async function spritesheetDialog() {
  if (!P.doc) return; const anims = P.doc.anims.filter(a => a.name !== 'RESET'); if (!anims.length) return toast('Make an animation first', 'warn');
  const s = sheetSettings(); let dim = VP.dim; const cam = { ...S.renderCam() };
  const tops = (d) => P.doc.objects.filter(o => !o.parent && (d === '2d') === is2D(o));
  const sel = selected(); let only = (() => { let o = sel; while (o?.parent) o = obj(o.parent); const t = tops(dim); return o && t.includes(o) ? o.id : (dim === '3d' ? t.find(x => x.type === 'model')?.id : null) || null; })();
  const kitChars = () => P.doc.objects.filter(o => !o.parent && (dim === '2d') === is2D(o) && (o.type === 'model' || o.type === 'sprite' || P.doc.objects.some(c => c.parent === o.id)));
  const ks = P.doc.spriteSheet?.kit || {}; let kitShared = ks.shared !== false, kitSel = new Set((ks.chars || []).filter(id => obj(id))); if (!kitSel.size) kitChars().forEach(o => kitSel.add(o.id));
  let picked = new Set([P.doc.current && P.doc.current !== 'RESET' ? P.doc.current : anims[0].name]), pdir = 'S', preview = { frames: [], i: 0, raf: 0, last: 0 };
  const m = $('#bigModal');
  const html = () => `<div class="mini sheetdlg" data-doc="spritesheet"><b class="big">${ic('grid-3x3', 18)} Export spritesheet</b>
    <div class="sheetbody"><div class="sheetprev"><div class="pv"><canvas></canvas></div><div class="row center pvbar"><span class="muted small" data-pinfo></span></div>
      <div class="row center" data-pdirs></div></div>
    <div class="sheetopts">
      <div class="opts">
        <span>View</span><div class="seg2" data-dim><button data-v="3d" class="${dim === '3d' ? 'on' : ''}">3D</button><button data-v="2d" class="${dim === '2d' ? 'on' : ''}">2D</button></div>
        <span>Subject</span><select data-only><option value="">Everything in the ${dim.toUpperCase()} view</option>${tops(dim).map(o => `<option value="${o.id}" ${o.id === only ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
        <span>Animations</span><div class="animlist">${anims.map(a => `<label class="chk"><input type="checkbox" data-anim="${esc(a.name)}" ${picked.has(a.name) ? 'checked' : ''}> <span>${esc(a.name)} <i class="muted">${a.length.toFixed(2)} s</i></span></label>`).join('')}</div>
      </div>
      ${dim === '3d' ? `<div class="sect sm">${ic('video', 13)} Render camera</div><div class="opts">
        <span>Projection</span><div class="seg2" data-proj><button data-v="ortho" class="${cam.proj === 'ortho' ? 'on' : ''}" title="No perspective: every frame and direction the same size (most games)">Orthographic</button><button data-v="persp" class="${cam.proj === 'persp' ? 'on' : ''}">Perspective</button></div>
        <span>Elevation</span><div class="row"><input type="range" min="0" max="90" step="1" data-k="pitch" value="${cam.pitch}"><em data-o="pitch">${cam.pitch}°</em><span class="seg2 tiny" data-pitchp><button data-v="0" title="Side view (platformers)">Side</button><button data-v="30" title="Three-quarter view (isometric-style RPGs)">¾</button><button data-v="60" title="Top-down games">Top</button></span></div>
        <span>Base angle</span><div class="row"><input type="range" min="-180" max="180" step="5" data-k="yaw" value="${cam.yaw}"><em data-o="yaw">${cam.yaw}°</em></div>
        <span>Zoom</span><div class="row"><input type="range" min="0.4" max="3" step="0.05" data-k="zoom" value="${cam.zoom}"><em data-o="zoom">${(+cam.zoom).toFixed(2)}×</em></div>
        ${cam.proj === 'persp' ? `<span>Field of view</span><div class="row"><input type="range" min="10" max="80" step="1" data-k="fov" value="${cam.fov}"><em data-o="fov">${cam.fov}°</em></div>` : ''}
        <span>Directions</span><div class="seg2" data-dirs>${[1, 4, 8].map(n => `<button data-v="${n}" class="${+s.dirs === n ? 'on' : ''}" title="${S.DIRS[n].join(', ')}">${n === 1 ? '1 (front)' : n + '-dir'}</button>`).join('')}</div>
      </div>` : ''}
      <div class="sect sm">${ic('frame', 13)} Frames</div><div class="opts">
        <span>Frame size</span><div class="row"><input type="number" min="8" max="2048" data-n="frameW" value="${s.frameW}"> × <input type="number" min="8" max="2048" data-n="frameH" value="${s.frameH}"> px <select data-size><option value="">presets</option>${[32, 48, 64, 96, 128, 192, 256, 512].map(v => `<option>${v}</option>`).join('')}</select></div>
        <span>Pixels</span><div class="seg2" data-filter><button data-v="nearest" class="${s.filter === 'nearest' ? 'on' : ''}" title="Hard pixel edges, no smoothing: pixel art">Nearest</button><button data-v="bilinear" class="${s.filter === 'bilinear' ? 'on' : ''}" title="Smooth, anti-aliased edges">Bilinear</button></div>
        ${s.filter === 'nearest' ? `<span>Pixel size</span><div class="row"><input type="range" min="1" max="8" step="1" data-n="pixel" value="${s.pixel}"><em>${s.pixel} px</em><span class="muted small">each art pixel = ${s.pixel}×${s.pixel} screen pixels</span></div>` : ''}
        <span>FPS</span><div class="row"><input type="number" min="1" max="60" data-n="fps" value="${s.fps}"><span class="seg2 tiny" data-fpsp>${[6, 8, 12, 24, 30].map(v => `<button data-v="${v}" class="${+s.fps === v ? 'on' : ''}">${v}</button>`).join('')}</span></div>
        <span>Layout</span><div class="row"><span class="seg2" data-layout><button data-v="grid" class="${s.layout === 'grid' ? 'on' : ''}" title="A row per direction (or wrap after Columns)">Grid</button><button data-v="strip" class="${s.layout === 'strip' ? 'on' : ''}" title="Every frame in one row">Strip</button></span>${s.layout === 'grid' ? ` Columns <input type="number" min="0" max="64" data-n="columns" value="${s.columns}" title="0 = one row per direction">` : ''} Padding <input type="number" min="0" max="16" data-n="padding" value="${s.padding}"></div>
        <span></span><label class="chk"><input type="checkbox" data-pot ${s.pot ? 'checked' : ''}> <span>Power-of-two sheet size</span></label>
        <span>Background</span><div class="row"><label class="chk"><input type="checkbox" data-transp ${s.bg ? '' : 'checked'}> <span>Transparent</span></label>${s.bg ? `<input type="color" data-bg value="${s.bg}">` : ''}</div>
      </div>
      <div class="sect sm">${ic('sparkles', 13)} Effects <span class="muted small">applied to every frame, top first · also used by Batch Render All</span></div>
      <div class="fxlist">${(s.effects || []).map((e, i) => fxRow(e, i)).join('') || '<div class="hint">No effects: frames are written as rendered.</div>'}</div>
      <div class="row"><select data-fxadd><option value="">＋ Add an effect…</option>${Object.entries(FX).map(([k, f]) => `<option value="${k}">${esc(f.name)}</option>`).join('')}</select></div>
      <div class="sect sm">${ic('boxes', 13)} Spritesheet kit</div><div class="opts">
        <span>Characters</span><div class="animlist">${kitChars().map(o => `<label class="chk"><input type="checkbox" data-kc="${o.id}" ${kitSel.has(o.id) ? 'checked' : ''}> <span>${esc(o.name)}</span></label>`).join('') || '<span class="muted">No characters in this view.</span>'}</div>
        <span></span><label class="chk" title="Every character is framed by the same camera (distance, angle, size, resolution and directions), so they keep their sizes relative to each other. The Subject above is the reference."><input type="checkbox" data-shared ${kitShared ? 'checked' : ''}> <span>Apply camera to all in kit</span></label>
      </div>
      <div class="hint" data-summary></div>
    </div></div>
    <div class="trackprog" hidden><div class="progress"><i></i></div><span class="muted" data-msg></span><button data-cancel>Cancel</button></div>
    <div class="row end"><button data-x>Close</button><button data-batch title="Render the ticked animations for every character of the kit, with the same directions and camera, into one folder with a manifest">${ic('layers', 14)} Batch Render All…</button><button class="primary" data-go>${ic('package-open', 14)} Export…</button></div></div>`;
  const fxRow = (e, i) => { const f = FX[e.type]; return `<div class="fxrow ${e.on ? '' : 'off'}" data-fx="${i}" draggable="true"><div class="fxhead"><span class="grip" title="Drag to reorder">⠿</span><label class="chk"><input type="checkbox" data-fxon ${e.on ? 'checked' : ''}> <b>${esc(f.name)}</b></label><span class="spacer"></span>
      <button class="ghost icb" data-fxup title="Move up" ${i ? '' : 'disabled'}>${ic('chevron-up', 12)}</button><button class="ghost icb" data-fxdown title="Move down" ${i < s.effects.length - 1 ? '' : 'disabled'}>${ic('chevron-down', 12)}</button><button class="ghost icb" data-fxx title="Remove">${ic('x', 12)}</button></div>
      <div class="fxbody">${f.ui.filter(([k]) => k !== 'custom' || e.palette === 'custom').map(([k, label, type, a, b, step, unit]) => `<label class="fxp"><span>${esc(label)}</span>${type === 'color' ? `<input type="color" data-fk="${k}" value="${esc(e[k])}">`
        : type === 'check' ? `<input type="checkbox" data-fk="${k}" ${e[k] ? 'checked' : ''}>` : type === 'select' ? `<select data-fk="${k}">${a.map(([v, l]) => `<option value="${v}" ${String(e[k]) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
        : type === 'text' ? `<input data-fk="${k}" value="${esc(e[k])}">` : `<input type="range" min="${a}" max="${b}" step="${step}" data-fk="${k}" value="${e[k]}"><em>${e[k]}${unit ? ' ' + unit : ''}</em>`}</label>`).join('')}</div></div>`; };
  let job = null, timer = null;
  const close = () => { cancelAnimationFrame(preview.raf); showRenderCamera(null); job?.abort(); m.classList.remove('open'); m.innerHTML = ''; };
  const saveSettings = () => { P.doc.spriteSheet = { ...s, kit: { shared: kitShared, chars: [...kitSel] } }; if (dim === '3d') P.doc.renderCam = { ...cam }; setSetting('sheet', { ...s }); markDirty('sheet'); };
  const draw = () => {
    m.innerHTML = html(); m.classList.add('open');
    $('[data-x]', m).onclick = close; m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
    const seg = (q, f) => $$(q + ' button', m).forEach(b => b.onclick = () => { f(b.dataset.v); saveSettings(); draw(); });
    seg('[data-dim]', v => { dim = v; only = null; }); seg('[data-proj]', v => cam.proj = v); seg('[data-dirs]', v => { s.dirs = +v; if (!S.DIRS[s.dirs].includes(pdir)) pdir = 'S'; }); seg('[data-filter]', v => s.filter = v); seg('[data-layout]', v => s.layout = v);
    seg('[data-fpsp]', v => s.fps = +v); seg('[data-pitchp]', v => cam.pitch = +v);
    $('[data-only]', m).onchange = (e) => { only = e.target.value || null; refresh(); };
    $$('[data-anim]', m).forEach(c => c.onchange = () => { c.checked ? picked.add(c.dataset.anim) : picked.delete(c.dataset.anim); refresh(); });
    $$('[data-k]', m).forEach(r => r.oninput = () => { cam[r.dataset.k] = +r.value; const o = $(`[data-o="${r.dataset.k}"]`, m); o.textContent = r.dataset.k === 'zoom' ? (+r.value).toFixed(2) + '×' : r.value + '°'; saveSettings(); refresh(); });
    $$('[data-n]', m).forEach(i => i.onchange = () => { const k = i.dataset.n; s[k] = Math.max(+i.min || 0, Math.min(+i.max || 1e9, Math.round(+i.value) || 0)); saveSettings(); if (k === 'pixel') draw(); else refresh(); });
    $('[data-n="pixel"]', m)?.addEventListener('input', (e) => { e.target.nextElementSibling.textContent = e.target.value + ' px'; });
    $('[data-size]', m).onchange = (e) => { if (e.target.value) { s.frameW = s.frameH = +e.target.value; saveSettings(); draw(); } };
    $('[data-pot]', m).onchange = (e) => { s.pot = e.target.checked; saveSettings(); refresh(); };
    $('[data-transp]', m).onchange = (e) => { s.bg = e.target.checked ? null : '#2b2b2b'; saveSettings(); draw(); }; const bg = $('[data-bg]', m); if (bg) bg.onchange = (e) => { s.bg = e.target.value; saveSettings(); refresh(); };
    $('[data-go]', m).onclick = run; $('[data-batch]', m).onclick = batch;
    // effects: add, switch on/off, settings, reorder (buttons or drag)
    s.effects ||= []; const fxSave = (redraw) => { saveSettings(); if (redraw) draw(); else refresh(); };
    $('[data-fxadd]', m).onchange = (e) => { if (e.target.value) { s.effects.push(newEffect(e.target.value)); fxSave(true); } };
    $$('[data-fx]', m).forEach(row => { const i = +row.dataset.fx, e = s.effects[i];
      $('[data-fxon]', row).onchange = (ev) => { e.on = ev.target.checked; row.classList.toggle('off', !e.on); fxSave(false); };
      $('[data-fxup]', row).onclick = () => { s.effects.splice(i - 1, 0, s.effects.splice(i, 1)[0]); fxSave(true); };
      $('[data-fxdown]', row).onclick = () => { s.effects.splice(i + 1, 0, s.effects.splice(i, 1)[0]); fxSave(true); };
      $('[data-fxx]', row).onclick = () => { s.effects.splice(i, 1); fxSave(true); };
      $$('[data-fk]', row).forEach(inp => { const k = inp.dataset.fk, set = () => { e[k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? +inp.value : inp.tagName === 'SELECT' && /^\d+$/.test(inp.value) ? +inp.value : inp.value; };
        if (inp.type === 'range') inp.oninput = () => { const u = inp.nextElementSibling; u.textContent = inp.value + (u.textContent.match(/ \w+$/)?.[0] || ''); };
        inp.onchange = () => { set(); fxSave(k === 'palette'); }; });
      row.ondragstart = (ev) => { ev.dataTransfer.setData('text/fx', String(i)); row.classList.add('drag'); }; row.ondragend = () => row.classList.remove('drag');
      row.ondragover = (ev) => { ev.preventDefault(); }; row.ondrop = (ev) => { ev.preventDefault(); const from = +ev.dataTransfer.getData('text/fx'); if (Number.isNaN(from) || from === i) return; s.effects.splice(i, 0, s.effects.splice(from, 1)[0]); fxSave(true); }; });
    $$('[data-kc]', m).forEach(c => c.onchange = () => { c.checked ? kitSel.add(c.dataset.kc) : kitSel.delete(c.dataset.kc); saveSettings(); });
    $('[data-shared]', m).onchange = (e) => { kitShared = e.target.checked; saveSettings(); }; $('[data-cancel]', m).onclick = () => job?.abort();
    refresh();
  };
  // ---- the preview: the first picked animation, one direction, rendered at the real frame size
  const refresh = () => { clearTimeout(timer); timer = setTimeout(renderPreview, 120); summary(); };
  function summary() { const el = $('[data-summary]', m); if (!el) return; const list = [...picked].map(n => P.doc.anims.find(a => a.name === n)).filter(Boolean), dirs = dim === '3d' ? S.DIRS[s.dirs].length : 1;
    const parts = list.map(a => { const n = S.frameTimes(a, s.fps).length, L = S.layoutSheet(n, dirs, s); return `<b>${esc(a.name)}</b>: ${n} frame${n > 1 ? 's' : ''} × ${dirs} direction${dirs > 1 ? 's' : ''} → ${L.W}×${L.H} px`; });
    el.innerHTML = parts.length ? parts.join('<br>') + `<br><span class="muted">Writes a PNG + JSON per animation, and a Godot SpriteFrames (.tres) with an AnimatedSprite2D scene.</span>` : 'Pick at least one animation.'; }
  function renderPreview() {
    const a = [...picked][0]; const cv = $('.sheetprev canvas', m); if (!cv) return; cancelAnimationFrame(preview.raf);
    const pd = $('[data-pdirs]', m); const dirs = dim === '3d' ? S.DIRS[s.dirs] : ['S'];
    pd.innerHTML = dirs.length > 1 ? dirs.map(d => `<button class="ghost ${d === pdir ? 'on' : ''}" data-pd="${d}" title="Preview this direction">${d}</button>`).join('') : '';
    $$('[data-pd]', pd).forEach(b => b.onclick = () => { pdir = b.dataset.pd; renderPreview(); });
    if (!a) { showRenderCamera(null); return; }
    try {
      const anim = P.doc.anims.find(x => x.name === a), box = S.subjectBox(dim, only, [anim]), c = S.makeCamera(dim, box, cam, pdir, s.frameW / s.frameH);
      showRenderCamera(dim === '3d' ? c.camera : null);
      const times = S.frameTimes(anim, s.fps).slice(0, 120), ps = { ...s, frameW: Math.min(s.frameW, 512), frameH: Math.min(s.frameH, 512) };
      const k = Math.min(ps.frameW / s.frameW, ps.frameH / s.frameH); if (k < 1) { ps.frameW = Math.round(s.frameW * k); ps.frameH = Math.round(s.frameH * k); }
      preview.frames = times.map(t => new ImageData(S.renderFrame(dim, c.camera, c.target, ps, a, t, only), ps.frameW, ps.frameH)); preview.i = 0;
      cv.width = ps.frameW; cv.height = ps.frameH; cv.style.imageRendering = s.filter === 'nearest' ? 'pixelated' : 'auto'; cv.style.aspectRatio = `${s.frameW} / ${s.frameH}`;
      $('[data-pinfo]', m).textContent = `${a} · ${dirs.length > 1 ? pdir + ' · ' : ''}${times.length} frames at ${s.fps} fps · ${s.frameW}×${s.frameH}`;
      const ctx = cv.getContext('2d'); preview.last = 0;
      const tick = (now) => { preview.raf = requestAnimationFrame(tick); if (now - preview.last < 1000 / s.fps) return; preview.last = now; const f = preview.frames[preview.i++ % preview.frames.length]; if (f) ctx.putImageData(f, 0, 0); };
      preview.raf = requestAnimationFrame(tick);
    } catch (e) { $('[data-pinfo]', m).textContent = 'Preview: ' + e.message; }
  }
  // ---- batch render: the kit
  async function batch() {
    const list = [...picked], chars = [...kitSel].filter(id => obj(id)); if (!list.length) return toast('Pick at least one animation', 'warn'); if (!chars.length) return toast('Tick the characters of the kit', 'warn');
    let dir = null; if (NATIVE) { dir = await NATIVE.dialog({ mode: 'folder', title: 'Write the spritesheet kit into which folder?', defaultPath: SET.sheet_dir || undefined }); if (!dir) return; setSetting('sheet_dir', dir); }
    const bar = $('.trackprog', m), fill = $('.progress i', m), msg = $('[data-msg]', m); bar.hidden = false; $('[data-go]', m).disabled = $('[data-batch]', m).disabled = true; job = new AbortController(); cancelAnimationFrame(preview.raf);
    try { const r = await exportSheetKit({ dim, chars, anims: list, sheet: s, cam, shared: kitShared, ref: only, dir, signal: job.signal, onProgress: (i, n, a, d) => { fill.style.width = (i / n * 100) + '%'; msg.textContent = `${a}${dim === '3d' && s.dirs > 1 ? ' · ' + d : ''} · frame ${i} of ${n}`; } });
      toast(r.folder ? `Spritesheet kit written to ${r.folder}` : 'Spritesheet kit downloaded as a .zip'); for (const n of r.notes) toast(n, 'warn'); if (r.folder) NATIVE.openPath(r.folder); close(); }
    catch (e) { if (e.message === 'cancelled') toast('Batch render cancelled'); else toast('Batch render failed: ' + e.message, 'warn'); bar.hidden = true; $('[data-go]', m).disabled = $('[data-batch]', m).disabled = false; renderPreview(); }
    job = null;
  }
  // ---- export
  async function run() {
    const list = [...picked]; if (!list.length) return toast('Pick at least one animation', 'warn');
    let dir = null; if (NATIVE) { dir = await NATIVE.dialog({ mode: 'folder', title: 'Write the spritesheets into which folder?', defaultPath: SET.sheet_dir || undefined }); if (!dir) return; setSetting('sheet_dir', dir); }
    const bar = $('.trackprog', m), fill = $('.progress i', m), msg = $('[data-msg]', m); bar.hidden = false; $('[data-go]', m).disabled = true; job = new AbortController(); cancelAnimationFrame(preview.raf);
    try {
      const r = await exportSheets({ dim, only, anims: list, sheet: s, cam, dir, signal: job.signal, onProgress: (i, n, a, d) => { fill.style.width = (i / n * 100) + '%'; msg.textContent = `${a}${dim === '3d' && s.dirs > 1 ? ' · ' + d : ''} · frame ${i} of ${n}`; } });
      toast(r.folder ? `Spritesheets written to ${r.folder}` : 'Spritesheets downloaded as a .zip'); if (r.folder) NATIVE.openPath(r.folder); close();
    } catch (e) { if (e.message === 'cancelled') toast('Spritesheet export cancelled'); else toast('Spritesheet export failed: ' + e.message, 'warn'); bar.hidden = true; $('[data-go]', m).disabled = false; renderPreview(); }
    job = null;
  }
  draw();
}

/** make and write the spritesheets (also used by Claude's export_spritesheet). Returns { folder, files } */
export async function exportSheets({ dim, only = null, anims, sheet, cam, dir = null, signal, onProgress }) {
  const sheets = await S.makeSheets({ dim, only, anims, sheet, cam, signal, onProgress });
  const base = safe(P.doc.name || 'Spatula'), sub = only ? safe(obj(only)?.name) : base, files = {};
  const png = (sh) => `${safe(sh.anim)}.png`;
  for (const sh of sheets) { files[png(sh)] = sh.png; files[`${safe(sh.anim)}.json`] = strToU8(JSON.stringify(sh.json, null, 1)); }
  const first = sheets[0].dirs.length > 1 ? `${sheets[0].anim}_${sheets[0].dirs[0]}` : sheets[0].anim;
  files[`${sub}_frames.tres`] = strToU8(S.godotSpriteFrames(sheets, png)); files[`${sub}.tscn`] = strToU8(S.godotSpriteScene(sub, `${sub}_frames.tres`, first, sheets[0]));
  const folderName = `${sub} - Spritesheets`;
  if (dir && NATIVE) { const folder = joinPath(dir, folderName); for (const [n, b] of Object.entries(files)) await NATIVE.writeFile(joinPath(folder, n), b); return { folder, files: Object.keys(files) }; }
  const z = {}; for (const [n, b] of Object.entries(files)) z[folderName + '/' + n] = b; download(new Blob([zipSync(z, { level: 6 })], { type: 'application/zip' }), folderName + '.zip');
  return { folder: null, files: Object.keys(files) };
}

// ---------------------------------------------------------------- spritesheet kits: every character, the same animations, directions and camera
/**
 * Batch render a kit. chars = top-level object ids; anims = names; shared = one camera framing for every character (from `ref`,
 * so characters keep their sizes relative to each other); otherwise each character is fitted on its own.
 * An animation that does not move a character is borrowed from another character with the same rig profile and bones.
 * Writes <kit>/<character>/<animation>.png + .json + Godot files, and kit_manifest.json. Returns { folder, files, notes }.
 */
export async function exportSheetKit({ dim, chars, anims, sheet, cam, shared = true, ref = null, dir = null, signal, onProgress }) {
  const K = await import('./kits.js'), X = await import('./io/export.js'), THREE = await import('../vendor/three.module.js');
  const list = chars.map(obj).filter(Boolean); if (!list.length) throw new Error('choose the characters of the kit'); const notes = [], files = {};
  const groups = X.libraryGroups(K.characters()); const groupOf = (o) => groups.find(g => g.members.includes(o));
  // what each character plays: its own tracks, or a compatible character's (moved onto it)
  const plan = list.map(o => ({ o, anims: anims.map(n => { const a = P.doc.anims.find(x => x.name === n); if (!a) return null; if (K.relativeAnim(a, o)) return a;
    const donor = (groupOf(o)?.members || []).find(d => d !== o && K.relativeAnim(a, d)); if (donor) { const r = K.remapAnim(a, donor, o); r.name = a.name; return r; }
    notes.push(`${o.name} has no “${n}” (and no character with the same rig profile and bones has one): skipped.`); return null; }).filter(Boolean) }));
  const s = { ...S.DEFAULT_SHEET, ...sheet }, dirs = dim === '3d' ? (S.DIRS[s.dirs] || S.DIRS[1]) : ['S'];
  const total = plan.reduce((n, p) => n + p.anims.reduce((m, a) => m + S.frameTimes(a, s.fps).length, 0), 0) * dirs.length; let done = 0;
  let frameBox = null; if (shared) { const r = obj(ref) && list.includes(obj(ref)) ? obj(ref) : list[0], rp = plan.find(p => p.o === r); frameBox = S.subjectBox(dim, r.id, rp?.anims || []);
    // the shared frame must hold every character: grow it to the largest one (kept on the reference's ground point)
    for (const p of plan) { if (p.o === r) continue; const b = S.subjectBox(dim, p.o.id, p.anims), sz = b.getSize(new THREE.Vector3()), fs = frameBox.getSize(new THREE.Vector3());
      if (sz.x > fs.x || sz.y > fs.y || sz.z > fs.z) { const c = frameBox.getCenter(new THREE.Vector3()), nz = fs.max(sz); frameBox = new THREE.Box3().setFromCenterAndSize(dim === '3d' ? new THREE.Vector3(c.x, frameBox.min.y + nz.y / 2, c.z) : c, nz); } } }
  const manifest = { format: 'spatula-spritesheet-kit', version: 1, app: 'Spatula', name: P.doc.name, view: dim, sharedCamera: !!shared, reference: shared ? (obj(ref)?.name || list[0].name) : null,
    camera: dim === '3d' ? { projection: cam.proj, elevation: cam.pitch, baseAngle: cam.yaw, fov: cam.proj === 'persp' ? cam.fov : null, zoom: cam.zoom } : null,
    frameSize: [s.frameW, s.frameH], fps: s.fps, filter: s.filter, pixelSize: s.pixel, effects: (s.effects || []).filter(e => e.on), directions: dirs, characters: [] };
  for (const p of plan) { if (!p.anims.length) continue;
    const sheets = await S.makeSheets({ dim, only: p.o.id, anims: p.anims, sheet: s, cam, signal, frameBox, total, doneBefore: done, onProgress: (i, n, a, d) => onProgress?.(i, n, `${p.o.name} · ${a}`, d) });
    done += sheets.reduce((n, sh) => n + sh.json.frames.length, 0);
    const folder = safe(p.o.name), png = (sh) => `${safe(sh.anim)}.png`; const entry = { name: p.o.name, profile: K.profileOf(p.o), folder, animations: [] };
    for (const sh of sheets) { files[`${folder}/${png(sh)}`] = sh.png; files[`${folder}/${safe(sh.anim)}.json`] = strToU8(JSON.stringify(sh.json, null, 1)); entry.animations.push({ name: sh.anim, sheet: `${folder}/${png(sh)}`, data: `${folder}/${safe(sh.anim)}.json`, frames: sh.json.framesPerDirection, size: sh.json.size, pivot: sh.json.pivot }); }
    const first = sheets[0].dirs.length > 1 ? `${sheets[0].anim}_${sheets[0].dirs[0]}` : sheets[0].anim;
    files[`${folder}/${folder}_frames.tres`] = strToU8(S.godotSpriteFrames(sheets, png)); files[`${folder}/${folder}.tscn`] = strToU8(S.godotSpriteScene(p.o.name, `${folder}_frames.tres`, first, sheets[0]));
    manifest.characters.push(entry); }
  if (!manifest.characters.length) throw new Error('nothing to render: ' + (notes[0] || 'no animations'));
  manifest.notes = notes; files['kit_manifest.json'] = strToU8(JSON.stringify(manifest, null, 1));
  const folderName = `${safe(P.doc.name || 'Spatula')} - Spritesheet Kit`;
  if (dir && NATIVE) { const folder = joinPath(dir, folderName); for (const [n, b] of Object.entries(files)) await NATIVE.writeFile(joinPath(folder, n.split('/').join(dir.includes('\\') ? '\\' : '/')), b); return { folder, files: Object.keys(files), notes }; }
  const z = {}; for (const [n, b] of Object.entries(files)) z[folderName + '/' + n] = b; download(new Blob([zipSync(z, { level: 6 })], { type: 'application/zip' }), folderName + '.zip'); return { folder: null, files: Object.keys(files), notes };
}
