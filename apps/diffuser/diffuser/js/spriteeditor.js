// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The sprite editor (Quick FX workspace): pixel art for particle sprites, like Whisk's texture
// paint workspace (same tools, palette and keys), plus animation frames for sprite sheets with
// onion skin. Every stroke updates the particles that use the sprite, live.
import { $, $$, h, esc, icon, toast, ask } from './ui.js';
import { bus, S } from './state.js';
import { P, node, checkpoint, markDirty } from './doc.js';
import { saveSprite, spritePixels, spriteInfo, projectSprites } from './sprites.js';

export const PALETTE = ['#1c1a2a', '#3d3a5c', '#625f80', '#8c89aa', '#c4c2d8', '#f2f0f8', '#4a2f22', '#7a5038', '#a07a48', '#c8a46e', '#e4d2a8', '#ece4cc',
  '#6e4034', '#a8624a', '#c8402c', '#e8743a', '#f0b040', '#ffe08a', '#2a4a38', '#3f8a50', '#6ab060', '#2f7a9a', '#3a62b8', '#7ba4e8',
  '#163a46', '#1f8a8c', '#38e8ff', '#a05cff', '#ff4fa8', '#ff4a3a', '#2fffa0', '#ffd27a'];
const TOOLS = [['pen', 'pencil', 'Pencil (P)'], ['erase', 'eraser', 'Eraser (E)'], ['fill', 'paint-bucket', 'Fill (F)'], ['pick', 'pipette', 'Eyedropper (I)'], ['line', 'slash', 'Line (L)'], ['rect', 'square', 'Rectangle (R)'], ['ellipse', 'circle', 'Circle (C)'], ['dither', 'grid-2x2', 'Dither (D)']];
const SHAPES = new Set(['line', 'rect', 'ellipse']);
const hexRgb = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const rgbHex = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');

// E: the sprite being edited. frames: [Uint8ClampedArray(W*H*4)]
let E = null;
const listeners = new Set();
export const spriteEditing = () => E;
// opens a sprite (or a new one) in the editor; node: a particle node to give it to (live)
export async function editSprite({ key = null, size = 16, frames = 1, node: nodeId = null, name = null } = {}) {
  let W = size, H = size, fr = [], sid = null, nm = name || 'my sprite';
  if (key) {
    const px = await spritePixels(key); const info = spriteInfo(key);
    if (px) {
      const fw = px.w / px.hframes, fh = px.h / px.vframes; W = fw; H = fh;
      for (let v = 0; v < px.vframes; v++) for (let u = 0; u < px.hframes; u++) { const f = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) f.set(px.data.subarray(((v * fh + y) * px.w + u * fw) * 4, ((v * fh + y) * px.w + u * fw + W) * 4), y * W * 4); fr.push(f); }
      if (key.startsWith('sprite:')) sid = key.slice(7); nm = key.startsWith('sprite:') ? info.label : info.label.replace(/ \(.*\)$/, '') + ' copy';
    }
  }
  if (!fr.length) fr = Array.from({ length: frames }, () => new Uint8ClampedArray(W * H * 4));
  E = { W, H, frames: fr, cur: 0, tool: 'pen', color: '#ffe08a', trans: false, size: 1, mirrorX: false, mirrorY: false, grid: true, onion: true, undo: [], redo: [], id: sid, name: nm, node: nodeId, play: true };
  listeners.forEach((f) => f()); return E;
}
async function commit() {
  if (!E) return; const n = E.frames.length; const W = E.W * n, H = E.H; const sheet = new Uint8ClampedArray(W * H * 4);
  E.frames.forEach((f, i) => { for (let y = 0; y < H; y++) sheet.set(f.subarray(y * E.W * 4, (y + 1) * E.W * 4), (y * W + i * E.W) * 4); });
  E.id ||= 's' + Math.random().toString(36).slice(2, 9);   // before the await: a second save while this one runs must reuse the id
  const nodeId = E.node; const key = await saveSprite({ id: E.id, name: E.name, w: W, h: H, hframes: n, vframes: 1, rgba: sheet });
  // give it to the particle node it was opened for (sheet frames and pixel size follow)
  const nd = nodeId && node(nodeId);
  const { setSprite } = await import('./quickfx.js');
  if (nd && nd.type === 'GPUParticles3D' && nd.props.material?.texture !== key) { checkpoint(); setSprite(nd.props, key); }
  // every effect using this sprite follows its frame count and pixel size
  for (const x of Object.values(P.doc.scene.nodes)) if (x.type === 'GPUParticles3D' && x.props.material?.texture === key && x.props.material.particles_anim_h_frames !== n) setSprite(x.props, key);
  markDirty('doc-soft');
}
let commitT = 0; const commitSoon = () => { clearTimeout(commitT); commitT = setTimeout(commit, 120); };

