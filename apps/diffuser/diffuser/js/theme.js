// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Customize Theme: identical in every Kitchen Suite program (guide §3), plus the
// shared .uitheme file format (guide §6).
import { $, $$, h, esc, icon, toast, ask, debounce, section, confirmBox } from './ui.js';
import { SET, setSetting, bus, APP } from './state.js';
import { bridge } from './bridge.js';
import * as KT from '/kitchen-ui/themes.mjs';

export const VARS = ['bg', 'panel', 'raised', 'header', 'panel2', 'hover', 'primary', 'field', 'text', 'muted', 'acc', 'border', 'line', 'sel'];
export const VAR_LABELS = { bg: 'Background', panel: 'Panels', raised: 'Raised cards', header: 'Top bar and headers', panel2: 'Buttons', hover: 'Hover', primary: 'Main buttons', field: 'Input fields', text: 'Text', muted: 'Secondary text', acc: 'Accent', border: 'Borders', line: 'Lines', sel: 'Selected rows' };
const BASE = { bg: '#1d1d1d', panel: '#303030', raised: '#3d3d3d', header: '#2b2b2b', panel2: '#545454', hover: '#656565', primary: '#6a6a6a', field: '#1d1d1d', text: '#e5e5e5', muted: '#a0a0a0', acc: APP.accent, border: '#3a3a3a', line: '#232323', sel: '#4a4a4a' };
const EXTRA_DEFAULT = { view: '#393939' };

