// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// godotshaders.com browser (0.13): lists, search and shader pages, fetched by the desktop app one page per
// click. The code goes through the shader dialog with its author, licence and page, so attribution stays
// with it (exports write it next to the shader). Parsing goes by the site's links and text, not its styling:
// shader links are https://godotshaders.com/shader/<slug>/, the code is the block that holds "shader_type".
import { $, $$, h, esc, icon, toast, openDialog } from './ui.js';
import { bridge } from './bridge.js';
import { SHADER_LICENSES, licenseOf, classifyShader, ROLE_LABEL } from './screenfx.js';
import { shaderDialog, openPage } from './screenui.js';

const SITE = 'https://godotshaders.com';
export const GS_TYPES = [['', 'All types'], ['canvas_item', 'Canvas item (2D, screen)'], ['spatial', 'Spatial (3D)'], ['sky', 'Sky'], ['particles', 'Particles'], ['fog', 'Fog']];
export function listUrl({ type = '', page = 1, query = '' } = {}) {
  if (query.trim()) return `${SITE}/?s=${encodeURIComponent(query.trim())}&post_type=shader${page > 1 ? `&paged=${page}` : ''}`;
  const q = new URLSearchParams(); if (type) q.set('shader_type', type); q.set('pg', String(page));
  return `${SITE}/shader/?${q}`;
}
const SHADER_LINK = /^https?:\/\/(?:www\.)?godotshaders\.com\/shader\/([a-z0-9][a-z0-9-]*)\/?(?:[?#].*)?$/i;
const TYPE_ONLY = /^(CANVAS[ _]ITEM|SPATIAL|SKY|PARTICLES|FOG)$/i;
const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const absUrl = (u, base) => { try { return new URL(u, base).toString(); } catch { return null; } };

// a listing or search page -> { items: [{slug, url, title, author, type, thumb}], next }
export function parseList(html, base = SITE + '/shader/') {
  const doc = new DOMParser().parseFromString(html, 'text/html'); const bySlug = new Map();
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = absUrl(a.getAttribute('href'), base); const m = href && SHADER_LINK.exec(href); if (!m) continue;
    const slug = m[1].toLowerCase(); const it = bySlug.get(slug) || { slug, url: `${SITE}/shader/${slug}/`, title: '', author: '', type: '', thumb: '' };
    const txt = clean(a.textContent); if (txt.length > it.title.length && txt.length < 140 && !/^(read more|see more|view)/i.test(txt)) it.title = txt;
    const img = a.querySelector('img'); if (img && !it.thumb) it.thumb = absUrl(img.getAttribute('data-src') || img.getAttribute('src') || '', base) || '';
    if (img && !it.title) it.title = clean(img.getAttribute('alt'));
    // the card around the link: a few levels up, as long as it holds only this shader
    let card = a; for (let k = 0; k < 5 && card.parentElement; k++) { const p = card.parentElement; const others = [...p.querySelectorAll('a[href*="/shader/"]')].some((x) => { const mm = SHADER_LINK.exec(absUrl(x.getAttribute('href'), base) || ''); return mm && mm[1].toLowerCase() !== slug; }); if (others) break; card = p; }
    if (!it.thumb) { const im = card.querySelector('img'); if (im) it.thumb = absUrl(im.getAttribute('data-src') || im.getAttribute('src') || '', base) || ''; }
    if (!it.author) { const au = [...card.querySelectorAll('a[href*="/author/"]')].find((x) => clean(x.textContent)); if (au) it.author = clean(au.textContent); }
    if (!it.type) { const lab = [...card.querySelectorAll('*')].find((e) => !e.children.length && TYPE_ONLY.test(clean(e.textContent))); if (lab) it.type = clean(lab.textContent).toUpperCase().replace('_', ' '); }
    bySlug.set(slug, it);
  }
  const items = [...bySlug.values()].filter((x) => x.title);
  const next = !!doc.querySelector('a[rel=next], a.next, link[rel=next]') || [...doc.querySelectorAll('a[href]')].some((a) => /[?&](pg|paged)=\d+/.test(a.getAttribute('href') || '') && /next|›|»|→/i.test(a.textContent || ''));
  return { items, next };
}
// a shader page -> { title, author, authorUrl, license, licenseText, code, url, godotVersion }
export function parseShader(html, url) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const og = doc.querySelector('meta[property="og:title"]')?.getAttribute('content'); const h1 = doc.querySelector('h1');
  const title = clean((og || h1?.textContent || '').replace(/\s*[-–|]\s*Godot Shaders\s*$/i, ''));
  const au = [...doc.querySelectorAll('a[href*="/author/"]')].find((x) => clean(x.textContent)) || doc.querySelector('a[href*="/author/"]'); const author = clean(au?.textContent || doc.querySelector('meta[name=author]')?.getAttribute('content') || '');
  // the code: the longest block that holds a shader_type line (a <pre> and its <code> hold the same text)
  const blocks = [...doc.querySelectorAll('pre, code, textarea')].map((e) => e.textContent || '').filter((t) => /\bshader_type\s+\w+\s*;/.test(t));
  const code = blocks.sort((a, b) => b.length - a.length)[0]?.replace(/\r\n/g, '\n').trim() || '';
  // the licence: the page's sentence ("… are under MIT license …"), a badge's alt text, or the code's header
  const body = clean(doc.body?.textContent || '');
  const sent = /(?:shader code|code)[^.]{0,80}?\bunder\s+(?:the\s+)?([A-Za-z0-9 .\-]{2,30}?)\s+licen[sc]e/i.exec(body) || /\b(CC0|MIT|GNU GPL v\.?\s?3|Shadertoy port)\b[^.]{0,30}licen[sc]e/i.exec(body);
  const badge = [...doc.querySelectorAll('img[alt]')].map((i) => i.getAttribute('alt')).find((a) => /\b(CC0|MIT|GPL|Shadertoy)\b/i.test(a || ''));
  const licenseText = clean(sent?.[0] || badge || (/(MIT License|CC0|GNU GPL|GPL v3|Shadertoy)/i.exec(code.slice(0, 600)) || [])[0] || '');
  const license = /shadertoy port/i.test(body) ? 'shadertoy' : licenseOf(sent?.[1] || badge || licenseText);
  const gv = /\bGodot\s*([34])(?:\.\d+)?\b/i.exec(body);
  return { title, author, authorUrl: absUrl(au?.getAttribute('href') || '', url) || '', license, licenseText, code, url, godotVersion: gv ? gv[1] : '' };
}

