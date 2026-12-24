// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Render panel (engine, quality, output, animation: one choice instead of six menus) and the
// Render Result panel (stills, and videos while they render and after).
import { $, $$, h, esc, icon, toast, numField, section, menu, T } from './ui.js';
import { bus, S, SET, APP, setSetting } from './state.js';
import { bridge } from './bridge.js';
import { P, checkpoint, markDirty } from './doc.js';
import { RENDER_Q, VIEWPORT_Q, ENGINES, renderSettings, renderStill, denoiserInfo, loadDenoiser, viewportCustom } from './render.js';
import { viewportApi, setShading, VP, shownTime } from './viewport.js';
import { showPanel } from './panels.js';
import { FORMATS, VQUALITY, videoSettings, frameRange, outputSize, renderAnimation, cyclesFrames, pngToCanvas } from './video.js';
import { GAME_ENGINES, GAME_USES, GAME_FORMATS, GAME_SIZES, gameSettings, gamePlan, renderForEngine } from './gameout.js';

let last = null, running = null, lastVideo = null, blenderPath = null;
const RES = [['1920x1080', 'Full HD 1920×1080'], ['1280x720', 'HD 1280×720'], ['3840x2160', '4K 3840×2160'], ['1080x1920', 'Vertical 1080×1920'], ['1080x1080', 'Square 1080'], ['512x512', 'Icon 512'], ['256x256', 'Flipbook cell 256'], ['128x128', 'Flipbook cell 128']];
const FPS = [12, 24, 25, 30, 50, 60];
const fmtTime = (s) => (s < 60 ? `${s.toFixed(s < 10 ? 1 : 0)} s` : s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
const fmtBytes = (b) => (b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');

export function createRenderPanel(el) {
  const host = h('<div class="pane-scroll" data-doc="render"></div>'); el.appendChild(host);
  if (bridge.native) Promise.resolve(bridge.findBlender()).then((p) => { blenderPath = p || ''; draw(); });
  const draw = () => {
    // don't rebuild under a field being typed in; buttons and checkboxes keep focus after a click and must redraw
    const ae = document.activeElement; if (host.contains(ae) && ae.matches('input:not([type]), input[type=text], input[type=number], textarea')) return;
    const r = P.doc.render; const v = videoSettings(); host.innerHTML = '';
    const set = (k, val, soft) => { checkpoint(); r[k] = val; markDirty(soft ? 'doc-soft' : 'doc'); };
    const setV = (k, val) => { checkpoint(); v[k] = val; markDirty('doc'); };
    const eng = ENGINES[r.engine] ? r.engine : 'path'; const traced = eng === 'path' || eng === 'cycles' || eng === 'luxcore';
    // engine
    const den = denoiserInfo();
    const e = h(`<div class="prop" style="margin-bottom:6px"><label data-tip="How pictures and video frames are made. Material: real time, instant. Baked lighting: real time with the light baked in the Bake panel. Path tracer: light traced on the GPU for every frame. LuxCoreRender: the built-in production renderer (CPU or GPU, caustics). Cycles: Blender's renderer, run by Diffuser." data-doc="render-engine">Engine</label><select>${Object.entries(ENGINES).map(([k, x]) => `<option value="${k}" ${eng === k ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select><span></span></div>`);
    $('select', e).onchange = (ev) => set('engine', ev.target.value);
    host.appendChild(e);
    host.appendChild(h(`<div class="muted" style="font-size:.9em;line-height:1.45;margin:-2px 0 8px">${esc(ENGINES[eng].tip)}</div>`));
    if (eng === 'baked' && !P.doc.bake?.items?.lightmap) host.appendChild(h(`<div class="warn-t" style="font-size:.9em;margin-bottom:8px">No lighting is baked yet: until you bake it in the Bake panel, renders use the path tracer (slow for videos).</div>`));
    if (eng === 'cycles' && !bridge.native) host.appendChild(h(`<div class="warn-t" style="font-size:.9em;margin-bottom:8px">Cycles needs the desktop app and Blender 3.6 or newer.</div>`));
    else if (eng === 'cycles' && blenderPath === '') host.appendChild(h(`<div class="warn-t" style="font-size:.9em;margin-bottom:8px">Blender was not found: set it in Preferences › Blender.</div>`));
    else if (eng === 'cycles' && blenderPath) host.appendChild(h(`<div class="muted" style="font-size:.88em;margin-bottom:8px">Blender: ${esc(blenderPath)}. Diffuser builds the scene there (particles as caches, gas as OpenVDB) and Cycles renders it, on the GPU when Blender finds one.</div>`));
    if (eng === 'luxcore') {
      const L = h(`<div>
        <div class="prop"><label>Renderer</label><span data-a="st" class="muted">Checking…</span><span></span></div>
        <div class="prop"><label data-tip="CPU: works everywhere and supports every LuxCore feature. GPU: OpenCL, which NVIDIA, AMD and Intel drivers provide (much faster on big scenes; the first GPU render compiles LuxCore's kernels, which takes a few minutes once). If it can't start, the CPU renders instead.">Device</label><select data-k="lux_device"><option value="cpu" ${(r.lux_device || 'cpu') === 'cpu' ? 'selected' : ''}>CPU</option><option value="gpu" ${r.lux_device === 'gpu' ? 'selected' : ''}>GPU (OpenCL)</option></select><span></span></div>
        ${r.lux_device === 'gpu' ? `<div class="muted" style="color:var(--warn);font-size:.9em;line-height:1.45;margin:2px 0 6px">${SET.lux_cuda_failed
          ? 'On this computer LuxCoreRender 2.11 can\'t use the GPU (its CUDA start-up fails), so it renders on the CPU whatever this says. A future LuxCoreRender release should fix it. For GPU speed now, use the Path tracer or Cycles.'
          : 'LuxCoreRender 2.11 can\'t use the GPU with some newer NVIDIA cards and drivers (RTX 50 series, CUDA 13): Diffuser then renders on the CPU, and a future LuxCoreRender release should fix it. For dependable GPU speed, use the Path tracer or Cycles.'}</div>` : ''}
        <div class="prop"><label data-tip="Path tracing: fast and general. Bidirectional: also traces from the lights, the most accurate for caustics and light through small openings (CPU only, slower).">Light paths</label><select data-k="lux_light"><option value="path" ${(r.lux_light || 'path') === 'path' ? 'selected' : ''}>Path tracing</option><option value="bidir" ${r.lux_light === 'bidir' ? 'selected' : ''}>Bidirectional (CPU)</option></select><span></span></div>
        <div class="prop"><label data-tip="Bright patterns of light focused by glass and liquids (a glass on a table, light at the bottom of a pool). LuxCore traces photons from the lights first: the picture takes longer.">Caustics</label><label><input type="checkbox" data-c="lux_caustics" ${r.lux_caustics ? 'checked' : ''}>Trace caustics</label><span></span></div>
        <div class="prop adv"><label data-tip="Clamps rare very bright samples (fireflies). 0 = off (unbiased); 5-30 removes speckles at the cost of a little energy in caustics.">Firefly clamp</label><input data-n="lux_clamp" value="${r.lux_clamp ?? 0}"><span></span></div>
        <div class="prop"><label data-tip="Stop each picture (or video frame) early after this many seconds (0 = no limit). It is denoised either way.">Time limit (s)</label><input data-n="time_limit" value="${r.time_limit || 0}"><span></span></div>
        <div class="muted" style="font-size:.9em;line-height:1.45">Unbiased, spectral light transport by LuxCoreRender ${'2.11'} (Apache 2.0), included with Diffuser: no Blender needed. Materials, textures, normal and height maps (real displacement), lights, the world and HDRIs, glass and liquids with their colour inside are translated; particle sprites and gas are drawn over the picture as in the path tracer.</div></div>`);
      $$('[data-k]', L).forEach((s2) => (s2.onchange = () => set(s2.dataset.k, s2.value)));
      $('[data-c=lux_caustics]', L).onchange = (ev) => set('lux_caustics', ev.target.checked);
      $$('[data-n]', L).forEach((inp) => { const k = inp.dataset.n; numField(inp, { step: 1, min: 0, max: k === 'time_limit' ? 3600 : 1000, decimals: 0, onStart: () => checkpoint(), onChange: (val) => { r[k] = val; }, onEnd: () => markDirty() }); });
      Promise.resolve(bridge.luxInfo()).then((i) => { const st = $('[data-a=st]', L); if (!st) return;
        st.innerHTML = i.ok ? `<b>LuxCoreRender ${esc(i.version)}</b> <span class="tag">CPU</span>${i.devices?.length ? ` <span class="tag" title="${esc(i.devices.map((d) => d.name).join(', '))}">GPU ×${i.devices.length}</span>` : ''}` : `<span class="warn-t">${esc(i.error || 'Not available.')}</span>`; });
      host.appendChild(section('LuxCoreRender', L, { doc: 'render-luxcore' }));
    }
    if (eng === 'path') host.appendChild(section('Path tracer', h(`<div>
      <div class="prop"><label>Tracer</label><span><b>Diffuser Path Tracer</b> <span class="tag">GPU</span></span><span></span></div>
      <div class="muted" style="font-size:.9em;line-height:1.45">Light bounces, soft shadows, reflections, glass, emission and depth of field, with Intel's AI denoiser (OIDN). Videos keep the scene loaded between frames: the ray-tracing structure is built again only when geometry moves. ${den.state === 'nogpu' || !navigator.gpu ? '<span class="warn-t">WebGPU is not available here, so denoising uses Diffuser&rsquo;s own GPU denoiser (guided by colours, normals and depth) instead of OIDN.</span>' : den.state === 'error' ? '<span class="warn-t">The AI denoiser could not start (' + esc(den.error || '') + '): using Diffuser&rsquo;s GPU denoiser.</span>' : ''}</div></div>`), { doc: 'render-engine' }));
    // viewport (Rendered shading)
    const vq = h(`<div><div class="seg" style="margin-bottom:6px">${Object.entries(VIEWPORT_Q).map(([k, q]) => `<button data-vq="${k}" class="${r.viewport === k ? 'on' : ''}" data-tip="${esc(q.tip)}">${q.label}</button>`).join('')}</div>
      <div class="muted" style="font-size:.9em">${esc((VIEWPORT_Q[r.viewport] || VIEWPORT_Q.balanced).tip)}</div>
      <div class="row" style="margin-top:6px"><button data-a="rendered" class="${VP.shading === 'rendered' ? 'on' : ''}">${icon('aperture')}Rendered shading</button><span class="muted" style="font-size:.9em">or Z in the viewport header</span></div></div>`);
    $$('[data-vq]', vq).forEach((b) => (b.onclick = () => set('viewport', b.dataset.vq)));
    if (r.viewport === 'custom') {   // Advanced: the numbers behind the viewport, saved in the program's settings
      const c = viewportCustom(); const adv = h('<div style="margin-top:6px"></div>');
      const row = (k, label, tip, min, max, step) => { const e = h(`<div class="prop"><label data-tip="${esc(tip)}">${label}</label><input type="number" min="${min}" max="${max}" step="${step}" value="${c[k]}"><span></span></div>`);
        $('input', e).onchange = (ev) => { const v = Math.min(max, Math.max(min, +ev.target.value || 0)); ev.target.value = v; setSetting('viewport_custom', { ...viewportCustom(), [k]: v }); }; return e; };
      adv.append(row('scale', 'Resolution', 'Share of the viewport\'s pixels that are traced: 0.5 is half (fast), 1 is full (sharp).', 0.25, 1, 0.05),
        row('bounces', 'Bounces', 'How many times light bounces. 4-6 for most scenes; more for interiors.', 1, 32, 1),
        row('transmissive', 'Glass bounces', 'Extra bounces through glass and liquids.', 1, 32, 1),
        row('maxSamples', 'Stop at (samples)', 'The viewport stops refining here, which frees the GPU.', 1, 65536, 1),
        row('firstDenoise', 'Denoise from sample', 'First denoised picture (then again at 4x, 16x…). 0 turns the viewport denoiser off.', 0, 4096, 1),
        row('lowRes', 'While moving', 'Resolution of the quick picture while the camera moves.', 0.05, 1, 0.05));
      vq.insertBefore(adv, vq.children[2] || null);
    }
    $('[data-a=rendered]', vq).onclick = () => setShading(VP.shading === 'rendered' ? 'material' : 'rendered');
    host.appendChild(section('Viewport', vq, { doc: 'render-viewport', open: traced }));
    // quality (traced engines): one choice
    if (traced) {
      const q = h(`<div><div class="seg" style="margin-bottom:6px;flex-wrap:wrap">${Object.entries(RENDER_Q).map(([k, x]) => `<button data-q="${k}" class="${r.quality === k ? 'on' : ''}" data-tip="${esc(x.tip)}">${x.label}</button>`).join('')}</div>
        <div class="muted" style="font-size:.9em;margin-bottom:6px">${esc(RENDER_Q[r.quality]?.tip || '')} ${r.quality !== 'custom' ? `(${renderSettings().samples} samples, ${renderSettings().bounces} bounces, ${eng === 'cycles' ? 'Cycles denoiser' : eng === 'luxcore' ? 'OIDN' : 'AI denoise'})` : ''}</div>
        <div data-custom style="${r.quality === 'custom' ? '' : 'display:none'}">
          <div class="prop"><label data-tip="Rays per pixel. More = cleaner and slower. With the AI denoiser 64-256 is usually plenty.">Samples</label><input data-n="samples" value="${r.samples}"><span></span></div>
          <div class="prop"><label data-tip="How many times light bounces (4 at least). 4-6 for most scenes; glass and mirrors want more.">Bounces</label><input data-n="bounces" value="${r.bounces}"><span></span></div>
          <div class="prop"><label data-tip="Extra bounces through glass and liquids.">Glass bounces</label><input data-n="transmissive" value="${r.transmissive}"><span></span></div>
          <div class="prop"><label>Denoiser</label><select data-k="denoise"><option value="ai" ${r.denoise === 'ai' ? 'selected' : ''}>AI (Intel OIDN)</option><option value="fast" ${r.denoise === 'fast' ? 'selected' : ''}>Diffuser GPU denoiser (fast)</option><option value="off" ${r.denoise === 'off' ? 'selected' : ''}>Off</option></select><span></span></div>
        </div>
        ${eng === 'path' ? `<div class="prop adv"><label data-tip="Blurs glossy reflections a little on later bounces: removes fireflies, costs a tiny bit of accuracy.">Firefly filter</label><input data-n="filter_glossy" value="${r.filter_glossy ?? 0.5}"><span></span></div>
        <div class="prop"><label data-tip="Stop each picture (or video frame) early after this many seconds (0 = no limit). It is denoised either way.">Time limit (s)</label><input data-n="time_limit" value="${r.time_limit || 0}"><span></span></div>
        <div class="prop adv"><label data-tip="Videos: keep the ray-tracing structure (BVH) between frames while geometry doesn't move; only lights, materials and the camera are updated. Turn off only if a frame looks stale.">Persistent data</label><label><input type="checkbox" data-c="persistent" ${r.persistent !== false ? 'checked' : ''}>Keep the scene loaded</label><span></span></div>` : ''}</div>`);
      $$('[data-q]', q).forEach((b) => (b.onclick = () => set('quality', b.dataset.q)));
      $$('[data-n]', q).forEach((inp) => { const k = inp.dataset.n; numField(inp, { step: k === 'filter_glossy' ? 0.05 : 1, min: k === 'bounces' || k === 'transmissive' ? 4 : 0, max: k === 'samples' ? 100000 : k === 'time_limit' ? 3600 : 64, decimals: k === 'filter_glossy' ? 2 : 0, onStart: () => checkpoint(), onChange: (val) => { r[k] = val; }, onEnd: () => markDirty() }); });
      $$('[data-k]', q).forEach((s2) => (s2.onchange = () => set(s2.dataset.k, s2.value)));
      const pc = $('[data-c=persistent]', q); if (pc) pc.onchange = (ev) => set('persistent', ev.target.checked);
      host.appendChild(section('Quality', q, { doc: 'render-quality' }));
    }
    // output
    const o = h(`<div>
      <div class="prop"><label>Size</label><div class="row"><input data-n="width" value="${r.width}" style="width:64px"> × <input data-n="height" value="${r.height}" style="width:64px"><button class="icon" data-a="res" data-tip="Common sizes.">${icon('chevron-down')}</button></div><span></span></div>
      <div class="prop"><label data-tip="Render smaller to test quickly; 100% for the final picture.">Scale</label><select data-k="scale">${[25, 50, 75, 100, 200].map((x) => `<option value="${x}" ${+r.scale === x ? 'selected' : ''}>${x}%</option>`).join('')}</select><span></span></div>
      <div class="prop"><label>Camera</label><select data-k="camera"><option value="current" ${r.camera !== 'view' ? 'selected' : ''}>Current Camera3D</option><option value="view" ${r.camera === 'view' ? 'selected' : ''}>The viewport's view</option></select><span></span></div>
      <div class="prop"><label data-tip="A see-through background, to put the effect over other pictures: PNG, PNG sequence, GIF and flipbook keep it (MP4 and WebM can't).">Transparent</label><label><input type="checkbox" data-c="transparent" ${r.transparent ? 'checked' : ''}>Background</label><span></span></div></div>`);
    $$('[data-n]', o).forEach((inp) => numField(inp, { step: 1, min: 16, max: 8192, decimals: 0, onStart: () => checkpoint(), onChange: (val) => { r[inp.dataset.n] = val; }, onEnd: () => markDirty() }));
    $$('[data-k]', o).forEach((s2) => (s2.onchange = () => set(s2.dataset.k, s2.dataset.k === 'scale' ? +s2.value : s2.value)));
    $('[data-c=transparent]', o).onchange = (ev) => set('transparent', ev.target.checked);
    $('[data-a=res]', o).onclick = (ev) => menu(ev, RES.map(([val, l]) => [l, () => { checkpoint(); const [w2, h2] = val.split('x').map(Number); r.width = w2; r.height = h2; markDirty(); }]), { below: ev.currentTarget });
    host.appendChild(section('Output', o, { doc: 'render-output' }));
    // animation
    const b = P.doc.bake ||= { fps: 30, length: 0, items: {} }; const fr = frameRange(); const F = FORMATS[v.format] || FORMATS.mp4; const sz = outputSize(v.format);
    const a = h(`<div>
      <div class="prop"><label data-tip="Frames per second. Shared with the Bake panel, so simulations and videos line up frame by frame.">Frame rate</label><select data-k="fps">${[...new Set([...FPS, b.fps || 30])].sort((x, y) => x - y).map((x) => `<option value="${x}" ${(b.fps || 30) === x ? 'selected' : ''}>${x} fps</option>`).join('')}</select><span></span></div>
      <div class="prop"><label data-tip="Seconds to render; 0 = the animation's length (or 4 s without one). Shared with the Bake panel.">Length (s)</label><input data-b="length" value="${b.length || 0}"><span></span></div>
      <div class="prop"><label data-tip="First and last frame (frame 0 = 0 s). End 0 = to the end.">Frames</label><div class="row"><input data-v="start" value="${v.start || 0}" style="width:56px"> to <input data-v="end" value="${v.end || 0}" style="width:56px"></div><span></span></div>
      <div class="prop"><label data-tip="${esc(F.tip)}">Format</label><select data-k="format">${Object.entries(FORMATS).map(([k, x]) => `<option value="${k}" ${v.format === k ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select><span></span></div>
      ${F.video ? `<div class="prop"><label data-tip="How much detail the video keeps (its bit rate).">Video quality</label><div class="seg">${Object.entries(VQUALITY).map(([k, x]) => `<button data-vqual="${k}" class="${v.quality === k ? 'on' : ''}" data-tip="${esc(x.tip)}">${x.label}</button>`).join('')}</div><span></span></div>` : ''}
      ${eng === 'material' || eng === 'baked' ? `<div class="prop"><label data-tip="Blurs fast things (sparks, debris, the camera) like a real camera: each frame is drawn several times inside the shutter and averaged.">Motion blur</label><label><input type="checkbox" data-c="motion_blur" ${v.motion_blur ? 'checked' : ''}>On</label><span></span></div>
      ${v.motion_blur ? `<div class="prop"><label data-tip="Part of the frame time the shutter is open: 0.5 is the classic 180° shutter.">Shutter</label><input data-v="shutter" value="${v.shutter}"><span></span></div><div class="prop"><label data-tip="Pictures averaged per frame: more = smoother streaks, slower.">Steps</label><input data-v="blur_samples" value="${v.blur_samples}"><span></span></div>` : ''}` : ''}
      <div class="muted" style="font-size:.88em;margin-top:4px">${fr.count} frame${fr.count > 1 ? 's' : ''} (${fr.start}–${fr.end}) · ${(fr.count / fr.fps).toFixed(2)} s · ${sz.w}×${sz.h}${v.format === 'flipbook' ? ` · sheet ${Math.ceil(Math.sqrt(fr.count)) * sz.w}×${Math.ceil(fr.count / Math.ceil(Math.sqrt(fr.count))) * sz.h}` : ''}${r.transparent && !F.alpha ? ' · <span class="warn-t">this format has no transparency</span>' : ''}</div></div>`);
    $('[data-k=fps]', a).onchange = (ev) => { checkpoint(); b.fps = +ev.target.value; markDirty(); };
    $('[data-k=format]', a).onchange = (ev) => setV('format', ev.target.value);
    numField($('[data-b=length]', a), { step: 0.1, min: 0, max: 3600, decimals: 2, onStart: () => checkpoint(), onChange: (val) => { b.length = val; }, onEnd: () => markDirty() });
    $$('[data-v]', a).forEach((inp) => { const k = inp.dataset.v; numField(inp, { step: k === 'shutter' ? 0.05 : 1, min: k === 'blur_samples' ? 2 : 0, max: k === 'shutter' ? 1 : k === 'blur_samples' ? 32 : 100000, decimals: k === 'shutter' ? 2 : 0, onStart: () => checkpoint(), onChange: (val) => { v[k] = val; }, onEnd: () => markDirty() }); });
    $$('[data-vqual]', a).forEach((x) => (x.onclick = () => setV('quality', x.dataset.vqual)));
    const mb = $('[data-c=motion_blur]', a); if (mb) mb.onchange = (ev) => setV('motion_blur', ev.target.checked);
    host.appendChild(section('Animation', a, { doc: 'video-frames' }));
    host.appendChild(gameSection(eng));
    const go = h(`<div><div class="row" style="gap:6px"><button class="primary" style="flex:1;justify-content:center" data-a="go" data-sc="F12">${icon('aperture')}Render image</button><button class="primary" style="flex:1;justify-content:center" data-a="anim" data-sc="Ctrl+F12">${icon('clapperboard')}Render animation</button></div>
      <div class="muted" style="font-size:.88em;margin-top:8px;line-height:1.45">Faster: the Material or Baked lighting engine (frames in a fraction of a second), a lower Quality or Scale, or a Time limit per frame. ${eng === 'path' ? `This video would take about ${fmtTime(estimate(fr.count))} here.` : ''}</div></div>`);
    $('[data-a=go]', go).onclick = () => renderImage();
    $('[data-a=anim]', go).onclick = () => renderVideo();
    host.appendChild(go);
  };
  bus.on('doc', draw); bus.on('project-loaded', draw); bus.on('vp-state', draw);
  draw();
  return { onShow: draw };
}
// ---------- Game engine (0.12): renders in the formats Godot and Unreal use, with the files that use them ----------
function gameSection(eng) {
  const g = gameSettings(); const pl = gamePlan(g); const E = GAME_ENGINES[pl.engine];
  const setG = (k, val) => { checkpoint(); g[k] = val; markDirty('doc'); };
  const fmtOpts = (list, cur, F) => list.map((k) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${esc(F[k].label)}</option>`).join('');
  const STILL = { png: { label: 'PNG picture' }, exr: { label: 'EXR picture (HDR)' } };
  const sizeRow = `<div class="prop"><label data-tip="Width and height in pixels. Games usually show cutscenes at 1080p.">Size</label><div class="row"><input data-g="width" value="${g.width}" style="width:64px"> × <input data-g="height" value="${g.height}" style="width:64px"><button class="icon" data-a="gsize" data-tip="Common sizes.">${icon('chevron-down')}</button></div><span></span></div>`;
  const alphaRow = (tip) => `<div class="prop"><label data-tip="${esc(tip)}">Transparent</label><label><input type="checkbox" data-gc="${pl.use === 'flipbook' ? 'flip_alpha' : 'transparent'}" ${(pl.use === 'flipbook' ? g.flip_alpha !== false : g.transparent) ? 'checked' : ''}>Background</label><span></span></div>`;
  let body = '';
  if (pl.use === 'cutscene' || pl.use === 'background') {
    if (pl.use === 'background') body += `<div class="prop"><label>Kind</label><div class="seg"><button data-still="1" class="${g.still !== false ? 'on' : ''}" data-tip="One picture: the frame at the playhead.">Picture</button><button data-still="0" class="${g.still === false ? 'on' : ''}" data-tip="The animation (Animation › Frames), playing in a loop.">Looping video</button></div><span></span></div>`;
    body += sizeRow;
    if (pl.kind === 'still') body += `<div class="prop"><label data-tip="PNG: 8 bits, what menus and 2D games show. EXR: linear HDR (half float), for lighting and post effects.">Format</label><select data-g="still_format">${fmtOpts(['png', 'exr'], pl.fmt, STILL)}</select><span></span></div>`;
    else {
      body += `<div class="prop"><label data-tip="${esc(GAME_FORMATS[pl.fmt].tip)}">Format</label><select data-g="format">${fmtOpts(pl.formats, pl.fmt, GAME_FORMATS)}</select><span></span></div>`;
      if (pl.fmt === 'ogv' || pl.fmt === 'mp4') body += `<div class="prop"><label data-tip="${pl.fmt === 'ogv' ? 'Theora quality: Standard 6 (what Godot recommends), High 8, Maximum 10.' : 'How much detail the video keeps (its bit rate).'}">Quality</label><div class="seg">${Object.entries(VQUALITY).map(([k, x]) => `<button data-gq="${k}" class="${g.quality === k ? 'on' : ''}">${x.label}</button>`).join('')}</div><span></span></div>`;
    }
    body += alphaRow(E.short === 'Godot' ? 'A see-through background, to play over the game. Godot\'s videos (Theora) have none: it becomes a PNG sequence for an AnimatedSprite2D.' : 'A see-through background, to play over the game: HAP Alpha, PNG or EXR sequences keep it (MP4 can\'t).');
  } else if (pl.use === 'flipbook') {
    body += `<div class="prop"><label data-tip="Pixels per frame (cell). A power of two keeps the frames apart in mipmaps.">Cell size</label><select data-g="cell">${GAME_SIZES.cell.map((c) => `<option value="${c}" ${+g.cell === c ? 'selected' : ''}>${c}×${c}</option>`).join('')}</select><span></span></div>`;
    body += alphaRow('Particles need a see-through background (on by default).');
  } else {
    body += `<div class="prop"><label data-tip="The panorama is twice as wide as it is tall. 2048 is plenty for lighting and reflections; 4096 or 8192 when the sky shows sharp behind the scene.">Size</label><select data-g="pano">${GAME_SIZES.pano.map(([w, l]) => `<option value="${w}" ${+g.pano === w ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><span></span></div>`;
    body += `<div class="muted" style="font-size:.88em;margin:2px 0 4px">Taken from ${P.doc.render.camera !== 'view' && viewportApi.currentCameraNode() ? 'the Camera3D' : 'the viewport camera'}'s position, looking all around (six views joined), at the playhead's time, without glow.</div>`;
  }
  const what = pl.kind === 'panorama' ? `${pl.w}×${pl.h} ${pl.fmt === 'exr' ? 'EXR' : 'Radiance .hdr'} (HDR)` : pl.kind === 'still' ? `1 picture · ${pl.w}×${pl.h}` : pl.kind === 'flipbook' ? `${pl.frames} frames · ${pl.cols}×${pl.rows} grid of ${pl.w}×${pl.h} · sheet ${pl.cols * pl.w}×${pl.rows * pl.h}` : `${pl.frames} frames · ${pl.w}×${pl.h} · ${pl.range.fps} fps · ${(pl.frames / pl.range.fps).toFixed(2)} s`;
  const notes = pl.notes.map(([k, t]) => `<div class="${k === 'info' ? 'muted' : 'warn-t'}" style="font-size:.88em;margin-top:4px;line-height:1.4">${esc(t)}</div>`).join('');
  const el = h(`<div>
    <div class="prop"><label data-tip="Where the render goes: the formats it plays and the files that use it.">Engine</label><div class="seg">${Object.entries(GAME_ENGINES).map(([k, x]) => `<button data-ge="${k}" class="${pl.engine === k ? 'on' : ''}">${esc(x.label)}</button>`).join('')}</div><span></span></div>
    <div class="seg" style="margin:4px 0 8px;flex-wrap:wrap">${Object.entries(GAME_USES).map(([k, x]) => `<button data-gu="${k}" class="${pl.use === k ? 'on' : ''}" data-tip="${esc(x.tip)}">${icon(x.icon)}${esc(x.label)}</button>`).join('')}</div>
    ${body}
    <div class="muted" style="font-size:.88em;margin-top:6px">${what}${pl.kind === 'video' || pl.kind === 'sequence' || pl.kind === 'flipbook' ? ' (frames and frame rate: the Animation section)' : ''} · ${esc(ENGINES[eng].short)}</div>
    ${notes}
    <button class="primary" style="width:100%;justify-content:center;margin-top:8px" data-a="game" ${pl.notes.some((n) => n[0] === 'skip') ? 'disabled' : ''}>${icon('gamepad-2')}Render for ${esc(E.label)}…</button></div>`);
  $$('[data-ge]', el).forEach((b) => (b.onclick = () => setG('engine', b.dataset.ge)));
  $$('[data-gu]', el).forEach((b) => (b.onclick = () => setG('use', b.dataset.gu)));
  $$('[data-still]', el).forEach((b) => (b.onclick = () => setG('still', b.dataset.still === '1')));
  $$('[data-gq]', el).forEach((b) => (b.onclick = () => setG('quality', b.dataset.gq)));
  $$('select[data-g]', el).forEach((s2) => (s2.onchange = () => setG(s2.dataset.g, /^(cell|pano)$/.test(s2.dataset.g) ? +s2.value : s2.value)));
  $$('input[data-g]', el).forEach((inp) => numField(inp, { step: 1, min: 16, max: 8192, decimals: 0, onStart: () => checkpoint(), onChange: (val) => { g[inp.dataset.g] = val; }, onEnd: () => markDirty() }));
  const tc = $('[data-gc]', el); if (tc) tc.onchange = (ev) => setG(tc.dataset.gc, ev.target.checked);
  const gs = $('[data-a=gsize]', el); if (gs) gs.onclick = (ev) => menu(ev, GAME_SIZES.video.map(([w2, h2, l]) => [`${l}${l.includes('×') ? '' : ` ${w2}×${h2}`}`, () => { checkpoint(); g.width = w2; g.height = h2; markDirty(); }]), { below: ev.currentTarget });
  $('[data-a=game]', el).onclick = () => renderGame();
  return section('Game engine', el, { doc: 'game' });
}
export async function renderGame({ dest = null, quiet = false } = {}) {
  if (running) { if (!quiet) toast('A render is already running.'); return null; }
  showPanel('result');
  const ctrl = new AbortController(); running = { ctrl, p: 0, text: 'Preparing…', video: true }; bus.emit('render-result');
  const preview = document.createElement('canvas'); let shown = false;
  try {
    const res = await renderForEngine({ dest, signal: ctrl.signal,
      onStatus: (s) => { if (s.phase) running.text = s.phase; if (s.total && s.done != null) running.p = s.done / s.total; progressUI(); },
      onFrame: (canvas, st) => {
        if (preview.width !== canvas.width || preview.height !== canvas.height) { preview.width = canvas.width; preview.height = canvas.height; }
        const c2 = preview.getContext('2d'); c2.clearRect(0, 0, preview.width, preview.height); c2.drawImage(canvas, 0, 0);
        running.p = st.done / st.total; running.text = `Frame ${st.done} of ${st.total}${st.eta != null ? ` · about ${fmtTime(st.eta)} left` : ''}`;
        if (!shown) { shown = true; running.preview = preview; bus.emit('render-result'); } else progressUI();
      } });
    if (!res) return null;
    if (res.frames) {
      let pv = preview; if (res.previewPng) pv = await pngToCanvas(res.previewPng);
      lastVideo = { frames: res.frames, width: res.width, height: res.height, encoder: `${GAME_ENGINES[res.engine].short} ${res.format.toUpperCase()}${res.encoder ? ' · ' + res.encoder : ''}`, bytes: res.bytes, seconds: res.seconds, cancelled: res.cancelled, native: res.native, path: `${res.dir}/${res.main}`, preview: pv, at: performance.now() };
      if (!quiet) {
        const t = toast(`${GAME_ENGINES[res.engine].label}: ${res.files} file(s), ${fmtBytes(res.bytes)} in ${fmtTime(res.seconds)}.${res.native ? ' <a data-show>Show in folder</a>' : ''}`); const a2 = t?.querySelector?.('[data-show]'); if (a2) a2.onclick = () => bridge.showInFolder(`${res.dir}/${res.main}`);
        if (res.report.length) setTimeout(() => toast(res.report.map((r) => esc(r[1])).join('<br>'), 'warn'), 400);
      }
    }
    return res;
  } catch (e) { console.error(e); if (quiet) throw e; toast('The render failed: ' + esc(e.message), 'warn'); return null; }
  finally { running = null; bus.emit('render-result'); }
}
// path tracer seconds per frame from the last still (rough)
function estimate(n) { const per = last && last.engine === 'path' && last.samples ? last.seconds * renderSettings().samples / last.samples : 4; return per * n; }

export function createResultPanel(el) {
  const host = h('<div class="rr" data-doc="render-result"></div>'); el.appendChild(host);
  const draw = () => {
    host.innerHTML = '';
    const showVideo = lastVideo && (!last || lastVideo.at > last.at);
    const tb = h(`<div class="toolbar"><button class="primary" data-a="go" data-sc="F12">${icon('aperture')}Render</button><button data-a="anim" data-sc="Ctrl+F12">${icon('clapperboard')}Animation</button>${running ? `<button data-a="stop">${icon('square')}Stop</button>` : ''}
      ${showVideo ? `${lastVideo.native ? `<button data-a="folder">${icon('folder-open')}Show in folder</button>` : ''}` : `<button data-a="save" ${last ? '' : 'disabled'} data-tip="Save the picture as a PNG.">${icon('save')}Save PNG…</button><button data-a="copy" ${last ? '' : 'disabled'}>${icon('copy')}Copy</button>`}<span class="grow"></span><span class="muted" data-a="info"></span></div>`);
    host.appendChild(tb);
    const area = h('<div class="rr-area"></div>'); host.appendChild(area);
    if (running) area.appendChild(h(`<div class="rr-prog"><div class="progress"><i style="width:${Math.round((running.p || 0) * 100)}%"></i></div><div class="muted">${esc(running.text || 'Starting…')}</div></div>`));
    if (running?.preview) { running.preview.className = 'rr-img'; area.appendChild(running.preview); }
    else if (showVideo) {
      const V = lastVideo; let m;
      if (V.url && (V.format === 'mp4' || V.format === 'webm')) { m = document.createElement('video'); m.src = V.url; m.controls = true; m.loop = true; m.autoplay = true; m.muted = true; }
      else if (V.url) { m = document.createElement('img'); m.src = V.url; }
      else m = V.preview;
      if (m) { m.className = 'rr-img'; area.appendChild(m); }
      $('[data-a=info]', tb).textContent = `${V.frames} frames · ${V.width}×${V.height} · ${V.encoder} · ${fmtBytes(V.bytes)} · ${fmtTime(V.seconds)}${V.cancelled ? ' · stopped early' : ''}`;
    } else if (last) { last.canvas.className = 'rr-img'; area.appendChild(last.canvas); $('[data-a=info]', tb).textContent = `${last.width}×${last.height} · ${ENGINES[last.engine]?.short || ''}${last.samples ? ` · ${last.samples} samples` : ''} · ${last.seconds.toFixed(1)} s${last.denoiser && !/^none/.test(last.denoiser) ? ' · denoised: ' + last.denoiser : ''}${last.cancelled ? ' · stopped early' : ''}`; }
    else if (!running) area.appendChild(h('<div class="empty-note">No render yet. Press <kbd>F12</kbd> for a picture or <kbd>Ctrl+F12</kbd> for a video. Settings are in the Render panel.</div>'));
    $('[data-a=go]', tb).onclick = () => renderImage();
    $('[data-a=anim]', tb).onclick = () => renderVideo();
    const st = $('[data-a=stop]', tb); if (st) { st.disabled = !!running?.ctrl.signal.aborted; st.onclick = stopRender; }
    const sv = $('[data-a=save]', tb); if (sv) sv.onclick = savePng;
    const fo = $('[data-a=folder]', tb); if (fo) fo.onclick = () => bridge.showInFolder(lastVideo.path);
    const cp = $('[data-a=copy]', tb); if (cp) cp.onclick = async () => { try { const b = await new Promise((res) => last.canvas.toBlob(res, 'image/png')); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); toast('Picture copied.'); } catch { toast('Copying pictures is not allowed here: use Save PNG.', 'warn'); } };
  };
  bus.on('render-result', draw);
  draw();
  return { onShow: draw };
}
async function savePng() {
  if (!last) return;
  const p = await bridge.saveDialog({ title: 'Save render', defaultPath: `${P.doc.name}_render.png`, filters: [{ name: 'PNG picture', extensions: ['png'] }] });
  if (!p) return;
  const b = await new Promise((res) => last.canvas.toBlob(res, 'image/png'));
  const file = /\.png$/i.test(p) ? p : p + '.png'; const data = new Uint8Array(await b.arrayBuffer());
  await bridge.writeFile(file, data); toast('Render saved.');
  bus.emit('media-saved', { path: file, kind: 'image', format: 'png', width: last.canvas.width, height: last.canvas.height, engine: P.doc.render.engine || 'path', bytes: data.length, canvas: last.canvas });   // Kits › Media
}
// Stop answers at once; the samples already on the graphics card finish in the background
function stopRender() { if (!running || running.ctrl.signal.aborted) return; running.ctrl.abort(); running.text = T('render.stopping'); progressUI(); document.querySelectorAll('.rr [data-a=stop]').forEach((b) => { b.disabled = true; }); }
const progressUI = () => { if (running?.ctrl.signal.aborted) running.text = T('render.stopping'); const pb = document.querySelector('.rr-prog .progress i'); const tx = document.querySelector('.rr-prog .muted'); if (pb) pb.style.width = Math.round((running?.p || 0) * 100) + '%'; if (tx) tx.textContent = running?.text || ''; };
export async function renderImage() {
  if (running) return;
  if (P.doc.render.camera !== 'view' && !viewportApi.currentCameraNode()) { toast('There is no Camera3D: rendering the viewport\'s view instead. Add a camera with Shift+A for a fixed shot.'); }
  showPanel('result');
  const ctrl = new AbortController(); running = { ctrl, p: 0, text: 'Building the scene…' }; bus.emit('render-result');
  await new Promise((r) => setTimeout(r, 30));
  try {
    let res;
    if (P.doc.render.engine === 'cycles') {
      const rs = P.doc.render; const w = Math.max(16, Math.round(rs.width * rs.scale / 100)), hh = Math.max(16, Math.round(rs.height * rs.scale / 100)); const t0 = performance.now();
      const fr = Math.round(shownTime() * (viewportApi.bakeSettings().fps));   // what the viewport shows: with Live on, the liquid and gas are at the Live clock, not the timeline
      const out = await cyclesFrames({ frames: [fr], width: w, height: hh, transparent: rs.transparent, signal: ctrl.signal, onProgress: (pr) => { if (pr.phase) { running.text = pr.phase; progressUI(); } } });
      if (!out.frames.length) throw new Error(out.stopped ? 'Stopped.' : 'Blender rendered nothing.');
      res = { canvas: await pngToCanvas(out.frames[0].png), width: w, height: hh, samples: renderSettings().samples, seconds: (performance.now() - t0) / 1000, denoiser: 'Cycles (OpenImageDenoise)', engine: 'cycles' };
    } else res = await renderStill(viewportApi, { signal: ctrl.signal, onProgress: (pr) => { running.p = pr.total ? pr.samples / pr.total : 0; running.text = pr.phase || `${Math.floor(pr.samples)} / ${pr.total} samples · ${pr.elapsed.toFixed(1)} s`; progressUI(); } });
    if (!res.canvas) { toast(T('render.stopped_empty')); return; }   // stopped before the first sample: the last picture stays
    last = { ...res, at: performance.now() }; if (res.cancelled) toast(T('render.stopped', { samples: res.samples })); else toast(`Rendered in ${res.seconds.toFixed(1)} s${res.samples ? ` (${res.samples} samples)` : ''}.`);
    if (res.notes?.length) toast(res.notes.map(esc).join('<br>'), 'warn');   // LuxCoreRender: what it could not use, or a GPU that fell back to the CPU
  } catch (e) { console.error(e); toast('The render failed: ' + esc(e.message), 'warn'); }
  finally { running = null; bus.emit('render-result'); }
}
export async function renderVideo({ dest = null, quiet = false } = {}) {
  if (running) { if (!quiet) toast('A render is already running.'); return null; }
  if (P.doc.render.camera !== 'view' && !viewportApi.currentCameraNode()) toast('There is no Camera3D: rendering the viewport\'s view. Add a camera with Shift+A for a fixed shot.');
  showPanel('result');
  const ctrl = new AbortController(); running = { ctrl, p: 0, text: 'Preparing…', video: true }; bus.emit('render-result');
  let res = null;
  try {
    const preview = document.createElement('canvas'); let shown = false;
    res = await renderAnimation({ dest, signal: ctrl.signal,
      onStatus: (s) => { if (s.phase) running.text = s.phase + (running.eta ? ` · about ${fmtTime(running.eta)} left` : ''); if (s.total && s.done != null) running.p = s.done / s.total; progressUI(); },
      onFrame: (canvas, st) => {
        if (preview.width !== canvas.width || preview.height !== canvas.height) { preview.width = canvas.width; preview.height = canvas.height; }
        preview.getContext('2d').clearRect(0, 0, preview.width, preview.height); preview.getContext('2d').drawImage(canvas, 0, 0);
        running.eta = st.eta; running.p = st.done / st.total; running.text = `Frame ${st.done} of ${st.total} · ${st.perFrame.toFixed(st.perFrame < 1 ? 2 : 1)} s per frame · about ${fmtTime(st.eta)} left`;
        if (!shown) { shown = true; running.preview = preview; bus.emit('render-result'); } else progressUI();
      } });
    if (!res) return null;
    if (res.frames) {
      lastVideo = { ...res, preview, at: performance.now() };
      if (!quiet) { const t = toast(`${res.cancelled ? 'Stopped: ' : ''}${res.frames} frames rendered in ${fmtTime(res.seconds)} (${fmtBytes(res.bytes)}).${res.native ? ' <a data-show>Show in folder</a>' : ''}`); const a = t?.querySelector?.('[data-show]'); if (a) a.onclick = () => bridge.showInFolder(res.path); }
    }
    return res;
  } catch (e) { console.error(e); if (quiet) throw e; toast('The video render failed: ' + esc(e.message), 'warn'); return null; }
  finally { running = null; bus.emit('render-result'); }
}
export const lastRender = () => last;
export const renderRunning = () => !!running;
export const preloadDenoiser = () => { if (navigator.gpu) loadDenoiser(true); };
