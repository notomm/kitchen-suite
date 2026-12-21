// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Customize Theme: colours, font, size, roundness and wallpaper of the whole interface.
// Same panel and same file format as Pan: themes are shared through .uitheme files (see toUiTheme / fromUiTheme and the
// manual, "Theme files"). Anything another app stores in `extra` (Pan's sound screen and waveform colours, …) is kept
// untouched and written back on export, so a theme can travel Pan → Whisk → Pan without losing anything.
import { ic } from './icons.js';
import * as KT from '/kitchen-ui/themes.mjs';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const THEME_VARS = [['bg', 'Background'], ['panel', 'Panels'], ['raised', 'Raised areas'], ['header', 'Top bar & menus'], ['panel2', 'Buttons'], ['hover', 'Button hover'], ['primary', 'Main buttons'], ['field', 'Input fields'],
  ['text', 'Text'], ['muted', 'Secondary text'], ['acc', 'Accent'], ['border', 'Borders'], ['line', 'Panel edges'], ['sel', 'Selected rows'], ['view', '3D view background']];
export const COLOR_KEYS = ['bg', 'panel', 'raised', 'header', 'panel2', 'hover', 'primary', 'field', 'text', 'muted', 'acc', 'border', 'line', 'sel'];
export const BASE_THEME = { bg: '#1d1d1d', panel: '#303030', raised: '#3d3d3d', header: '#2b2b2b', panel2: '#545454', hover: '#656565', primary: '#6a6a6a', field: '#1d1d1d', text: '#e5e5e5', muted: '#a0a0a0', acc: '#56a3c1', border: '#3a3a3a', line: '#232323', sel: '#4a4a4a', view: '#3d3d3d', fs: 13, radius: 4, font: 'Segoe UI' };
// The ready themes come from the suite (packages/suite-core/ui/themes.mjs): Whisk Dark and Light first, then every
// other program's Dark and Light, then the shared looks. Same names and colours in every Kitchen Suite program.
export const THEMES = Object.fromEntries(KT.presetsFor('whisk').map((p) => [p.name, KT.toFlat(p, 'whisk')]));
export const FONTS_BUNDLED = ['Inter', 'Space Grotesk', 'JetBrains Mono', 'Silkscreen', 'Press Start 2P', 'VT323'];
export const FONTS_SYSTEM = ['Segoe UI', 'system-ui', 'Arial', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Georgia', 'Consolas', 'Courier New'];
export const WP_DEFAULT = { image: '', fit: 'cover', opacity: 1, blur: 0, dim: 0, panels: 0 };
export const WP_FITS = [['cover', 'Fill'], ['contain', 'Fit'], ['center', 'Centre'], ['tile', 'Tile']];
// supported ranges (UI sliders and file validation use the same numbers)
export const RANGES = { fs: [11, 16], radius: [0, 12], opacity: [0, 1], dim: [0, 0.9], blur: [0, 30], panels: [0, 0.8] };
const FONT_MAX = 3e6, EXTRA_MAX = 256e3;
export let THEME = { ...BASE_THEME, name: 'Whisk Dark' };

let D = { setSetting: async () => { }, settings: () => ({}), toast: () => { }, ask: async () => null, saveFile: async () => null, openFile: async () => null, setView: () => { }, changed: () => { } };
export const initThemeModule = (deps) => Object.assign(D, deps);

const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const clamp = (v, [a, b], d) => { const n = +v; return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };
const hex = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export const mixHex = (a, b, t) => { const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lum = (h) => { const [r, g, b] = hex(h).map(v => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const alpha = (c, a) => a >= 0.999 ? c : `color-mix(in srgb, ${c} ${Math.round(a * 100)}%, transparent)`;
const plain = (o) => o && typeof o === 'object' && !Array.isArray(o);

// ---- custom font files (embedded in the theme as a data URL, so a shared theme carries its font)
const loadedFonts = new Set();
async function ensureFont(t) {
  if (!t.fontData) return; const key = t.font + ':' + t.fontData.length + ':' + t.fontData.slice(-32); if (loadedFonts.has(key)) return;
  try { const f = new FontFace(t.font, `url(${t.fontData})`); await f.load(); document.fonts.add(f); loadedFonts.add(key); } catch { D.toast('Could not load the font in this theme', 'warn'); }
}
function wallpaperEl() { let w = document.getElementById('wallpaper'); if (!w) { w = document.createElement('div'); w.id = 'wallpaper'; w.innerHTML = '<i></i><b></b>'; document.body.prepend(w); } return w; }

/** a theme object as stored in settings → every value checked (also used for themes from files and old settings) */
export function cleanTheme(t = {}) {
  const o = { name: String(t.name || 'Custom').slice(0, 40) };
  for (const [k] of THEME_VARS) if (isHex(t[k])) o[k] = t[k];
  o.fs = clamp(t.fs, RANGES.fs, BASE_THEME.fs); o.radius = clamp(t.radius, RANGES.radius, BASE_THEME.radius);
  o.font = typeof t.font === 'string' && t.font.trim() ? t.font.trim().slice(0, 60) : BASE_THEME.font;
  if (typeof t.fontData === 'string' && t.fontData.startsWith('data:') && t.fontData.length < FONT_MAX * 1.4) { o.fontData = t.fontData; o.fontFile = String(t.fontFile || '').slice(0, 80); }
  if (t.wp?.image && /^data:image\//.test(t.wp.image)) o.wp = cleanWp(t.wp);
  if (plain(t.extra)) { try { const s = JSON.stringify(t.extra); if (s.length < EXTRA_MAX) o.extra = JSON.parse(s); } catch { } }
  return o;
}
function cleanWp(w) {
  return { image: w.image, fit: WP_FITS.some(([v]) => v === w.fit) ? w.fit : 'cover', opacity: clamp(w.opacity, RANGES.opacity, 1), blur: clamp(w.blur, RANGES.blur, 0), dim: clamp(w.dim, RANGES.dim, 0), panels: clamp(w.panels, RANGES.panels, 0) };
}

export function applyTheme(t) {
  THEME = { ...BASE_THEME, ...cleanTheme(t) };
  const st = document.documentElement.style, wp = THEME.wp?.image ? THEME.wp : null;
  for (const [k] of THEME_VARS) if (k !== 'view') st.setProperty('--' + k, THEME[k]);
  st.setProperty('--acc2', THEME.acc); st.setProperty('--warm', mixHex(THEME.acc, '#ffffff', 0.3)); st.setProperty('--onbg', mixHex(THEME.panel2, THEME.text, 0.2)); st.setProperty('--border2', mixHex(THEME.border, THEME.text, 0.15));
  st.setProperty('--htext', lum(THEME.header) < 0.5 ? '#ececec' : '#1d2530'); st.setProperty('--ptext', lum(THEME.primary) < 0.55 ? '#ffffff' : '#111111');
  st.setProperty('--fs', THEME.fs + 'px'); st.setProperty('--radius', THEME.radius + 'px'); st.setProperty('--font', `"${THEME.font}", system-ui, sans-serif`);
  // always opaque: text on accents, dialogs and menus
  st.setProperty('--solid-bg', THEME.bg); st.setProperty('--solid-panel', THEME.panel);
  // wallpaper: the picture sits behind the whole window; the background becomes see-through and the panels as much as asked.
  // The 3D view is never see-through (its canvas draws the 3D view colour, and #viewport keeps --solid-bg behind it).
  document.documentElement.classList.toggle('wp', !!wp);
  if (wp) {
    const w = wallpaperEl(), img = w.firstChild, dim = w.lastChild;
    Object.assign(img.style, { backgroundImage: `url("${wp.image}")`, backgroundSize: wp.fit === 'tile' || wp.fit === 'center' ? 'auto' : wp.fit, backgroundRepeat: wp.fit === 'tile' ? 'repeat' : 'no-repeat',
      backgroundPosition: 'center', opacity: wp.opacity, filter: wp.blur ? `blur(${wp.blur}px)` : '', inset: wp.blur ? `-${wp.blur * 2}px` : '0' });
    dim.style.background = THEME.bg; dim.style.opacity = wp.dim;
    st.setProperty('--bg', 'transparent');
    const pa = 1 - wp.panels; for (const k of ['panel', 'header', 'raised']) st.setProperty('--' + k, alpha(THEME[k], pa));
    st.setProperty('--field', alpha(THEME.field, Math.max(0.8, pa))); st.setProperty('--line', alpha(THEME.line, Math.max(0.5, pa)));
  } else document.getElementById('wallpaper')?.remove();
  D.setView(THEME.view);
  ensureFont(THEME).then(() => D.changed()); D.changed();
}
let themeT = null;
/** save the whole theme in the settings (debounced 400 ms) */
export const themeChanged = () => { clearTimeout(themeT); themeT = setTimeout(() => D.setSetting('theme', THEME), 400); };
export const flushTheme = () => { if (themeT) { clearTimeout(themeT); themeT = null; return D.setSetting('theme', THEME); } };
const mine = () => D.settings().themes || {};
const themeOf = (n) => n in THEMES ? { ...BASE_THEME, ...THEMES[n], name: n } : mine()[n] ? { ...BASE_THEME, ...mine()[n], name: n } : null;
export const initTheme = (saved) => applyTheme(saved && Object.keys(saved).length ? saved : { name: 'Whisk Dark' });

// ---------------------------------------------------------------- the shared .uitheme format (Pan + Whisk)
export const UITHEME_EXT = 'uitheme';
export function toUiTheme(t = THEME) {
  const extra = plain(t.extra) ? JSON.parse(JSON.stringify(t.extra)) : {};
  extra.whisk = { ...(plain(extra.whisk) ? extra.whisk : {}), view: t.view || BASE_THEME.view };
  return { format: 'ui-theme', version: 1, name: t.name || 'My theme', app: 'Whisk',
    colors: Object.fromEntries(COLOR_KEYS.map(k => [k, t[k] || BASE_THEME[k]])),
    extra,
    font: { family: t.font || BASE_THEME.font, size: t.fs || BASE_THEME.fs, ...(t.fontData ? { data: t.fontData, file: t.fontFile || '' } : {}) },
    radius: t.radius ?? BASE_THEME.radius,
    wallpaper: t.wp?.image ? { image: t.wp.image, fit: t.wp.fit, opacity: t.wp.opacity, blur: t.wp.blur, dim: t.wp.dim, panels: t.wp.panels } : null };
}
/** .uitheme (or a legacy .whisk-theme.json / .pan-theme.json) → a Whisk theme. `keepView` = the 3D view colour to use when the file has none. */
export function fromUiTheme(d, keepView = THEME.view) {
  if (!plain(d)) throw new Error('not a theme');
  if (d.format === 'whisk-theme' || d.format === 'pan-theme') {           // legacy: { format, name, theme: { bg… fs, radius, font } }
    const s = plain(d.theme) ? d.theme : {}, t = { name: String(d.name || 'Imported').slice(0, 40) };
    for (const k of COLOR_KEYS) if (isHex(s[k])) t[k] = s[k];
    t.view = isHex(s.view) ? s.view : keepView;
    if (s.fs !== undefined) t.fs = clamp(s.fs, RANGES.fs, BASE_THEME.fs); if (s.radius !== undefined) t.radius = clamp(s.radius, RANGES.radius, BASE_THEME.radius);
    if (typeof s.font === 'string' && s.font.trim()) t.font = s.font.trim().slice(0, 60);
    if (d.format === 'pan-theme') { const pan = {}; if (isHex(s.screen)) pan.screen = s.screen; if (isHex(s.scope)) pan.scope = s.scope; if (Object.keys(pan).length) t.extra = { pan }; }
    return t;
  }
  if (d.format !== 'ui-theme') throw new Error('not a theme');
  const t = { name: String(d.name || 'Imported').slice(0, 40) };
  for (const k of COLOR_KEYS) if (isHex(d.colors?.[k])) t[k] = d.colors[k];
  // extras of every app are kept as they are (Pan's screen / scope, future apps…); Whisk reads its own view colour
  if (plain(d.extra)) { const ex = {}; for (const [app, v] of Object.entries(d.extra)) if (plain(v)) ex[app] = v; if (Object.keys(ex).length) t.extra = ex; }
  t.view = isHex(d.extra?.whisk?.view) ? d.extra.whisk.view : keepView;
  if (plain(d.font)) {
    if (typeof d.font.family === 'string' && d.font.family.trim()) t.font = d.font.family.trim().slice(0, 60);
    if (d.font.size !== undefined) t.fs = clamp(d.font.size, RANGES.fs, BASE_THEME.fs);
    if (typeof d.font.data === 'string' && d.font.data.startsWith('data:')) { t.fontData = d.font.data; t.fontFile = String(d.font.file || '').slice(0, 80); }
  }
  if (d.radius !== undefined) t.radius = clamp(d.radius, RANGES.radius, BASE_THEME.radius);
  const w = d.wallpaper; if (plain(w) && typeof w.image === 'string' && /^data:image\//.test(w.image)) t.wp = cleanWp({ ...WP_DEFAULT, ...w });
  return cleanTheme(t);
}
/** text of a file from any source: a File / Blob, or Whisk's {text | dataURL} from the desktop app */
async function fileText(f) {
  if (!f) return '';
  if (typeof f.text === 'function') return f.text();
  if (typeof f.text === 'string') return f.text;
  if (f.dataURL) { const b64 = f.dataURL.slice(f.dataURL.indexOf(',') + 1); const bin = atob(b64); return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))); }
  return '';
}
export const isThemeFile = (name) => /\.uitheme$|\.(whisk|pan)-theme\.json$/i.test(String(name || ''));
/** load a theme file (drag & drop, double-click, Load theme…): applied at once and kept under its name */
export async function importThemeFile(file) {
  let d; try { d = fromUiTheme(JSON.parse(await fileText(file))); } catch { D.toast('This is not a theme file (.uitheme)', 'warn'); return null; }
  const t = { ...mine() }; const n = d.name in THEMES || t[d.name] ? d.name + ' (imported)' : d.name; const { name, ...vars } = d; t[n] = vars;
  await D.setSetting('themes', t); applyTheme({ ...vars, name: n }); themeChanged(); D.toast(`Theme “${n}” loaded`); return n;
}
async function exportTheme() {
  const name = (THEME.name || 'theme').replace(/[^\w\- ]+/g, '').trim() || 'theme', text = JSON.stringify(toUiTheme(), null, 1);
  const p = await D.saveFile(name + '.' + UITHEME_EXT, new Blob([text], { type: 'application/json' }), [{ name: 'UI theme (Whisk, Pan)', extensions: [UITHEME_EXT] }]);
  if (p) D.toast('Theme saved: ' + p);
}
// image → downscaled data URL (keeps settings and theme files small): max 2560 px, JPEG 0.86, PNG when small enough
export async function imageToData(file, max = 2560) {
  const url = URL.createObjectURL(file); try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const jpg = c.toDataURL('image/jpeg', 0.86);
    if (/png|gif|webp/.test(file.type) && c.width * c.height < 600000) { const png = c.toDataURL('image/png'); if (png.length < jpg.length * 2.5) return png; }
    return jpg;
  } finally { URL.revokeObjectURL(url); }
}
const readData = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
const pickFile = (accept) => new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files[0] || null); i.click(); });

