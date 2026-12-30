// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The one list of ready-made themes for every Kitchen Suite program, and the one theme file format
// (.uitheme, "ui-theme" version 1). Each program reads its presets from here (presetsFor), so every
// preset exists, with the same colours, in every program and in the Kitchen Suite Manager.
//
// Presets, in this order:
//   1. the program's own Dark (its default) and Light theme;
//   2. every other program's Dark and Light (Whisk, Pan, Spatula, Diffuser, Colander, Manager);
//   3. the shared looks (Game Boy, Blender Classic, Midnight, Daylight, Lilac, Forest, Neon Kadıköy, High contrast).
// Used by the pages (import '/kitchen-ui/themes.mjs') and by the main process (dynamic import), so: no DOM here.

export const FORMAT = 'ui-theme';
export const FORMAT_VERSION = 1;
export const COLOR_KEYS = ['bg', 'panel', 'raised', 'header', 'panel2', 'hover', 'primary', 'field', 'text', 'muted', 'acc', 'border', 'line', 'sel'];

/** The programs, their signature accent, and the extra colours only they use (3D view, sound screen, console). */
export const SUITE_APPS = [
  { id: 'whisk', name: 'Whisk', accent: '#56a3c1' },
  { id: 'pan', name: 'Pan', accent: '#5ebf56' },
  { id: 'spatula', name: 'Spatula', accent: '#bfa226' },
  { id: 'diffuser', name: 'Diffuser', accent: '#b257bc' },
  { id: 'colander', name: 'Colander', accent: '#bc6f57' },
  { id: 'ladle', name: 'Ladle', accent: '#9474d6' },
  { id: 'kitchen-suite-manager', name: 'Kitchen Suite', accent: '#5665bf' },
];

