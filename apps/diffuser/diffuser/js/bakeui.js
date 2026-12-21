// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Bake panel: frames, gas simulations and baked lighting, all in one place.
import { $, $$, h, esc, icon, toast, numField, section, typingIn } from './ui.js';
import { bus } from './state.js';
import { P, nodes, checkpoint, markDirty } from './doc.js';
import { bakeSettings, select, setShading } from './viewport.js';
import { gasStatus, bakeGas, clearBake, bakeAll, LIGHT_Q, lightSettings, lightmapStatus, bakeLighting, clearLighting, items } from './bake.js';

let busy = null;
export function createBakePanel(el) {
  const host = h('<div class="pane-scroll" data-doc="bake"></div>'); el.appendChild(host);
  const draw = () => {
    if (typingIn(host)) return;
    host.innerHTML = ''; const b = P.doc.bake ||= { fps: 30, length: 0, items: {} };
    // frames
    const bs = bakeSettings();
    const fr = h(`<div>
      <div class="prop"><label data-tip="Frames per second of baked simulations and exported caches.">Frame rate</label><select data-k="fps">${[24, 25, 30, 48, 50, 60].map((v) => `<option ${v === (b.fps || 30) ? 'selected' : ''}>${v}</option>`).join('')}</select><span></span></div>
      <div class="prop"><label data-tip="How many seconds to simulate. 0 = the length of the current animation (4 s when there is none).">Length (s)</label><input data-n="length" value="${b.length || 0}"><span></span></div>
      <div class="muted" style="font-size:.9em">${bs.fps} fps × ${bs.length.toFixed(2)} s = ${Math.round(bs.fps * bs.length) + 1} frames.</div></div>`);
    $('[data-k=fps]', fr).onchange = (e) => { checkpoint(); b.fps = +e.target.value; markDirty(); };
    numField($('[data-n=length]', fr), { step: 0.1, min: 0, max: 600, decimals: 2, onStart: () => checkpoint(), onChange: (v) => { b.length = v; }, onEnd: () => markDirty() });
    host.appendChild(section('Frames', fr, { doc: 'bake-frames' }));
    // simulations
    const gas = Object.values(nodes()).filter((n) => n.type === 'GasVolume3D');
    const sim = h(`<div>${gas.length ? gas.map((n) => { const s = gasStatus(n.id); return `<div class="bake-row ${s.state}" data-id="${n.id}"><span class="ic-fx">${icon('flame')}</span><a data-sel="${n.id}">${esc(n.name)}</a><span class="grow muted">${esc(s.text)}</span>
      <button class="icon" data-bake="${n.id}" data-tip="Bake this simulation.">${icon('flame')}</button><button class="icon" data-clear="${n.id}" ${items()['gas/' + n.id] ? '' : 'disabled'} data-tip="Forget its baked frames.">${icon('trash-2')}</button></div>`; }).join('') : '<div class="muted">No gas or fire in the scene (Add › Gas and fire).</div>'}
      ${gas.length > 1 ? `<button data-a="all" style="margin-top:6px">${icon('flame')}Bake all simulations</button>` : ''}
      <div class="muted" style="font-size:.88em;margin-top:6px">Particles are not baked here: Godot gets them 1:1, and they are baked into caches when you export to Blender, Unreal or Houdini.</div></div>`);
    $$('[data-sel]', sim).forEach((a) => (a.onclick = () => select([a.dataset.sel])));
    $$('[data-bake]', sim).forEach((x) => (x.onclick = async () => { x.disabled = true; await bakeGas(x.dataset.bake); }));
    $$('[data-clear]', sim).forEach((x) => (x.onclick = () => clearBake('gas/' + x.dataset.clear)));
    const all = $('[data-a=all]', sim); if (all) all.onclick = async () => { all.disabled = true; await bakeAll(); };
    host.appendChild(section('Simulations', sim, { doc: 'bake-sims' }));
    // lighting
    const ls = lightSettings(); const L = b.lighting; const st = lightmapStatus();
    const li = h(`<div>
      <div class="muted" style="font-size:.9em;margin-bottom:6px;line-height:1.45">Bakes the light of the scene (sun, lamps, sky and light bouncing between surfaces) into a light map, with the path tracer's rays. Then pictures are instant (Render › Engine › Baked lighting) and exports carry the light into Godot, Unreal and Blender.</div>
      <div class="seg" style="margin-bottom:6px">${Object.entries(LIGHT_Q).map(([k, q]) => `<button data-q="${k}" class="${(L.quality || 'good') === k ? 'on' : ''}" data-tip="${esc(q.tip)}">${q.label}</button>`).join('')}</div>
      <div class="prop"><label data-tip="Light-map pixels per metre (0 = the quality's default). More = sharper shadows, bigger maps.">Texel density</label><input data-n="density" value="${L.density || 0}"><span></span></div>
      <div class="prop adv"><label>Largest map</label><select data-k="max_size">${[512, 1024, 2048, 4096].map((v) => `<option ${v === (L.max_size || 2048) ? 'selected' : ''}>${v}</option>`).join('')}</select><span></span></div>
      <div class="prop"><label data-tip="Light bouncing off surfaces onto others (global illumination).">Bounces</label><label><input type="checkbox" data-c="bounces" ${L.bounces !== false ? 'checked' : ''}>On</label><span></span></div>
      <div class="row" style="margin-top:6px"><button class="primary" data-a="bakelight">${icon('sun')}Bake lighting</button><button data-a="stop" ${busy ? '' : 'disabled'}>${icon('square')}Stop</button><button data-a="clearlight" ${items().lightmap ? '' : 'disabled'}>${icon('trash-2')}Clear</button></div>
      ${busy ? `<div class="progress" style="margin-top:8px"><i style="width:${Math.round(busy.p * 100)}%"></i></div>` : ''}
      <div class="muted bake-light ${st.state}" style="font-size:.9em;margin-top:6px">${esc(st.text)}</div>
      ${items().lightmap ? `<button data-a="show" style="margin-top:6px">${icon('eye')}Show it (Rendered shading, baked lighting)</button>` : ''}</div>`);
    $$('[data-q]', li).forEach((x) => (x.onclick = () => { checkpoint(); L.quality = x.dataset.q; markDirty(); }));
    numField($('[data-n=density]', li), { step: 1, min: 0, max: 512, decimals: 0, onStart: () => checkpoint(), onChange: (v) => { L.density = v; }, onEnd: () => markDirty() });
    $('[data-k=max_size]', li).onchange = (e) => { checkpoint(); L.max_size = +e.target.value; markDirty(); };
    $('[data-c=bounces]', li).onchange = (e) => { checkpoint(); L.bounces = e.target.checked; markDirty(); };
    $('[data-a=bakelight]', li).onclick = () => runLightBake();
    $('[data-a=stop]', li).onclick = () => busy?.ctrl.abort();
    $('[data-a=clearlight]', li).onclick = () => clearLighting();
    const show = $('[data-a=show]', li); if (show) show.onclick = () => { P.doc.render.engine = 'baked'; markDirty(); setShading('rendered'); };
    host.appendChild(section('Lighting (light maps)', li, { doc: 'bake-lighting' }));
  };
  let t = 0; const soon = () => { clearTimeout(t); t = setTimeout(draw, 120); };
  bus.on('doc', soon); bus.on('bake', draw); bus.on('project-loaded', draw); bus.on('gas-progress', soon); bus.on('lightbake', soon);
  draw();
  return { onShow: draw };
}
export async function runLightBake() {
  if (busy) return;
  busy = { ctrl: new AbortController(), p: 0 }; bus.emit('lightbake');
  try { await bakeLighting({ signal: busy.ctrl.signal, onProgress: (p) => { busy.p = p; const el = document.querySelector('[data-doc=bake] .progress i'); if (el) el.style.width = Math.round(p * 100) + '%'; } }); }
  catch (e) { console.error(e); toast('The light bake failed: ' + esc(e.message), 'warn'); }
  finally { busy = null; bus.emit('lightbake'); bus.emit('bake'); }
}
