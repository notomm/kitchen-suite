// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Customize Theme: colours, font, size, roundness and wallpaper of the whole interface.
// Themes are shared with every Kitchen suite program through the .uitheme format (guide, section 6). Adapted from Pan's theme.js.
import { $, $$, esc, SET, setSetting, ask, toast, download, pickFile, NATIVE } from './ui.js';
import * as KT from '/kitchen-ui/themes.mjs';

export const THEME_VARS = [['bg', 'Background'], ['panel', 'Panels'], ['raised', 'Raised areas'], ['header', 'Top bar & menus'], ['panel2', 'Buttons'], ['hover', 'Button hover'],
  ['primary', 'Main buttons'], ['field', 'Input fields'], ['text', 'Text'], ['muted', 'Secondary text'], ['acc', 'Accent'], ['border', 'Borders'], ['line', 'Panel edges'],
  ['sel', 'Selected rows'], ['console', 'Console background'], ['danger', 'Crashes & warnings']];
export const BASE_THEME = { bg: '#1d1d1d', panel: '#303030', raised: '#3d3d3d', header: '#2b2b2b', panel2: '#545454', hover: '#656565', primary: '#6a6a6a', field: '#1d1d1d', text: '#e5e5e5',
  muted: '#a0a0a0', acc: '#bc6f57', border: '#3a3a3a', line: '#232323', sel: '#4a4a4a', console: '#161616', danger: '#e0605a', fs: 13, radius: 4, font: 'Segoe UI' };
