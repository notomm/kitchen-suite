// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Effect-chain editor used by the Mixer inspector and the Quick FX panel.
import { $, $$, esc, menu, menuAt, ask, toast, SET, setSetting } from './ui.js';
import { FX, FX_ORDER, PRESETS, fxItem, clonePreset } from './audio/fx.js';
import { ic } from './icons.js';

const LOG = (p) => p[8] === 'log';
const toSlider = (p, v) => LOG(p) ? Math.round(1000 * Math.log(v / p[2]) / Math.log(p[3] / p[2])) : v;
const fromSlider = (p, s) => LOG(p) ? +(p[2] * Math.pow(p[3] / p[2], s / 1000)).toFixed(p[4] < 1 ? 3 : 0) : +s;
const show = (p, v) => p[8] === 'src' ? '' : p[8] === 'sel' ? p[9][v | 0] : (p[4] >= 1 ? Math.round(v) : (+v).toFixed(p[4] < 0.01 ? 3 : 2)) + (p[6] ? ' ' + p[6] : '');
export const presetMenuItems = (apply) => [...Object.entries(PRESETS).map(([n, p]) => [n, () => apply(clonePreset(n), n), '', false, false, p.icon]),
  ...Object.keys(SET.fx_presets || {}).length ? [null, ...Object.entries(SET.fx_presets).map(([n, ch]) => [n, () => apply(JSON.parse(JSON.stringify(ch)), n), '', false, false, 'star'])] : []];

/**
 * renderChain(el, chain, onChange): onChange(structural, commit) is called on every edit.
 *   structural = effects were added/removed/reordered; commit = end of a drag (good moment for an undo step).
 * opts.before(): called before a change that should be undoable.
 */
export function renderChain(el, chain, onChange, opts = {}) {
  const before = opts.before || (() => { });
  el.innerHTML = `<div class="sect" data-doc="fx">${esc(opts.title || 'Effects')}<span class="spacer"></span>
      <button class="ghost" data-a="preset" title="Replace the effects with a ready-made chain (Pan Retro, Handheld, Radio, Cave…)">Presets ▾</button><button class="ghost" data-a="add" title="Add an effect at the end of the chain">+ Add ▾</button></div>
    ${chain.length ? '' : `<div class="hint">No effects yet. Pick a preset or add effects; they work in order, top to bottom.</div>`}
    <div class="fxlist">${chain.map((it, i) => card(it, i)).join('')}</div>
    ${chain.length ? `<div class="row end"><button class="ghost" data-a="save" title="Keep this chain under a name; it then appears in Presets">Save chain as preset…</button><button class="ghost" data-a="clear" title="Remove all effects">Clear</button></div>` : ''}`;
  const changed = (structural, commit = true) => { onChange(structural, commit); if (structural) renderChain(el, chain, onChange, opts); };
  const replace = (list) => { before(); chain.splice(0, chain.length, ...list); changed(true); };
  $('[data-a=preset]', el).onclick = (e) => menuAt(e.currentTarget, presetMenuItems(replace));
  $('[data-a=add]', el).onclick = (e) => menuAt(e.currentTarget, FX_ORDER.map(t => [FX[t].label, () => { before(); chain.push(fxItem(t)); changed(true); }, '', false, false, FX[t].icon]));
  $('[data-a=save]', el) && ($('[data-a=save]', el).onclick = async () => {
    const r = await ask('Save effect chain', [{ label: 'Name', value: 'My chain' }], 'Save'); if (!r || !r[0].trim()) return;
    await setSetting('fx_presets', { ...(SET.fx_presets || {}), [r[0].trim().slice(0, 30)]: JSON.parse(JSON.stringify(chain)) }); toast('Chain saved');
  });
  $('[data-a=clear]', el) && ($('[data-a=clear]', el).onclick = () => replace([]));
  $$('.fxcard', el).forEach(c => {
    const i = +c.dataset.i, it = chain[i];
    $('[data-a=on]', c).onchange = (e) => { before(); it.on = e.target.checked; c.classList.toggle('off', !it.on); changed(false); };
    $('[data-a=del]', c).onclick = () => { before(); chain.splice(i, 1); changed(true); };
    $('[data-a=up]', c).onclick = () => { if (i < 1) return; before(); chain.splice(i - 1, 0, chain.splice(i, 1)[0]); changed(true); };
    $('[data-a=dn]', c).onclick = () => { if (i >= chain.length - 1) return; before(); chain.splice(i + 1, 0, chain.splice(i, 1)[0]); changed(true); };
    $('.fxhead', c).ondblclick = () => { c.classList.toggle('fold'); };
    $$('[data-k]', c).forEach(inp => {
      const p = FX[it.type].params.find(x => x[0] === inp.dataset.k), em = inp.parentElement.querySelector('em');
      let started = false;
      inp.oninput = () => { if (!started) { before(); started = true; } it.p[p[0]] = p[8] === 'src' ? inp.value : p[8] === 'sel' ? +inp.value : fromSlider(p, inp.value); if (em) em.textContent = show(p, it.p[p[0]]); changed(false, false); };
      inp.onchange = () => { started = false; changed(false, true); };
      inp.parentElement.ondblclick = (e) => { if (e.target === inp || p[8] === 'src') return; before(); it.p[p[0]] = p[5]; if (p[8] !== 'sel') inp.value = toSlider(p, p[5]); else inp.value = p[5]; if (em) em.textContent = show(p, p[5]); changed(false); };
    });
  });
}
function card(it, i) {
  const d = FX[it.type]; if (!d) return '';
  return `<div class="fxcard ${it.on === false ? 'off' : ''}" data-i="${i}" data-doc="${d.doc}">
    <div class="fxhead" title="${esc(d.desc)}"><input type="checkbox" data-a="on" ${it.on === false ? '' : 'checked'} title="Switch this effect on or off (compare with and without)"><b>${ic(d.icon, 15)} ${esc(d.label)}</b><span class="spacer"></span>
      <i class="act" data-a="up" title="Move up (earlier in the chain)">▲</i><i class="act" data-a="dn" title="Move down">▼</i><i class="act" data-a="del" title="Remove this effect">${ic('x', 13)}</i></div>
    <div class="sliders">${d.params.map(p => `<label title="${esc(p[7])} (double-click to reset)"><span>${esc(p[1])}</span>${p[8] === 'src'
      ? `<select data-k="${p[0]}"><option value="">— choose a track —</option>${(window.panSources?.() || []).map(([v, l]) => `<option value="${esc(v)}" ${v === it.p[p[0]] ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><em></em>`
      : p[8] === 'sel'
      ? `<select data-k="${p[0]}">${p[9].map((o, k) => `<option value="${k}" ${k === (it.p[p[0]] | 0) ? 'selected' : ''}>${o}</option>`).join('')}</select><em></em>`
      : `<input type="range" data-k="${p[0]}" min="${LOG(p) ? 0 : p[2]}" max="${LOG(p) ? 1000 : p[3]}" step="${LOG(p) ? 1 : p[4]}" value="${toSlider(p, it.p[p[0]] ?? p[5])}"><em>${show(p, it.p[p[0]] ?? p[5])}</em>`}</label>`).join('')}</div></div>`;
}
