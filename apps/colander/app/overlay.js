// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// "Colander is using your computer": one small, quiet label at the top centre of every screen while random input runs.
// It never takes the focus and lets every click through, so the game and the input are not disturbed.
// Windows / macOS: a transparent window with a rounded pill and a soft shadow, kept out of screen captures (the recording).
// Linux: the same pill on an opaque window, because transparency needs a compositor there (without one it turns black).
'use strict';
const { BrowserWindow, screen } = require('electron');

const SEE_THROUGH = process.platform === 'win32' || process.platform === 'darwin';
const W = 600, H = SEE_THROUGH ? 56 : 34, TOP = SEE_THROUGH ? 4 : 0;
// on Linux the window is the pill itself, so it is sized to the text
const widthFor = (t) => SEE_THROUGH ? W : Math.min(W, Math.round(t.length * 6.6 + 46));
let wins = [], state = { on: false, text: '', paused: false };

const page = () => `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;overflow:hidden;background:${SEE_THROUGH ? 'transparent' : '#1f1f1f'};user-select:none;cursor:default}
body{display:flex;align-items:${SEE_THROUGH ? 'flex-start' : 'center'};justify-content:center;font:500 12.5px/1 "Segoe UI Variable Text","Segoe UI",-apple-system,system-ui,sans-serif;color:#ececec;letter-spacing:.1px}
.pill{display:inline-flex;align-items:center;gap:9px;padding:8px 15px 8px 12px;margin-top:${SEE_THROUGH ? 8 : 0}px;white-space:nowrap;
  ${SEE_THROUGH ? 'background:rgba(30,30,30,.94);border:1px solid rgba(255,255,255,.10);border-radius:999px;box-shadow:0 6px 18px rgba(0,0,0,.35),0 1px 3px rgba(0,0,0,.3);' : ''}}
.dot{width:7px;height:7px;border-radius:50%;background:#bc6f57;box-shadow:0 0 0 3px rgba(188,111,87,.22);animation:p 1.8s ease-in-out infinite;flex:none}
body.paused .dot{background:#9a9a9a;box-shadow:0 0 0 3px rgba(154,154,154,.2);animation:none}
b{font-weight:600;color:#fff}.k{color:#a8a8a8}
@keyframes p{50%{opacity:.35}}
</style></head><body><div class="pill"><i class="dot"></i><span id="t"></span></div>
<script>window.set=(t,p)=>{document.body.classList.toggle('paused',!!p);const e=document.getElementById('t');const i=t.indexOf(' — ');e.innerHTML='';const b=document.createElement('b');b.textContent=i<0?t:t.slice(0,i);e.appendChild(b);if(i>=0){const s=document.createElement('span');s.className='k';s.textContent=' · '+t.slice(i+3);e.appendChild(s);}}</script></body></html>`)}`;

function make(bounds) {
  const w = new BrowserWindow({ ...bounds, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    focusable: false, skipTaskbar: true, show: false, hasShadow: false, alwaysOnTop: true, transparent: SEE_THROUGH, backgroundColor: SEE_THROUGH ? '#00000000' : '#1f1f1f',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true, spellcheck: false } });
  w.setAlwaysOnTop(true, 'screen-saver'); w.setIgnoreMouseEvents(true); w.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });
  try { w.setContentProtection(true); } catch { }                  // Windows 10 2004+ / macOS: not in screenshots or the recording
  w.loadURL(page()).then(() => { if (!w.isDestroyed()) { w.webContents.executeJavaScript(`set(${JSON.stringify(state.text)},${state.paused})`).catch(() => { }); w.showInactive(); } }).catch(() => { });
  return w;
}

/** show(text): the label on every screen; update(text, paused); hide() */
function show(text) {
  hide(); state = { on: true, text, paused: false };
  for (const d of screen.getAllDisplays()) {
    const { x, y, width } = d.workArea, w = Math.min(widthFor(text), width - 20);
    wins.push(make({ x: x + Math.round((width - w) / 2), y: y + TOP, width: w, height: H }));
  }
}
function update(text, paused) {
  if (!state.on) return; state.text = text; state.paused = !!paused;
  for (const w of wins) if (!w.isDestroyed()) {
    if (!SEE_THROUGH) { const b = w.getBounds(), nw = widthFor(text); w.setBounds({ x: b.x + Math.round((b.width - nw) / 2), y: b.y, width: nw, height: b.height }); }
    w.webContents.executeJavaScript(`set(${JSON.stringify(text)},${!!paused})`).catch(() => { });
  }
}
function hide() { state.on = false; for (const w of wins) try { if (!w.isDestroyed()) w.destroy(); } catch { } wins = []; }
module.exports = { show, update, hide, isOn: () => state.on };