// The ready themes come from the suite (packages/suite-core/ui/themes.mjs): Colander Dark and Light first, then every
// other program's Dark and Light, then the shared looks. Same names and colours in every Kitchen Suite program.
export const THEMES = Object.fromEntries(KT.presetsFor('colander').map((p) => [p.name, KT.toFlat(p, 'colander')]));
export const FONTS_BUNDLED = ['Inter', 'Space Grotesk', 'JetBrains Mono', 'Silkscreen', 'Press Start 2P', 'VT323'];
const FONTS_SYSTEM = ['Segoe UI', 'system-ui', 'Arial', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Georgia', 'Consolas', 'Courier New'];
export const WP_DEFAULT = { image: '', fit: 'cover', opacity: 1, blur: 0, dim: 0.35, panels: 0.15 };
export let THEME = { ...BASE_THEME, name: 'Colander Dark' };
let onChange = () => { };
export const onThemeChange = (f) => { onChange = f; };

const hex = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export const mixHex = (a, b, t) => { const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lum = (h) => { const [r, g, b] = hex(h).map(v => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const alpha = (c, a) => a >= 0.999 ? c : `color-mix(in srgb, ${c} ${Math.round(a * 100)}%, transparent)`;

// ---- custom font files (embedded in the theme as a data URL, so a shared theme carries its font)
const loadedFonts = new Set();
async function ensureFont(t) {
  if (!t.fontData || loadedFonts.has(t.fontData.length + t.font)) return;
  try { const f = new FontFace(t.font, `url(${t.fontData})`); await f.load(); document.fonts.add(f); loadedFonts.add(t.fontData.length + t.font); } catch { toast('Could not load the font in this theme', 'warn'); }
}
function wallpaperEl() { let w = document.getElementById('wallpaper'); if (!w) { w = document.createElement('div'); w.id = 'wallpaper'; w.innerHTML = '<i></i><b></b>'; document.body.prepend(w); } return w; }

export function applyTheme(t) {
  THEME = { ...BASE_THEME, ...t }; if (THEME.wp) THEME.wp = { ...WP_DEFAULT, ...THEME.wp };
  const st = document.documentElement.style, wp = THEME.wp?.image ? THEME.wp : null;
  for (const [k] of THEME_VARS) st.setProperty('--' + k, THEME[k] || BASE_THEME[k]);
  st.setProperty('--acc2', THEME.acc); st.setProperty('--warm', mixHex(THEME.acc, '#ffffff', 0.3));
  st.setProperty('--onbg', mixHex(THEME.panel2, THEME.text, 0.2)); st.setProperty('--border2', mixHex(THEME.border, THEME.text, 0.15));
  st.setProperty('--htext', lum(THEME.header) < 0.5 ? '#ececec' : '#1d2530'); st.setProperty('--ptext', lum(THEME.primary) < 0.55 ? '#ffffff' : '#111111');
  st.setProperty('--fs', THEME.fs + 'px'); st.setProperty('--radius', THEME.radius + 'px'); st.setProperty('--font', `"${THEME.font}", system-ui, sans-serif`);
  st.setProperty('--solid-bg', THEME.bg); st.setProperty('--solid-panel', THEME.panel);
  // wallpaper: the image sits behind the whole window; the background becomes see-through and panels a bit too
  document.documentElement.classList.toggle('wp', !!wp);
  if (wp) {
    const w = wallpaperEl(), img = w.firstChild, dim = w.lastChild;
    Object.assign(img.style, { backgroundImage: `url("${wp.image}")`, backgroundSize: wp.fit === 'tile' ? 'auto' : wp.fit === 'center' ? 'auto' : wp.fit, backgroundRepeat: wp.fit === 'tile' ? 'repeat' : 'no-repeat',
      backgroundPosition: 'center', opacity: wp.opacity, filter: wp.blur ? `blur(${wp.blur}px)` : '', inset: wp.blur ? `-${wp.blur * 2}px` : '0' });
    dim.style.background = THEME.bg; dim.style.opacity = wp.dim;
    st.setProperty('--bg', 'transparent');
    const pa = 1 - wp.panels; for (const k of ['panel', 'header', 'raised']) st.setProperty('--' + k, alpha(THEME[k], pa));
    st.setProperty('--field', alpha(THEME.field, Math.max(0.8, pa))); st.setProperty('--line', alpha(THEME.line, Math.max(0.5, pa)));
  } else document.getElementById('wallpaper')?.remove();
  ensureFont(THEME).then(() => onChange()); onChange();
}
let themeT = null;
const themeChanged = () => { clearTimeout(themeT); themeT = setTimeout(() => setSetting('theme', THEME), 400); };
const themeOf = (n) => n in THEMES ? { ...BASE_THEME, ...THEMES[n], name: n } : (SET.themes || {})[n] ? { ...BASE_THEME, ...SET.themes[n], name: n } : null;
export const initTheme = () => applyTheme(SET.theme || { name: 'Colander Dark' });

// ---------------------------------------------------------------- the shared .uitheme format (every suite program)
export const UITHEME_EXT = 'uitheme';
const COLOR_KEYS = ['bg', 'panel', 'raised', 'header', 'panel2', 'hover', 'primary', 'field', 'text', 'muted', 'acc', 'border', 'line', 'sel'];
export function toUiTheme(t = THEME) {
  // other programs' extra colours are kept as they came (guide: keep the extra entries of other programs on re-export)
  return { format: 'ui-theme', version: 1, name: t.name || 'My theme', app: 'Colander',
    colors: Object.fromEntries(COLOR_KEYS.map(k => [k, t[k] || BASE_THEME[k]])),
    extra: { ...(t.extraOther || {}), colander: { console: t.console || BASE_THEME.console, danger: t.danger || BASE_THEME.danger } },
    font: { family: t.font || 'Segoe UI', size: t.fs || 13, ...(t.fontData ? { data: t.fontData, file: t.fontFile || '' } : {}) },
    radius: t.radius ?? 4,
    wallpaper: t.wp?.image ? { image: t.wp.image, fit: t.wp.fit, opacity: t.wp.opacity, blur: t.wp.blur, dim: t.wp.dim, panels: t.wp.panels } : null };
}
const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
export function fromUiTheme(d) {
  if (d?.format === 'pan-theme' || d?.format === 'whisk-theme') { const t = {}; for (const [k, v] of Object.entries(d.theme || {})) if (isHex(v) || ['fs', 'radius', 'font'].includes(k)) t[k] = v; return { ...t, name: d.name || 'Imported' }; }
  if (d?.format !== 'ui-theme') throw new Error('not a theme');
  const t = { name: String(d.name || 'Imported').slice(0, 40) };
  for (const k of COLOR_KEYS) if (isHex(d.colors?.[k])) t[k] = d.colors[k];
  const c = d.extra?.colander || {}; if (isHex(c.console)) t.console = c.console; if (isHex(c.danger)) t.danger = c.danger;
  const other = {}; for (const [app, v] of Object.entries(d.extra || {})) if (app !== 'colander' && v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) if (isHex(x)) o[k] = x; other[app] = o; }
  if (Object.keys(other).length) t.extraOther = other;
  if (d.font?.family) t.font = String(d.font.family).slice(0, 60); if (+d.font?.size) t.fs = Math.max(11, Math.min(16, +d.font.size));
  if (typeof d.font?.data === 'string' && d.font.data.startsWith('data:')) { t.fontData = d.font.data; t.fontFile = d.font.file || ''; }
  if (d.radius !== undefined) t.radius = Math.max(0, Math.min(12, +d.radius || 0));
  const w = d.wallpaper, cl = (v, a, b, f) => Number.isFinite(+v) ? Math.max(a, Math.min(b, +v)) : f;
  if (w?.image && /^data:image\//.test(w.image)) t.wp = { image: w.image, fit: ['cover', 'contain', 'center', 'tile'].includes(w.fit) ? w.fit : 'cover',
    opacity: cl(w.opacity, 0.05, 1, 1), blur: cl(w.blur, 0, 30, 0), dim: cl(w.dim, 0, 0.9, 0.35), panels: cl(w.panels, 0, 0.8, 0.15) };
  return t;
}
async function exportTheme() {
  const name = (THEME.name || 'theme').replace(/[^\w\- ]+/g, '').trim() || 'theme', text = JSON.stringify(toUiTheme(), null, 1);
  if (NATIVE) { const p = await NATIVE.saveText(name + '.' + UITHEME_EXT, text, [{ name: 'UI theme', extensions: [UITHEME_EXT] }]); if (p) toast('Theme saved: ' + p); return; }
  download(new Blob([text], { type: 'application/json' }), name + '.' + UITHEME_EXT);
}
// file: a File, or {text} for a path opened by the desktop app
export async function importThemeFile(file) {
  let d; try { d = fromUiTheme(JSON.parse(await file.text())); } catch { return toast('This is not a theme file (.uitheme). Pick a file exported from Colander, Whisk, Pan or Spatula.', 'warn'), null; }
  const t = { ...(SET.themes || {}) }; const n = d.name in THEMES || t[d.name] ? d.name + ' (imported)' : d.name; const { name, ...vars } = d; t[n] = vars;
  await setSetting('themes', t); applyTheme({ ...vars, name: n }); themeChanged(); toast(`Theme “${n}” loaded`); return n;
}
// image → downscaled data URL (keeps settings and theme files small)
async function imageToData(file, max = 2560) {
  const url = URL.createObjectURL(file); try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); const png = /png|gif|webp/.test(file.type) && c.width * c.height < 600000;
    return c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.86);
  } finally { URL.revokeObjectURL(url); }
}
const readData = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });

