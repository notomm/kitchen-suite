// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The shader library: ready-made shaders that move while you look, godotshaders.com, and Godot code you paste.
// godotshaders.com is read the way Diffuser reads it (its js/gsbrowser.js): by links and text, not by styling. The desktop app fetches one page for each click.
import { $, $$, esc, NATIVE, toast } from './ui.js';
import { ic } from './icons.js';
import { selected } from './core/doc.js';
import { LIBRARY, fromPreset } from './core/shader.js';
import { adapt, licenseOf, LICENSES } from './core/gdshader.js';
import { drawnBox, wholePx, fxValues } from './core/fx.js';
import { layerPicture } from './render.js';
import { unrealSays } from './shaderui.js';
import { run, check, available } from './gl.js';
import { T } from './text.js';

const SITE = 'https://godotshaders.com', LINK = /^https?:\/\/(?:www\.)?godotshaders\.com\/shader\/([a-z0-9][a-z0-9-]*)\/?(?:[?#].*)?$/i;
const line = (t) => String(t || '').replace(/\s+/g, ' ').trim(), full = (u, base) => { try { return new URL(u, base).toString(); } catch { return null; } };
export const listUrl = ({ query = '', page = 1 } = {}) => (query.trim() ? `${SITE}/?s=${encodeURIComponent(query.trim())}&post_type=shader${page > 1 ? `&paged=${page}` : ''}` : `${SITE}/shader/?shader_type=canvas_item&pg=${page}`);
/** a list or search page → { items: [{ slug, url, title, author, type, thumb }], next } */
export function parseList(html, base = SITE + '/shader/') {
  const doc = new DOMParser().parseFromString(html, 'text/html'), M = new Map(), slugOf = (a) => LINK.exec(full(a.getAttribute('href'), base) || '')?.[1].toLowerCase(), pic = (i) => full(i.getAttribute('data-src') || i.getAttribute('src') || '', base) || '';
  for (const a of doc.querySelectorAll('a[href]')) { const slug = slugOf(a); if (!slug) continue; const it = M.get(slug) || { slug, url: `${SITE}/shader/${slug}/`, title: '', author: '', type: '', thumb: '' }, t = line(a.textContent); if (t.length > it.title.length && t.length < 140 && !/^(read more|see more|view)/i.test(t)) it.title = t; const img = a.querySelector('img'); if (img) { it.thumb ||= pic(img); it.title ||= line(img.getAttribute('alt')); }
    let card = a; for (let k = 0; k < 5 && card.parentElement; k++) { const p = card.parentElement; if ([...p.querySelectorAll('a[href*="/shader/"]')].some((x) => { const s = slugOf(x); return s && s !== slug; })) break; card = p; } if (!it.thumb) { const im = card.querySelector('img'); if (im) it.thumb = pic(im); } it.author ||= line([...card.querySelectorAll('a[href*="/author/"]')].find((x) => line(x.textContent))?.textContent); it.type ||= line([...card.querySelectorAll('*')].find((e) => !e.children.length && /^(CANVAS[ _]ITEM|SPATIAL|SKY|PARTICLES|FOG)$/i.test(line(e.textContent)))?.textContent).toUpperCase().replace('_', ' '); M.set(slug, it); }
  return { items: [...M.values()].filter((x) => x.title), next: !!doc.querySelector('a[rel=next], a.next, link[rel=next]') || [...doc.querySelectorAll('a[href]')].some((a) => /[?&](pg|paged)=\d+/.test(a.getAttribute('href') || '') && /next|›|»|→/i.test(a.textContent || '')) };
}
/** a shader's page → { title, author, license, code, url } */
export function parsePage(html, url) {
  const doc = new DOMParser().parseFromString(html, 'text/html'), title = line((doc.querySelector('meta[property="og:title"]')?.getAttribute('content') || doc.querySelector('h1')?.textContent || '').replace(/\s*[-–|]\s*Godot Shaders\s*$/i, '')), author = line([...doc.querySelectorAll('a[href*="/author/"]')].find((x) => line(x.textContent))?.textContent || doc.querySelector('meta[name=author]')?.getAttribute('content'));
  const code = [...doc.querySelectorAll('pre, code, textarea')].map((e) => e.textContent || '').filter((t) => /\bshader_type\s+\w+\s*;/.test(t)).sort((a, b) => b.length - a.length)[0]?.replace(/\r\n/g, '\n').trim() || '', body = line(doc.body?.textContent), said = /(?:shader code|code)[^.]{0,80}?\bunder\s+(?:the\s+)?([A-Za-z0-9 .\-]{2,30}?)\s+licen[sc]e/i.exec(body) || /\b(CC0|MIT|GNU GPL v\.?\s?3|Shadertoy port)\b[^.]{0,30}licen[sc]e/i.exec(body), badge = [...doc.querySelectorAll('img[alt]')].map((i) => i.getAttribute('alt')).find((a) => /\b(CC0|MIT|GPL|Shadertoy)\b/i.test(a || ''));
  return { title, author, url, code, license: /shadertoy port/i.test(body) ? 'shadertoy' : licenseOf(said?.[1] || badge || code.slice(0, 600)) };
}
const fetchPage = async (url) => { const r = await NATIVE.gsFetch(url); if (r.error) throw new Error(r.error); return r; };

// ---------------------------------------------------------------- the window
let badge = null;
/** what the shaders are shown on: the selected layer, or a drawing with black, white and coloured parts */
function subject() {
  const n = selected().at(-1); if (n) { const b0 = drawnBox({ ...n, fx: undefined }, null, 0, 'fx'); if (b0 && b0.w > 0 && b0.h > 0) { const m0 = Math.max(b0.w, b0.h) * 0.1, b = wholePx({ x: b0.x - m0, y: b0.y - m0, w: b0.w + 2 * m0, h: b0.h + 2 * m0 }), k = Math.min(1, 220 / Math.max(b.w, b.h)); return { c: layerPicture({ ...n, fx: undefined }, b, [1, 1, 1], true, k), size: [n.w, n.h], area: [b.x, b.y, b.w, b.h] }; } }
  if (!badge) { const c = document.createElement('canvas'); c.width = 200; c.height = 130; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.beginPath(); x.roundRect(16, 14, 168, 102, 20); x.fill(); x.fillStyle = '#000'; x.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 16 : 36; x[i ? 'lineTo' : 'moveTo'](66 + Math.cos(a) * r, 66 + Math.sin(a) * r); } x.fill(); x.fillRect(112, 38, 52, 14); x.fillStyle = '#9474d6'; x.fillRect(112, 60, 52, 12); x.fillStyle = '#ffb84d'; x.fillRect(112, 80, 34, 12); badge = c; } return { c: badge, size: [200, 130], area: [0, 0, 200, 130] };
}
function paint(cv, sh, S, t) { const x = cv.getContext('2d'), k = Math.min(cv.width / S.c.width, cv.height / S.c.height), w = S.c.width * k, h = S.c.height * k, n = { w: S.size[0], h: S.size[1], fx: { shader: sh.id, on: true, v: {} } }, r = run(sh, S.c, { size: S.size, area: S.area, time: t, tint: [1, 1, 1, 1], values: (ir) => fxValues(n, sh, ir, null, 0) }); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(r || S.c, 0, 0, S.c.width, S.c.height, (cv.width - w) / 2, (cv.height - h) / 2, w, h); return !!r; }
const S = { tab: 'ready', query: '', page: 1 };
/** use(key) puts a ready-made shader on the selection, useCode({ code, name, source }) one from Godot */
export function openLibrary({ use, useCode, tab = null }) {
  if (tab) S.tab = tab; const m = $('#askModal'), sub = subject(), show = {}; let raf = 0, live = [], over = null, round = 0; const t0 = performance.now(), close = () => { cancelAnimationFrame(raf); live = []; m.classList.remove('open'); m.innerHTML = ''; m.onkeydown = null; };
  m.innerHTML = `<div class="mini shl" data-doc="shader-library"><b>${esc(T('lib.title'))}</b><div class="seg wide">${['ready', 'web', 'code'].map((k) => `<button data-tab="${k}">${esc(T('lib.' + k))}</button>`).join('')}</div><div class="shb"></div><div class="row end"><span class="muted grow" data-note></span><button data-x>${esc(T('b.close'))}</button></div></div>`; m.classList.add('open'); const B = $('.shb', m); $('[data-x]', m).onclick = close; m.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const note = (t = '') => { $('[data-note]', m).textContent = t; }, go = (k) => { S.tab = k; live = []; over = null; note(); $$('[data-tab]', m).forEach((b) => b.classList.toggle('on', b.dataset.tab === k)); show[k](); }; $$('[data-tab]', m).forEach((b) => { b.onclick = () => go(b.dataset.tab); });
  const tick = () => { raf = requestAnimationFrame(tick); if (!live.length || document.hidden) return; const t = (performance.now() - t0) / 1000, box = B.getBoundingClientRect(), seen = live.filter((q) => { const r = q.cv.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; }), L = seen.length > 6 ? [...Array(6).keys()].map((i) => seen[(round + i) % seen.length]) : seen; round += 6; for (const q of new Set(over ? [over, ...L] : L)) paint(q.cv, q.sh, sub, t); };
  // ---- ready-made
  show.ready = () => {
    if (!available()) note(T('sh.no_gl')); B.innerHTML = Object.entries(LIBRARY).map(([c, L]) => `<div class="sect sm">${esc(T('lib.c.' + c))}</div><div class="mvg">${L.map((k) => `<button data-k="${k}"><canvas width="150" height="98"></canvas>${esc(T('sh.p.' + k))}</button>`).join('')}</div>`).join(''); note(T(selected().length ? 'lib.click' : 'lib.select', { n: selected().length }));
    live = $$('[data-k]', B).map((b) => { const q = { cv: $('canvas', b), sh: fromPreset(b.dataset.k, b.dataset.k, 'lib_' + b.dataset.k) }; paint(q.cv, q.sh, sub, 1.2); b.onmouseenter = () => { over = q; }; b.onmouseleave = () => { over = null; }; b.onclick = () => { close(); use(b.dataset.k); }; return q; });
  };
  // ---- one Godot shader: code, preview, use
  const code = (c0, src = null, back = null) => {
    B.innerHTML = `<div class="gdc"><div class="col"><canvas width="300" height="196"></canvas><div data-msg class="hint"></div>${src ? `<div><b data-user>${esc(src.title)}</b>${src.author ? `<div class="muted" data-user>${esc(src.author)}</div>` : ''}<div class="hint">${esc(T('lib.l.' + src.license))}</div></div>` : ''}<button class="primary wide" data-use>${ic('plus', 14)} ${esc(T('lib.use'))}</button>${src?.url ? `<button class="wide" data-page>${esc(T('lib.page'))}</button>` : ''}${back ? `<button class="wide" data-back>${esc(T('lib.back'))}</button>` : ''}</div><textarea spellcheck="false" placeholder="${esc(T('lib.paste'))}"></textarea></div>`;
    const ta = $('textarea', B), msg = $('[data-msg]', B), cv = $('canvas', B), ok = $('[data-use]', B); let sh = null, soon = 0; ta.value = c0; const look = () => {
      sh = null; ok.disabled = true; live = []; msg.className = 'hint'; if (!ta.value.trim()) { msg.textContent = T('lib.paste_tip'); return paint(cv, fromPreset('empty', '', 'x'), sub, 0); } try { const a = adapt(ta.value); sh = { id: 'lib_code', name: src?.title || '', code: a.code, nodes: [], links: [] }; const e = check(sh); if (e) { msg.className = 'hint warn-t'; msg.textContent = T('lib.error', { line: e.line || '?', why: e.text }); } else msg.textContent = [a.changes.includes('SCREEN') ? T('lib.screen') : '', T('lib.works'), unrealSays(sh)].filter(Boolean).join(' '); if (!e) { live = [{ cv, sh }]; } ok.disabled = !!e && available(); } catch (e) { msg.className = 'hint warn-t'; msg.textContent = /^(spatial|sky|particles|fog)$/.test(e.message) ? T('lib.not2d', { type: e.message }) : e.message === 'none' ? T('lib.no_type') : T('lib.error', { line: '?', why: e.message }); } };
    ta.oninput = () => { clearTimeout(soon); soon = setTimeout(look, 250); }; ok.onclick = () => { if (!sh) return; const c = sh.code; close(); useCode({ code: c, name: src?.title || T('lib.mine'), source: src && { title: src.title, author: src.author, license: src.license, url: src.url } }); }; const q = (s, f) => { const b = $(s, B); if (b) b.onclick = f; }; q('[data-page]', () => (NATIVE ? NATIVE.openExternal(src.url) : open(src.url))); q('[data-back]', back); look(); if (!src) ta.focus();
  };
  show.code = () => code('');
  // ---- godotshaders.com
  show.web = async () => {
    if (!NATIVE) { B.innerHTML = `<div class="hint">${esc(T('lib.needs_app'))}</div>`; return; } const me = ++round; B.innerHTML = `<div class="row"><input data-q class="grow" value="${esc(S.query)}" placeholder="${esc(T('lib.search_tip'))}"><button data-go>${ic('zoom-in', 14)} ${esc(T('lib.search'))}</button></div><div class="shw"><div class="hint">${esc(T('lib.loading'))}</div></div><div class="row"><button data-prev ${S.page > 1 ? '' : 'disabled'}>${esc(T('lib.prev'))}</button><span class="muted grow" style="text-align:center">${esc(T('lib.page_n', { n: S.page }))}</span><button data-next disabled>${esc(T('lib.next'))}</button></div>`; note(T('lib.web_note'));
    const W = $('.shw', B), qi = $('[data-q]', B), start = () => { const v = qi.value.trim(), a = /^https?:/i.test(v) && LINK.test(v); if (a) return detail({ url: v, title: '' }); S.query = v; S.page = 1; show.web(); }; $('[data-go]', B).onclick = start; qi.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); start(); } }; $('[data-prev]', B).onclick = () => { S.page--; show.web(); }; $('[data-next]', B).onclick = () => { S.page++; show.web(); };
    try { const r = await fetchPage(listUrl(S)), { items, next } = parseList(r.html, r.url); if (!W.isConnected) return; const L = items.filter((i) => !i.type || i.type === 'CANVAS ITEM'); $('[data-next]', B).disabled = !next && items.length < 6; if (!L.length) { W.innerHTML = `<div class="hint">${esc(T(items.length ? 'lib.only3d' : 'lib.nothing'))}</div>`; return; }
      W.innerHTML = `<div class="mvg">${L.map((it, i) => `<button data-i="${i}"><span class="th">${ic('image', 20)}</span><b data-user>${esc(it.title)}</b><span class="muted" data-user>${esc(it.author)}</span></button>`).join('')}</div>`; $$('[data-i]', W).forEach((b) => { b.onclick = () => detail(L[+b.dataset.i]); });
      for (const [i, it] of L.entries()) { if (!it.thumb || !W.isConnected) continue; try { const p = await fetchPage(it.thumb), th = $(`[data-i="${i}"] .th`, W); if (p.image && th) th.innerHTML = `<img src="${p.image}" alt="">`; } catch { /* no picture */ } } }
    catch (e) { if (W.isConnected) W.innerHTML = `<div class="hint warn-t">${esc(T('lib.no_site', { why: e.message }))}</div>`; }
  };
  const detail = async (it) => { live = []; B.innerHTML = `<div class="hint">${esc(T('lib.loading'))}</div>`; try { const r = await fetchPage(it.url), s = parsePage(r.html, it.url); if (S.tab !== 'web' || !m.classList.contains('open')) return; s.title ||= it.title; s.author ||= it.author; if (!s.code) throw new Error(T('lib.no_code')); code(s.code, s, () => show.web()); } catch (e) { B.innerHTML = `<div class="hint warn-t">${esc(T('lib.no_site', { why: e.message }))}</div><button data-back>${esc(T('lib.back'))}</button>`; $('[data-back]', B).onclick = () => show.web(); } };
  go(S.tab); tick(); return { go };
}