// ---- colour helpers ----------------------------------------------------------------------------
const hx = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => { const x = hx(a), y = hx(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = (h) => { const [r, g, b] = hx(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** The same hue, darkened just enough to reach `ratio` against `on` (accents stay recognisable on light backgrounds). */
export function darkenTo(accent, on = '#ffffff', ratio = 3.2) {
  let c = accent; for (let i = 0; i < 40 && contrast(c, on) < ratio; i++) c = mix(c, '#000000', 0.05); return c;
}

// ---- the two neutral bases -----------------------------------------------------------------------
// Dark: the values every program has used as its default since Pan 0.5 (only the accent changes).
const DARK = { bg: '#1d1d1d', panel: '#303030', raised: '#3d3d3d', header: '#2b2b2b', panel2: '#545454', hover: '#656565', primary: '#6a6a6a', field: '#1d1d1d', text: '#e5e5e5', muted: '#a0a0a0', border: '#3a3a3a', line: '#232323', sel: '#4a4a4a' };
// Light: the same structure, light neutral greys; the accent is darkened a little so text and lines stay readable.
const LIGHT = { bg: '#dedfe2', panel: '#f1f1f3', raised: '#e6e7ea', header: '#e8e9ec', panel2: '#d3d5da', hover: '#c3c6cc', field: '#ffffff', text: '#1e1f23', muted: '#5c606a', border: '#c3c6cd', line: '#cdd0d6', sel: '#c9d2e0' };

/** Extra colours, per program, for a dark or a light theme with this accent. */
function extras(accent, light) {
  return light
    ? { view: '#aeb2b9', screen: mix(accent, '#ffffff', 0.86), scope: darkenTo(accent, mix(accent, '#ffffff', 0.86), 3), console: '#fbfbfc', danger: '#c0392b' }
    : { view: '#3d3d3d', screen: mix(accent, '#000000', 0.86), scope: accent, console: '#161616', danger: '#e0605a' };
}
function appPreset(a, light) {
  const acc = light ? darkenTo(a.accent, '#f1f1f3', 3.2) : a.accent;
  const colors = light ? { ...LIGHT, acc, primary: darkenTo(a.accent, '#ffffff', 4.5), sel: mix(acc, '#ffffff', 0.72) } : { ...DARK, acc };
  return { name: `${a.name} ${light ? 'Light' : 'Dark'}`, group: 'suite', app: a.id, light, colors, extra: extras(light ? acc : a.accent, light) };
}

// ---- the shared looks (the same values every program had; Daylight takes the program's accent) ----
const SHARED = [
  ['Game Boy', { bg: '#1a2812', panel: '#2a3d1c', raised: '#35502a', header: '#223316', panel2: '#4a6b33', hover: '#5d8340', primary: '#5f8a2e', field: '#142010', text: '#e3f0c8', muted: '#a8c080', acc: '#b4d430', border: '#3a5228', line: '#0f180b', sel: '#3f5c2c' }, { view: '#2a3d1c', screen: '#0f1a0a', console: '#0f1a0a' }],
  ['Blender Classic', { ...DARK, acc: '#e8873a' }, { view: '#393939', screen: '#1b1b1b', console: '#1b1b1b' }],
  ['Midnight', { bg: '#10141c', panel: '#1a202c', raised: '#232b3a', header: '#141a24', panel2: '#2d3748', hover: '#3b4760', primary: '#3d5a80', field: '#0f131a', text: '#e2e8f0', muted: '#8b98ad', acc: '#5b9cff', border: '#2a3344', line: '#0c0f15', sel: '#2b3a55' }, { view: '#1c2230', screen: '#0b1220', console: '#0b1220' }],
  ['Daylight', { bg: '#e9edf2', panel: '#f7f9fb', raised: '#e3e8ef', header: '#2f3a4a', panel2: '#dde3ea', hover: '#cfd7e1', primary: '#3a6ea8', field: '#ffffff', text: '#1d2530', muted: '#5f6b7a', acc: null, border: '#c6ced8', line: '#cfd6df', sel: '#d4e3f3' }, { view: '#d3d9e1', screen: '#ffffff', console: '#ffffff', danger: '#c0392b' }],
  ['Lilac', { bg: '#1e1a26', panel: '#2a2435', raised: '#352d44', header: '#231e2d', panel2: '#4a3f5e', hover: '#5b4e73', primary: '#7a5fb0', field: '#18151f', text: '#ece6f7', muted: '#a99cbf', acc: '#c38cff', border: '#3b3249', line: '#16131c', sel: '#45395a' }, { view: '#2e2739', screen: '#15101f', console: '#15101f' }],
  ['Forest', { bg: '#161c17', panel: '#212a22', raised: '#2b372c', header: '#1b221c', panel2: '#3a4a3b', hover: '#4a5d4b', primary: '#4f7a52', field: '#121713', text: '#e3eee2', muted: '#97a996', acc: '#7fd37a', border: '#2f3b30', line: '#0f130f', sel: '#33453a' }, { view: '#26302a', screen: '#0a140b', console: '#0a140b' }],
  ['Neon Kadıköy', { bg: '#0d0b14', panel: '#17131f', raised: '#211b2d', header: '#120f19', panel2: '#2c2340', hover: '#3b2f57', primary: '#a0306f', field: '#0a0810', text: '#f3ecff', muted: '#a596c0', acc: '#38e8ff', border: '#2a2140', line: '#08070c', sel: '#3a2a55' }, { view: '#16111f', screen: '#07050d', console: '#07050d' }],
  ['High contrast', { bg: '#000000', panel: '#0f0f0f', raised: '#1a1a1a', header: '#000000', panel2: '#2a2a2a', hover: '#444444', primary: '#ffd400', field: '#000000', text: '#ffffff', muted: '#d0d0d0', acc: '#ffd400', border: '#777777', line: '#555555', sel: '#333333' }, { view: '#111111', screen: '#000000', console: '#000000' }],
];

const appOf = (id) => SUITE_APPS.find((a) => a.id === id) || SUITE_APPS[0];

/**
 * Every preset for one program, as { name, group, app, light, colors, extra }.
 * `extra` holds view (3D view), screen + scope (Pan's sound screen), console and danger (Colander).
 */
export function presetsFor(appId) {
  const me = appOf(appId), out = [appPreset(me, false), appPreset(me, true)];
  for (const a of SUITE_APPS) if (a.id !== me.id) out.push(appPreset(a, false), appPreset(a, true));
  for (const [name, c, x] of SHARED) {
    const colors = { ...c, acc: c.acc || darkenTo(me.accent, '#f7f9fb', 3) };
    out.push({ name, group: 'shared', app: null, light: luminance(colors.bg) > 0.4, colors, extra: { scope: colors.acc, danger: '#e0605a', ...x } });
  }
  return out;
}
/** Names only (what a theme list shows). */
export const presetNames = (appId) => presetsFor(appId).map((p) => p.name);
/** "Default Dark" / "Default Light": each program's own theme. Everything else: the preset of that name. */
export function resolvePreset(appId, name) {
  const me = appOf(appId);
  if (name === 'Default Dark') name = `${me.name} Dark`;
  if (name === 'Default Light') name = `${me.name} Light`;
  return presetsFor(appId).find((p) => p.name === name) || null;
}

/** A preset as a .uitheme file (what Export writes, what the Manager sends to every program). */
export function toUiTheme(p, appName = 'Kitchen Suite', { font = { family: 'Segoe UI', size: 13 }, radius = 4 } = {}) {
  const x = p.extra || {};
  return { format: FORMAT, version: FORMAT_VERSION, name: p.name, app: appName, colors: { ...p.colors },
    extra: { whisk: { view: x.view }, spatula: { view: x.view }, diffuser: { view: x.view }, pan: { screen: x.screen, scope: x.scope }, colander: { console: x.console, danger: x.danger }, ladle: { view: x.view } },
    font, radius, wallpaper: null };
}

/** A preset as the flat object Whisk, Pan, Spatula and Colander keep internally ({ bg, panel, …, view / screen / console }). */
export function toFlat(p, appId) {
  const x = p.extra || {}, f = { ...p.colors };
  if (appId === 'whisk' || appId === 'spatula' || appId === 'ladle') f.view = x.view;
  if (appId === 'pan') { f.screen = x.screen; f.scope = x.scope; }
  if (appId === 'colander') { f.console = x.console; f.danger = x.danger; }
  return f;
}

/** Checks a .uitheme object; returns a clean copy or throws "not a theme". Unknown extra keys are kept. */
export function validate(d) {
  if (!d || d.format !== FORMAT) throw new Error('This is not a theme file (.uitheme).');
  if (+d.version > FORMAT_VERSION) throw new Error('This theme was made by a newer Kitchen Suite version.');
  const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const colors = {}; for (const k of COLOR_KEYS) if (isHex(d.colors && d.colors[k])) colors[k] = d.colors[k].toLowerCase();
  return { ...d, version: FORMAT_VERSION, name: String(d.name || 'Imported').slice(0, 40), colors };
}

/**
 * The suite theme the Manager applied (stored in <appData>/Kitchen/settings.json as `theme`):
 * { name, at, uitheme? }. `name` is a preset name (or Default Dark / Default Light); `uitheme` is a custom theme.
 * Returns what one program should apply: { at, preset } or { at, uitheme }, or null.
 */
export function suiteChoiceFor(appId, theme) {
  if (!theme || !theme.at) return null;
  if (theme.uitheme) { try { return { at: theme.at, uitheme: validate(theme.uitheme) }; } catch { return null; } }
  const p = resolvePreset(appId, theme.name); return p ? { at: theme.at, preset: p } : null;
}