/** the Customize Theme panel: theme cards, Colours, Font, Wallpaper, Theme files (same order and controls as Pan) */
export function renderTheme(el, { onDone, doneLabel = 'Done', zoom = null } = {}) {
  el.classList.add('k-themepanel');   // the suite's one theme-panel look (packages/suite-core/ui/kitchen-ui.css)
  const my = mine(), wp = { ...WP_DEFAULT, ...(THEME.wp || {}) }, hasWp = !!THEME.wp?.image;
  const card = (n, t) => { const c = { ...BASE_THEME, ...t };
    return `<button data-th="${esc(n)}" class="${THEME.name === n ? 'on' : ''}" style="background:${c.panel};color:${c.text};font-family:'${esc(c.font)}'${c.wp?.image ? `;background-image:linear-gradient(${c.panel}cc,${c.panel}cc),url('${c.wp.image}');background-size:cover` : ''}"><div class="sw3"><i style="background:${c.header}"></i><i style="background:${c.panel2}"></i><i style="background:${c.acc}"></i><i style="background:${c.view}"></i></div><span>${esc(n)}</span>${my[n] ? `<i class="x" data-thx="${esc(n)}" title="Delete this theme">✕</i>` : ''}</button>`; };
  const fontOpts = (list) => list.map(f => `<option ${f === THEME.font ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('');
  const known = [...FONTS_BUNDLED, ...FONTS_SYSTEM].includes(THEME.font);
  const sl = (k, lbl, step, v, unit, tip) => `<label title="${tip}"><span>${lbl}</span><input type="range" min="${RANGES[k][0]}" max="${RANGES[k][1]}" step="${step}" data-wp="${k}" value="${v}" ${hasWp ? '' : 'disabled'}><em>${unit(v)}</em></label>`;
  const pct = (v) => Math.round(v * 100) + '%';
  el.innerHTML = `<div class="sect" data-doc="theme">Customize Theme</div><div class="hint">Pick a theme or change anything: the whole interface updates live and is remembered. Theme files (.uitheme) work in every Kitchen Suite program.</div>
   <div class="themes">${Object.entries(THEMES).map(([n, t]) => card(n, t)).join('')}${Object.entries(my).map(([n, t]) => card(n, t)).join('')}</div>
   <div class="sect sm">Colours</div><div class="tvars">${THEME_VARS.map(([k, n]) => `<span>${n}</span><input type="color" data-tv="${k}" value="${THEME[k]}">`).join('')}</div>
   <div class="sect sm" data-doc="theme-font">Font</div>
   <label class="num wide"><span>Font</span><select id="thFont"><optgroup label="Included with Whisk">${fontOpts(FONTS_BUNDLED)}</optgroup><optgroup label="Windows">${fontOpts(FONTS_SYSTEM)}</optgroup>${!known ? `<optgroup label="Your choice"><option selected>${esc(THEME.font)}</option></optgroup>` : ''}</select></label>
   <div class="row wrap"><button id="thSysFont" title="Choose any font installed on this computer">Installed font…</button><button id="thFontFile" title="Load a font file (.ttf, .otf, .woff, .woff2, max 3 MB). It is saved inside the theme, so friends get it too.">Font file…</button>${THEME.fontData ? `<span class="muted tiny">${esc(THEME.fontFile || 'font file')} inside the theme</span>` : ''}</div>
   <div class="sliders"><label><span>Font size</span><input type="range" min="${RANGES.fs[0]}" max="${RANGES.fs[1]}" step="1" data-tn="fs" value="${THEME.fs}"><em>${THEME.fs}px</em></label>
   <label><span>Roundness</span><input type="range" min="${RANGES.radius[0]}" max="${RANGES.radius[1]}" step="1" data-tn="radius" value="${THEME.radius}"><em>${THEME.radius}px</em></label></div>
   ${zoom ? `<label class="num wide" title="Makes the whole interface smaller or bigger (saved with the workspace)"><span>Scale</span><select id="thZoom" ${zoom.enabled ? '' : 'disabled'}>${[0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6].map(z => `<option value="${z}" ${z === +zoom.value ? 'selected' : ''}>${Math.round(z * 100)} %</option>`).join('')}</select></label>` : ''}
   <div class="sect sm" data-doc="theme-wallpaper">Wallpaper</div>
   <div class="wpbox"><div class="wpprev" style="${hasWp ? `background-image:url('${wp.image}')` : ''}">${hasWp ? '' : '<span class="muted">no wallpaper</span>'}</div>
     <div class="col"><button id="thWp" class="primary" title="Use a picture behind the whole interface (the 3D view stays solid)">${hasWp ? 'Change picture…' : 'Choose picture…'}</button>${hasWp ? '<button id="thWpX">Remove</button>' : ''}
     <label class="num"><span>Fit</span><select id="thWpFit" ${hasWp ? '' : 'disabled'}>${WP_FITS.map(([v, l]) => `<option value="${v}" ${wp.fit === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div></div>
   <div class="sliders">${sl('opacity', 'Picture', 0.05, wp.opacity, pct, 'How strong the picture is')}${sl('dim', 'Darken', 0.05, wp.dim, pct, 'Cover the picture with the background colour so text stays easy to read')}${sl('blur', 'Blur', 1, wp.blur, v => v + 'px', 'Blur the picture')}${sl('panels', 'See-through panels', 0.05, wp.panels, pct, 'How much of the wallpaper shows through panels and bars')}</div>
   <div class="sect sm" data-doc="theme-files">Theme files</div>
   <div class="row wrap"><button class="primary" id="thSave" title="Keep this theme under a name">Save as my theme…</button><button id="thExp" title="Save this theme as a .uitheme file to share it, or to load it in Pan">Export .uitheme…</button><button id="thImp" title="Load a .uitheme file (from Whisk, Pan or a friend). Older Whisk and Pan theme .json files work too.">Load theme…</button><button id="thReset" title="Back to Whisk Dark">Reset</button></div>
   <button class="big" id="thDone">${esc(doneLabel)}</button>`;
  const redo = () => renderTheme(el, { onDone, doneLabel, zoom });
  const set = (patch, re = false) => { applyTheme({ ...THEME, ...patch, name: THEME.name && !THEMES[THEME.name] ? THEME.name : 'Custom' }); themeChanged(); if (re) redo(); };
  $$('[data-th]', el).forEach(b => b.onclick = (e) => { if (e.target.dataset.thx) return; const t = themeOf(b.dataset.th); if (!t) return; applyTheme(t); themeChanged(); redo(); });
  $$('[data-thx]', el).forEach(x => x.onclick = async (e) => { e.stopPropagation(); const t = { ...mine() }; delete t[x.dataset.thx]; await D.setSetting('themes', t); redo(); });
  $$('[data-tv]', el).forEach(i => { i.oninput = () => set({ [i.dataset.tv]: i.value }); i.onchange = redo; });
  $$('[data-tn]', el).forEach(i => i.oninput = () => { set({ [i.dataset.tn]: +i.value }); i.nextElementSibling.textContent = i.value + 'px'; });
  $('#thFont', el).onchange = (e) => set({ font: e.target.value, fontData: '', fontFile: '' });
  $('#thSysFont', el).onclick = async () => {
    let names = [];
    if (window.queryLocalFonts) { try { names = [...new Set((await window.queryLocalFonts()).map(f => f.family))].sort(); } catch { } }
    const r = await D.ask('Installed font', [names.length ? { label: 'Font', type: 'select', value: names.includes(THEME.font) ? THEME.font : names[0], options: names } : { label: 'Font name (as it appears in Windows Settings › Fonts)', value: THEME.font }]);
    if (r?.[0]?.trim()) set({ font: r[0].trim().slice(0, 60), fontData: '', fontFile: '' }, true);
  };
  $('#thFontFile', el).onclick = async () => {
    const f = await pickFile('.ttf,.otf,.woff,.woff2'); if (!f) return;
    if (!/\.(ttf|otf|woff2?)$/i.test(f.name)) return D.toast('Choose a .ttf, .otf, .woff or .woff2 font file', 'warn');
    if (f.size > FONT_MAX) return D.toast('That font file is too big (max 3 MB)', 'warn');
    const fam = f.name.replace(/\.[^.]+$/, '').replace(/[-_](regular|normal|book)$/i, '').replace(/[-_]+/g, ' ').slice(0, 50);
    set({ font: fam, fontData: await readData(f), fontFile: f.name }, true);
  };
  if (zoom && $('#thZoom', el)) $('#thZoom', el).onchange = (e) => zoom.set(+e.target.value);
  const setWp = (patch, re) => set({ wp: { ...WP_DEFAULT, ...(THEME.wp || {}), ...patch } }, re);
  $('#thWp', el).onclick = async () => { const f = await pickFile('image/*'); if (!f) return; try { setWp({ image: await imageToData(f) }, true); } catch { D.toast('Could not read that picture', 'warn'); } };
  $('#thWpX', el) && ($('#thWpX', el).onclick = () => set({ wp: null }, true));
  $('#thWpFit', el).onchange = (e) => setWp({ fit: e.target.value });
  $$('[data-wp]', el).forEach(i => i.oninput = () => { const k = i.dataset.wp; setWp({ [k]: +i.value }); i.nextElementSibling.textContent = k === 'blur' ? i.value + 'px' : Math.round(i.value * 100) + '%'; });
  $('#thSave', el).onclick = async () => {
    const r = await D.ask('Save theme', [{ label: 'Name', value: THEME.name && !THEMES[THEME.name] && THEME.name !== 'Custom' ? THEME.name : 'My theme' }]);
    if (!r || !r[0].trim()) return;
    const n = r[0].trim().slice(0, 30); const t = { ...mine() }; const { name, ...vars } = THEME; t[n] = vars;
    await D.setSetting('themes', t); THEME.name = n; themeChanged(); redo(); D.toast('Theme “' + n + '” saved');
  };
  $('#thExp', el).onclick = exportTheme;
  $('#thImp', el).onclick = async () => { const f = await D.openFile(['uitheme', 'json']); if (f && await importThemeFile(f)) redo(); };
  $('#thReset', el).onclick = () => { applyTheme({ name: 'Whisk Dark' }); themeChanged(); redo(); };
  $('#thDone', el).onclick = () => onDone?.();
}

/** The theme the Kitchen Suite Manager applied to the whole suite ({ preset } or { uitheme }, see K.syncSuiteTheme).
 *  A preset keeps this program's font, size, roundness and wallpaper; a custom theme replaces everything. */
export function applySuiteChoice(c) {
  const t = c.uitheme ? fromUiTheme(c.uitheme) : { ...THEME, ...KT.toFlat(c.preset, 'whisk'), name: c.preset.name };
  applyTheme(t); themeChanged();
}