// ---------- the dialog ----------
let state = { type: '', page: 1, query: '' };
const thumbs = new Map();
export function openShaderBrowser() {
  if (!bridge.native) { toast('Browsing godotshaders.com needs the desktop app. In the browser version, open the shader\'s page, copy its code and use Add a shader › Paste code.', 'warn'); return; }
  const d = openDialog(`<h3>${icon('globe')}Godot shaders from godotshaders.com</h3>
    <p class="expl">Shaders shared by the Godot community. Each keeps its author's licence: Diffuser stores the author, licence and page with it and writes them next to the shader when you export. Pictures and videos on the site are not under the shader's licence and are only shown here.</p>
    <div class="row" style="gap:6px;margin-bottom:8px"><input data-q placeholder="Search shaders" value="${esc(state.query)}" class="grow"><select data-t>${GS_TYPES.map(([k, l]) => `<option value="${k}" ${state.type === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><button data-a="go">${icon('scan')}Search</button></div>
    <div data-body style="min-height:360px;max-height:60vh;overflow:auto"></div>
    <div class="btns"><button data-a="prev">${icon('chevron-left')}Previous</button><span data-pg class="muted grow" style="text-align:center"></span><button data-a="next">Next${icon('chevron-right')}</button><button data-a="close">Close</button></div>`, { wide: true, onKey: (e) => { if (e.key === 'Escape') d.close(); } });
  const C = d.card, body = $('[data-body]', C);
  const show = async () => {
    $('[data-pg]', C).textContent = `Page ${state.page}`; body.innerHTML = `<div class="muted" style="padding:20px">${icon('loader')} Loading godotshaders.com…</div>`;
    try {
      const r = await bridge.gsFetch(listUrl(state)); const { items, next } = parseList(r.html, r.url || SITE);
      $('[data-a=next]', C).disabled = !next && items.length < 6; $('[data-a=prev]', C).disabled = state.page <= 1;
      if (!items.length) { body.innerHTML = '<div class="muted" style="padding:20px">No shaders found here. If this keeps happening, godotshaders.com may have changed its pages: open it in your browser and paste the code instead.</div>'; return; }
      body.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px">${items.map((it, i) => `<button class="gs-card" data-i="${i}" style="display:flex;flex-direction:column;align-items:stretch;text-align:left;padding:6px;height:auto;white-space:normal">
        <div data-th style="aspect-ratio:16/10;background:var(--bg2,#222);border-radius:4px;overflow:hidden;display:flex;align-items:center;justify-content:center">${icon('image')}</div>
        <b style="margin-top:4px;font-size:.92em">${esc(it.title)}</b><span class="muted" style="font-size:.84em">${esc([it.type, it.author].filter(Boolean).join(' · '))}</span></button>`).join('')}</div>`;
      $$('[data-i]', body).forEach((b) => (b.onclick = () => detail(items[+b.dataset.i])));
      // thumbnails, one at a time
      for (const [i, it] of items.entries()) {
        if (!it.thumb || !d.card.isConnected) continue;
        try { let src = thumbs.get(it.thumb); if (!src) { src = (await bridge.gsFetch(it.thumb)).image; thumbs.set(it.thumb, src); } const box = $(`[data-i="${i}"] [data-th]`, body); if (box && src) box.innerHTML = `<img src="${src}" alt="" style="width:100%;height:100%;object-fit:cover">`; } catch { /* no picture */ }
      }
    } catch (e) { body.innerHTML = `<div class="warn-t" style="padding:20px">Couldn't open godotshaders.com: ${esc(e.message)}</div>`; }
  };
  const detail = async (it) => {
    body.innerHTML = `<div class="muted" style="padding:20px">${icon('loader')} Opening "${esc(it.title)}"…</div>`;
    try {
      const r = await bridge.gsFetch(it.url); const s = parseShader(r.html, it.url); s.author ||= it.author; s.title ||= it.title;
      if (!s.code) { body.innerHTML = `<div class="warn-t" style="padding:20px">No shader code found on this page. <a data-open>Open it in your browser</a> and paste the code.</div>`; $('[data-open]', body).onclick = () => openPage(it.url); return; }
      const k = classifyShader(s.code); const L = SHADER_LICENSES[s.license];
      body.innerHTML = `<div class="row" style="gap:8px;align-items:center"><button data-a="back">${icon('chevron-left')}Back</button><b class="grow">${esc(s.title)}</b><button data-a="page">${icon('link')}Page</button><button class="primary" data-a="use">${icon('plus')}Add…</button></div>
        <div style="margin:6px 0">${s.author ? `by <b>${esc(s.author)}</b> · ` : ''}<span class="badge ${s.license === 'cc0' || s.license === 'mit' ? 'native' : 'convert'}">${esc(L.label)}</span> · ${esc(ROLE_LABEL[k.role])}${k.godot3 || s.godotVersion === '3' ? ' · <span class="warn-t">Godot 3 code: converted when added (I will convert it, but I can\'t assure it will work)</span>' : ''}</div>
        ${s.licenseText ? `<div class="muted" style="font-size:.88em">${esc(s.licenseText)}</div>` : ''}${L.warn ? `<div class="warn-t" style="font-size:.9em">${esc(L.warn)}</div>` : ''}
        <div class="warn-t" style="font-size:.9em;margin-top:4px">Godot-only: Unreal can't run Godot shaders, so Unreal exports leave it out.</div>
        <pre style="max-height:300px;overflow:auto;font-size:11.5px;background:var(--bg2,#1b1b1b);padding:8px;border-radius:4px;white-space:pre">${esc(s.code)}</pre>`;
      $('[data-a=back]', body).onclick = () => show(); $('[data-a=page]', body).onclick = () => openPage(it.url);
      $('[data-a=use]', body).onclick = () => { d.close(); shaderDialog({ code: s.code, name: s.title, source: { title: s.title, author: s.author, license: s.license, url: it.url }, adding: true }); };
    } catch (e) { body.innerHTML = `<div class="warn-t" style="padding:20px">Couldn't open the shader: ${esc(e.message)}</div>`; }
  };
  const go = () => { state = { ...state, query: $('[data-q]', C).value, type: $('[data-t]', C).value, page: 1 }; show(); };
  $('[data-a=go]', C).onclick = go; $('[data-q]', C).onkeydown = (e) => { if (e.key === 'Enter') go(); }; $('[data-t]', C).onchange = go;
  $('[data-a=prev]', C).onclick = () => { if (state.page > 1) { state.page--; show(); } };
  $('[data-a=next]', C).onclick = () => { state.page++; show(); };
  $('[data-a=close]', C).onclick = () => d.close();
  show();
  return d;
}
// for MCP: search and read without the dialog
export async function gsSearch(opts) { const r = await bridge.gsFetch(listUrl(opts)); return parseList(r.html, r.url || SITE); }
export async function gsShader(url) { if (!SHADER_LINK.test(url)) throw new Error('Give a godotshaders.com/shader/<name>/ address.'); const r = await bridge.gsFetch(url); return parseShader(r.html, url); }