export function renderTheme(el, onDone) {
  el.classList.add('k-themepanel');   // the suite's one theme-panel look (packages/suite-core/ui/kitchen-ui.css)
  const mine = SET.themes || {}, wp = { ...WP_DEFAULT, ...(THEME.wp || {}) }, hasWp = !!THEME.wp?.image;
  const card = (n, t) => { const c = { ...BASE_THEME, ...t };
    return `<button data-th="${esc(n)}" class="${THEME.name === n ? 'on' : ''}" style="background:${c.panel};color:${c.text};font-family:'${esc(c.font)}'${c.wp?.image ? `;background-image:linear-gradient(${c.panel}cc,${c.panel}cc),url('${c.wp.image}');background-size:cover` : ''}"><div class="sw3"><i style="background:${c.header}"></i><i style="background:${c.panel2}"></i><i style="background:${c.acc}"></i><i style="background:${c.console}"></i></div><span>${esc(n)}</span>${mine[n] ? `<i class="x" data-thx="${esc(n)}" title="Delete this theme">✕</i>` : ''}</button>`; };
  const fontOpts = (list) => list.map(f => `<option ${f === THEME.font ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('');
  const known = [...FONTS_BUNDLED, ...FONTS_SYSTEM].includes(THEME.font);
  const sl = (k, lbl, min, max, step, v, unit, tip) => `<label title="${tip}"><span>${lbl}</span><input type="range" min="${min}" max="${max}" step="${step}" data-wp="${k}" value="${v}" ${hasWp ? '' : 'disabled'}><em>${unit(v)}</em></label>`;
  const pct = (v) => Math.round(v * 100) + '%';
  el.innerHTML = `<div class="sect" data-doc="theme">Customize Theme</div><div class="hint">Pick a theme or change anything: the whole interface updates live and is remembered. Theme files (.uitheme) work in every Kitchen Suite program.</div>
   <div class="themes">${Object.entries(THEMES).map(([n, t]) => card(n, t)).join('')}${Object.entries(mine).map(([n, t]) => card(n, t)).join('')}</div>
   <div class="sect sm" data-doc="theme-colours">Colours</div><div class="tvars">${THEME_VARS.map(([k, n]) => `<span>${n}</span><input type="color" data-tv="${k}" value="${THEME[k] || THEME.acc}">`).join('')}</div>
   <div class="sect sm" data-doc="theme-font">Font</div>
   <label class="num wide"><span>Font</span><select id="thFont"><optgroup label="Included with Colander">${fontOpts(FONTS_BUNDLED)}</optgroup><optgroup label="Windows">${fontOpts(FONTS_SYSTEM)}</optgroup>${!known ? `<optgroup label="Your choice"><option selected>${esc(THEME.font)}</option></optgroup>` : ''}</select></label>
   <div class="row wrap"><button id="thSysFont" title="Choose any font installed on this computer">Installed font…</button><button id="thFontFile" title="Load a font file (.ttf, .otf, .woff, .woff2). It is saved inside the theme, so friends get it too.">Font file…</button>${THEME.fontData ? `<span class="muted tiny">${esc(THEME.fontFile || 'font file')} inside the theme</span>` : ''}</div>
   <div class="sliders"><label><span>Font size</span><input type="range" min="11" max="16" step="1" data-tn="fs" value="${THEME.fs}"><em>${THEME.fs}px</em></label>
   <label><span>Roundness</span><input type="range" min="0" max="12" step="1" data-tn="radius" value="${THEME.radius}"><em>${THEME.radius}px</em></label></div>
   <div class="sect sm" data-doc="theme-wallpaper">Wallpaper</div>
   <div class="wpbox"><div class="wpprev" style="${hasWp ? `background-image:url('${wp.image}')` : ''}">${hasWp ? '' : '<span class="muted">no wallpaper</span>'}</div>
     <div class="col"><button id="thWp" class="primary" title="Use a picture behind the whole interface">${hasWp ? 'Change picture…' : 'Choose picture…'}</button>${hasWp ? '<button id="thWpX">Remove</button>' : ''}
     <label class="num"><span>Fit</span><select id="thWpFit" ${hasWp ? '' : 'disabled'}>${[['cover', 'Fill'], ['contain', 'Fit'], ['center', 'Centre'], ['tile', 'Tile']].map(([v, l]) => `<option value="${v}" ${wp.fit === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div></div>
   <div class="sliders">${sl('opacity', 'Picture', 0.05, 1, 0.05, wp.opacity, pct, 'How strong the picture is')}${sl('dim', 'Darken', 0, 0.9, 0.05, wp.dim, pct, 'Cover the picture with the background colour so text stays easy to read')}${sl('blur', 'Blur', 0, 30, 1, wp.blur, v => v + 'px', 'Blur the picture')}${sl('panels', 'See-through panels', 0, 0.8, 0.05, wp.panels, pct, 'How much of the wallpaper shows through panels and bars')}</div>
   <div class="sect sm" data-doc="theme-files">Theme files</div>
   <div class="row wrap"><button class="primary" id="thSave" title="Keep this theme under a name">Save as my theme…</button><button id="thExp" title="Save this theme as a .uitheme file to share it, or to load it in Whisk, Pan or Spatula">Export .uitheme…</button><button id="thImp" title="Load a .uitheme file (from Whisk, Pan, Spatula or a friend). Older Pan and Whisk theme .json files work too. You can also drop it on the window.">Load theme…</button><button id="thReset">Reset</button></div>
   <button class="big primary" id="thDone" title="Back to the Main workspace">Done</button>`;
  const redo = () => renderTheme(el, onDone);
  const set = (patch, re = false) => { applyTheme({ ...THEME, ...patch, name: THEME.name && !THEMES[THEME.name] ? THEME.name : 'Custom' }); themeChanged(); if (re) redo(); };
  $$('[data-th]', el).forEach(b => b.onclick = (e) => { if (e.target.dataset.thx) return; applyTheme(themeOf(b.dataset.th)); themeChanged(); redo(); });
  $$('[data-thx]', el).forEach(x => x.onclick = async (e) => { e.stopPropagation(); const t = { ...(SET.themes || {}) }; delete t[x.dataset.thx]; await setSetting('themes', t); redo(); });
  $$('[data-tv]', el).forEach(i => { i.oninput = () => set({ [i.dataset.tv]: i.value }); i.onchange = redo; });
  $$('[data-tn]', el).forEach(i => i.oninput = () => { set({ [i.dataset.tn]: +i.value }); i.nextElementSibling.textContent = i.value + 'px'; });
  $('#thFont').onchange = (e) => set({ font: e.target.value, fontData: '', fontFile: '' });
  $('#thSysFont').onclick = async () => {
    let names = [];
    if (window.queryLocalFonts) { try { names = [...new Set((await window.queryLocalFonts()).map(f => f.family))].sort(); } catch { } }
    const r = await ask('Installed font', [names.length ? { label: 'Font', value: THEME.font, options: names } : { label: 'Font name (as it appears in Windows Settings → Fonts)', value: THEME.font }]);
    if (r?.[0]) set({ font: r[0].trim().slice(0, 60), fontData: '', fontFile: '' }, true);
  };
  $('#thFontFile').onclick = async () => {
    const f = await pickFile('.ttf,.otf,.woff,.woff2'); if (!f) return; if (f.size > 3e6) return toast('That font file is too big (max 3 MB)', 'warn');
    const fam = f.name.replace(/\.[^.]+$/, '').replace(/[-_](regular|normal|book)$/i, '').replace(/[-_]+/g, ' ').slice(0, 50);
    set({ font: fam, fontData: await readData(f), fontFile: f.name }, true);
  };
  const setWp = (patch, re) => set({ wp: { ...WP_DEFAULT, ...(THEME.wp || {}), ...patch } }, re);
  $('#thWp').onclick = async () => { const f = await pickFile('image/*'); if (!f) return; setWp({ image: await imageToData(f) }, true); };
  $('#thWpX') && ($('#thWpX').onclick = () => set({ wp: null }, true));
  $('#thWpFit').onchange = (e) => setWp({ fit: e.target.value });
  $$('[data-wp]', el).forEach(i => i.oninput = () => { const k = i.dataset.wp; setWp({ [k]: +i.value }); i.nextElementSibling.textContent = k === 'blur' ? i.value + 'px' : Math.round(i.value * 100) + '%'; });
  $('#thSave').onclick = async () => {
    const r = await ask('Save theme', [{ label: 'Name', value: THEME.name && !THEMES[THEME.name] && THEME.name !== 'Custom' ? THEME.name : 'My theme' }]);
    if (!r || !r[0].trim()) return;
    const n = r[0].trim().slice(0, 30); const t = { ...(SET.themes || {}) }; const { name, ...vars } = THEME; t[n] = vars;
    await setSetting('themes', t); THEME.name = n; themeChanged(); redo(); toast('Theme “' + n + '” saved');
  };
  $('#thExp').onclick = exportTheme;
  $('#thImp').onclick = async () => { const f = await pickFile('.uitheme,.json'); if (f && await importThemeFile(f)) redo(); };
  $('#thReset').onclick = () => { applyTheme({ name: 'Colander Dark' }); themeChanged(); redo(); };
  $('#thDone').onclick = onDone;
}

/** The theme the Kitchen Suite Manager applied to the whole suite ({ preset } or { uitheme }, see K.syncSuiteTheme).
 *  A preset keeps this program's font, size, roundness and wallpaper; a custom theme replaces everything. */
export function applySuiteChoice(c) {
  const t = c.uitheme ? fromUiTheme(c.uitheme) : { ...THEME, ...KT.toFlat(c.preset, 'colander'), name: c.preset.name };
  applyTheme(t); themeChanged();
}