// Ready themes: the same values as Whisk and Pan (Pan 0.5 is the reference); each app keeps its own accent
// in its own dark theme and in Daylight. `view` is the 3D viewport background (Whisk's values).
const P = (c, view) => ({ colors: { ...BASE, ...c }, extra: { view } });
// The ready themes come from the suite (packages/suite-core/ui/themes.mjs): Diffuser Dark and Light first, then every
// other program's Dark and Light, then the shared looks. Same names and colours in every Kitchen Suite program.
export const PRESETS = Object.fromEntries(KT.presetsFor('diffuser').map((p) => [p.name, P(p.colors, p.extra.view)]));
export const BUNDLED_FONTS = ['Inter', 'Space Grotesk', 'JetBrains Mono', 'Silkscreen', 'Press Start 2P', 'VT323'];
export const WINDOWS_FONTS = ['Segoe UI', 'Arial', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Tahoma', 'Trebuchet MS', 'Verdana', 'Bahnschrift', 'Cascadia Code'];

export function defaultTheme() {
  return { format: 'ui-theme', version: 1, name: 'Diffuser Dark', app: APP.name, colors: { ...BASE }, extra: { diffuser: { ...EXTRA_DEFAULT } }, font: { family: 'Segoe UI', size: 13 }, radius: 4, wallpaper: null };
}
let T = defaultTheme();
export const currentTheme = () => T;

const hx = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mixHex = (a, b, t) => { const x = hx(a), y = hx(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lum = (h) => { const [r, g, b] = hx(h).map((v) => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : null);
const num = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);

// Reads any theme file (current .uitheme, or the old whisk-theme / pan-theme files).
export function sanitizeTheme(o) {
  if (!o || typeof o !== 'object') throw new Error('This is not a theme file.');
  if (o.format === 'whisk-theme' || o.format === 'pan-theme') {
    const t = o.theme || {};
    o = { format: 'ui-theme', version: 1, name: o.name || 'Imported theme', colors: { ...t, ...(t.colors || {}) }, font: { family: t.font || t.fontFamily, size: t.fontSize || t.size }, radius: t.radius ?? t.round };
  }
  if (o.format !== 'ui-theme') throw new Error('This is not a theme file (.uitheme).');
  const d = defaultTheme();
  const out = { ...d, name: String(o.name || 'My theme').slice(0, 60), app: o.app || APP.name };
  for (const k of VARS) out.colors[k] = hex(o.colors?.[k]) || d.colors[k];
  out.extra = {};
  for (const [app, vals] of Object.entries(o.extra || {})) {   // keep other programs' entries
    if (typeof vals !== 'object' || !vals) continue;
    out.extra[app] = {}; for (const [k, v] of Object.entries(vals)) if (hex(v)) out.extra[app][k] = hex(v);
  }
  out.extra.diffuser = { ...EXTRA_DEFAULT, ...(out.extra.diffuser || {}) };
  const f = o.font || {};
  out.font = { family: String(f.family || d.font.family).slice(0, 80), size: num(f.size, 11, 16, 13) };
  if (typeof f.data === 'string' && f.data.startsWith('data:')) { out.font.data = f.data; out.font.file = String(f.file || 'font'); }
  out.radius = num(o.radius, 0, 12, 4);
  const w = o.wallpaper;
  out.wallpaper = w && typeof w.image === 'string' && w.image.startsWith('data:image/') ? {
    image: w.image, fit: ['cover', 'contain', 'center', 'tile'].includes(w.fit) ? w.fit : 'cover',
    opacity: num(w.opacity, 0, 1, 1), blur: num(w.blur, 0, 30, 0), dim: num(w.dim, 0, 1, 0.35), panels: num(w.panels, 0, 1, 0.15),
  } : null;
  return out;
}

let fontFaceEl = null;
export function applyTheme(t = T) {
  T = t;
  const r = document.documentElement.style;
  for (const k of VARS) r.setProperty('--' + k, t.colors[k]);
  r.setProperty('--view', t.extra?.diffuser?.view || EXTRA_DEFAULT.view);
  // derived colours, computed exactly like Whisk and Pan
  const c = t.colors;
  r.setProperty('--acc2', c.acc); r.setProperty('--warm', mixHex(c.acc, '#ffffff', 0.3));
  r.setProperty('--onbg', mixHex(c.panel2, c.text, 0.2)); r.setProperty('--border2', mixHex(c.border, c.text, 0.15));
  r.setProperty('--htext', lum(c.header) < 0.5 ? '#ececec' : '#1d2530'); r.setProperty('--ptext', lum(c.primary) < 0.55 ? '#ffffff' : '#111111');
  r.setProperty('--radius', t.radius + 'px');
  r.setProperty('--fs', t.font.size + 'px');
  // light themes need dark text on accent buttons; the variables handle the rest
  if (t.font.data) {
    if (!fontFaceEl) { fontFaceEl = document.createElement('style'); document.head.appendChild(fontFaceEl); }
    fontFaceEl.textContent = `@font-face{font-family:"UserThemeFont";src:url(${t.font.data});}`;
    r.setProperty('--font', '"UserThemeFont", "Segoe UI", Inter, sans-serif');
  } else r.setProperty('--font', `"${t.font.family}", "Segoe UI", Inter, system-ui, sans-serif`);
  const wp = document.getElementById('wallpaper');
  const w = t.wallpaper;
  document.body.classList.toggle('has-wp', !!w);
  if (w && wp) {
    wp.style.backgroundImage = `url(${w.image})`;
    wp.style.backgroundSize = w.fit === 'tile' ? 'auto' : w.fit === 'center' ? 'auto' : w.fit;
    wp.style.backgroundRepeat = w.fit === 'tile' ? 'repeat' : 'no-repeat';
    wp.style.backgroundPosition = 'center';
    wp.style.opacity = w.opacity; wp.style.filter = w.blur ? `blur(${w.blur}px)` : '';
    r.setProperty('--wp-dim', w.dim); r.setProperty('--wp-panels', w.panels);
    // dialogs and menus stay opaque
    r.setProperty('--solid-bg', t.colors.bg); r.setProperty('--solid-panel', t.colors.panel);
  } else if (wp) { wp.style.backgroundImage = ''; r.setProperty('--wp-panels', 0); }
  bus.emit('theme', t);
}
const saveTheme = debounce(() => setSetting('theme', T), 400);
export function setTheme(t, { save = true } = {}) { applyTheme(t); if (save) saveTheme(); }
export function initTheme() {
  try { T = SET.theme ? sanitizeTheme(SET.theme) : defaultTheme(); } catch { T = defaultTheme(); }
  applyTheme(T);
}
export function presetTheme(name) {
  const p = PRESETS[name] || SET.myThemes.find((x) => x.name === name);
  if (!p) return null;
  if (p.format) return sanitizeTheme({ ...p, font: T.font, wallpaper: T.wallpaper, radius: p.radius ?? T.radius });
  const t = sanitizeTheme({ ...T, name, colors: p.colors, extra: { ...T.extra, diffuser: p.extra } });
  return t;
}

export function exportThemeBytes() {
  return new TextEncoder().encode(JSON.stringify({ ...T, format: 'ui-theme', version: 1, app: APP.name }, null, 1));
}
export async function exportThemeFile() {
  const p = await bridge.saveDialog({ title: 'Export theme', defaultPath: (T.name || 'theme') + '.uitheme', filters: [{ name: 'UI theme', extensions: ['uitheme'] }] });
  if (!p) return;
  await bridge.writeFile(p, exportThemeBytes());
  toast(`Theme exported: ${esc(p.split(/[\\/]/).pop())}`);
}
export function loadThemeBytes(u8, name = '') {
  let o;
  try { o = JSON.parse(new TextDecoder().decode(u8)); } catch { throw new Error(`"${name}" is not a theme file: it could not be read as text.`); }
  const t = sanitizeTheme(o);
  setTheme(t); toast(`Theme "${esc(t.name)}" loaded.`);
  bus.emit('theme-editor-refresh');
}
export async function loadThemeFile() {
  const files = await bridge.openFiles({ title: 'Load theme', filters: [{ name: 'UI theme', extensions: ['uitheme', 'json'] }], multiple: false });
  for (const f of files) { try { loadThemeBytes(f.data, f.name); } catch (e) { toast(esc(e.message), 'warn'); } }
}

// ---------- the Customize Theme panel ----------
export function renderThemeEditor(el, { onDone } = {}) {
  el.innerHTML = '';
  const wrap = h('<div class="pane-scroll theme-ed k-themepanel" data-doc="theme"></div>');   // the suite's one theme-panel look
  el.appendChild(wrap);
  const draw = () => {
    wrap.innerHTML = '';
    const head = h(`<div class="row" style="margin-bottom:10px"><b class="grow">Customize Theme</b><button class="primary" data-tip="Go back to the workspace you came from." data-doc="theme">${icon('check')}Done</button></div>`);
    $('button', head).onclick = () => onDone && onDone();
    wrap.appendChild(head);
    // ready themes
    const pres = h('<div class="themes"></div>');
    const all = [...Object.keys(PRESETS), ...SET.myThemes.map((m) => m.name)];
    for (const name of all) {
      const p = PRESETS[name] || SET.myThemes.find((m) => m.name === name);
      const c = p.colors;
      const sw = h(`<button class="${T.name === name ? 'on' : ''}" data-tip="Use the ${esc(name)} theme." data-doc="theme"><div class="sw3"><i style="background:${c.bg}"></i><i style="background:${c.panel}"></i><i style="background:${c.acc}"></i></div><span>${esc(name)}</span>${PRESETS[name] ? '' : '<em class="x" data-tip="Delete this theme.">✕</em>'}</button>`);
      sw.onclick = (e) => {
        if (e.target.closest('.x')) { setSetting('myThemes', SET.myThemes.filter((m) => m.name !== name)); draw(); return; }
        const t = presetTheme(name); if (t) { setTheme(t); draw(); }
      };
      pres.appendChild(sw);
    }
    wrap.appendChild(section('Ready themes', pres, { doc: 'theme' }));
    // colours
    const grid = h('<div class="colors-grid"></div>');
    const addColor = (label, get, set) => {
      grid.appendChild(h(`<span>${esc(label)}</span>`));
      const inp = h(`<input type="color" value="${get()}">`);
      inp.oninput = () => { set(inp.value); T.name = T.name.endsWith(' (edited)') || T.name === 'My theme' ? T.name : T.name + ' (edited)'; setTheme({ ...T }); };
      grid.appendChild(inp);
    };
    for (const k of VARS) addColor(VAR_LABELS[k], () => T.colors[k], (v) => (T.colors[k] = v));
    addColor('3D viewport background', () => T.extra.diffuser.view, (v) => (T.extra.diffuser.view = v));
    wrap.appendChild(section('Colours', grid, { doc: 'theme' }));
    // font
    const fsel = h(`<select class="grow"></select>`);
    const opts = [['', '— Bundled —', 1], ...BUNDLED_FONTS.map((f) => [f, f]), ['', '— Windows —', 1], ...WINDOWS_FONTS.map((f) => [f, f])];
    const cur = T.font.data ? '__file' : T.font.family;
    fsel.innerHTML = opts.map(([v, l, dis]) => `<option ${dis ? 'disabled' : ''} value="${esc(v)}" ${v === cur && !dis ? 'selected' : ''}>${esc(l)}</option>`).join('')
      + (opts.some((o) => o[0] === cur) ? '' : `<option value="${esc(cur)}" selected>${esc(T.font.data ? 'File: ' + T.font.file : cur)}</option>`);
    fsel.onchange = () => { T.font = { family: fsel.value, size: T.font.size }; setTheme({ ...T }); };
    const fontBox = h(`<div>
      <div class="row">${''}</div>
      <div class="prop"><label>Font</label><span class="row" id="fsel-host"></span><span></span></div>
      <div class="row" style="margin:4px 0 8px"><button data-a="local" data-tip="Pick any font installed on this computer.">${icon('type')}Installed font…</button><button data-a="file" data-tip="Load a .ttf, .otf or .woff2 file. It is stored inside the theme (max 3 MB), so it travels with an exported .uitheme.">${icon('file')}Font file…</button></div>
      <div class="prop"><label>Font size</label><input type="range" min="11" max="16" step="1" value="${T.font.size}" data-a="size"><span>${T.font.size}px</span></div>
      <div class="prop"><label>Roundness</label><input type="range" min="0" max="12" step="1" value="${T.radius}" data-a="radius"><span>${T.radius}px</span></div>
    </div>`);
    $('#fsel-host', fontBox).appendChild(fsel);
    $('[data-a=size]', fontBox).oninput = (e) => { T.font.size = +e.target.value; e.target.nextElementSibling.textContent = T.font.size + 'px'; setTheme({ ...T }); };
    $('[data-a=radius]', fontBox).oninput = (e) => { T.radius = +e.target.value; e.target.nextElementSibling.textContent = T.radius + 'px'; setTheme({ ...T }); };
    $('[data-a=local]', fontBox).onclick = async () => {
      if (!window.queryLocalFonts) { toast('This window cannot list installed fonts. Use Font file… instead.', 'warn'); return; }
      try {
        const fonts = await window.queryLocalFonts();
        const fams = [...new Set(fonts.map((f) => f.family))].sort();
        const r = await ask('Installed font', [{ key: 'f', label: 'Font', type: 'select', value: T.font.family, options: fams.map((f) => [f, f]) }]);
        if (r) { T.font = { family: r.f, size: T.font.size }; setTheme({ ...T }); draw(); }
      } catch (e) { toast('Could not list fonts: ' + esc(e.message), 'warn'); }
    };
    $('[data-a=file]', fontBox).onclick = async () => {
      const [f] = await bridge.openFiles({ title: 'Font file', filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'woff', 'woff2'] }], multiple: false });
      if (!f) return;
      if (f.data.length > 3 * 1024 * 1024) { toast('That font is bigger than 3 MB. Pick a smaller file (a .woff2 is usually smallest).', 'warn'); return; }
      const ext = f.name.split('.').pop().toLowerCase();
      const mime = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' }[ext] || 'font/ttf';
      const { toB64 } = await import('./bridge.js');
      T.font = { family: f.name.replace(/\.\w+$/, ''), size: T.font.size, data: `data:${mime};base64,${toB64(f.data)}`, file: f.name };
      setTheme({ ...T }); draw();
    };
    wrap.appendChild(section('Font and shape', fontBox, { doc: 'theme' }));
    // wallpaper
    const w = T.wallpaper;
    const wpBox = h(`<div>
      <div class="row" style="margin-bottom:6px"><button data-a="pick">${icon('image')}Picture…</button>${w ? `<button data-a="clear">${icon('x')}Remove</button>` : ''}</div>
      ${w ? `<div class="prop"><label>Fit</label><select data-a="fit">${['cover:Fill', 'contain:Fit', 'center:Centre', 'tile:Tile'].map((s) => { const [v, l] = s.split(':'); return `<option value="${v}" ${w.fit === v ? 'selected' : ''}>${l}</option>`; }).join('')}</select><span></span></div>
      ${[['opacity', 'Picture opacity', 0, 1, 0.05], ['dim', 'Darken', 0, 1, 0.05], ['blur', 'Blur', 0, 30, 1], ['panels', 'See-through panels', 0, 1, 0.05]].map(([k, l, a, b, s]) => `<div class="prop"><label>${l}</label><input type="range" min="${a}" max="${b}" step="${s}" value="${w[k]}" data-k="${k}"><span>${w[k]}</span></div>`).join('')}
      <div class="muted" style="font-size:.9em">Dialogs, menus and the 3D viewport always stay opaque.</div>` : '<div class="muted">No wallpaper.</div>'}
    </div>`);
    $('[data-a=pick]', wpBox).onclick = async () => {
      const [f] = await bridge.openFiles({ title: 'Wallpaper picture', filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }], multiple: false });
      if (!f) return;
      const img = await createImageBitmap(new Blob([f.data]));
      const sc = Math.min(1, 2560 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      T.wallpaper = { image: c.toDataURL('image/jpeg', 0.88), fit: 'cover', opacity: 1, blur: 0, dim: 0.35, panels: 0.15 };
      setTheme({ ...T }); draw();
    };
    if (w) {
      $('[data-a=clear]', wpBox).onclick = () => { T.wallpaper = null; setTheme({ ...T }); draw(); };
      $('[data-a=fit]', wpBox).onchange = (e) => { T.wallpaper.fit = e.target.value; setTheme({ ...T }); };
      $$('[data-k]', wpBox).forEach((r) => (r.oninput = () => { T.wallpaper[r.dataset.k] = +r.value; r.nextElementSibling.textContent = r.value; setTheme({ ...T }); }));
    }
    wrap.appendChild(section('Wallpaper', wpBox, { doc: 'theme' }));
    // files
    const fb = h(`<div class="row wrap">
      <button data-a="mine" data-tip="Keep this theme under a name. It appears next to the ready themes.">${icon('save')}Save as my theme…</button>
      <button data-a="exp" data-tip="Write a .uitheme file to share. Every Kitchen Suite program can load it.">${icon('upload')}Export .uitheme</button>
      <button data-a="load" data-tip="Load a .uitheme file. You can also drop it on the window.">${icon('download')}Load theme…</button>
      <button data-a="reset" data-tip="Go back to Diffuser's own dark theme.">${icon('rotate-ccw')}Reset</button></div>`);
    $('[data-a=mine]', fb).onclick = async () => {
      const r = await ask('Save as my theme', [{ key: 'n', label: 'Name', value: T.name.replace(' (edited)', '') }]);
      if (!r || !r.n) return;
      const t = { ...JSON.parse(JSON.stringify(T)), name: r.n };
      setSetting('myThemes', [...SET.myThemes.filter((m) => m.name !== r.n), t]);
      setTheme(t); draw();
    };
    $('[data-a=exp]', fb).onclick = exportThemeFile;
    $('[data-a=load]', fb).onclick = async () => { await loadThemeFile(); draw(); };
    $('[data-a=reset]', fb).onclick = async () => { if (await confirmBox('Reset the theme?', 'Colours, font, roundness and wallpaper go back to Diffuser\'s defaults. Your saved themes are kept.', 'Reset')) { setTheme(defaultTheme()); draw(); } };
    wrap.appendChild(section('Theme files', fb, { doc: 'theme' }));
  };
  draw();
  const off = bus.on('theme-editor-refresh', draw);
  return () => off();
}

/** The theme the Kitchen Suite Manager applied to the whole suite ({ preset } or { uitheme }, see K.syncSuiteTheme). */
export function applySuiteChoice(c) { const t = c.uitheme ? sanitizeTheme(c.uitheme) : presetTheme(c.preset.name); if (t) setTheme(t); }