export function createSpritePanel(el) {
  const host = h('<div class="spe" data-doc="sprite-editor"></div>'); el.appendChild(host);
  let cv, g, prev, pg, raf = 0;
  const draw = () => {
    host.innerHTML = '';
    if (!E) {
      const list = Object.entries(projectSprites());
      host.appendChild(h(`<div class="empty-note" style="max-width:520px">Draw particle sprites here, pixel by pixel. Start a new one, or press <b>Edit</b> on a sprite in the Quick FX panel.
        <div class="row" style="justify-content:center;margin-top:10px;gap:6px">${[8, 16, 32].map((s) => `<button data-new="${s}">${icon('plus')}New ${s}×${s}</button>`).join('')}<button data-new="16" data-frames="4">${icon('film')}New 4-frame 16×16</button></div>
        ${list.length ? `<div class="muted" style="margin-top:10px">Or open one of this project's sprites: ${list.map(([id, s]) => `<a data-open="${id}">${esc(s.name)}</a>`).join(', ')}</div>` : ''}</div>`));
      $$('[data-new]', host).forEach((b) => (b.onclick = () => editSprite({ size: +b.dataset.new, frames: +(b.dataset.frames || 1), node: selectedParticles() })));
      $$('[data-open]', host).forEach((a) => (a.onclick = () => editSprite({ key: 'sprite:' + a.dataset.open, node: selectedParticles() })));
      return;
    }
    host.innerHTML = `<div class="spe-tools">
        <div class="row"><input class="grow" data-a="name" value="${esc(E.name)}" data-tip="The sprite's name (its file name when exported)."></div>
        <div class="lbl">Tools</div><div class="spe-grid">${TOOLS.map(([k, i, n]) => `<button class="icon ${E.tool === k ? 'on' : ''}" data-tool="${k}" data-tip="${n}">${icon(i)}</button>`).join('')}</div>
        <label class="row" data-tip="Brush size in pixels">Brush <input type="range" data-a="size" min="1" max="4" value="${E.size}"></label>
        <div class="row wrap"><label><input type="checkbox" data-c="mirrorX" ${E.mirrorX ? 'checked' : ''}>Mirror X</label><label><input type="checkbox" data-c="mirrorY" ${E.mirrorY ? 'checked' : ''}>Mirror Y</label><label><input type="checkbox" data-c="grid" ${E.grid ? 'checked' : ''}>Grid</label><label data-tip="See the previous frame faintly while drawing the next."><input type="checkbox" data-c="onion" ${E.onion ? 'checked' : ''}>Onion skin</label></div>
        <div class="lbl">Colour</div><div class="row"><input type="color" data-a="color" value="${E.color}"><button data-a="trans" class="${E.trans ? 'on' : ''}" data-tip="Paint see-through pixels.">${icon('square-dashed')}Transparent</button></div>
        <div class="spe-pal">${PALETTE.map((c) => `<i style="background:${c}" data-c2="${c}" class="${c === E.color && !E.trans ? 'on' : ''}"></i>`).join('')}</div>
        <div class="muted" style="font-size:.86em;margin-top:4px">Tip: white and greys take the effect's colours (its colour ramp tints them).</div>
        <div class="row" style="margin-top:6px"><button data-a="undo" data-tip="Ctrl+Z">${icon('undo-2')}</button><button data-a="redo" data-tip="Ctrl+Y">${icon('redo-2')}</button><select data-a="resize" data-tip="Canvas size (nearest).">${[8, 12, 16, 24, 32, 48, 64].map((s) => `<option ${s === E.W ? 'selected' : ''}>${s}</option>`).join('')}</select><button data-a="import" data-tip="Bring in a PNG (reduced to the palette).">${icon('file-input')}Import</button><button data-a="close" data-tip="Close the editor (the sprite stays in the project).">${icon('x')}</button></div>
      </div>
      <div class="spe-canvas"><canvas></canvas></div>
      <div class="spe-side"><div class="lbl">Frames (sprite sheet)</div><div class="spe-frames">${E.frames.map((_, i) => `<canvas data-f="${i}" class="${i === E.cur ? 'on' : ''}" width="${E.W}" height="${E.H}"></canvas>`).join('')}</div>
        <div class="row wrap"><button data-a="add" data-tip="A new empty frame after this one.">${icon('plus')}Frame</button><button data-a="dup" data-tip="Copy this frame.">${icon('copy')}</button><button data-a="del" ${E.frames.length < 2 ? 'disabled' : ''} data-tip="Delete this frame.">${icon('trash-2')}</button><button data-a="left" data-tip="Move left.">${icon('chevron-left')}</button><button data-a="right" data-tip="Move right.">${icon('chevron-right')}</button></div>
        <div class="lbl">Preview</div><canvas class="spe-prev" width="96" height="96"></canvas>
        <div class="muted" style="font-size:.86em">${E.W}×${E.H} · ${E.frames.length} frame${E.frames.length > 1 ? 's' : ''}${E.frames.length > 1 ? ' · plays once per particle life (Animation speed 1)' : ''}</div></div>`;
    cv = $('.spe-canvas canvas', host); g = cv.getContext('2d'); prev = $('.spe-prev', host); pg = prev.getContext('2d');
    wire(); render();
  };
  const fr = () => E.frames[E.cur];
  const snap = () => { E.undo.push({ frames: E.frames.map((f) => f.slice()), W: E.W, H: E.H, cur: E.cur }); if (E.undo.length > 80) E.undo.shift(); E.redo = []; };
  const restore = (st) => { E.frames = st.frames; E.W = st.W; E.H = st.H; E.cur = Math.min(st.cur, E.frames.length - 1); };
  const col = () => (E.tool === 'erase' || E.trans ? [0, 0, 0, 0] : [...hexRgb(E.color), 255]);
  const put1 = (x, y, c) => {
    if (E.tool === 'dither' && (x + y) % 2) return;
    const pts = [[x, y]]; if (E.mirrorX) pts.push([E.W - 1 - x, y]); if (E.mirrorY) pts.push([x, E.H - 1 - y]); if (E.mirrorX && E.mirrorY) pts.push([E.W - 1 - x, E.H - 1 - y]);
    for (const [px, py] of pts) if (px >= 0 && py >= 0 && px < E.W && py < E.H) fr().set(c, (py * E.W + px) * 4);
  };
  const put = (x, y, c) => { const o = Math.floor((E.size - 1) / 2); for (let dy = 0; dy < E.size; dy++) for (let dx = 0; dx < E.size; dx++) put1(x + dx - o, y + dy - o, c); };
  const line = (a, b, c) => { let [x0, y0] = a; const [x1, y1] = b; const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy; for (;;) { put(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } } };
  const shape = (a, b, c) => {
    if (E.tool === 'line') return line(a, b, c);
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    if (E.tool === 'rect') { line([x0, y0], [x1, y0], c); line([x1, y0], [x1, y1], c); line([x1, y1], [x0, y1], c); line([x0, y1], [x0, y0], c); return; }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.max(0.5, (x1 - x0) / 2), ry = Math.max(0.5, (y1 - y0) / 2);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2; const din = ((x - cx) / Math.max(0.5, rx - 1)) ** 2 + ((y - cy) / Math.max(0.5, ry - 1)) ** 2; if (d <= 1.05 && (din > 1 || rx < 1.5 || ry < 1.5)) put1(x, y, c); }
  };
  const flood = (x, y) => {
    const D = fr(), W = E.W, H = E.H, c = col(); const i0 = (y * W + x) * 4; const t = [D[i0], D[i0 + 1], D[i0 + 2], D[i0 + 3]];
    if (t.every((v, k) => v === c[k])) return; const st = [[x, y]]; const same = (i) => D[i] === t[0] && D[i + 1] === t[1] && D[i + 2] === t[2] && D[i + 3] === t[3];
    while (st.length) { const [px, py] = st.pop(); if (px < 0 || py < 0 || px >= W || py >= H) continue; const i = (py * W + px) * 4; if (!same(i)) continue; D.set(c, i); st.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]); }
  };
  const cellAt = (e) => { const r = cv.getBoundingClientRect(); const x = Math.floor((e.clientX - r.left) / r.width * E.W), y = Math.floor((e.clientY - r.top) / r.height * E.H); return [Math.max(0, Math.min(E.W - 1, x)), Math.max(0, Math.min(E.H - 1, y))]; };
  const toCanvas = (f) => { const c = document.createElement('canvas'); c.width = E.W; c.height = E.H; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(f), E.W, E.H), 0, 0); return c; };
  function render() {
    if (!cv || !E) return;
    const wrap = cv.parentElement; const z = Math.max(4, Math.floor(Math.min(wrap.clientWidth - 16, wrap.clientHeight - 16) / Math.max(E.W, E.H)));
    cv.width = E.W * z; cv.height = E.H * z; g.imageSmoothingEnabled = false;
    // checkerboard, onion skin, the frame, grid
    for (let y = 0; y < E.H; y++) for (let x = 0; x < E.W; x++) { g.fillStyle = (x + y) % 2 ? '#2a2833' : '#34313f'; g.fillRect(x * z, y * z, z, z); }
    if (E.onion && E.cur > 0) { g.globalAlpha = 0.28; g.drawImage(toCanvas(E.frames[E.cur - 1]), 0, 0, cv.width, cv.height); g.globalAlpha = 1; }
    g.drawImage(toCanvas(fr()), 0, 0, cv.width, cv.height);
    if (E.grid && z >= 6) { g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1; g.beginPath(); for (let i = 1; i < E.W; i++) { g.moveTo(i * z + 0.5, 0); g.lineTo(i * z + 0.5, cv.height); } for (let i = 1; i < E.H; i++) { g.moveTo(0, i * z + 0.5); g.lineTo(cv.width, i * z + 0.5); } g.stroke(); }
    $$('.spe-frames canvas', host).forEach((c, i) => { const cc = c.getContext('2d'); cc.clearRect(0, 0, E.W, E.H); cc.putImageData(new ImageData(new Uint8ClampedArray(E.frames[i]), E.W, E.H), 0, 0); });
  }
  const animate = () => {
    raf = requestAnimationFrame(animate); if (!E || !prev?.isConnected) return;
    const i = Math.floor(performance.now() / 160) % E.frames.length; pg.imageSmoothingEnabled = false; pg.fillStyle = '#1b1a22'; pg.fillRect(0, 0, 96, 96);
    const s = Math.floor(80 / Math.max(E.W, E.H)) || 1; pg.drawImage(toCanvas(E.frames[i]), (96 - E.W * s) / 2, (96 - E.H * s) / 2, E.W * s, E.H * s);
  };
  function wire() {
    $$('[data-tool]', host).forEach((b) => (b.onclick = () => { E.tool = b.dataset.tool; draw(); }));
    $('[data-a=size]', host).oninput = (e) => { E.size = +e.target.value; };
    $$('[data-c]', host).forEach((c) => (c.onchange = () => { E[c.dataset.c] = c.checked; render(); }));
    $('[data-a=color]', host).oninput = (e) => { E.color = e.target.value; E.trans = false; if (E.tool === 'erase') E.tool = 'pen'; };
    $('[data-a=color]', host).onchange = () => draw();
    $('[data-a=trans]', host).onclick = () => { E.trans = !E.trans; draw(); };
    $$('[data-c2]', host).forEach((i) => (i.onclick = () => { E.color = i.dataset.c2; E.trans = false; if (E.tool === 'erase' || E.tool === 'pick') E.tool = 'pen'; draw(); }));
    $('[data-a=name]', host).onchange = (e) => { E.name = e.target.value.trim() || 'sprite'; commitSoon(); };
    $('[data-a=undo]', host).onclick = () => { if (!E.undo.length) return; E.redo.push({ frames: E.frames.map((f) => f.slice()), W: E.W, H: E.H, cur: E.cur }); restore(E.undo.pop()); draw(); commitSoon(); };
    $('[data-a=redo]', host).onclick = () => { if (!E.redo.length) return; E.undo.push({ frames: E.frames.map((f) => f.slice()), W: E.W, H: E.H, cur: E.cur }); restore(E.redo.pop()); draw(); commitSoon(); };
    $('[data-a=resize]', host).onchange = (e) => { const n = +e.target.value; snap(); E.frames = E.frames.map((f) => { const o = new Uint8ClampedArray(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const sx = Math.floor(x * E.W / n), sy = Math.floor(y * E.H / n); o.set(f.subarray((sy * E.W + sx) * 4, (sy * E.W + sx) * 4 + 4), (y * n + x) * 4); } return o; }); E.W = E.H = n; draw(); commitSoon(); };
    $('[data-a=import]', host).onclick = importImage;
    $('[data-a=close]', host).onclick = () => { E = null; draw(); };
    $$('.spe-frames canvas', host).forEach((c) => (c.onclick = () => { E.cur = +c.dataset.f; draw(); }));
    $('[data-a=add]', host).onclick = () => { snap(); E.frames.splice(E.cur + 1, 0, new Uint8ClampedArray(E.W * E.H * 4)); E.cur++; draw(); commitSoon(); };
    $('[data-a=dup]', host).onclick = () => { snap(); E.frames.splice(E.cur + 1, 0, fr().slice()); E.cur++; draw(); commitSoon(); };
    $('[data-a=del]', host).onclick = () => { if (E.frames.length < 2) return; snap(); E.frames.splice(E.cur, 1); E.cur = Math.max(0, E.cur - 1); draw(); commitSoon(); };
    $('[data-a=left]', host).onclick = () => { if (E.cur < 1) return; snap(); [E.frames[E.cur - 1], E.frames[E.cur]] = [E.frames[E.cur], E.frames[E.cur - 1]]; E.cur--; draw(); commitSoon(); };
    $('[data-a=right]', host).onclick = () => { if (E.cur >= E.frames.length - 1) return; snap(); [E.frames[E.cur + 1], E.frames[E.cur]] = [E.frames[E.cur], E.frames[E.cur + 1]]; E.cur++; draw(); commitSoon(); };
    let drag = null;
    cv.onpointerdown = (e) => {
      if (e.button !== 0) return; const p = cellAt(e); cv.setPointerCapture(e.pointerId);
      if (E.tool === 'pick') { const i = (p[1] * E.W + p[0]) * 4, D = fr(); if (D[i + 3] < 128) E.trans = true; else { E.color = rgbHex(D[i], D[i + 1], D[i + 2]); E.trans = false; } E.tool = 'pen'; draw(); return; }
      snap(); if (E.tool === 'fill') { flood(p[0], p[1]); render(); commitSoon(); return; }
      drag = { a: p, base: fr().slice(), last: p }; if (!SHAPES.has(E.tool)) put(p[0], p[1], col()); else shape(p, p, col()); render();
    };
    cv.onpointermove = (e) => { if (!drag) return; const p = cellAt(e); if (SHAPES.has(E.tool)) { fr().set(drag.base); shape(drag.a, p, col()); } else { line(drag.last, p, col()); drag.last = p; } render(); };
    cv.onpointerup = () => { if (drag) { drag = null; commitSoon(); } };
    host.onkeydown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      const k = { p: 'pen', e: 'erase', f: 'fill', i: 'pick', l: 'line', r: 'rect', c: 'ellipse', d: 'dither' }[e.key.toLowerCase()];
      if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); $('[data-a=undo]', host).click(); return; }
      if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); e.stopPropagation(); $('[data-a=redo]', host).click(); return; }
      if (k && !e.ctrlKey) { e.stopPropagation(); E.tool = k; draw(); }
    };
    host.tabIndex = 0;
  }
  async function importImage() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/gif,image/webp,image/jpeg';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return; const bmp = await createImageBitmap(f);
      const r = await ask('Import image', [{ key: 'frames', label: 'Frames side by side', value: Math.max(1, Math.round(bmp.width / bmp.height)), type: 'number' }, { key: 'size', label: 'Pixel size of a frame (it is scaled down, nearest)', value: Math.min(64, bmp.height), type: 'number' }], { ok: 'Import' });
      if (!r) return; const n = Math.max(1, Math.min(16, +r.frames || 1)), S = Math.max(4, Math.min(128, +r.size || 16));
      const fw = bmp.width / n; const c = document.createElement('canvas'); c.width = S; c.height = S; const cg = c.getContext('2d'); cg.imageSmoothingEnabled = false;
      snap(); E.W = E.H = S; E.frames = [];
      for (let i = 0; i < n; i++) { cg.clearRect(0, 0, S, S); cg.drawImage(bmp, i * fw, 0, fw, bmp.height, 0, 0, S, S); E.frames.push(new Uint8ClampedArray(cg.getImageData(0, 0, S, S).data)); }
      E.cur = 0; draw(); commitSoon();
    };
    inp.click();
  }
  listeners.add(() => draw());
  const ro = new ResizeObserver(() => render()); ro.observe(host);
  draw(); animate();
  return { onShow: () => { draw(); } };
}
// the particle node currently selected, if any
function selectedParticles() { const id = S?.sel?.[S.sel.length - 1]; const n = id && node(id); return n?.type === 'GPUParticles3D' ? n.id : null; }
bus.on('project-loaded', () => { E = null; listeners.forEach((f) => f()); });
