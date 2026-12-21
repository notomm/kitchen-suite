// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - seamless pixel-art texture editor, docked in the Texture Editor workspace
import { genTiles, saveTexture, CATEGORIES, hexToRgb, rgbToHex, TEX } from './textures.js';
import { ic } from './icons.js';

const PALETTE = ['#1c1a2a', '#3d3a5c', '#625f80', '#8c89aa', '#c4c2d8', '#f2f0f8', '#4a2f22', '#7a5038', '#a07a48', '#c8a46e', '#e4d2a8', '#ece4cc',
  '#6e4034', '#a8624a', '#c8402c', '#e8743a', '#f0b040', '#ffe08a', '#2a4a38', '#3f8a50', '#6ab060', '#2f7a9a', '#3a62b8', '#7ba4e8',
  '#163a46', '#1f8a8c', '#38e8ff', '#a05cff', '#ff4fa8', '#ff4a3a', '#2fffa0', '#ffd27a'];
let S = null; // editor state
let ROOT = null; const q = (id) => ROOT.querySelector('#' + id);
export const editorOpen = () => !!S;
export function openPixelEditor({ project, source = null, onSaved, onClose, root, layer = 'base' }) {
  ROOT = root || document.getElementById('texWS'); const el = ROOT;
  const size = source ? source.w : 32;
  S = { W: size, H: source ? source.h : size, px: null, undo: [], redo: [], tool: 'pen', color: '#c8402c', wrap: true, mirrorX: false, mirrorY: false, zoom: 0, grid: true, tiled: true, size: 1, project, onSaved, onClose,
    meta: source ? { name: source.name + (source.builtin ? ' copy' : ''), category: source.builtin ? 'My textures' : (source.category || 'My textures'), tile: source.tile, mode: source.mode, id: source.builtin ? null : source.id, scope: source.builtin ? 'library' : (source.scope || 'library') }
      : { name: 'new texture', category: 'My textures', tile: 2, mode: 'tile', id: null, scope: 'library' } };
  S.px = new Uint8ClampedArray(S.W * S.H * 4); S.layer = layer; S.filled = false; S.trans = false; S.under = true;
  if (source) S.px.set(source.data.data); else for (let i = 0; i < S.px.length; i += 4) S.px.set([140, 137, 170, 255], i);
  // the glow / effect mask layer (saved as the texture's glow map): unpainted = transparent here, black in the file
  S.mx = new Uint8ClampedArray(S.W * S.H * 4); if (source && source.edata && source.edata.width === S.W) { const E = source.edata.data; for (let i = 0; i < E.length; i += 4) if (E[i] + E[i + 1] + E[i + 2] > 6) S.mx.set([E[i], E[i + 1], E[i + 2], 255], i); }
  buildUI(el); render();
}
function snapshot() { S.undo.push([S.px.slice(), S.mx.slice(), S.W, S.H]); if (S.undo.length > 60) S.undo.shift(); S.redo = []; }
const L = () => S.layer === 'mask' ? S.mx : S.px; const setL = (a) => { if (S.layer === 'mask') S.mx = a; else S.px = a; };
const TOOLS = [['pen', 'pencil', 'Pencil (P)'], ['erase', 'eraser', 'Eraser (E)'], ['fill', 'paint-bucket', 'Fill (F)'], ['pick', 'pipette', 'Eyedropper (I)'], ['line', 'slash', 'Line (L)'], ['rect', 'square', 'Rectangle (R)'], ['ellipse', 'circle', 'Circle / ellipse (C)'], ['tri', 'triangle', 'Triangle (T)'], ['star', 'star', 'Star (S)'], ['diamond', 'diamond', 'Diamond'], ['dither', 'grid-2x2', 'Dither (D)']];
function buildUI(el) {
  el.innerHTML = `<div class="pe-win">
  <div class="pe-head"><b>Texture Editor</b><span class="muted" id="peInfo">drawing wraps around the edges, so the texture always tiles seamlessly · the 3×3 view shows the seams while you paint</span><button id="peNew" title="Start a new blank texture">New</button><button class="ghost" id="peClose" title="Back to the previous workspace">✕ Close</button></div>
  <div class="pe-body">
   <div class="pe-tools">
     <div class="lbl">Layer</div><div class="seg pe-layers"><button data-layer="base" title="The texture itself">${ic('image', 15)} Texture</button><button data-layer="mask" title="The glow / effect mask: where the texture glows, and where shaders like Glow flow, Pulse or Hologram sign work. Paint it white or in the glow colour.">${ic('sparkles', 15)} Mask</button></div>
     <label class="chk" id="peUnderL" title="See the texture faintly while you paint the mask"><input type="checkbox" id="peUnder" checked> Show texture under the mask</label>
     <div class="lbl">Tools</div><div class="pe-toolgrid">${TOOLS.map(([k, i, n]) => `<button class="icb" data-tool="${k}" title="${n}">${ic(i, 17)}</button>`).join('')}</div>
     <label class="chk" title="Shapes (rectangle, circle, triangle, star, diamond) filled instead of outlined"><input type="checkbox" id="peFilled"> Filled shapes</label>
     <label class="num" title="Brush size in pixels">Brush size<input type="range" id="peSizeB" min="1" max="6" value="1"></label>
     <div class="lbl">Seamless tools</div>
     <label class="chk" title="Paint on a 3×3 grid of copies: what leaves one edge comes back on the other, so seams are visible and fixable while you draw"><input type="checkbox" id="peTiled" checked> Tiled canvas (3×3)</label>
     <label class="chk" title="Strokes that leave the canvas continue on the opposite side"><input type="checkbox" id="peWrap" checked> Seamless wrap</label>
     <label class="chk" title="Mirror every stroke left/right"><input type="checkbox" id="peMX"> Mirror X</label><label class="chk" title="Mirror every stroke top/bottom"><input type="checkbox" id="peMY"> Mirror Y</label>
     <label class="chk"><input type="checkbox" id="peGrid" checked> Pixel grid</label>
     <button id="peShift" title="Move the texture by half its size: the old edges are now in the middle, so you can paint over the seam">Offset ½ (fix seams)</button>
     <div class="hint">Shift + arrow keys: offset the texture by 1 pixel (wraps around).</div>
     <div class="row"><button id="peUndo">Undo</button><button id="peRedo">Redo</button></div>
     <div class="lbl">Colour</div><div class="row"><input type="color" id="peColor" value="${S.color}"><button class="icb" id="peTrans" title="Transparent: every tool paints see-through pixels (holes, cut-outs). On the mask layer it erases the mask.">${ic('square-dashed', 15)} Transparent</button></div>
     <div class="pal" id="pePal"></div>
     <div class="lbl">Canvas</div>
     <div class="row"><select id="peSize">${[8, 16, 24, 32, 48, 64, 128].map(n => `<option ${n === S.W ? 'selected' : ''}>${n}</option>`).join('')}</select><button id="peResize" title="Resize (nearest)">Resize</button></div>
     <button id="peImport">Import image…</button>
   </div>
   <div class="pe-canvas-wrap"><canvas id="peCanvas"></canvas></div>
   <div class="pe-side">
     <div class="lbl">Tiled preview (3×3)</div><canvas id="peTile"></canvas>
     <details class="gen" open><summary>Tile generator (kit style)</summary>
       <div class="grid2"><label>Tile W<input type="number" id="gBw" value="16" min="2"></label><label>Tile H<input type="number" id="gBh" value="8" min="2"></label>
       <label class="chk"><input type="checkbox" id="gSt" checked> Staggered</label><label class="chk"><input type="checkbox" id="gRd" checked> Rounded</label>
       <label>Seed<input type="number" id="gSeed" value="31"></label></div>
       <div class="lbl">Tile fills</div><div class="row" id="gFills"></div><div class="lbl">Gutter tones (dark → light)</div><div class="row" id="gGaps"></div>
       <div class="row"><button id="gPreset">Preset ▾</button><button class="primary" id="gMake">Generate</button></div>
     </details>
     <div class="lbl">Save</div>
     <label>Name<input id="peName" value="${S.meta.name}"></label>
     <label>Category<select id="peCat">${CATEGORIES.map(c => `<option ${c === S.meta.category ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
     <div class="grid2"><label>Tile size (m)<input type="number" id="peTileM" step="0.25" value="${S.meta.tile}"></label>
     <label>Mapping<select id="peMode"><option value="tile" ${S.meta.mode === 'tile' ? 'selected' : ''}>Seamless tile</option><option value="decal" ${S.meta.mode === 'decal' ? 'selected' : ''}>Decal (fit face)</option></select></label></div>
     <label class="chk" title="Without a painted Glow mask: tick to make the whole texture glow"><input type="checkbox" id="peGlow"> Whole texture glows (if no mask is painted)</label>
     <label class="chk"><input type="checkbox" id="peLib" ${S.meta.scope === 'library' ? 'checked' : ''}> Add to the program's texture library (all projects)</label>
     <div class="hint">Unchecked = saved only inside this collection.</div>
     <button class="primary big" id="peSave">Save texture</button>
   </div></div></div>`;
  const $ = (id) => el.querySelector('#' + id);
  $('peTiled').onchange = (e) => { S.tiled = e.target.checked; if (S.tiled) { S.wrap = true; $('peWrap').checked = true; } render(); }; $('peSizeB').oninput = (e) => S.size = +e.target.value;
  $('peNew').onclick = () => openPixelEditor({ project: S.project, onSaved: S.onSaved, onClose: S.onClose, root: ROOT });
  el.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { S.tool = b.dataset.tool; syncTools(); }); syncTools();
  el.querySelectorAll('[data-layer]').forEach(b => b.onclick = () => { S.layer = b.dataset.layer; if (S.layer === 'mask' && S.color === '#c8402c') { S.color = '#ffffff'; $('peColor').value = S.color; } syncTools(); render(); });
  $('peUnder').onchange = (e) => { S.under = e.target.checked; render(); }; $('peFilled').onchange = (e) => S.filled = e.target.checked;
  $('peTrans').onclick = () => { S.trans = !S.trans; syncTools(); };
  $('peClose').onclick = () => { S.onClose && S.onClose(); }; $('peWrap').onchange = (e) => S.wrap = e.target.checked; $('peMX').onchange = (e) => S.mirrorX = e.target.checked; $('peMY').onchange = (e) => S.mirrorY = e.target.checked;
  $('peGrid').onchange = (e) => { S.grid = e.target.checked; render(); }; $('peColor').oninput = (e) => { S.color = e.target.value; S.trans = false; syncTools(); };
  $('pePal').innerHTML = PALETTE.map(c => `<i style="background:${c}" data-c="${c}"></i>`).join(''); $('pePal').onclick = (e) => { if (e.target.dataset.c) { S.color = e.target.dataset.c; $('peColor').value = S.color; S.trans = false; syncTools(); } };
  const restore = (st) => { [S.px, S.mx, S.W, S.H] = st; render(); };
  $('peUndo').onclick = () => { if (S.undo.length) { S.redo.push([S.px.slice(), S.mx.slice(), S.W, S.H]); restore(S.undo.pop()); } }; $('peRedo').onclick = () => { if (S.redo.length) { S.undo.push([S.px.slice(), S.mx.slice(), S.W, S.H]); restore(S.redo.pop()); } };
  $('peShift').onclick = () => offset(S.W >> 1, S.H >> 1);
  $('peResize').onclick = () => { const n = +$('peSize').value; resizeTo(n, n); };
  $('peImport').onclick = importImage;
  const fills = ['#a9a193', '#9d9588', '#938c80', '#b2ac9e'], gaps = ['#6f6a60', '#7c776c', '#8a857a', '#989388'];
  const swatches = (id, cols) => { $(id).innerHTML = cols.map(c => `<input type="color" value="${c}">`).join(''); };
  swatches('gFills', fills); swatches('gGaps', gaps);
  const PRESETS = { 'Stone blocks': [16, 8, true, ['#a9a193', '#9d9588', '#938c80', '#b2ac9e'], ['#6f6a60', '#7c776c', '#8a857a', '#989388']], 'Red brick': [8, 4, true, ['#b0644c', '#a45a44', '#98503c', '#b86e56'], ['#6a3c30', '#78463a', '#86524a', '#94625a']],
    'Roof shingles': [12, 6, true, ['#837fa3', '#78749a', '#6d698f', '#625e86'], ['#403d62', '#4a476c', '#555279', '#625f80']], 'Paving slabs': [16, 16, false, ['#8f93a8', '#868aa0', '#7d8198', '#989cb0'], ['#5b5f75', '#686c82', '#767a90', '#858a9e']],
    'Wood planks': [16, 4, true, ['#a8804c', '#9c7644', '#906c3c', '#b08852'], ['#5e442a', '#6c4e30', '#7a5836', '#8a6840']], 'Mossy ruin': [16, 8, true, ['#6a7468', '#626c60', '#5a6458', '#727c6e'], ['#2e4a38', '#3a5c44', '#4a7850', '#58a060']],
    'Teal tiles': [8, 8, false, ['#2a9a98', '#248c8a', '#1f7e7c', '#30a8a4'], ['#124a50', '#18585e', '#1e666c', '#26767c']] };
  $('gPreset').onclick = (e) => { const m = document.createElement('div'); m.className = 'menu'; m.innerHTML = Object.keys(PRESETS).map(k => `<div data-k="${k}">${k}</div>`).join('');
    document.body.appendChild(m); const r = e.target.getBoundingClientRect(); m.style.left = r.left + 'px'; m.style.top = r.bottom + 'px';
    m.onclick = (ev) => { const p = PRESETS[ev.target.dataset.k]; if (p) { $('gBw').value = p[0]; $('gBh').value = p[1]; $('gSt').checked = p[2]; swatches('gFills', p[3]); swatches('gGaps', p[4]); } m.remove(); };
    setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0); };
  $('gMake').onclick = () => { snapshot(); const c = genTiles({ size: S.W, bw: +$('gBw').value, bh: +$('gBh').value, stagger: $('gSt').checked, round: $('gRd').checked, seed: +$('gSeed').value,
      fills: [...$('gFills').querySelectorAll('input')].map(i => i.value), gaps: [...$('gGaps').querySelectorAll('input')].map(i => i.value) });
    if (S.H !== S.W) S.H = S.W; S.px = c.getContext('2d').getImageData(0, 0, S.W, S.W).data.slice(); render(); };
  $('peSave').onclick = save;
  const cv = $('peCanvas'); let drag = null;
  cv.onpointerdown = (e) => { const p = cellAt(e); if (!p) return; cv.setPointerCapture(e.pointerId); const pw = [((p[0] % S.W) + S.W) % S.W, ((p[1] % S.H) + S.H) % S.H];
    if (S.tool === 'pick') { const D = L(); const i = (pw[1] * S.W + pw[0]) * 4; if (D[i + 3] < 128) { S.trans = true; } else { S.color = rgbToHex(D[i], D[i + 1], D[i + 2]); $('peColor').value = S.color; S.trans = false; } syncTools(); return; }
    snapshot(); drag = { a: p, base: L().slice() }; if (S.tool === 'fill') { flood(pw[0], pw[1]); drag = null; } else stroke(p, p); render(); };
  cv.onpointermove = (e) => { if (!drag) return; const p = cellAt(e, true); if (!p) return;
    if (SHAPE_TOOLS.has(S.tool)) { setL(drag.base.slice()); stroke(drag.a, p); } else { stroke(drag.last || drag.a, p); drag.last = p; } render(); };
  cv.onpointerup = () => { drag = null; };
  if (!window.__peKeys) { window.__peKeys = true; window.addEventListener('keydown', (e) => { if (!S || !document.body.classList.contains('texws') || e.target.closest('input,select,textarea') || document.querySelector('.modal.open')) return;
    if (e.shiftKey && e.key.startsWith('Arrow')) { e.preventDefault(); const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; offset(d[0], d[1]); return; }
    const k = { p: 'pen', e: 'erase', f: 'fill', l: 'line', r: 'rect', c: 'ellipse', t: 'tri', s: 'star', d: 'dither', i: 'pick' }[e.key.toLowerCase()];
    if (k && !e.ctrlKey) { S.tool = k; syncTools(); } if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); q('peUndo').click(); } if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); q('peRedo').click(); } }); }
}
function offset(dx, dy) { snapshot(); const sh = (A) => { const o = new Uint8ClampedArray(A.length); for (let y = 0; y < S.H; y++) for (let x = 0; x < S.W; x++) { const sx = ((x - dx) % S.W + S.W) % S.W, sy = ((y - dy) % S.H + S.H) % S.H; o.set(A.subarray((sy * S.W + sx) * 4, (sy * S.W + sx) * 4 + 4), (y * S.W + x) * 4); } return o; }; S.px = sh(S.px); S.mx = sh(S.mx); render(); }
function syncTools() { ROOT.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === S.tool)); ROOT.querySelectorAll('[data-layer]').forEach(b => b.classList.toggle('on', b.dataset.layer === S.layer)); const t = q('peTrans'); if (t) t.classList.toggle('on', !!S.trans); const u = q('peUnderL'); if (u) u.style.display = S.layer === 'mask' ? '' : 'none'; }
const SHAPE_TOOLS = new Set(['line', 'rect', 'ellipse', 'tri', 'star', 'diamond']);
function close() { S && S.onClose && S.onClose(); }
function cellAt(e, clampOut) { const cv = q('peCanvas'); const r = cv.getBoundingClientRect(); const z = S.zoom;
  let x = Math.floor((e.clientX - r.left) / z), y = Math.floor((e.clientY - r.top) / z);
  if (S.tiled) { if (x < 0 || y < 0 || x >= S.W * 3 || y >= S.H * 3) { if (!clampOut) return null; } return [x - S.W, y - S.H]; }
  if (x < 0 || y < 0 || x >= S.W || y >= S.H) { if (!clampOut) return null; } return [x, y]; }
function put(x, y, rgba) { for (let dy = 0; dy < S.size; dy++) for (let dx = 0; dx < S.size; dx++) put1(x + dx - (S.size >> 1), y + dy - (S.size >> 1), rgba); }
function put1(x, y, rgba) { if (S.tool === 'dither') { const xx = ((x % S.W) + S.W) % S.W, yy = ((y % S.H) + S.H) % S.H; if ((xx + yy) % 2) return; } const pts = [[x, y]]; if (S.mirrorX) pts.push([S.W - 1 - x, y]); if (S.mirrorY) pts.push([x, S.H - 1 - y]); if (S.mirrorX && S.mirrorY) pts.push([S.W - 1 - x, S.H - 1 - y]);
  const D = L(); for (let [px, py] of pts) { if (S.wrap) { px = ((px % S.W) + S.W) % S.W; py = ((py % S.H) + S.H) % S.H; } else if (px < 0 || py < 0 || px >= S.W || py >= S.H) continue; D.set(rgba, (py * S.W + px) * 4); } }
function col() { if (S.tool === 'erase' || S.trans) return [0, 0, 0, 0]; const [r, g, b] = hexToRgb(S.color); return [r, g, b, 255]; }
function stroke(a, b) { const c = col();
  if (S.tool === 'rect' || S.tool === 'ellipse' || S.tool === 'tri' || S.tool === 'star' || S.tool === 'diamond') { const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    const w = x1 - x0 + 1, h = y1 - y0 + 1; const inside = (x, y) => { if (x < x0 || y < y0 || x > x1 || y > y1) return false; const u = (x - x0 + 0.5) / w * 2 - 1, v = (y - y0 + 0.5) / h * 2 - 1;
      switch (S.tool) { case 'ellipse': return u * u + v * v <= 1.04; case 'diamond': return Math.abs(u) + Math.abs(v) <= 1.04; case 'tri': return inTri(u, v); case 'star': return inStar(u, v); default: return true; } };
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { if (!inside(x, y)) continue; if (S.filled || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) put1(x, y, c); } return; }
  let [x0, y0] = a; const [x1, y1] = b; const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy;
  for (;;) { put(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } } }
function flood(x, y) { const W = S.W, H = S.H, D = L(); const i0 = (y * W + x) * 4; const t = [D[i0], D[i0 + 1], D[i0 + 2], D[i0 + 3]]; const c = col(); if (t.every((v, k) => v === c[k])) return;
  const st = [[x, y]]; const seen = new Uint8Array(W * H);
  while (st.length) { let [cx, cy] = st.pop(); if (S.wrap) { cx = (cx + W) % W; cy = (cy + H) % H; } else if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue; const k = cy * W + cx; if (seen[k]) continue; seen[k] = 1;
    const i = k * 4; if (D[i] !== t[0] || D[i + 1] !== t[1] || D[i + 2] !== t[2] || D[i + 3] !== t[3]) continue; D.set(c, i); st.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]); } }
const STARP = (() => { const P = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.42 : 1.02; P.push([Math.cos(a) * r, Math.sin(a) * r * 1.05 + 0.08]); } return P; })();
const inP = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const inTri = (u, v) => inP(u, v, [[0, -1.02], [1.02, 1.02], [-1.02, 1.02]]), inStar = (u, v) => inP(u, v, STARP);
function maskCanvas() { const c = document.createElement('canvas'); c.width = S.W; c.height = S.H; const d = new ImageData(S.W, S.H); for (let i = 0; i < S.mx.length; i += 4) { const on = S.mx[i + 3] >= 128; d.data[i] = on ? S.mx[i] : 0; d.data[i + 1] = on ? S.mx[i + 1] : 0; d.data[i + 2] = on ? S.mx[i + 2] : 0; d.data[i + 3] = 255; } c.getContext('2d').putImageData(d, 0, 0); return c; }
const maskUsed = () => { for (let i = 3; i < S.mx.length; i += 4) if (S.mx[i] >= 128) return true; return false; };
function toCanvas(px = S.px) { const c = document.createElement('canvas'); c.width = S.W; c.height = S.H; c.getContext('2d').putImageData(new ImageData(px.slice(), S.W, S.H), 0, 0); return c; }
function render() {
  if (S.mx.length !== S.W * S.H * 4) S.mx = new Uint8ClampedArray(S.W * S.H * 4);
  const wrap = ROOT.querySelector('.pe-canvas-wrap'); const cv = q('peCanvas'); const n = S.tiled ? 3 : 1; const CW = S.W * n, CH = S.H * n;
  const z = Math.max(2, Math.floor(Math.min(wrap.clientWidth - 24, wrap.clientHeight - 24) / Math.max(CW, CH))); S.zoom = z; cv.width = CW * z; cv.height = CH * z;
  const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; const src = toCanvas();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const ox = i * S.W * z, oy = j * S.H * z;
    for (let y = 0; y < S.H; y++) for (let x = 0; x < S.W; x++) { g.fillStyle = ((x + y) % 2) ? '#3a3850' : '#2c2a3e'; g.fillRect(ox + x * z, oy + y * z, z, z); }
    if (S.layer === 'mask') { if (S.under) { g.globalAlpha = 0.45; g.drawImage(src, ox, oy, S.W * z, S.H * z); g.globalAlpha = 1; } g.drawImage(toCanvas(S.mx), ox, oy, S.W * z, S.H * z); }
    else g.drawImage(src, ox, oy, S.W * z, S.H * z); }
  if (S.tiled) { g.fillStyle = 'rgba(29,29,29,.42)'; g.fillRect(0, 0, CW * z, S.H * z); g.fillRect(0, 2 * S.H * z, CW * z, S.H * z); g.fillRect(0, S.H * z, S.W * z, S.H * z); g.fillRect(2 * S.W * z, S.H * z, S.W * z, S.H * z); }
  if (S.grid && z >= 6) { g.strokeStyle = 'rgba(255,255,255,.08)'; g.beginPath(); for (let x = 0; x <= CW; x++) { g.moveTo(x * z + .5, 0); g.lineTo(x * z + .5, CH * z); } for (let y = 0; y <= CH; y++) { g.moveTo(0, y * z + .5); g.lineTo(CW * z, y * z + .5); } g.stroke(); }
  if (S.tiled) { g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--acc') || '#56a3c1'; g.lineWidth = 1; g.strokeRect(S.W * z + .5, S.H * z + .5, S.W * z - 1, S.H * z - 1); }
  const t = q('peTile'); const tz = Math.max(1, Math.floor(240 / (S.W * 3))); t.width = S.W * 3 * tz; t.height = S.H * 3 * tz; const tg = t.getContext('2d'); tg.imageSmoothingEnabled = false;
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) tg.drawImage(src, i * S.W * tz, j * S.H * tz, S.W * tz, S.H * tz); const info = q('peInfo'); if (info) info.textContent = `${S.meta.name} · ${S.W}×${S.H} px = ${(S.W / 16).toFixed(2)} m at 16 px/m · paint anywhere in the 3×3 view: it wraps`;
}
function resizeTo(w, h) { snapshot(); { const mc = toCanvas(S.mx); const c2 = document.createElement('canvas'); c2.width = w; c2.height = h; const g2 = c2.getContext('2d'); g2.imageSmoothingEnabled = false; g2.drawImage(mc, 0, 0, w, h); S.mx = g2.getImageData(0, 0, w, h).data.slice(); } const src = toCanvas(); const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(src, 0, 0, w, h);
  S.W = w; S.H = h; S.px = g.getImageData(0, 0, w, h).data.slice(); render(); }
// ---- import an external image: resize (nearest) and optionally reduce colours ----
async function importImage() {
  const { store } = await import('./store.js'); const f = await store.openFile(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp']); if (!f) return;
  const im = new Image(); await new Promise(r => { im.onload = r; im.src = f.dataURL; });
  const dlg = document.createElement('div'); dlg.className = 'mini-modal'; dlg.innerHTML = `<b>Import "${f.name}" (${im.width}×${im.height})</b>
    <label>Size<select id="imS">${[16, 32, 48, 64, 128, 256].map(n => `<option ${n === 32 ? 'selected' : ''}>${n}</option>`).join('')}<option value="orig">original (${im.width})</option></select></label>
    <label>Colours<select id="imC"><option value="0">keep all</option><option>4</option><option>8</option><option selected>16</option><option>32</option></select></label>
    <label class="chk"><input type="checkbox" id="imSq" checked> Crop to square</label><div class="row"><button id="imNo">Cancel</button><button class="primary" id="imOk">Import</button></div>`;
  document.body.appendChild(dlg);
  dlg.querySelector('#imNo').onclick = () => dlg.remove();
  dlg.querySelector('#imOk').onclick = () => { const v = dlg.querySelector('#imS').value; const sq = dlg.querySelector('#imSq').checked; const n = v === 'orig' ? Math.min(512, im.width) : +v;
    const w = n, h = sq ? n : Math.max(1, Math.round(n * im.height / im.width)); const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingEnabled = v !== 'orig';
    const s = sq ? Math.min(im.width, im.height) : im.width, sh = sq ? s : im.height; g.drawImage(im, (im.width - s) / 2, (im.height - sh) / 2, s, sh, 0, 0, w, h);
    let px = g.getImageData(0, 0, w, h).data; const k = +dlg.querySelector('#imC').value; if (k) px = quantize(px, k);
    snapshot(); S.W = w; S.H = h; S.px = new Uint8ClampedArray(px); for (let i = 3; i < S.px.length; i += 4) S.px[i] = S.px[i] < 128 ? 0 : 255;
    q('peName').value = f.name.replace(/\.[^.]+$/, ''); q('peTileM').value = (w / 16).toFixed(2); dlg.remove(); render(); };
}
function quantize(px, k) { // small k-means palette reduction
  const n = px.length / 4; const pts = []; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 4000))) pts.push([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
  let cen = Array.from({ length: k }, (_, i) => pts[Math.floor(i * pts.length / k)].slice());
  for (let it = 0; it < 10; it++) { const acc = cen.map(() => [0, 0, 0, 0]); for (const p of pts) { let b = 0, bd = 1e9; cen.forEach((c, j) => { const d = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + (c[2] - p[2]) ** 2; if (d < bd) { bd = d; b = j; } }); acc[b][0] += p[0]; acc[b][1] += p[1]; acc[b][2] += p[2]; acc[b][3]++; }
    cen = cen.map((c, j) => acc[j][3] ? [acc[j][0] / acc[j][3], acc[j][1] / acc[j][3], acc[j][2] / acc[j][3]] : c); }
  const o = new Uint8ClampedArray(px); for (let i = 0; i < n; i++) { let b = 0, bd = 1e9; for (let j = 0; j < k; j++) { const c = cen[j]; const d = (c[0] - px[i * 4]) ** 2 + (c[1] - px[i * 4 + 1]) ** 2 + (c[2] - px[i * 4 + 2]) ** 2; if (d < bd) { bd = d; b = j; } } o[i * 4] = cen[b][0]; o[i * 4 + 1] = cen[b][1]; o[i * 4 + 2] = cen[b][2]; }
  return o; }
async function save() {
  const $ = q; const name = $('peName').value.trim() || 'texture'; const lib = $('peLib').checked;
  const c = toCanvas(); let ec = null; if (maskUsed()) ec = maskCanvas(); else if ($('peGlow').checked) ec = toCanvas();
  const id = await saveTexture({ id: S.meta.id && (TEX[S.meta.id]?.scope === (lib ? 'library' : 'project')) ? S.meta.id : null, name, category: $('peCat').value, tile: +$('peTileM').value || 2, mode: $('peMode').value, canvas: c, emisCanvas: ec, scope: lib ? 'library' : 'project' }, S.project);
  S.meta.id = id; S.meta.name = name; S.onSaved && S.onSaved(id, lib); render();
}
