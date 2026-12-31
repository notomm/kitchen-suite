// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Kitchen Suite Manager - the window. Pages: Apps · Plug-ins · Themes · Recent projects · Settings.
import * as K from '/kitchen-ui/kitchen-ui.js';
import * as KT from '/kitchen-ui/themes.mjs';

const M = window.manager;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, s = 16) => K.icon(n, s);
const T = (k, v) => K.t(`kitchen-suite-manager:${k}`, v);   // the Manager's own strings (packages/suite-core/i18n/<locale>/ui/kitchen-suite-manager.json)
const fmtSize = (b) => (!b ? '—' : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} kB`);
const ago = (t) => { const d = (Date.now() - t) / 864e5; return d < 1 ? T('ago.today') : d < 2 ? T('ago.yesterday') : d < 30 ? T('ago.days', { n: Math.round(d) }) : new Date(t).toLocaleDateString(K.lang().locale); };
const CH = new Proxy({}, { get: (_o, k) => T(`channel.${k}`), ownKeys: () => ['stable', 'rc', 'beta'], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
const APPS = ['whisk', 'pan', 'spatula', 'diffuser', 'colander', 'ladle'];
/** a program in development shows only on computers that already have it */
const shown = (id) => { const a = S.apps.find((x) => x.id === id); return a ? !a.inDevelopment || !!a.installed : true; };
function toast(msg, kind = '') { const t = document.createElement('div'); t.className = kind; t.textContent = msg; $('#toasts').appendChild(t); setTimeout(() => t.remove(), kind === 'warn' ? 7000 : 4000); }

let S = null, PAGE = 'apps', BUSY = {}, PLUG_APP = 'all', RECENT_APP = 'all';

// ---------------------------------------------------------------- start
await K.init({ id: 'kitchen-suite-manager', name: 'Kitchen Suite Manager', toast });
K.topbar({ claude: null, help: $('#helpBtn') });
// the side bar and top bar come from index.html: show them in the chosen language
$$('#side [data-page]').forEach((b) => { const l = b.querySelector('[data-l]'); if (l) l.textContent = T(`nav.${b.dataset.page}`); });
$('#brandSub').textContent = T('brand.manager'); $('#helpBtn').title = T('help');
$('#helpBtn').onclick = () => openManual();
for (const b of $$('#side [data-ic]')) b.outerHTML = ic(b.dataset.ic, 17);
$$('#side [data-page]').forEach((b) => b.onclick = () => go(b.dataset.page));
M.onProgress(({ id, p, phase }) => { const bar = $(`[data-bar="${id}"]`); if (bar) { bar.hidden = false; bar.firstElementChild.style.width = `${Math.round(p * 100)}%`; } const st = $(`[data-st="${id}"]`); if (st) st.textContent = phase === 'download' ? T('progress.downloading', { n: Math.round(p * 100) }) : phase === 'install' ? T('progress.installing') : ''; });
M.onStateChanged(() => refresh());
applyOwnTheme();
await refresh();

async function refresh(force = false) {
  try { S = await M.state({ force }); } catch (e) { toast(T('err.list', { why: e.message }), 'warn'); return; }
  const n = S.apps.filter((a) => a.update).length; $('#updBadge').hidden = !n; $('#updBadge').textContent = n;
  const net = $('#netState'); net.hidden = S.online; net.textContent = T('offline');
  render();
}
function go(p) { PAGE = p; $$('#side [data-page]').forEach((b) => b.classList.toggle('on', b.dataset.page === p)); render(); }
function render() { ({ apps: pageApps, plugins: pagePlugins, themes: pageThemes, recent: pageRecent, language: pageLanguage, settings: pageSettings })[PAGE](); }

// ---------------------------------------------------------------- Apps
function pageApps() {
  S.apps = S.apps.filter((a) => shown(a.id));
  const updates = S.apps.filter((a) => a.update);
  $('#page').innerHTML = `<div class="head"><h1>${esc(T('nav.apps'))}</h1><div class="grow"></div>
    <label class="row small muted">${ic('languages', 14)}<select id="suiteLang" title="${esc(T('apps.language_tip'))}"></select></label>
    <label class="row small muted">${esc(T('apps.channel'))} <select id="suiteCh">${Object.entries(CH).map(([k, v]) => `<option value="${k}" ${S.suite.channel === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <button id="chk">${ic('refresh-cw', 15)}${esc(T('apps.check'))}</button><button class="primary" id="updAll" ${updates.length ? '' : 'disabled'}>${ic('download', 15)}${esc(updates.length ? T('apps.update_all_n', { n: updates.length }) : T('apps.update_all'))}</button>
    <div class="sub">${esc(T('apps.sub'))} ${S.checked ? esc(T('apps.last_checked', { when: ago(S.checked) })) : ''}</div></div>
    ${S.why ? `<div class="notice">${esc(S.why)}</div>` : ''}${S.selfUpdate ? `<div class="notice">${esc(T('mgr.self_update', { version: S.selfUpdate.version }))} <button class="primary" id="selfUpd">${esc(T('update.install'))}</button></div>` : ''}
    <div class="cards">${S.apps.map(card).join('')}</div>${S.recipe ? `<h2>${esc(T('recipe.section'))}</h2><div class="cards">${recipeCard(S.recipe)}</div>` : ''}`;
  if (S.recipe) $('#recipeGet').onclick = () => M.openExternal(S.recipe.url);
  $('#suiteCh').onchange = async (e) => { await M.setChannel(null, e.target.value); toast(T('apps.channel_toast', { channel: CH[e.target.value] })); refresh(); };
  languageSelect($('#suiteLang'));
  $('#chk').onclick = () => refresh(true);
  if ($('#selfUpd')) $('#selfUpd').onclick = () => K.checkForUpdates({ force: true });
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
  const main = busy ? T('card.working') : !i ? T('card.install') : a.update ? T('card.update') : T('card.open');
  return `<div class="card" data-card="${a.id}" style="--acc-app:${a.accent}">
    <div class="top"><img src="${a.icon}" alt=""><div style="min-width:0"><b>${esc(a.name)}</b><div class="desc">${esc(a.description || '')}</div></div></div>
    <div class="meta">
      <span>${esc(T('card.installed'))}</span><span>${i ? `${esc(i.version)}${i.by === 'self' ? ` <span class="muted">${esc(T('card.by_hand'))}</span>` : ''}` : `<span class="muted">${esc(T('card.not_installed'))}</span>`}</span>
      <span>${esc(T('card.latest'))}</span><span>${a.latest ? `${esc(a.latest.version)}${a.update ? ` <span class="upd">· ${esc(T('card.update_badge'))}</span>` : ''}` : '<span class="muted">—</span>'}</span>
      <span>${esc(T('card.channel'))}</span><span>${esc(CH[a.channel])}${a.ownChannel ? '' : ` <span class="muted">${esc(T('card.suite'))}</span>`}</span>
      ${i ? `<span>${esc(T('card.disk'))}</span><span data-du="${a.id}">…</span>` : `<span>${esc(T('card.download'))}</span><span>${a.latest ? fmtSize(a.latest.size) : '—'}</span>`}
    </div>
    <div class="bar" data-bar="${a.id}" hidden><i></i></div><div class="small muted" data-st="${a.id}"></div>
    <div class="acts"><button class="primary" data-a="main" ${busy || (!i && !a.latest) ? 'disabled' : ''}>${main}</button><div class="grow"></div><button class="ghost" data-a="more" title="${esc(T('card.more'))}">⋯</button></div></div>`;
}
/** Recipe is a language for code editors and engines, so there is nothing to install or open here: the card leads to its own page. */
function recipeCard(r) {
  return `<div class="card" data-card="recipe" style="--acc-app:#bf5670">
    <div class="top"><img src="assets/recipe.png" alt=""><div style="min-width:0"><b>Recipe</b><div class="desc">${esc(T('recipe.desc'))}</div></div></div>
    <div class="meta"><span>${esc(T('recipe.works_in'))}</span><span>VS Code · Godot · Unreal</span>
      <span>${esc(T('card.latest'))}</span><span>${r.version ? esc(r.version) : `<span class="muted">${esc(T('recipe.preview'))}</span>`}</span></div>
    <div class="acts"><button class="primary" id="recipeGet">${ic('external-link', 15)}${esc(T(r.version ? 'recipe.get' : 'recipe.github'))}</button></div></div>`;
}
async function act(id, what) {
  const a = S.apps.find((x) => x.id === id);
  if (what === 'launch') { const r = await M.launch(id); if (!r.ok) toast(r.why, 'warn'); return; }
  BUSY[id] = true; render();
  const r = await M.install(id, { repair: what === 'repair' }); delete BUSY[id];
  if (r.selfUpdate) { toast(r.why, 'warn'); K.checkForUpdates({ force: true }); refresh(); return; }
  toast(r.ok ? T('act.installed', { app: a.name, version: r.version }) : `${a.name}: ${r.why}`, r.ok ? '' : 'warn'); refresh();
}
function moreMenu(a, at) {
  const i = a.installed, own = (S.suite && a.ownChannel) ? a.channel : null;
  menu(at, [
    i && [T('card.open'), () => act(a.id, 'launch')], i && [T('more.show_folder'), () => M.showFolder(a.id)],
    i && [T('more.verify'), async () => { const r = await M.verify(a.id); toast(r.ok ? T('more.verify_ok', { app: a.name }) : T('more.verify_bad', { app: a.name, problems: r.problems.join('; ') }), r.ok ? '' : 'warn'); }],
    i && a.latest && [T('more.repair'), () => act(a.id, 'repair')],
    a.latest && [T('more.whats_new'), () => M.openRelease(a.latest.url)], null,
    { label: T('more.channel') },
    [T('more.follow_suite'), async () => { await M.setChannel(a.id, null); refresh(); }, !own],
    ...Object.entries(CH).map(([k, v]) => [v, async () => { await M.setChannel(a.id, k); refresh(); }, own === k]),
    i && null, i && [T('more.uninstall'), async () => {
      if (!await K.confirmBox(T('more.uninstall_q', { app: a.name }), T('more.uninstall_text', { app: a.name }), T('more.uninstall_ok'))) return;
      const r = await M.uninstall(a.id); toast(r.ok ? T('more.removed', { app: a.name }) : r.why, r.ok ? '' : 'warn'); refresh();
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
  const ids = PLUG_APP === 'all' ? APPS.filter(shown) : [PLUG_APP];
  $('#page').innerHTML = `<div class="head"><h1>${esc(T('nav.plugins'))}</h1><div class="grow"></div>
    <button id="pInst" ${PLUG_APP === 'all' ? `disabled title="${esc(T('plugins.pick_first'))}"` : ''}>${ic('upload', 15)}${esc(T('plugins.install_file'))}</button>
    <div class="sub">${T('plugins.sub')} <a href="#" id="pHow">${esc(T('plugins.howto'))}</a></div></div>
    <div class="tabs">${['all', ...APPS.filter(shown)].map((id) => `<button data-pa="${id}" class="${PLUG_APP === id ? 'on' : ''}">${id === 'all' ? esc(T('all_programs')) : `<img src="assets/${id}.png" alt="">${esc(S.apps.find((a) => a.id === id)?.name || id)}`}</button>`).join('')}</div>
    <h2>${esc(T('plugins.installed'))}</h2><div class="list" id="pList"><div class="empty">${esc(T('loading'))}</div></div>
    <h2 class="row">${esc(T('plugins.official'))} <button class="ghost" id="pRef">${ic('refresh-cw', 14)}${esc(T('refresh'))}</button></h2><div class="list" id="pOff"><div class="empty">${esc(T('plugins.official_hint'))}</div></div>`;
  $$('[data-pa]').forEach((b) => b.onclick = () => { PLUG_APP = b.dataset.pa; pagePlugins(); });
  $('#pHow').onclick = (e) => { e.preventDefault(); M.openExternal('https://github.com/notomm/kitchen-suite/blob/main/docs/PLUGINS.md'); };
  $('#pInst').onclick = async () => { const r = await M.plugins.installFile(PLUG_APP); if (r && r.ok) { toast(T('plugins.installed_toast', { name: r.name })); pagePlugins(); } else if (r && !r.canceled) toast(r.why, 'warn'); };
  const rows = [];
  for (const id of ids) for (const p of await M.plugins.list(id)) rows.push({ ...p, app: id });
  const subs = (p) => rows.filter((q) => q.app === p.app && K.parentPlugin(q.id, rows.filter((x) => x.app === p.app).map((x) => x.id)) === p.id), tops = rows.filter((p) => !K.parentPlugin(p.id, rows.filter((x) => x.app === p.app).map((x) => x.id)));
  /** The optional parts of a plug-in (sound packs, AI): a window to tick them. */
  const choose = async (a, id, name) => {
    const r = await M.plugins.official(), parts = (r.plugins || []).filter((p) => p.app === a && p.part_of === id); if (!parts.length) return r.ok ? false : (toast(r.why, 'warn'), false);
    const now = await M.plugins.list(a);
    if (await K.partsWindow({ name, parts, have: new Set(now.map((p) => p.id)), install: (x) => M.plugins.installOfficial(x), remove: (x) => M.plugins.remove(a, x) })) toast(T('plugins.saved'));
    pagePlugins(); return true;
  };
  const HAS = new Set(['pan-studio', 'pan-score']);
  $('#pList').innerHTML = rows.length ? tops.map((p) => { const n = subs(p).length; return `<div class="item"><img class="app" src="assets/${p.app}.png" alt="" title="${esc(p.app)}">
    <div class="tx"><b>${esc(p.name)} <span class="muted small">${esc(p.version || '')}</span></b><span>${esc(p.description || '')}${p.author ? ` · ${esc(p.author)}` : ''}${n ? ` · ${esc(K.t('plugins.parts_n', { n }))}` : ''}</span></div>
    ${n || HAS.has(p.id) ? `<button data-pp="${p.app}|${esc(p.id)}">${ic('puzzle', 14)}${esc(K.t('plugins.parts_choose'))}</button>` : ''}
    <label class="switch" title="${esc(T('plugins.on_off'))}"><input type="checkbox" data-pe="${p.app}|${esc(p.id)}" ${p.enabled ? 'checked' : ''}><i></i></label>
    <button class="ghost danger" data-px="${p.app}|${esc(p.id)}" title="${esc(T('plugins.remove'))}">${ic('x', 15)}</button></div>`; }).join('')
    : `<div class="empty">${esc(PLUG_APP === 'all' ? T('plugins.none') : T('plugins.none_app'))}</div>`;
  $$('[data-pe]').forEach((i) => i.onchange = async () => { const [a, id] = i.dataset.pe.split('|'); for (const p of rows.filter((x) => x.app === a && (x.id === id || subs({ app: a, id }).includes(x)))) await M.plugins.setEnabled(a, p.id, i.checked); toast(T('plugins.saved')); });
  $$('[data-pp]').forEach((b) => b.onclick = () => { const [a, id] = b.dataset.pp.split('|'); choose(a, id, (rows.find((p) => p.app === a && p.id === id) || {}).name || id); });
  $$('[data-px]').forEach((b) => b.onclick = async () => { const [a, id] = b.dataset.px.split('|'); if (!await K.confirmBox(T('plugins.remove_q'), T('plugins.remove_text'), T('plugins.remove'))) return; for (const p of subs({ app: a, id })) await M.plugins.remove(a, p.id); await M.plugins.remove(a, id); pagePlugins(); });
  $('#pRef').onclick = async () => {
    $('#pOff').innerHTML = `<div class="empty">${esc(T('plugins.reading'))}</div>`;
    const r = await M.plugins.official(); const all = r.plugins || [], ids = new Set(all.map((p) => p.id)), list = all.filter((p) => (PLUG_APP === 'all' || p.app === PLUG_APP) && !ids.has(p.part_of));
    $('#pOff').innerHTML = !r.ok ? `<div class="empty">${esc(r.why)}</div>` : !list.length ? `<div class="empty">${esc(T('plugins.none_official'))}</div>`
      : list.map((p) => { const have = rows.find((x) => x.id === p.id && x.app === p.app), n = all.filter((q) => q.part_of === p.id).length; return `<div class="item"><img class="app" src="assets/${p.app}.png" alt="">
        <div class="tx"><b>${esc(p.name)} <span class="muted small">${esc(p.version || '')}</span></b><span>${esc(p.description || '')}${p.author ? ` · ${esc(p.author)}` : ''}${n ? ` · ${esc(K.t('plugins.parts_offer', { n }))}` : ''}</span></div>
        <button ${have && have.version === p.version ? 'disabled' : ''} data-pi="${esc(p.id)}">${esc(have ? (have.version === p.version ? T('plugins.is_installed') : T('card.update')) : T('card.install'))}</button></div>`; }).join('');
    $$('[data-pi]').forEach((b) => b.onclick = async () => { b.disabled = true; b.textContent = T('progress.installing'); const x = await M.plugins.installOfficial(b.dataset.pi); toast(x.ok ? T('plugins.installed_short', { name: x.name }) : x.why, x.ok ? '' : 'warn'); const p = all.find((q) => q.id === b.dataset.pi); if (x.ok && all.some((q) => q.part_of === p.id) && await choose(p.app, p.id, p.name)) return; pagePlugins(); });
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
  const special = (n) => { const light = n.endsWith('Light'); return `<button data-th="${n}" class="${EDIT.name === n ? 'on' : ''}" style="background:${light ? '#f1f1f3' : '#303030'};color:${light ? '#1e1f23' : '#e5e5e5'}"><div class="sw3">${['whisk', 'pan', 'spatula', 'diffuser', 'colander'].map((id) => `<i style="background:${KT.resolvePreset(id, n).colors.acc}"></i>`).join('')}</div><span>${esc(themeName(n))}<br><em class="muted" style="font-style:normal;font-size:10.5px">${esc(T('themes.own'))}</em></span></button>`; };
  const suiteP = PRESETS.filter((p) => p.group === 'suite'), shared = PRESETS.filter((p) => p.group === 'shared');
  $('#page').innerHTML = `<div class="head"><h1>${esc(T('nav.themes'))}</h1><div class="sub">${esc(T('themes.sub'))}</div></div>
  <div class="themegrid"><div class="k-themepanel">
    <div class="sect">${esc(T('themes.customize'))}</div><div class="hint">${esc(K.themeHint())}</div>
    <div class="sect sm">${esc(T('themes.defaults'))}</div><div class="themes">${SPECIAL.map(special).join('')}</div>
    <div class="sect sm">${esc(T('themes.program'))}</div><div class="themes">${suiteP.map((p) => swatch(p.name, p.colors)).join('')}</div>
    <div class="sect sm">${esc(T('themes.shared'))}</div><div class="themes">${shared.map((p) => swatch(p.name, p.colors)).join('')}</div>
    <div class="sect sm">${esc(T('themes.colours'))}</div><div class="tvars">${KT.COLOR_KEYS.map((k) => `<span>${esc(T(`color.${k}`))}</span><input type="color" data-tv="${k}" value="${c[k]}" ${SPECIAL.includes(EDIT.name) ? `disabled title="${esc(T('themes.defaults_tip'))}"` : ''}>`).join('')}</div>
    <div class="sect sm">${esc(T('themes.font'))}</div>
    <label class="num wide"><span>${esc(T('themes.font'))}</span><select id="thFont">${['Segoe UI', 'Inter', 'Space Grotesk', 'JetBrains Mono', 'Silkscreen', 'Press Start 2P', 'VT323', 'system-ui', 'Arial', 'Verdana'].map((f) => `<option ${f === EDIT.font.family ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
    <div class="sliders"><label><span>${esc(T('themes.font_size'))}</span><input type="range" min="11" max="16" step="1" id="thFs" value="${EDIT.font.size}"><em>${EDIT.font.size}px</em></label>
    <label><span>${esc(T('themes.roundness'))}</span><input type="range" min="0" max="12" step="1" id="thR" value="${EDIT.radius}"><em>${EDIT.radius}px</em></label></div>
    <div class="sect sm">${esc(T('themes.files'))}</div>
    <div class="row wrap"><button id="thExp">${esc(T('themes.export'))}</button><button id="thImp">${esc(T('themes.load'))}</button></div>
  </div><div>
    <div class="preview" id="pv"></div>
    <div class="apply"><button class="primary" id="thApply">${ic('palette', 17)}${esc(T('themes.apply'))}</button>
      <div class="small muted">${T('themes.apply_note', { theme: esc(themeName(EDIT.name)) })}</div>
      <div class="who">${S.apps.filter((a) => a.installed).map((a) => `<img src="${a.icon}" title="${esc(a.name)}" alt="">`).join('') || `<span class="small muted">${esc(T('themes.none_installed'))}</span>`}</div>
      ${S.suite.theme ? `<div class="small muted">${T('themes.now', { theme: esc(themeName(S.suite.theme.name)), when: esc(ago(S.suite.theme.at)) })}</div>` : ''}</div>
  </div></div>`;
  drawPreview();
  $$('[data-th]').forEach((b) => b.onclick = () => { EDIT = themeFromName(b.dataset.th); applyOwnTheme(EDIT); pageThemes(); });
  $$('[data-tv]').forEach((i) => { i.oninput = () => { EDIT = { ...EDIT, name: customName(), colors: { ...EDIT.colors, [i.dataset.tv]: i.value } }; applyOwnTheme(EDIT); drawPreview(); }; i.onchange = () => pageThemes(); });
  $('#thFont').onchange = (e) => { EDIT = { ...EDIT, font: { ...EDIT.font, family: e.target.value } }; applyOwnTheme(EDIT); drawPreview(); };
  $('#thFs').oninput = (e) => { EDIT = { ...EDIT, font: { ...EDIT.font, size: +e.target.value } }; e.target.nextElementSibling.textContent = `${e.target.value}px`; applyOwnTheme(EDIT); };
  $('#thR').oninput = (e) => { EDIT = { ...EDIT, radius: +e.target.value }; e.target.nextElementSibling.textContent = `${e.target.value}px`; applyOwnTheme(EDIT); drawPreview(); };
  $('#thExp').onclick = async () => { const p = await M.themes.export({ ...EDIT, app: 'Kitchen Suite Manager' }); if (p) toast(T('themes.saved', { path: p })); };
  $('#thImp').onclick = async () => { const r = await M.themes.import(); if (!r) return; if (!r.ok) return toast(r.why, 'warn'); EDIT = fill(r.theme); applyOwnTheme(EDIT); pageThemes(); };
  $('#thApply').onclick = async () => {
    const preset = SPECIAL.includes(EDIT.name) || PRESETS.some((p) => p.name === EDIT.name && sameColors(p.colors, EDIT.colors));
    await M.themes.apply(preset ? { name: EDIT.name } : { name: EDIT.name, uitheme: EDIT });
    S.suite.theme = { name: EDIT.name, at: Date.now() }; toast(T('themes.applied', { theme: themeName(EDIT.name) })); pageThemes();
  };
}
/** Default Dark / Default Light are shown in the chosen language; preset names are names and stay as they are. */
const themeName = (n) => (n === 'Default Dark' ? T('themes.default_dark') : n === 'Default Light' ? T('themes.default_light') : n);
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
    <div class="pv-main" style="color:${c.text};font-family:'${esc(EDIT.font.family)}'"><b>${esc(T('pv.project'))}</b><span style="color:${c.muted};font-size:11px">${esc(T('pv.secondary'))}</span>
    <div style="background:${c.field};border:1px solid ${c.border};border-radius:${r};padding:5px 8px;font-size:11px;color:${c.muted}">${esc(T('pv.field'))}</div>
    <div class="pv-btns"><span style="background:${c.primary};color:#fff;border-radius:${r}">${esc(T('pv.main'))}</span><span style="background:${c.panel2};border-radius:${r}">${esc(T('pv.button'))}</span><span style="color:${c.acc};border:1px solid ${c.acc};border-radius:${r}">${esc(T('pv.accent'))}</span></div></div></div>`;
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
  $('#page').innerHTML = `<div class="head"><h1>${esc(T('nav.recent'))}</h1><div class="sub">${esc(T('recent.sub'))}</div></div>
    <div class="tabs">${['all', ...APPS.filter(shown)].map((id) => `<button data-ra="${id}" class="${RECENT_APP === id ? 'on' : ''}">${id === 'all' ? esc(T('all_programs')) : `<img src="assets/${id}.png" alt="">${esc(S.apps.find((a) => a.id === id)?.name || id)}`}</button>`).join('')}</div>
    <div id="rList" class="recent"><div class="empty">${esc(T('loading'))}</div></div>`;
  $$('[data-ra]').forEach((b) => b.onclick = () => { RECENT_APP = b.dataset.ra; pageRecent(); });
  const list = (await M.recent()).filter((r) => RECENT_APP === 'all' || r.app === RECENT_APP);
  const ext = (p) => (p.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  $('#rList').innerHTML = list.length ? list.map((r, n) => `<button class="proj" data-r="${n}" title="${esc(r.path)}">
    <div class="thumb" style="${r.preview ? `background-image:url('${r.preview}')` : ''}">${r.preview ? '' : `<img class="ft" src="assets/file-icons/${['wsk', 'pan', 'spat', 'dfsr', 'ladl'].includes(ext(r.path)) ? ext(r.path) : 'uitheme'}-128.png" alt="">`}<img class="app" src="assets/${r.app}.png" alt=""></div>
    <div class="tx"><b>${esc(r.title || r.name)}</b><span>${ago(r.time)} · ${fmtSize(r.size)}</span></div></button>`).join('')
    : `<div class="empty" style="grid-column:1/-1">${esc(T('recent.none'))}</div>`;
  $$('[data-r]').forEach((b) => {
    const r = list[+b.dataset.r];
    b.onclick = async () => { const x = await M.launch(r.app, r.path); if (!x.ok) toast(x.why, 'warn'); else toast(T('recent.opening', { name: r.name })); };
    b.oncontextmenu = (e) => { e.preventDefault(); menu(b, [[T('card.open'), () => b.onclick()], [T('more.show_folder'), () => M.showFile(r.path)]]); };
  });
}

// ---------------------------------------------------------------- Settings
async function pageSettings() {
  const s = S.settings;
  const sw = (id, on) => `<label class="switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></label>`;
  const f = (key, right) => `<div class="f"><span><b>${esc(T(`settings.${key}`))}</b><em>${esc(T(`settings.${key}_note`))}</em></span>${right}</div>`;
  $('#page').innerHTML = `<div class="head"><h1>${esc(T('nav.settings'))}</h1></div><div class="form">
    ${f('folder', `<div class="row"><span class="path" title="${esc(s.installFolder)}" dir="ltr">${esc(s.installFolder)}</span><button id="sFolder">${esc(T('settings.change'))}</button></div>`)}
    ${f('channel', `<select id="sCh">${Object.entries(CH).map(([k, v]) => `<option value="${k}" ${S.suite.channel === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`)}
    ${f('language', `<div class="row"><select id="sLang"></select></div>`)}
    ${f('updates', `<div class="row">${sw('sBg', s.backgroundCheck && S.suite.check)}</div>`)}
    ${f('login', sw('sLogin', s.openAtLogin))}
    ${f(S.platform === 'darwin' ? 'menubar' : 'tray', sw('sTray', s.tray))}
    ${f('backup', `<div class="row"><button id="sBack">${ic('download', 15)}${esc(T('settings.back_up'))}</button><button id="sRest">${ic('upload', 15)}${esc(T('settings.restore'))}</button></div>`)}
    ${f('about', `<div class="row wrap"><span>Kitchen Suite Manager ${esc(S.version)} · ${esc(S.key)}</span>
      <button class="ghost" id="sRepo">${ic('external-link', 14)}GitHub</button><button class="ghost" id="sLic">${esc(T('settings.license'))}</button><button class="ghost" id="sUpd">${ic('refresh-cw', 14)}${esc(T('settings.update_manager'))}</button></div>`)}
  </div>`;
  K.claudeChat($('#page .form'));
  languageSelect($('#sLang'));
  $('#sFolder').onclick = async () => { const f = await M.chooseFolder(); if (f) { await M.settings({ installFolder: f }); refresh(); } };
  $('#sCh').onchange = async (e) => { await M.setChannel(null, e.target.value); refresh(); };
  $('#sBg').onchange = async (e) => { await M.settings({ backgroundCheck: e.target.checked }); await M.setSuiteChecks(e.target.checked); refresh(); };
  $('#sLogin').onchange = (e) => M.settings({ openAtLogin: e.target.checked });
  $('#sTray').onchange = (e) => M.settings({ tray: e.target.checked });
  $('#sBack').onclick = async () => { const r = await M.backup(); if (r) toast(T('settings.backed_up', { n: r.count, path: r.path })); };
  $('#sRest').onclick = async () => {
    const r = await M.restorePick(); if (!r) return; if (!r.ok) return toast(r.why, 'warn');
    if (!await K.confirmBox(T('settings.restore_q'), T('settings.restore_text', { when: new Date(r.made).toLocaleString(K.lang().locale), n: r.files.length }), T('settings.restore_ok'))) return;
    const x = await M.restore(r.file); toast(x.ok ? T('settings.restored', { n: x.count }) : x.why, x.ok ? '' : 'warn'); refresh();
  };
  $('#sRepo').onclick = () => M.openExternal('https://github.com/notomm/kitchen-suite');
  $('#sLic').onclick = () => M.openExternal('https://github.com/notomm/kitchen-suite/blob/main/LICENSE');
  $('#sUpd').onclick = () => K.checkForUpdates({ force: true });
}

// ---------------------------------------------------------------- Language (the same pane as in every program, plus "Apply language to entire suite")
function pageLanguage() {
  $('#page').innerHTML = `<div class="head"><h1>${esc(T('nav.language'))}</h1><div class="sub">${esc(T('language.sub'))}</div></div><div id="langPane"></div>`;
  $('#langPane').appendChild(K.languagePane({ suiteToggle: true, rerender: () => pageLanguage() }));
}
/** A compact language picker (Apps page and Settings): applies the language to the whole suite, downloading its pack first. */
async function languageSelect(sel) {
  if (!sel || !window.kitchen || !window.kitchen.i18n) return;
  const st = await window.kitchen.i18n.state(), cur = K.lang().locale;
  sel.innerHTML = st.locales.map((l) => `<option value="${l.code}" ${l.code === cur ? 'selected' : ''} lang="${l.code}">${esc(l.native)}</option>`).join('');
  sel.onchange = async () => { const ok = await K.switchLanguage(sel.value, { scope: 'suite', clearApps: true }); if (!ok) sel.value = cur; };
}

// ---------------------------------------------------------------- manual
function openManual() {
  $('.k-overlay.mgr-doc')?.remove();
  const o = document.createElement('div'); o.className = 'k-overlay mgr-doc';
  o.innerHTML = `<div class="k-docwin" style="width:min(980px,94vw);height:86vh;display:flex;flex-direction:column;background:var(--panel);border-radius:10px;overflow:hidden;border:1px solid var(--line)">
    <div class="k-dochead" style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--header)"><b>${esc(T('manual.title'))}</b><span class="k-grow" style="flex:1"></span><button id="mdX">✕ ${esc(K.t('dlg.close'))}</button></div>
    <iframe src="docs/index.html" style="flex:1;border:0;background:var(--bg)"></iframe></div>`;
  document.body.appendChild(o); $('#mdX').onclick = () => o.remove(); o.onclick = (e) => { if (e.target === o) o.remove(); };
  addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { o.remove(); removeEventListener('keydown', esc); } });
}
