// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Kitchen Suite Manager - the window. Pages: Apps · Plug-ins · Themes · Recent projects · Settings.
import * as K from '/kitchen-ui/kitchen-ui.js';
import * as KT from '/kitchen-ui/themes.mjs';

const M = window.manager;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, s = 16) => K.icon(n, s);
const fmtSize = (b) => (!b ? '—' : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} kB`);
const ago = (t) => { const d = (Date.now() - t) / 864e5; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 30 ? `${Math.round(d)} days ago` : new Date(t).toLocaleDateString(); };
const CH = { stable: 'Stable', rc: 'Release candidate', beta: 'Beta' };
const APPS = ['whisk', 'pan', 'spatula', 'diffuser', 'colander'];
function toast(msg, kind = '') { const t = document.createElement('div'); t.className = kind; t.textContent = msg; $('#toasts').appendChild(t); setTimeout(() => t.remove(), kind === 'warn' ? 7000 : 4000); }

let S = null, PAGE = 'apps', BUSY = {}, PLUG_APP = 'all', RECENT_APP = 'all';

// ---------------------------------------------------------------- start
await K.init({ id: 'kitchen-suite-manager', name: 'Kitchen Suite Manager', toast });
K.topbar({ claude: null, help: $('#helpBtn') });
$('#helpBtn').onclick = () => openManual();
for (const b of $$('#side [data-ic]')) b.outerHTML = ic(b.dataset.ic, 17);
$$('#side [data-page]').forEach((b) => b.onclick = () => go(b.dataset.page));
M.onProgress(({ id, p, phase }) => { const bar = $(`[data-bar="${id}"]`); if (bar) { bar.hidden = false; bar.firstElementChild.style.width = `${Math.round(p * 100)}%`; } const st = $(`[data-st="${id}"]`); if (st) st.textContent = phase === 'download' ? `Downloading… ${Math.round(p * 100)}%` : phase === 'install' ? 'Installing…' : ''; });
M.onStateChanged(() => refresh());
applyOwnTheme();
await refresh();

async function refresh(force = false) {
  try { S = await M.state({ force }); } catch (e) { toast(`Could not read the program list: ${e.message}`, 'warn'); return; }
  const n = S.apps.filter((a) => a.update).length; $('#updBadge').hidden = !n; $('#updBadge').textContent = n;
  const net = $('#netState'); net.hidden = S.online; net.textContent = 'Offline';
  render();
}
function go(p) { PAGE = p; $$('#side [data-page]').forEach((b) => b.classList.toggle('on', b.dataset.page === p)); render(); }
function render() { ({ apps: pageApps, plugins: pagePlugins, themes: pageThemes, recent: pageRecent, settings: pageSettings })[PAGE](); }

// ---------------------------------------------------------------- Apps
function pageApps() {
  const updates = S.apps.filter((a) => a.update);
  $('#page').innerHTML = `<div class="head"><h1>Apps</h1><div class="grow"></div>
    <label class="row small muted">Channel <select id="suiteCh">${Object.entries(CH).map(([k, v]) => `<option value="${k}" ${S.suite.channel === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <button id="chk">${ic('refresh-cw', 15)}Check for updates</button><button class="primary" id="updAll" ${updates.length ? '' : 'disabled'}>${ic('download', 15)}Update all${updates.length ? ` (${updates.length})` : ''}</button>
    <div class="sub">Every program can also be downloaded and updated on its own; the Manager is optional. ${S.checked ? `Last checked ${ago(S.checked)}.` : ''}</div></div>
    ${S.why ? `<div class="notice">${esc(S.why)}</div>` : ''}
    <div class="cards">${S.apps.map(card).join('')}</div>`;
  $('#suiteCh').onchange = async (e) => { await M.setChannel(null, e.target.value); toast(`Suite channel: ${CH[e.target.value]}. Programs with their own channel keep it.`); refresh(); };
  $('#chk').onclick = () => refresh(true);
  $('#updAll').onclick = async () => { for (const a of updates) await act(a.id, 'install'); };
  for (const a of S.apps) {
    const c = $(`[data-card="${a.id}"]`); if (!c) continue;
    $('[data-a=main]', c).onclick = () => act(a.id, a.installed ? (a.update ? 'install' : 'launch') : 'install');
    $('[data-a=more]', c).onclick = (e) => moreMenu(a, e.currentTarget);
    if (a.installed) M.diskUsage(a.id).then((b) => { const d = $(`[data-du="${a.id}"]`); if (d) d.textContent = fmtSize(b); });
  }
}
function card(a) {
  const i = a.installed, busy = BUSY[a.id];
  const main = busy ? 'Working…' : !i ? 'Install' : a.update ? 'Update' : 'Open';
  return `<div class="card" data-card="${a.id}" style="--acc-app:${a.accent}">
    <div class="top"><img src="${a.icon}" alt=""><div style="min-width:0"><b>${esc(a.name)}</b><div class="desc">${esc(a.description || '')}</div></div></div>
    <div class="meta">
      <span>Installed</span><span>${i ? `${esc(i.version)}${i.by === 'self' ? ' <span class="muted">(installed by hand)</span>' : ''}` : '<span class="muted">not installed</span>'}</span>
      <span>Latest</span><span>${a.latest ? `${esc(a.latest.version)}${a.update ? ' <span class="upd">· update</span>' : ''}` : '<span class="muted">—</span>'}</span>
      <span>Channel</span><span>${CH[a.channel]}${a.ownChannel ? '' : ' <span class="muted">(suite)</span>'}</span>
      ${i ? `<span>Disk</span><span data-du="${a.id}">…</span>` : `<span>Download</span><span>${a.latest ? fmtSize(a.latest.size) : '—'}</span>`}
    </div>
    <div class="bar" data-bar="${a.id}" hidden><i></i></div><div class="small muted" data-st="${a.id}"></div>
    <div class="acts"><button class="primary" data-a="main" ${busy || (!i && !a.latest) ? 'disabled' : ''}>${main}</button><div class="grow"></div><button class="ghost" data-a="more" title="More">⋯</button></div></div>`;
}
async function act(id, what) {
  const a = S.apps.find((x) => x.id === id);
  if (what === 'launch') { const r = await M.launch(id); if (!r.ok) toast(r.why, 'warn'); return; }
  BUSY[id] = true; render();
  const r = await M.install(id, { repair: what === 'repair' }); delete BUSY[id];
  toast(r.ok ? `${a.name} ${r.version} is installed.` : `${a.name}: ${r.why}`, r.ok ? '' : 'warn'); refresh();
}
function moreMenu(a, at) {
  const i = a.installed, own = (S.suite && a.ownChannel) ? a.channel : null;
  menu(at, [
    i && ['Open', () => act(a.id, 'launch')], i && ['Show in folder', () => M.showFolder(a.id)],
    i && ['Verify', async () => { const r = await M.verify(a.id); toast(r.ok ? `${a.name}: everything is in place.` : `${a.name}: ${r.problems.join('; ')}. Use Repair.`, r.ok ? '' : 'warn'); }],
    i && a.latest && ['Repair (reinstall this version)', () => act(a.id, 'repair')],
    a.latest && ["What's new", () => M.openRelease(a.latest.url)], null,
    { label: 'Release channel' },
    ['Follow the suite', async () => { await M.setChannel(a.id, null); refresh(); }, !own],
    ...Object.entries(CH).map(([k, v]) => [v, async () => { await M.setChannel(a.id, k); refresh(); }, own === k]),
    i && null, i && ['Uninstall…', async () => {
      if (!await K.confirmBox(`Uninstall ${a.name}?`, `${a.name} is removed from this computer. Your projects, settings and plug-ins stay.`, 'Uninstall')) return;
      const r = await M.uninstall(a.id); toast(r.ok ? `${a.name} was removed.` : r.why, r.ok ? '' : 'warn'); refresh();
    }, false, 'danger'],
  ].filter((x) => x !== false && x !== undefined && x !== ''));
}
function menu(at, items) {
  $('.menu')?.remove();
  const m = document.createElement('div'); m.className = 'menu';
  m.innerHTML = items.map((it, n) => it === null ? '<hr>' : it.label ? `<div class="lbl">${esc(it.label)}</div>` : `<button data-n="${n}" class="${it[2] ? 'on' : ''} ${it[3] || ''}">${esc(it[0])}</button>`).join('');
  document.body.appendChild(m);
  const r = at.getBoundingClientRect(); m.style.top = `${Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 4)}px`; m.style.left = `${Math.max(8, r.right - m.offsetWidth)}px`;
  m.onclick = (e) => { const b = e.target.closest('[data-n]'); if (!b) return; m.remove(); items[+b.dataset.n][1](); };
  setTimeout(() => addEventListener('mousedown', function off(e) { if (!m.contains(e.target)) { m.remove(); removeEventListener('mousedown', off); } }), 0);
}

// ---------------------------------------------------------------- Plug-ins
async function pagePlugins() {
  const ids = PLUG_APP === 'all' ? APPS : [PLUG_APP];
  $('#page').innerHTML = `<div class="head"><h1>Plug-ins</h1><div class="grow"></div>
    <button id="pInst" ${PLUG_APP === 'all' ? 'disabled title="Pick a program first"' : ''}>${ic('upload', 15)}Install from file…</button>
    <div class="sub">Plug-ins are extensions made separately and installed by you. Built-in features you only switch on are <b>Add-ons</b>, in each program's Preferences. <a href="#" id="pHow">How to make one</a></div></div>
    <div class="tabs">${['all', ...APPS].map((id) => `<button data-pa="${id}" class="${PLUG_APP === id ? 'on' : ''}">${id === 'all' ? 'All programs' : `<img src="assets/${id}.png" alt="">${esc(S.apps.find((a) => a.id === id)?.name || id)}`}</button>`).join('')}</div>
    <h2>Installed</h2><div class="list" id="pList"><div class="empty">Loading…</div></div>
    <h2 class="row">Official plug-ins <button class="ghost" id="pRef">${ic('refresh-cw', 14)}Refresh</button></h2><div class="list" id="pOff"><div class="empty">Press Refresh to read the official list from GitHub.</div></div>`;
  $$('[data-pa]').forEach((b) => b.onclick = () => { PLUG_APP = b.dataset.pa; pagePlugins(); });
  $('#pHow').onclick = (e) => { e.preventDefault(); M.openExternal('https://github.com/notomm/kitchen-suite/blob/main/docs/PLUGINS.md'); };
  $('#pInst').onclick = async () => { const r = await M.plugins.installFile(PLUG_APP); if (r && r.ok) { toast(`${r.name} installed. Restart the program to use it.`); pagePlugins(); } else if (r && !r.canceled) toast(r.why, 'warn'); };
  const rows = [];
  for (const id of ids) for (const p of await M.plugins.list(id)) rows.push({ ...p, app: id });
  $('#pList').innerHTML = rows.length ? rows.map((p) => `<div class="item"><img class="app" src="assets/${p.app}.png" alt="" title="${esc(p.app)}">
    <div class="tx"><b>${esc(p.name)} <span class="muted small">${esc(p.version || '')}</span></b><span>${esc(p.description || '')}${p.author ? ` · ${esc(p.author)}` : ''}</span></div>
    <label class="switch" title="On / off"><input type="checkbox" data-pe="${p.app}|${esc(p.id)}" ${p.enabled ? 'checked' : ''}><i></i></label>
    <button class="ghost danger" data-px="${p.app}|${esc(p.id)}" title="Remove">${ic('x', 15)}</button></div>`).join('')
    : `<div class="empty">No plug-ins installed${PLUG_APP === 'all' ? '' : ' for this program'}.</div>`;
  $$('[data-pe]').forEach((i) => i.onchange = async () => { const [a, id] = i.dataset.pe.split('|'); await M.plugins.setEnabled(a, id, i.checked); toast('Saved. The program uses it after a restart.'); });
  $$('[data-px]').forEach((b) => b.onclick = async () => { const [a, id] = b.dataset.px.split('|'); if (!await K.confirmBox('Remove this plug-in?', 'It is deleted from the program\'s plug-in folder.', 'Remove')) return; await M.plugins.remove(a, id); pagePlugins(); });
  $('#pRef').onclick = async () => {
    $('#pOff').innerHTML = '<div class="empty">Reading the list…</div>';
    const r = await M.plugins.official(); const list = (r.plugins || []).filter((p) => PLUG_APP === 'all' || p.app === PLUG_APP);
    $('#pOff').innerHTML = !r.ok ? `<div class="empty">${esc(r.why)}</div>` : !list.length ? '<div class="empty">No official plug-ins yet for this selection.</div>'
      : list.map((p) => { const have = rows.find((x) => x.id === p.id && x.app === p.app); return `<div class="item"><img class="app" src="assets/${p.app}.png" alt="">
        <div class="tx"><b>${esc(p.name)} <span class="muted small">${esc(p.version || '')}</span></b><span>${esc(p.description || '')}${p.author ? ` · ${esc(p.author)}` : ''}</span></div>
        <button ${have && have.version === p.version ? 'disabled' : ''} data-pi="${esc(p.id)}">${have ? (have.version === p.version ? 'Installed' : 'Update') : 'Install'}</button></div>`; }).join('');
    $$('[data-pi]').forEach((b) => b.onclick = async () => { b.disabled = true; b.textContent = 'Installing…'; const x = await M.plugins.installOfficial(b.dataset.pi); toast(x.ok ? `${x.name} installed.` : x.why, x.ok ? '' : 'warn'); pagePlugins(); });
  };
}

// ---------------------------------------------------------------- Themes (the same Customize Theme panel as the programs, for the whole suite)
let PRESETS = null, EDIT = null;   // EDIT: the theme being looked at (.uitheme object)
const SPECIAL = ['Default Dark', 'Default Light'];
async function pageThemes() {
  PRESETS = PRESETS || await M.themes.presets();
  if (!EDIT) { const cur = S.suite.theme; EDIT = cur && cur.uitheme ? cur.uitheme : themeFromName(cur ? cur.name : 'Default Dark'); }
  const c = EDIT.colors;
  const swatch = (name, colors, sub = '') => `<button data-th="${esc(name)}" class="${EDIT.name === name ? 'on' : ''}" style="background:${colors.panel};color:${colors.text}">
    <div class="sw3"><i style="background:${colors.header}"></i><i style="background:${colors.panel2}"></i><i style="background:${colors.acc}"></i></div><span>${esc(name)}${sub ? `<br><em class="muted" style="font-style:normal;font-size:10.5px">${sub}</em>` : ''}</span></button>`;
  const special = (n) => { const light = n.endsWith('Light'); return `<button data-th="${n}" class="${EDIT.name === n ? 'on' : ''}" style="background:${light ? '#f1f1f3' : '#303030'};color:${light ? '#1e1f23' : '#e5e5e5'}"><div class="sw3">${['whisk', 'pan', 'spatula', 'diffuser', 'colander'].map((id) => `<i style="background:${KT.resolvePreset(id, n).colors.acc}"></i>`).join('')}</div><span>${n}<br><em class="muted" style="font-style:normal;font-size:10.5px">each program's own</em></span></button>`; };
  const suiteP = PRESETS.filter((p) => p.group === 'suite'), shared = PRESETS.filter((p) => p.group === 'shared');
  $('#page').innerHTML = `<div class="head"><h1>Themes</h1><div class="sub">One theme for every Kitchen Suite program. Each program can still pick its own in its Customize Theme window.</div></div>
  <div class="themegrid"><div class="k-themepanel">
    <div class="sect">Customize Theme</div><div class="hint">${esc(K.THEME_HINT)}</div>
    <div class="sect sm">Suite defaults</div><div class="themes">${SPECIAL.map(special).join('')}</div>
    <div class="sect sm">Program themes</div><div class="themes">${suiteP.map((p) => swatch(p.name, p.colors)).join('')}</div>
    <div class="sect sm">Shared looks</div><div class="themes">${shared.map((p) => swatch(p.name, p.colors)).join('')}</div>
    <div class="sect sm">Colours</div><div class="tvars">${KT.COLOR_KEYS.map((k) => `<span>${esc(LABELS[k])}</span><input type="color" data-tv="${k}" value="${c[k]}" ${SPECIAL.includes(EDIT.name) ? 'disabled title="Default Dark / Light use each program\'s own colours"' : ''}>`).join('')}</div>
    <div class="sect sm">Font</div>
    <label class="num wide"><span>Font</span><select id="thFont">${['Segoe UI', 'Inter', 'Space Grotesk', 'JetBrains Mono', 'Silkscreen', 'Press Start 2P', 'VT323', 'system-ui', 'Arial', 'Verdana'].map((f) => `<option ${f === EDIT.font.family ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
    <div class="sliders"><label><span>Font size</span><input type="range" min="11" max="16" step="1" id="thFs" value="${EDIT.font.size}"><em>${EDIT.font.size}px</em></label>
    <label><span>Roundness</span><input type="range" min="0" max="12" step="1" id="thR" value="${EDIT.radius}"><em>${EDIT.radius}px</em></label></div>
    <div class="sect sm">Theme files</div>
    <div class="row wrap"><button id="thExp">Export .uitheme…</button><button id="thImp">Load theme…</button></div>
  </div><div>
    <div class="preview" id="pv"></div>
    <div class="apply"><button class="primary" id="thApply">${ic('palette', 17)}Apply Theme to the Suite</button>
      <div class="small muted">Sets <b>${esc(EDIT.name)}</b> in every installed program. Programs that are open switch when you go back to them.</div>
      <div class="who">${S.apps.filter((a) => a.installed).map((a) => `<img src="${a.icon}" title="${esc(a.name)}" alt="">`).join('') || '<span class="small muted">No program installed yet: the theme is used when you install one.</span>'}</div>
      ${S.suite.theme ? `<div class="small muted">Now in the suite: <b>${esc(S.suite.theme.name)}</b>, applied ${ago(S.suite.theme.at)}.</div>` : ''}</div>
  </div></div>`;
  drawPreview();
  $$('[data-th]').forEach((b) => b.onclick = () => { EDIT = themeFromName(b.dataset.th); applyOwnTheme(EDIT); pageThemes(); });
  $$('[data-tv]').forEach((i) => { i.oninput = () => { EDIT = { ...EDIT, name: customName(), colors: { ...EDIT.colors, [i.dataset.tv]: i.value } }; applyOwnTheme(EDIT); drawPreview(); }; i.onchange = () => pageThemes(); });
  $('#thFont').onchange = (e) => { EDIT = { ...EDIT, font: { ...EDIT.font, family: e.target.value } }; applyOwnTheme(EDIT); drawPreview(); };
  $('#thFs').oninput = (e) => { EDIT = { ...EDIT, font: { ...EDIT.font, size: +e.target.value } }; e.target.nextElementSibling.textContent = `${e.target.value}px`; applyOwnTheme(EDIT); };
  $('#thR').oninput = (e) => { EDIT = { ...EDIT, radius: +e.target.value }; e.target.nextElementSibling.textContent = `${e.target.value}px`; applyOwnTheme(EDIT); drawPreview(); };
  $('#thExp').onclick = async () => { const p = await M.themes.export({ ...EDIT, app: 'Kitchen Suite Manager' }); if (p) toast(`Theme saved: ${p}`); };
  $('#thImp').onclick = async () => { const r = await M.themes.import(); if (!r) return; if (!r.ok) return toast(r.why, 'warn'); EDIT = fill(r.theme); applyOwnTheme(EDIT); pageThemes(); };
  $('#thApply').onclick = async () => {
    const preset = SPECIAL.includes(EDIT.name) || PRESETS.some((p) => p.name === EDIT.name && sameColors(p.colors, EDIT.colors));
    await M.themes.apply(preset ? { name: EDIT.name } : { name: EDIT.name, uitheme: EDIT });
    S.suite.theme = { name: EDIT.name, at: Date.now() }; toast(`${EDIT.name} is now the theme of the whole suite.`); pageThemes();
  };
}
const LABELS = { bg: 'Background', panel: 'Panels', raised: 'Raised areas', header: 'Top bar & menus', panel2: 'Buttons', hover: 'Button hover', primary: 'Main buttons', field: 'Input fields', text: 'Text', muted: 'Secondary text', acc: 'Accent', border: 'Borders', line: 'Panel edges', sel: 'Selected rows' };
const customName = () => (EDIT.name.endsWith('(custom)') ? EDIT.name : `${EDIT.name.replace(/^Default /, 'Kitchen Suite ')} (custom)`);
const sameColors = (a, b) => KT.COLOR_KEYS.every((k) => (a[k] || '').toLowerCase() === (b[k] || '').toLowerCase());
function fill(t) { return { ...t, font: { family: 'Segoe UI', size: 13, ...(t.font || {}) }, radius: t.radius ?? 4, colors: { ...KT.resolvePreset('kitchen-suite-manager', 'Default Dark').colors, ...(t.colors || {}) } }; }
function themeFromName(name) {
  const p = KT.resolvePreset('kitchen-suite-manager', name) || KT.resolvePreset('kitchen-suite-manager', 'Default Dark');
  const t = KT.toUiTheme(p, 'Kitchen Suite Manager', { font: EDIT ? EDIT.font : undefined, radius: EDIT ? EDIT.radius : undefined });
  return fill({ ...t, name: SPECIAL.includes(name) ? name : p.name });
}
function drawPreview() {
  const c = EDIT.colors, r = `${EDIT.radius}px`;
  $('#pv').innerHTML = `<div class="pv-top" style="background:${c.header};color:${c.text}">● ● ●<span style="margin-left:6px">${esc(EDIT.name)}</span></div>
    <div class="pv-body" style="background:${c.bg}"><div class="pv-side" style="background:${c.panel};border-right:1px solid ${c.line}"><i style="background:${c.sel}"></i><i style="background:${c.raised}"></i><i style="background:${c.raised}"></i><i style="background:${c.raised}"></i></div>
    <div class="pv-main" style="color:${c.text};font-family:'${esc(EDIT.font.family)}'"><b>Project</b><span style="color:${c.muted};font-size:11px">Secondary text and hints</span>
    <div style="background:${c.field};border:1px solid ${c.border};border-radius:${r};padding:5px 8px;font-size:11px;color:${c.muted}">Input field</div>
    <div class="pv-btns"><span style="background:${c.primary};color:#fff;border-radius:${r}">Main</span><span style="background:${c.panel2};border-radius:${r}">Button</span><span style="color:${c.acc};border:1px solid ${c.acc};border-radius:${r}">Accent</span></div></div></div>`;
}
/** The Manager wears the suite theme too (or the one being edited, as a live preview). */
async function applyOwnTheme(t) {
  if (!t) { try { const c = await window.kitchen.themes.suite(); t = c ? (c.uitheme || KT.toUiTheme(c.preset)) : null; } catch { t = null; } }
  if (!t) t = KT.toUiTheme(KT.resolvePreset('kitchen-suite-manager', 'Default Dark'));
  const st = document.documentElement.style;
  for (const k of KT.COLOR_KEYS) if (t.colors[k]) st.setProperty(`--${k}`, t.colors[k]);
  st.setProperty('--solid-panel', t.colors.panel);
  st.setProperty('--ptext', KT.luminance(t.colors.acc) > 0.45 ? '#111' : '#fff');
  if (t.font) { st.setProperty('--fs', `${t.font.size || 13}px`); st.setProperty('--font', `'${t.font.family || 'Inter'}', 'Inter', system-ui, sans-serif`); }
  st.setProperty('--radius', `${t.radius ?? 4}px`);
}

// ---------------------------------------------------------------- Recent projects
async function pageRecent() {
  $('#page').innerHTML = `<div class="head"><h1>Recent projects</h1><div class="sub">Files you worked on in any Kitchen Suite program. Click one to open it.</div></div>
    <div class="tabs">${['all', 'whisk', 'pan', 'spatula', 'diffuser', 'colander'].map((id) => `<button data-ra="${id}" class="${RECENT_APP === id ? 'on' : ''}">${id === 'all' ? 'All programs' : `<img src="assets/${id}.png" alt="">${esc(S.apps.find((a) => a.id === id)?.name || id)}`}</button>`).join('')}</div>
    <div id="rList" class="recent"><div class="empty">Loading…</div></div>`;
  $$('[data-ra]').forEach((b) => b.onclick = () => { RECENT_APP = b.dataset.ra; pageRecent(); });
  const list = (await M.recent()).filter((r) => RECENT_APP === 'all' || r.app === RECENT_APP);
  const ext = (p) => (p.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  $('#rList').innerHTML = list.length ? list.map((r, n) => `<button class="proj" data-r="${n}" title="${esc(r.path)}">
    <div class="thumb" style="${r.preview ? `background-image:url('${r.preview}')` : ''}">${r.preview ? '' : `<img class="ft" src="assets/file-icons/${['wsk', 'pan', 'spat', 'dfsr'].includes(ext(r.path)) ? ext(r.path) : 'uitheme'}-128.png" alt="">`}<img class="app" src="assets/${r.app}.png" alt=""></div>
    <div class="tx"><b>${esc(r.title || r.name)}</b><span>${ago(r.time)} · ${fmtSize(r.size)}</span></div></button>`).join('')
    : '<div class="empty" style="grid-column:1/-1">No recent projects yet. They appear here after you save or open a project in a Kitchen Suite program (installed version).</div>';
  $$('[data-r]').forEach((b) => {
    const r = list[+b.dataset.r];
    b.onclick = async () => { const x = await M.launch(r.app, r.path); if (!x.ok) toast(x.why, 'warn'); else toast(`Opening ${r.name}…`); };
    b.oncontextmenu = (e) => { e.preventDefault(); menu(b, [['Open', () => b.onclick()], ['Show in folder', () => M.showFile(r.path)]]); };
  });
}

// ---------------------------------------------------------------- Settings
async function pageSettings() {
  const s = S.settings;
  const sw = (id, on) => `<label class="switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></label>`;
  $('#page').innerHTML = `<div class="head"><h1>Settings</h1></div><div class="form">
    <div class="f"><span><b>Install folder</b><em>Where the Manager puts the programs it installs.</em></span><div class="row"><span class="path" title="${esc(s.installFolder)}">${esc(s.installFolder)}</span><button id="sFolder">Change…</button></div></div>
    <div class="f"><span><b>Release channel</b><em>For the whole suite. Each program can have its own (Apps ▸ ⋯).</em></span><select id="sCh">${Object.entries(CH).map(([k, v]) => `<option value="${k}" ${S.suite.channel === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="f"><span><b>Check for updates</b><em>The Manager checks in the background (every 6 hours), each program when it starts. Nothing happens offline.</em></span><div class="row">${sw('sBg', s.backgroundCheck && S.suite.check)}</div></div>
    <div class="f"><span><b>Start when I log in</b><em>Opens hidden, to check for updates.</em></span>${sw('sLogin', s.openAtLogin)}</div>
    <div class="f"><span><b>Keep in the ${S.platform === 'darwin' ? 'menu bar' : 'system tray'}</b><em>Closing the window keeps the Manager running there.</em></span>${sw('sTray', s.tray)}</div>
    <div class="f"><span><b>Preferences backup</b><em>Themes, settings, workspaces and plug-in choices of every program. No projects, no secrets.</em></span><div class="row"><button id="sBack">${ic('download', 15)}Back up…</button><button id="sRest">${ic('upload', 15)}Restore…</button></div></div>
    <div class="f"><span><b>About</b><em>Free software under the GNU GPL v3.0 or later.</em></span><div class="row wrap"><span>Kitchen Suite Manager ${esc(S.version)} · ${esc(S.key)}</span>
      <button class="ghost" id="sRepo">${ic('external-link', 14)}GitHub</button><button class="ghost" id="sLic">Licence</button><button class="ghost" id="sUpd">${ic('refresh-cw', 14)}Update the Manager</button></div></div>
  </div>`;
  $('#sFolder').onclick = async () => { const f = await M.chooseFolder(); if (f) { await M.settings({ installFolder: f }); refresh(); } };
  $('#sCh').onchange = async (e) => { await M.setChannel(null, e.target.value); refresh(); };
  $('#sBg').onchange = async (e) => { await M.settings({ backgroundCheck: e.target.checked }); await M.setSuiteChecks(e.target.checked); refresh(); };
  $('#sLogin').onchange = (e) => M.settings({ openAtLogin: e.target.checked });
  $('#sTray').onchange = (e) => M.settings({ tray: e.target.checked });
  $('#sBack').onclick = async () => { const r = await M.backup(); if (r) toast(`Backed up ${r.count} files to ${r.path}`); };
  $('#sRest').onclick = async () => {
    const r = await M.restorePick(); if (!r) return; if (!r.ok) return toast(r.why, 'warn');
    if (!await K.confirmBox('Restore these preferences?', `Backup from ${new Date(r.made).toLocaleString()} (${r.files.length} files). The current preferences of the programs are replaced. Close the programs first.`, 'Restore')) return;
    const x = await M.restore(r.file); toast(x.ok ? `Restored ${x.count} files.` : x.why, x.ok ? '' : 'warn'); refresh();
  };
  $('#sRepo').onclick = () => M.openExternal('https://github.com/notomm/kitchen-suite');
  $('#sLic').onclick = () => M.openExternal('https://github.com/notomm/kitchen-suite/blob/main/LICENSE');
  $('#sUpd').onclick = () => K.checkForUpdates({ force: true });
}

// ---------------------------------------------------------------- manual
function openManual() {
  $('.k-overlay.mgr-doc')?.remove();
  const o = document.createElement('div'); o.className = 'k-overlay mgr-doc';
  o.innerHTML = `<div class="k-docwin" style="width:min(980px,94vw);height:86vh;display:flex;flex-direction:column;background:var(--panel);border-radius:10px;overflow:hidden;border:1px solid var(--line)">
    <div class="k-dochead" style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--header)"><b>Kitchen Suite Manager manual</b><span class="k-grow" style="flex:1"></span><button id="mdX">✕ Close</button></div>
    <iframe src="docs/index.html" style="flex:1;border:0;background:var(--bg)"></iframe></div>`;
  document.body.appendChild(o); $('#mdX').onclick = () => o.remove(); o.onclick = (e) => { if (e.target === o) o.remove(); };
  addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { o.remove(); removeEventListener('keydown', esc); } });
}
