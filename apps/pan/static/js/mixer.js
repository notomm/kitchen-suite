// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Mixer workspace: arrangement (tracks + clips), transport, recording, channel strips + master, and the inspector.
// Inspired by Logic Pro's main window, kept small: drag clips to move, drag edges to trim, top corners for fades,
// Ctrl+T (or the scissors) splits at the playhead, Alt+drag copies, X shows the mixer strips.
import { icc } from './icons.js';
import { $, $$, esc, toast, ask, confirmBox, menu, menuAt, SET, setSetting, safeName, choose } from './ui.js';
import { P, ASSETS, assetOf, checkpoint, markDirty, newTrack, COLORS, newId, addBufferAsset, undo, redo } from './project.js';
import { engine, busy, RES, setLowLatency } from './audio/shared.js';
import { renderMix, projectEnd, clipEnd, dbg } from './audio/engine.js';
import { renderChain } from './fxui.js';
import { resolveDrop, canDrop, importFiles, pickFiles, fmtDur, stopPreview } from './media.js';
import { denoise, splitStems, stemsResult, STEMS } from './tools.js';
import { normalize as normBuf, slice as sliceBuf } from './audio/codec.js';
import { ic } from './icons.js';
import { FX, FX_GROUPS, PRESETS, PRESET_GROUPS, clonePreset, fxItem } from './audio/fx.js';
import { INSTRUMENTS, INSTRUMENT_GROUPS, cloneInstrument, instColor, instIcon } from './audio/instruments.js';
import { rawPrompt } from './media.js';
import { readMidi } from './audio/midifile.js';
import { dsp } from './audio/shared.js';
import { autoTargets, targetOf, laneOf, autoAt, fmtVal } from './audio/automation.js';
import { VST, vstHtml, wireVst, vstFxItems, vstInstItems, addVstFx, setVstInst, refreshVst, openEditor } from './vst.js';

const RULER = 28, MIN_LEN = 0.02;
const TH = () => Math.max(MX().th || 72, adv() && MX().autoView ? 96 : 0);          // track height (vertical zoom; taller in automation view so the header fits)
let sel = { track: null, tracks: new Set(), clips: new Set(), master: false, bus: null }, root = null, tool = 'pointer', fxClip = null, raf = 0, timeFmt = 'bars', recording = null, hooks = {};
const MX = () => P.doc.mixer;
const pps = () => MX().zoom || 60;
const spb = () => 60 / (MX().bpm || 120);
const SNAPS = { off: 0, bar: -1, beat: 1, '1/8': 0.5, '1/16': 0.25 };
const gridSec = () => { const s = SNAPS[MX().snap ?? 'beat']; return s === -1 ? spb() * (MX().sig || 4) : s * spb(); };
const snap = (t, ev) => { const g = gridSec(); return !g || ev?.shiftKey ? Math.max(0, t) : Math.max(0, Math.round(t / g) * g); };
const trackOf = (id) => MX().tracks.find(t => t.id === id);
const adv = () => SET.advanced === true;
const midiOf = (id) => P.doc.midis?.[id];
const instName = (t) => (t.vst?.inst && t.vst.inst.on !== false ? t.vst.inst.name : null) || t.instrument?.name || (t.instrument?.type === 'sampler' ? 'Sampler' : 'Instrument');
const clipRef = (id) => { for (const t of MX().tracks) { const c = t.clips.find(c => c.id === id); if (c) return { t, c }; } return null; };
const restart = () => { if (engine.playing && !recording) engine.play(engine.position()); };
const changed = (what = 'clips') => { markDirty(); if (what === 'mix') engine.update(); else if (what === 'struct') engine.setProject(MX()); else restart(); };
export const mixerHooks = (h) => { hooks = { ...hooks, ...h }; };

// ================================================================ skeleton
export function mountMixer(el) {
  root = el; VST.onChange = refreshVstUi; refreshVst();
  el.innerHTML = `<div class="mx-bar" data-doc="mixer">
    <div class="seg"><button id="mxHome" title="Go to the beginning (Enter)">${ic('skip-back', 15)}</button><button id="mxPlay" class="primary" title="Play / Stop (Space)">${ic('play', 15)}</button><button id="mxRec" class="rec" data-doc="recording" title="Record from your microphone into the armed track (R)">●</button></div>
    <button id="mxPos" class="lcdbtn" title="Playhead position. Click to switch between bars/beats and minutes:seconds">1.1.1</button>
    <label class="tiny" data-doc="tempo" title="Tempo in beats per minute: sets the bar grid, snapping and the metronome">BPM <input type="number" id="mxBpm" min="30" max="300" step="1" style="width:58px"></label>
    <label class="tiny" title="Beats per bar"><select id="mxSig"><option>2</option><option>3</option><option>4</option><option>5</option><option>6</option><option>7</option></select>/4</label>
    <div class="seg"><button id="mxCycle" data-doc="cycle" title="Cycle: loop the yellow region of the ruler (C). Drag on the ruler to set it.">${ic('repeat', 15)}</button><button id="mxMetro" title="Metronome click while playing and recording (K)">${ic('circle-dot', 15)}</button></div>
    <label class="tiny" data-doc="snapping" title="Snap clips to the grid while dragging. Hold Shift for free movement.">Snap <select id="mxSnap"><option value="off">off</option><option value="bar">bar</option><option value="beat">beat</option><option value="1/8">1/8</option><option value="1/16">1/16</option></select></label>
    <div class="seg tools" id="mxTools" data-doc="mixer-tools">${TOOLS.map(([k, n, icn, key]) => `<button data-tool="${k}" title="${n} tool (${key}) · T or Esc opens the tool menu">${ic(icn, 15)}</button>`).join('')}</div>
    <div class="seg"><button id="mxUndo" title="Undo (Ctrl+Z)">${ic('undo-2', 15)}</button><button id="mxRedo" title="Redo (Ctrl+Shift+Z)">${ic('redo-2', 15)}</button></div>
    <div class="zoomz" data-doc="mixer-zoom"><span title="Horizontal zoom (Ctrl+wheel)">${ic('move-horizontal', 13)}</span><input type="range" id="mxZh" min="0" max="1000" title="Horizontal zoom: see more or less time (Ctrl+wheel)"><span title="Vertical zoom (Alt+wheel)">${ic('move-vertical', 13)}</span><input type="range" id="mxZv" min="36" max="180" title="Vertical zoom: track height (Alt+wheel)"><button id="mxFit" title="Show the whole song and every track (Z)">fit</button></div>
    <span class="spacer"></span>
    <button id="mxGen" class="icb" data-doc="generator" title="Generate tracks from a key, chords, tempo and instruments">${ic('wand-sparkles', 14)}Generate…</button>
    <button id="mxFix" class="icb" data-doc="fix-clipping" title="Fix clipping: turn down the tracks that go over 0 dB, and the master if the mix still does">${ic('shield-check', 14)}Fix clipping</button>
    <button id="mxImport" class="icb" data-doc="importing" title="Import audio files, or a project from Ableton Live, Logic Pro or GarageBand">${ic('upload', 14)}Import ▾</button>
    <button id="mxBounce" class="icb" data-doc="export" title="Export the whole mix (bounce) as WAV or MP3, or for Ableton Live, Logic Pro or GarageBand">${ic('download', 14)}Export ▾</button>
    <button id="mxLL" class="icb" data-doc="low-latency" title="Low Latency Mode (like Logic): while you play live, effects that delay the sound (compressor look-ahead, oversampling) are bypassed so monitoring is as fast as possible">${ic('gauge', 14)}Low latency</button>
    <button id="mxStretch" class="icb" data-doc="stretch" title="Stretch mode: dragging a clip's right edge makes it longer or shorter without changing its pitch (like Logic's Flex Time)">${ic('arrow-up-down', 14)}Stretch</button>
    <button id="mxStrips" data-doc="channel-strips" title="Show the mixer: a channel strip for each track and the master (X)">Mixer</button>
 <button id="mxAuto" class="icb adv-only" data-doc="automation" title="Automation (A): draw how volume, pan, effect settings or MIDI velocity change over time, on each track">${ic('spline', 14)}Automation</button>
    <button id="mxView" data-doc="views" title="Simple view for quick results, Advanced view for every control (like Logic's advanced tools)">Simple</button></div>
  <div class="mx-main" id="mxMain"><div class="mx-cols"><div class="mx-left" id="mxLeft"></div><div class="mx-right" id="mxRight"></div></div></div>
  <div class="mx-sgrip" id="mxSGrip" title="Drag to make the channel strips taller or shorter"></div><div class="mx-strips" id="mxStripsBox" data-doc="channel-strips"></div>`;
  const bar = (id) => $('#' + id, el);
  bar('mxHome').onclick = () => seek(MX().loop?.on ? MX().loop.a : 0);
  bar('mxPlay').onclick = togglePlay; bar('mxRec').onclick = toggleRecord;
  bar('mxPos').onclick = () => { timeFmt = timeFmt === 'bars' ? 'time' : 'bars'; drawPos(engine.position()); };
  bar('mxBpm').onchange = async (e) => { checkpoint(); MX().bpm = Math.max(30, Math.min(300, +e.target.value || 120)); render(); markDirty(); await refollow(); };
  bar('mxSig').onchange = (e) => { checkpoint(); MX().sig = +e.target.value; render(); };
  bar('mxCycle').onclick = toggleCycle; bar('mxMetro').onclick = () => { MX().metro = !MX().metro; renderBar(); markDirty(); };
  bar('mxSnap').onchange = (e) => { MX().snap = e.target.value; markDirty(); };
  bar('mxUndo').onclick = undo; bar('mxRedo').onclick = redo; bar('mxFit').onclick = fit;
  $$('[data-tool]', el).forEach(b => b.onclick = () => setTool(b.dataset.tool));
  bar('mxZh').oninput = (e) => { const v = 4 * Math.pow(200, +e.target.value / 1000); zoom(v / pps()); };
  bar('mxZv').oninput = (e) => { MX().th = +e.target.value; root.style.setProperty('--th', MX().th + 'px'); renderHeads(); renderLanes(); };
  bar('mxGen').onclick = () => hooks.generate?.(); bar('mxFix').onclick = fixClipping; bar('mxAuto').onclick = toggleAuto;
  { const gr = bar('mxSGrip'); gr.onpointerdown = (e) => { e.preventDefault(); gr.setPointerCapture(e.pointerId); const box = bar('mxStripsBox'), h0 = box.offsetHeight, y0 = e.clientY;
      gr.onpointermove = (ev) => { box.style.height = Math.max(220, Math.min(innerHeight * 0.7, h0 - (ev.clientY - y0))) + 'px'; };
      gr.onpointerup = () => { gr.onpointermove = gr.onpointerup = null; setSetting('strips_h', box.offsetHeight); }; }; }
  bar('mxImport').onclick = (e) => menuAt(e.currentTarget, [['Audio files… (each on a new track at the playhead)', importToTracks], ['Audio files as aligned stems (all from the start)', () => importToTracks(true)], null,
    ['New MIDI track', () => addMidiTrack()], ['MIDI file (.mid)…', importMidiFile], ['Generate tracks from chords…', () => hooks.generate?.()], null,
    ['Ableton Live project (.als)…', () => hooks.importDaw?.('als')], ['Logic Pro project (.logicx)…', () => hooks.importDaw?.('logicx')], ['GarageBand project (.band)…', () => hooks.importDaw?.('band')]]);
  bar('mxBounce').onclick = (e) => menuAt(e.currentTarget, [['Bounce the mix (WAV / MP3)…', () => hooks.exportMix?.(), 'Ctrl+Shift+E', false, false, 'download'], null,
    ['For Ableton Live…', () => hooks.exportDaw?.('ableton'), '', false, false, 'package'], ['For Logic Pro…', () => hooks.exportDaw?.('logic'), '', false, false, 'package'], ['For GarageBand…', () => hooks.exportDaw?.('garageband'), '', false, false, 'package']]);
  bar('mxStrips').onclick = toggleStrips;
  bar('mxStretch').onclick = () => { MX().stretchMode = !MX().stretchMode; renderBar(); };
  bar('mxLL').onclick = () => setLowLatency(!SET.low_latency);
  addEventListener('pan-ll', () => { if (P.doc && document.body.dataset.ws === 'mix') { renderBar(); renderInspector(); } });
  addEventListener('pan-devices', () => { if (P.doc && document.body.dataset.ws === 'mix') { renderHeads(); renderInspector(); } });
  bar('mxView').onclick = async () => { await setSetting('advanced', !adv()); render(); };
  const main = $('#mxMain', el);
  // mouse wheel: zooms in and out where the mouse is, like the zoom tool (Preferences can switch it back to scrolling)
  //   Shift+wheel scrolls sideways, Ctrl+wheel scrolls up and down (Ctrl and wheel swap roles when the wheel is set to scroll), Alt+wheel = track height
  main.addEventListener('wheel', (e) => {
    if (e.altKey) { e.preventDefault(); MX().th = Math.max(36, Math.min(180, TH() + (e.deltaY < 0 ? 8 : -8))); root.style.setProperty('--th', TH() + 'px'); renderHeads(); renderLanes(); renderBar(); return; }
    const wheelZooms = SET.mixer_wheel !== 'scroll', overLanes = !!e.target.closest('#mxRight');
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;          // sideways scroll (and trackpad swipes) stay normal
    if (!overLanes || (wheelZooms ? e.ctrlKey : !e.ctrlKey)) {
      if (wheelZooms && e.ctrlKey) { e.preventDefault(); main.scrollTop += e.deltaY; }       // Ctrl+wheel scrolls up and down when the wheel zooms
      return;
    }
    e.preventDefault(); const r = $('#mxRight').getBoundingClientRect(), steps = Math.max(-4, Math.min(4, -e.deltaY / (e.deltaMode ? 3 : 100)));
    zoom(Math.pow(1.18, steps), e.clientX - r.left - main.scrollLeft);
  }, { passive: false });
  window.panSources = () => [...MX().tracks.map(t => [t.id, t.name]), ...(MX().buses || []).map(b => [b.id, 'Bus: ' + b.name])];
  main.addEventListener('scroll', () => drawRuler());
  wireLanes();
  engine.onTick = (pos) => { drawPlayhead(pos); drawPos(pos); if (recording) growRec(pos); follow(pos); };
}

// ================================================================ rendering
export function render() {
  if (!root || !P.doc) return;
  const mx = MX(); if (!mx.tracks.length) mx.tracks.push(newTrack('Audio 1', 0));
  renderBar(); renderHeads(); renderLanes(); renderStrips(); renderInspector(); drawPlayhead(engine.position());
}
function renderBar() {
  const mx = MX();
  $('#mxBpm').value = mx.bpm; $('#mxSig').value = mx.sig || 4; $('#mxSnap').value = mx.snap ?? 'beat';
  $('#mxCycle').classList.toggle('on', !!mx.loop?.on); $('#mxMetro').classList.toggle('on', !!mx.metro);
  $('#mxStrips').classList.toggle('on', !!SET.mixer_strips); $('#mxStripsBox').style.display = SET.mixer_strips && adv() ? '' : 'none'; $('#mxSGrip').hidden = !(SET.mixer_strips && adv());
  $('#mxStretch').classList.toggle('on', !!mx.stretchMode); $('#mxLL').classList.toggle('on', !!SET.low_latency); $('#mxView').textContent = adv() ? 'Advanced' : 'Simple'; $('#mxView').classList.toggle('on', adv());
  root.classList.toggle('simple', !adv()); root.style.setProperty('--th', TH() + 'px'); root.dataset.tool = tool;
  $$('[data-tool]', root).forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
  $('#mxZh').value = Math.round(1000 * Math.log(pps() / 4) / Math.log(200)); $('#mxZv').value = TH();
  if (SET.strips_h) $('#mxStripsBox').style.height = SET.strips_h + 'px';
  $('#mxPlay').innerHTML = ic(engine.playing ? 'pause' : 'play', 15); $('#mxRec').classList.toggle('on', !!recording);
  $('#mxAuto').classList.toggle('on', autoOn()); root.classList.toggle('autoview', autoOn());
}
function renderHeads() {
  const mx = MX(), el = $('#mxLeft');
  el.innerHTML = `<div class="mx-corner"><span class="muted">${mx.tracks.length} track${mx.tracks.length > 1 ? 's' : ''}</span></div>` + mx.tracks.map((t, i) => `
    <div class="mx-head ${isSelTrack(t.id) ? 'sel' : ''}" data-id="${t.id}" data-doc="tracks" style="--c:${t.color}">
      <div class="hrow"><i class="cbar" title="Track colour"></i><span class="tn" title="Drag to move the track up or down · double-click to rename · Ctrl/Shift+click to select several">${esc(t.name)}</span> ${t.vst && (t.vst.inst || t.vst.fx?.length) ? `<i class="vstb ${VST.busy.has(t.id) ? 'busy' : ''}" title="${VST.busy.has(t.id) ? 'Rendering through its VST3 plug-ins…' : 'This track plays through VST3 plug-ins'}">VST</i>` : ''}${t.out ? `<i class="busout" title="Plays into ${esc(busName(t.out))}">→ ${esc(busName(t.out))}</i>` : ''}<i class="act" data-a="menu" title="Track options">⋯</i></div>
      <div class="hrow"><button data-a="mute" class="ms ${t.mute ? 'on m' : ''}" title="Mute (M)">M</button><button data-a="solo" class="ms ${t.solo ? 'on s' : ''}" title="Solo: hear only soloed tracks (S)">S</button>${t.type === 'midi'
        ? `<button data-a="inst" class="instb" data-doc="instruments" title="Instrument that plays this MIDI track - click to change">${icc(instIcon(t.instrument), instColor(t.instrument), 13)} ${esc(instName(t))}</button>`
        : `<button data-a="arm" class="ms ${t.arm ? 'on r' : ''}" data-doc="recording" title="Arm for recording: Record (R) records into every armed track at once">●</button><button data-a="mon" class="ms ${t.monitor ? 'on mo' : ''}" data-doc="monitoring" title="Input monitoring: hear your instrument live through this track's effects (amp, pedals) while you play. Low Latency Mode (the gauge button) makes the delay as short as possible.">${ic('headphones', 12)}</button><select data-a="in" class="insel" data-doc="inputs" title="Which input this track records and monitors${t.inDev ? ' (device: ' + esc(devName(t.inDev)) + ')' : ''}. The device is chosen in the track's inspector (or Preferences for all tracks).">${inputOptions(t)}</select>`}
        <input type="range" data-a="vol" min="-60" max="12" step="0.5" value="${t.vol}" title="Volume ${t.vol} dB (double-click: 0 dB)"></div>
      ${autoOn() ? `<div class="hrow autorow"><select class="autosel" data-a="auto" title="Which setting this track's automation line changes">${autoTargets(t).map(o => `<option value="${o.key}" ${autoKey(t) === o.key ? 'selected' : ''}>${esc(o.label)}${laneOf(t, o.key)?.pts?.length ? ' ●' : ''}</option>`).join('')}</select></div>` : `<div class="hmeter"><i id="hm_${t.id}"></i></div>`}</div>`).join('') + `<button class="mx-add" id="mxAdd" title="Add an empty track (Ctrl+Shift+N)">＋ Track</button>`;
  $('#mxAdd').onclick = () => addTrack();
  $$('.mx-head', el).forEach(h => {
    const t = trackOf(h.dataset.id);
    h.onpointerdown = (e) => { if (e.button !== 0 || e.target.closest('button,input,select,.act,.cbar')) return; headDown(e, h, t); };
    h.oncontextmenu = (e) => { e.preventDefault(); if (!isSelTrack(t.id)) selectTrack(t.id); trackMenu(e, t); };
    $('[data-a=menu]', h).onclick = (e) => trackMenu(e, t);
    $('.tn', h).ondblclick = () => renameTrack(t);
    $('.cbar', h).onclick = (e) => colorMenu(e, t);
    $('[data-a=mute]', h).onclick = () => { t.mute = !t.mute; renderHeads(); renderStrips(); changed('mix'); };
    $('[data-a=solo]', h).onclick = () => { t.solo = !t.solo; renderHeads(); renderStrips(); changed('mix'); };
    $('[data-a=arm]', h)?.addEventListener('click', () => { t.arm = !t.arm; renderHeads(); markDirty(); });
    $('[data-a=mon]', h)?.addEventListener('click', async () => { if (!t.monitor && !(await feedbackCheck(t))) return; t.monitor = !t.monitor; renderHeads(); await updateMonitors(); markDirty(); });
    $('[data-a=in]', h)?.addEventListener('change', async (e) => { t.inCh = +e.target.value; await updateMonitors(); markDirty(); renderInspector(); });
    $('[data-a=inst]', h)?.addEventListener('click', (e) => instrumentMenu(e, t));
    $('[data-a=auto]', h)?.addEventListener('change', (e) => { (t.auto ||= { lanes: [] }).view = e.target.value; markDirty(); drawAutoLane(t); });
    const v = $('[data-a=vol]', h); let st = false;
    v.oninput = () => { if (!st) { checkpoint(); st = true; } t.vol = +v.value; v.title = `Volume ${t.vol} dB`; engine.update(); syncStrip(t); };
    v.onchange = () => { st = false; renderInspector(); markDirty(); }; v.ondblclick = () => { checkpoint(); t.vol = 0; v.value = 0; changed('mix'); renderInspector(); };
  });
}
// the device a track records from: its own choice, or the one in Preferences
export const trackDev = (t) => t.inDev || SET.input_device || '';
export const devName = (id) => (window.panDevices || []).find(d => d.deviceId === id)?.label || (id ? 'another input device' : 'default input');
/** In 1 … In N and the stereo pairs In 1+2, In 3+4 … for the track's device (N is known once the device has been opened once) */
export function inputOptions(t) {
  const n = engine.known[trackDev(t)] || 2, o = [], cur = t.inCh ?? 0;
  for (let i = 0; i < n; i++) o.push([i, 'In ' + (i + 1)]);
  for (let i = 0; i + 1 < n; i += 2) o.push([-(i + 1), `In ${i + 1}+${i + 2}`]);
  if (!o.some(([v]) => v === cur)) o.push([cur, cur < 0 ? `In ${-cur}+${-cur + 1}` : 'In ' + (cur + 1)]);
  return o.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('');
}
const inLabel = (t) => { const c = t.inCh ?? 0; return c < 0 ? `In ${-c}+${-c + 1}` : 'In ' + (c + 1); };
export async function updateMonitors() {
  const list = MX().tracks.filter(t => t.type !== 'midi' && t.monitor).map(t => ({ id: t.id, ch: t.inCh ?? 0, dev: trackDev(t), trim: t.monTrim || 0 }));
  try { if (list.length) { await engine.init(); engine.mx = MX(); engine.setProject(MX()); } await engine.setMonitors(list); if (!list.length) engine.closeInput(); meters(); renderHeads(); }
  catch (e) { MX().tracks.forEach(t => t.monitor = false); renderHeads(); toast(e.name === 'NotAllowedError' ? 'Pan may not use the audio input. Allow it in the address bar (lock icon) and try again.' : 'Could not open the input: ' + e.message, 'warn'); }
}
export function instrumentMenu(e, t) {
  const items = [];
  for (const g of INSTRUMENT_GROUPS) { items.push(null); for (const [n, i] of Object.entries(INSTRUMENTS)) if (i.group === g) items.push([n, () => setInst(t, cloneInstrument(n)), '', false, t.instrument?.name === n, i.icon, instColor(i)]); }
  const mine = Object.entries(SET.instruments || {}); if (mine.length) { items.push(null); for (const [n, i] of mine) items.push([n, () => setInst(t, JSON.parse(JSON.stringify({ ...i, name: n }))), '', false, false, i.icon || 'star', instColor(i)]); }
  for (const [id, pi] of Object.entries(window.panPlugins?.instruments || {})) items.push([pi.name, () => setInst(t, { type: 'plugin', id, name: pi.name, p: {} }), '', false, false, pi.icon || 'puzzle', instColor({ type: 'plugin' })]);
  items.push(null, ...vstInstItems(t, (p) => { setVstInst(t, p); render(); }));
  if (t.vst?.inst) items.push([`Use Pan's instrument instead of ${t.vst.inst.name}`, () => { setVstInst(t, null); render(); }, '', false, false, 'undo-2'], [`Open ${t.vst.inst.name}'s window`, () => openEditor(t, t.vst.inst), '', false, false, 'app-window']);
  items.push(null, ['Edit the instrument in the MIDI workspace…', () => hooks.editInstrument?.(t.id)]);
  menu(e, items.slice(1));
}
function setInst(t, inst) { checkpoint(); const was = instColor(t.instrument); t.instrument = inst; if (!t.color || t.color === was) t.color = instColor(inst); changed('mix'); render(); }
const totalWidth = () => Math.max(($('#mxMain')?.clientWidth || 1200) - 210, (Math.max(projectEnd(MX()), MX().loop?.b || 0) + 60) * pps());
function renderLanes() {
  const mx = MX(), el = $('#mxRight'), W = totalWidth(), bar = spb() * (mx.sig || 4) * pps(), beat = spb() * pps();
  el.style.width = W + 'px';
  el.style.setProperty('--bar', bar + 'px'); el.style.setProperty('--beat', beat + 'px');
  el.innerHTML = `<div class="mx-ruler" id="mxRuler" data-doc="cycle" title="Top half: drag to set the cycle (loop) region, click the yellow bar to switch it on or off · bottom half: click or drag to move the playhead"><div class="cyczone"></div><canvas id="mxRulerC"></canvas><div class="cyc ${mx.loop?.on ? 'on' : ''}" id="mxCyc"></div></div>` +
    mx.tracks.map(t => `<div class="mx-lane ${isSelTrack(t.id) ? 'sel' : ''}" data-id="${t.id}" style="--c:${t.color}">${t.clips.map(c => clipHtml(t, c)).join('')}${xfadeMarks(t)}</div>`).join('') +
    `<div class="mx-newlane" id="mxNewLane">drop sounds here for a new track</div><div class="mx-ph" id="mxPh"><i class="phh" title="Drag the playhead"></i></div>`;
  $$('.clip', el).forEach(drawClip); drawRuler(); drawCycle();
  if (autoOn()) mx.tracks.forEach(drawAutoLane);
}
function refreshVstUi() { if (!root || !P.doc) return; renderHeads(); renderStrips(); const t = trackOf(sel.track); if (t && $('#insVst')) { $('#insVst').innerHTML = vstHtml(t); wireVst($('#insVst'), t, refreshVstUi); } }
// ================================================================ automation (Advanced view, A)
const autoOn = () => adv() && !!MX().autoView;
const autoKey = (t) => t.auto?.view || 'vol';
export function toggleAuto() { if (!adv()) return toast('Automation is in the Advanced view'); MX().autoView = !MX().autoView; renderBar(); renderHeads(); renderLanes(); }
const AUTO_PAD = 16;
function autoGeom(tg) { const h = TH() - 4, top = AUTO_PAD, bot = h - 5; return { h, y: (v) => bot - (Math.max(tg.min, Math.min(tg.max, v)) - tg.min) / (tg.max - tg.min) * (bot - top), v: (y) => tg.min + (bot - Math.max(top, Math.min(bot, y))) / (bot - top) * (tg.max - tg.min) }; }
function drawAutoLane(t) {
  const lane = $(`.mx-lane[data-id="${t.id}"]`); if (!lane) return; lane.querySelector('.autosvg')?.remove();
  const tg = targetOf(t, autoKey(t)); if (!tg) return; const l = laneOf(t, tg.key), G = autoGeom(tg), W = parseFloat($('#mxRight').style.width) || 2000, P2 = pps();
  const pts = l?.pts || [], on = l?.on !== false;
  const line = pts.length ? [[0, pts[0][1]], ...pts, [W / P2, pts[pts.length - 1][1]]].map(([x, v]) => `${(x * P2).toFixed(1)},${G.y(v).toFixed(1)}`).join(' ') : `0,${G.y(tg.def)} ${W},${G.y(tg.def)}`;
  lane.insertAdjacentHTML('beforeend', `<svg class="autosvg ${pts.length ? '' : 'empty'} ${on ? '' : 'off'}" data-id="${t.id}" width="${W}" height="${G.h}"><polyline points="${line}"/>${pts.map(([x, v], i) => `<circle cx="${(x * P2).toFixed(1)}" cy="${G.y(v).toFixed(1)}" r="4" data-i="${i}"><title>${fmtVal(tg, v)}</title></circle>`).join('')}<text x="6" y="12">${esc(tg.label)}${pts.length ? '' : ' · click to add a point'}${on ? '' : ' (off)'}</text></svg>`);
}
function autoDown(e, svg) {
  const t = trackOf(svg.dataset.id), tg = targetOf(t, autoKey(t)); if (!tg) return; e.stopPropagation(); e.preventDefault();
  const G = autoGeom(tg), r = svg.getBoundingClientRect(), P2 = pps(), tAt = (cx) => Math.max(0, (cx - r.left) / P2), vAt = (cy) => { const v = G.v(cy - r.top); return Math.round(v / tg.step) * tg.step; };
  t.auto ||= { lanes: [] }; let l = laneOf(t, tg.key); checkpoint();
  if (!l) { l = { target: tg.key, on: true, pts: [] }; t.auto.lanes.push(l); }
  const hit = e.target.closest('circle'); let i;
  if (hit) {
    i = +hit.dataset.i;
    if (e.altKey || e.detail >= 2) { l.pts.splice(i, 1); finishAuto(t); return; }      // Alt+click or double-click: delete the point
  } else {
    const time = snap(tAt(e.clientX), e), v = l.pts.length && e.shiftKey ? autoAt(l, time) : vAt(e.clientY);
    l.pts.push([time, v]); l.pts.sort((a, b) => a[0] - b[0]); i = l.pts.findIndex(p => p[0] === time && p[1] === v);
  }
  const tip = document.createElement('div'); tip.className = 'velTip'; document.body.appendChild(tip);       // the lane is redrawn while dragging, so listen on the window
  const p = l.pts[i], t0 = p[0];
  const mv = (ev) => {
    const vert = ev.shiftKey && hit; p[0] = vert ? t0 : snap(tAt(ev.clientX), ev); p[1] = vAt(ev.clientY);
    l.pts.sort((a, b) => a[0] - b[0]); tip.textContent = fmtVal(tg, p[1]); tip.style.left = ev.clientX + 14 + 'px'; tip.style.top = ev.clientY - 10 + 'px'; drawAutoLane(t);
    engine.update();
  };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); tip.remove(); finishAuto(t); };
  mv(e); addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
function finishAuto(t) { for (const l of t.auto?.lanes || []) l.pts = l.pts.filter((p, k, a) => !(k && Math.abs(p[0] - a[k - 1][0]) < 1e-4 && p[1] === a[k - 1][1])); markDirty(); engine.update(); drawAutoLane(t); renderHeads(); }
function autoMenu(e, svg) {
  const t = trackOf(svg.dataset.id), tg = targetOf(t, autoKey(t)), l = laneOf(t, tg?.key), hit = e.target.closest('circle'), set = (f) => { checkpoint(); f(); finishAuto(t); };
  const sec = (e.clientX - svg.getBoundingClientRect().left) / pps();
  menu(e, [['Delete point', () => set(() => l.pts.splice(+hit.dataset.i, 1)), 'Alt+click', !hit, false, 'x'],
    ['Add a point here (keep the line)', () => set(() => { t.auto ||= { lanes: [] }; let L = laneOf(t, tg.key); if (!L) { L = { target: tg.key, on: true, pts: [] }; t.auto.lanes.push(L); } L.pts.push([sec, L.pts.length ? autoAt(L, sec) : tg.def]); L.pts.sort((a, b) => a[0] - b[0]); }), 'Shift+click', false, false, 'plus'],
    [l?.on === false ? 'Turn this automation on' : 'Turn this automation off (keep the points)', () => set(() => { l.on = l.on === false; }), '', !l?.pts?.length, false, 'power'],
    ['Clear this automation', () => set(() => { l.pts = []; }), '', !l?.pts?.length, false, 'trash-2'], null,
    ['Clear all automation on this track', () => set(() => { if (t.auto) t.auto.lanes = []; }), '', !t.auto?.lanes?.some(x => x.pts.length), false, 'trash']]);
}
function clipHtml(t, c) {
  if (t.type === 'midi') { const m = midiOf(c.midi);
    return `<div class="clip midi ${sel.clips.has(c.id) ? 'sel' : ''} ${c.mute ? 'muted' : ''} ${m ? '' : 'missing'}" data-id="${c.id}" data-doc="midi-clips" style="left:${c.start * pps()}px;width:${c.len * pps()}px"><canvas></canvas><span class="cn">${c.loop ? '⟳ ' : ''}${esc(m?.name || 'MIDI')}</span><i class="lz" title="Loop: drag right to repeat this part (like Logic's loop corner)"></i></div>`; }
  const a = assetOf(c.asset), w = c.len * pps();
  return `<div class="clip ${sel.clips.has(c.id) ? 'sel' : ''} ${c.mute ? 'muted' : ''} ${a ? '' : 'missing'}" data-id="${c.id}" data-doc="editing" style="left:${c.start * pps()}px;width:${w}px">
    <canvas></canvas><span class="cn">${c.follow ? '♩ ' : ''}${c.reverse ? '⇆ ' : ''}${esc(c.name || a?.name || 'clip')}${(c.rate || 1) !== 1 ? ` <em>${(+c.rate).toFixed(2)}×</em>` : ''}${c.gain ? ` <em>${c.gain > 0 ? '+' : ''}${(+c.gain).toFixed(1)} dB</em>` : ''}</span>
    <i class="fh fi" title="Drag to fade in" style="left:${(c.fadeIn || 0) * pps()}px"></i><i class="fh fo" title="Drag to fade out" style="right:${(c.fadeOut || 0) * pps()}px"></i><i class="lz" title="Loop: drag right to repeat this clip (like Logic's loop corner)"></i></div>${loopGhost(t, c)}`;
}
/** the repeats of a looped audio clip, drawn after it like Logic's ghost regions */
function loopGhost(t, c) {
  if (!(c.loopLen > c.len + 0.005)) return '';
  return `<div class="loopx ${c.mute ? 'muted' : ''}" data-for="${c.id}" title="Repeats of ${esc(c.name || assetOf(c.asset)?.name || 'clip')} - drag the clip's loop corner to change, right-click the clip ▸ Stop looping to remove" style="left:${(c.start + c.len) * pps()}px;width:${(c.loopLen - c.len) * pps()}px;--rep:${Math.max(2, c.len * pps())}px"><span>⟳</span></div>`;
}
/** crossfade marks: an X where one clip fades out while the next fades in */
function xfadeMarks(t) {
  if (t.type === 'midi') return '';
  const cs = t.clips.filter(c => !c.mute).sort((a, b) => a.start - b.start); let out = '';
  for (let i = 0; i + 1 < cs.length; i++) { const a = cs[i], b = cs[i + 1], ae = clipEnd(a);
    if (b.start > ae + 0.005 || !(a.fadeOut > 0) || !(b.fadeIn > 0)) continue;
    const x0 = Math.min(b.start, ae - a.fadeOut), x1 = Math.max(ae, b.start + b.fadeIn), mid = (x0 + x1) / 2 * pps(), w = Math.max(14, (x1 - x0) * pps());
    out += `<div class="xfade" style="left:${mid - w / 2}px;width:${w}px" title="Crossfade ${Math.round((x1 - x0) * 1000)} ms"><svg viewBox="0 0 10 10" preserveAspectRatio="none"><path d="M0 1 L10 9 M0 9 L10 1"/></svg></div>`; }
  return out;
}
function drawClip(div) {
  const r = clipRef(div.dataset.id); if (!r) return; const { t, c } = r, a = assetOf(c.asset), cv = $('canvas', div);
  if (t.type === 'midi') { const m = midiOf(c.midi), w = Math.max(1, Math.min(8192, Math.round(c.len * pps()))), h = TH() - 4; cv.width = w; cv.height = h; const g = cv.getContext('2d'); if (!m?.notes.length) return;
    const lo = Math.min(...m.notes.map(n => n.p)), hi = Math.max(...m.notes.map(n => n.p)), rng = Math.max(12, hi - lo + 1), sp = spb(), loopLen = (m.beats || 4) * sp; g.fillStyle = t.color;
    const reps = c.loop ? Math.ceil((c.len + (c.offset || 0)) / loopLen) : 1;
    if (c.loop) { g.save(); g.fillStyle = '#fff'; g.globalAlpha = 0.35; for (let k = 1; k < reps; k++) { const x = (k * loopLen - (c.offset || 0)) / c.len * w; if (x > 0 && x < w) g.fillRect(Math.round(x), 0, 1, h); } g.restore(); g.fillStyle = t.color; }
    for (let k = 0; k < reps; k++) for (const n of m.notes) { const x = ((k * loopLen + n.t * sp) - (c.offset || 0)) / c.len * w; if (x > w || x < -50) continue; const y = 16 + (1 - (n.p - lo + 0.5) / rng) * (h - 20); g.fillRect(x, y - 1.5, Math.max(2, n.d * sp / c.len * w - 1), 3); }
    return; }
  const w = Math.max(1, Math.min(8192, Math.round(c.len * pps()))), h = TH() - 4; cv.width = w; cv.height = h; cv.style.width = '100%';
  const g = cv.getContext('2d'); g.clearRect(0, 0, w, h); if (!a) return;
  const pk = a.peaks, perSec = 44100 / pk.spp, n = pk.data.length / 2, mid = h / 2 + 6, amp = (h - 18) / 2 * Math.min(4, dbg(c.gain || 0));
  g.fillStyle = t.color; g.globalAlpha = 0.85;
  for (let x = 0; x < w; x++) {
    let t0 = c.offset + (x / w) * c.len * (c.rate || 1), t1 = c.offset + ((x + 1) / w) * c.len * (c.rate || 1);
    if (c.reverse) { const d = a.duration; [t0, t1] = [d - t1, d - t0]; }
    let i0 = Math.max(0, Math.floor(t0 * perSec)), i1 = Math.min(n, Math.max(i0 + 1, Math.ceil(t1 * perSec))), mn = 0, mx = 0;
    for (let i = i0; i < i1; i++) { if (pk.data[2 * i] < mn) mn = pk.data[2 * i]; if (pk.data[2 * i + 1] > mx) mx = pk.data[2 * i + 1]; }
    const env = Math.min(1, c.fadeIn ? (x / w * c.len) / c.fadeIn : 1, c.fadeOut ? ((1 - x / w) * c.len) / c.fadeOut : 1);
    g.fillRect(x, mid - mx * amp * env, 1, Math.max(1, (mx - mn) * amp * env));
  }
  g.globalAlpha = 0.35; g.fillStyle = '#000';
  const fi = (c.fadeIn || 0) / c.len * w, fo = (c.fadeOut || 0) / c.len * w;
  if (fi > 0) { g.beginPath(); g.moveTo(0, 14); g.lineTo(fi, 14); g.lineTo(0, h); g.fill(); }
  if (fo > 0) { g.beginPath(); g.moveTo(w, 14); g.lineTo(w - fo, 14); g.lineTo(w, h); g.fill(); }
  g.globalAlpha = 0.9; g.strokeStyle = '#fff'; g.lineWidth = 1.5;          // the fade line itself, so even short fades show
  if (fi > 0) { g.beginPath(); g.moveTo(0, h); g.lineTo(Math.max(3, fi), 14); g.stroke(); }
  if (fo > 0) { g.beginPath(); g.moveTo(w, h); g.lineTo(w - Math.max(3, fo), 14); g.stroke(); }
}
function drawRuler() {
  const c = $('#mxRulerC'), main = $('#mxMain'); if (!c || !main) return;
  const vw = main.clientWidth - 210, x0 = main.scrollLeft, dpr = devicePixelRatio || 1;
  c.style.left = x0 + 'px'; c.style.width = vw + 'px'; c.width = Math.round(vw * dpr); c.height = Math.round(RULER * dpr);
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, vw, RULER);
  const css = getComputedStyle(document.documentElement), mx = MX(), beatPx = spb() * pps(), sig = mx.sig || 4;
  g.fillStyle = css.getPropertyValue('--muted'); g.strokeStyle = css.getPropertyValue('--border'); g.font = '11px ' + css.getPropertyValue('--font');
  let every = 1; while (beatPx * sig * every < 60) every *= 2;
  const first = Math.floor(x0 / beatPx), last = Math.ceil((x0 + vw) / beatPx);
  for (let b = first; b <= last; b++) {
    const x = b * beatPx - x0, isBar = b % sig === 0, barNo = b / sig;
    if (isBar && barNo % every === 0) { g.fillRect(x, 10, 1, RULER - 10); g.fillText(String(barNo + 1), x + 3, 12); }
    else if (beatPx > 8) { g.globalAlpha = 0.5; g.fillRect(x, RULER - 7, 1, 7); g.globalAlpha = 1; }
  }
}
function drawCycle() { const c = $('#mxCyc'), L = MX().loop; if (!c || !L) return; c.style.left = L.a * pps() + 'px'; c.style.width = Math.max(2, (L.b - L.a) * pps()) + 'px'; c.classList.toggle('on', !!L.on); }
function drawPlayhead(pos) { const ph = $('#mxPh'); if (ph) ph.style.left = pos * pps() + 'px'; }
function follow(pos) {
  const main = $('#mxMain'); if (!main || !engine.playing) return; const x = pos * pps(), vw = main.clientWidth - 210;
  if (x > main.scrollLeft + vw - 40 || x < main.scrollLeft) main.scrollLeft = Math.max(0, x - 40);
}
function drawPos(pos) {
  const b = $('#mxPos'); if (!b) return;
  if (timeFmt === 'time') { b.textContent = `${Math.floor(pos / 60)}:${(pos % 60).toFixed(2).padStart(5, '0')}`; return; }
  const beats = pos / spb(), sig = MX().sig || 4; b.textContent = `${Math.floor(beats / sig) + 1}.${Math.floor(beats % sig) + 1}.${Math.floor((beats % 1) * 4) + 1}`;
}

// ================================================================ channel strips
function renderStrips() {
  const el = $('#mxStripsBox'); if (!el || !SET.mixer_strips) return; const mx = MX();
  const strip = (t, master, bus = false) => `<div class="strip ${master ? 'master' : ''} ${bus ? 'bus' : ''} ${(master ? sel.master : bus ? sel.bus === t.id : isSelTrack(t.id)) ? 'sel' : ''}" data-id="${master ? 'master' : t.id}" data-kind="${master ? 'master' : bus ? 'bus' : 'track'}" style="--c:${master ? 'var(--acc)' : t.color || '#8a8ff0'}">
    <div class="sname" title="${master ? 'Master: everything goes through here' : (bus ? 'Bus (aux): ' : '') + esc(t.name)}">${master ? 'Master' : (bus ? ic('git-merge', 11) + ' ' : '') + esc(t.name)}</div>
    <div class="slots" title="Effects on this channel - click one to edit it, + to add one">${!master && !bus ? [t.type === 'midi' ? t.vst?.inst : null, ...(t.vst?.fx || [])].filter(Boolean).map(v => `<i class="vst ${v.on === false ? 'off' : ''}" data-vstslot="${v.id}" title="VST3: ${esc(v.name)} (double-click: open its window)">${esc(v.name)}</i>`).join('') : ''}${(t.fx || []).slice(0, 5).map((f, i) => `<i class="${f.on === false ? 'off' : ''}" data-slot="${i}">${FX[f.type]?.label || f.type}</i>`).join('')}${(t.fx || []).length > 5 ? `<i>+${t.fx.length - 5}</i>` : ''}<i class="addfx" data-addfx title="Add an effect to this channel">+ effect</i></div>
    ${!master && !bus && (t.sends || []).length ? `<div class="ssends">${t.sends.map(x => `<i title="Send to ${esc(busName(x.bus))}">${esc(busName(x.bus))} ${(+(x.level ?? -8)).toFixed(0)}</i>`).join('')}</div>` : ''}
    <input type="range" class="pan" data-a="pan" min="-1" max="1" step="0.01" value="${t.pan || 0}" title="Pan: left / right (double-click: centre)">
    <div class="fz"><input type="range" class="vfader" data-a="vol" min="-60" max="12" step="0.5" value="${t.vol}" title="Volume (double-click: 0 dB)"><canvas class="smeter" id="sm_${master ? 'master' : t.id}" width="10" height="150"></canvas></div>
    <div class="db">${t.vol > -60 ? (t.vol > 0 ? '+' : '') + (+t.vol).toFixed(1) : '-∞'} dB</div>
    ${master ? '' : `<div class="row" style="justify-content:center;margin:2px 0"><button data-a="mute" class="ms ${t.mute ? 'on m' : ''}">M</button><button data-a="solo" class="ms ${t.solo ? 'on s' : ''}">S</button></div>`}</div>`;
  el.innerHTML = mx.tracks.map(t => strip(t, false)).join('') + (mx.buses || []).map(b => strip(b, false, true)).join('') + `<button class="strip addbus" id="mxAddBus" title="Add a bus (aux channel) for a shared reverb, echo or group">${ic('plus', 16)}<span>Bus</span></button>` + '<span class="spacer"></span>' + strip(mx.master, true);
  $('#mxAddBus', el).onclick = () => { checkpoint(); const b = newBus(); changed('struct'); selectBus(b.id); renderStrips(); };
  $$('.strip[data-kind]', el).forEach(s => {
    const id = s.dataset.id, kind = s.dataset.kind, t = kind === 'master' ? mx.master : kind === 'bus' ? mx.buses.find(b => b.id === id) : trackOf(id);
    const pick = () => kind === 'master' ? selectMaster() : kind === 'bus' ? selectBus(id) : selectTrack(id);
    s.onmousedown = (e) => { if (e.target.closest('input,button,.addfx,[data-slot],[data-vstslot]')) return; pick(); };
    s.oncontextmenu = (e) => { e.preventDefault(); pick(); menu(e, [...fxItems(kind === 'track' && isSelTrack(id) ? selTracks() : [t]), ...(kind === 'track' ? [null, ['Add a send to a bus…', () => addSend([t]), '', false, false, 'git-branch']] : [])]); };
    $('[data-addfx]', s).onclick = (e) => { pick(); addFxMenu(e.currentTarget, t); };
    $$('[data-vstslot]', s).forEach(x => { const t = trackOf(s.dataset.id), v = [t?.vst?.inst, ...(t?.vst?.fx || [])].find(k => k?.id === x.dataset.vstslot); x.onclick = () => pick(); x.ondblclick = () => v && openEditor(t, v); });
    $$('[data-slot]', s).forEach(x => x.onclick = async () => { pick(); if (!adv()) { await setSetting('advanced', true); render(); } $$('#insChain .fxcard')[+x.dataset.slot]?.scrollIntoView({ block: 'center' }); });
    const v = $('[data-a=vol]', s), p = $('[data-a=pan]', s); let st = false;
    v.oninput = () => { if (!st) { checkpoint(); st = true; } t.vol = +v.value; $('.db', s).textContent = (t.vol > -60 ? (t.vol > 0 ? '+' : '') + t.vol.toFixed(1) : '-∞') + ' dB'; engine.update(); if (id !== 'master') { const hv = $(`.mx-head[data-id="${id}"] [data-a=vol]`); if (hv) hv.value = t.vol; } };
    v.onchange = () => { st = false; markDirty(); renderInspector(); }; v.ondblclick = () => { checkpoint(); t.vol = 0; changed('mix'); render(); };
    p.oninput = () => { if (!st) { checkpoint(); st = true; } t.pan = +p.value; engine.update(); }; p.onchange = () => { st = false; markDirty(); renderInspector(); };
    p.ondblclick = () => { checkpoint(); t.pan = 0; p.value = 0; changed('mix'); };
    $('[data-a=mute]', s) && ($('[data-a=mute]', s).onclick = () => { t.mute = !t.mute; render(); changed('mix'); });
    $('[data-a=solo]', s) && ($('[data-a=solo]', s).onclick = () => { t.solo = !t.solo; render(); changed('mix'); });
  });
}
function syncStrip(t) { const s = $(`.strip[data-id="${t.id}"]`); if (!s) return; $('[data-a=vol]', s).value = t.vol; $('.db', s).textContent = (t.vol > -60 ? (t.vol > 0 ? '+' : '') + (+t.vol).toFixed(1) : '-∞') + ' dB'; }
function toggleStrips() { setSetting('mixer_strips', !SET.mixer_strips); renderBar(); renderStrips(); }
function meters() {
  cancelAnimationFrame(raf);
  const loop = () => {
    if (!root || root.offsetParent === null) return;           // workspace hidden
    const L = engine.levels(); if (L) {
      for (const [id, v] of Object.entries(L)) {
        const db = v > 0 ? 20 * Math.log10(v) : -90, f = Math.max(0, Math.min(1, (db + 60) / 66));
        const hm = $('#hm_' + id); if (hm) { hm.style.width = (f * 100) + '%'; hm.classList.toggle('over', v >= 0.99); }
        const sm = $('#sm_' + id); if (sm) { const g = sm.getContext('2d'); g.clearRect(0, 0, 10, 150); g.fillStyle = v >= 0.99 ? '#e05040' : f > 0.85 ? '#e0b050' : getComputedStyle(document.documentElement).getPropertyValue('--acc'); g.fillRect(0, 150 * (1 - f), 10, 150 * f); }
      }
    }
    if (L) feedbackWatch(L);
    if (engine.playing || recording || MX().tracks.some(t => t.monitor)) raf = requestAnimationFrame(loop); else $$('.hmeter i').forEach(i => i.style.width = '0');
  };
  raf = requestAnimationFrame(loop);
}

// ================================================================ inspector (right panel)
export function renderInspector() {
  const el = $('#fxPanel'); if (!el || !P.doc || document.body.dataset.ws !== 'mix') return;
  const mx = MX();
  if (sel.master) {
    el.innerHTML = `<div class="sect" style="margin-top:0" data-doc="channel-strips">Master</div><div class="hint">Everything you hear goes through the master: effects here change the whole mix (a final limiter, the Pan Retro look on the whole song…).</div>
      ${volPan(mx.master)}<div id="insChain"></div>`;
    wireVolPan(el, mx.master); renderChain($('#insChain'), mx.master.fx, onChain, { title: 'Master effects', before: checkpoint }); return;
  }
  if (sel.bus) { const b = (mx.buses || []).find(x => x.id === sel.bus); if (b) return busInspector(el, b); sel.bus = null; }
  const t = trackOf(sel.track) || mx.tracks[0]; if (!t) { el.innerHTML = ''; return; } sel.track = t.id;
  const cref = [...sel.clips].map(clipRef).filter(Boolean)[0];
  let clipHtml = '';
  if (cref && cref.t.type === 'midi') {
    const c = cref.c, m = midiOf(c.midi);
    clipHtml = `<div class="sect" style="margin-top:0" data-doc="midi-clips">MIDI clip <span class="muted">${esc(m?.name || '')}</span></div>
      <label class="chk"><input type="checkbox" data-mc="loop" ${c.loop ? 'checked' : ''}> Loop: repeat the part to fill the clip (drag the clip's right edge to make it longer)</label>
      <div class="row wrap"><button data-mt="edit" class="primary" title="Open the notes in the MIDI workspace (double-click the clip)">Edit notes…</button><button data-mt="render" title="Turn this MIDI clip into audio on a new track">Bounce to audio</button><button data-mt="mid" title="Save the notes as a .mid file">Export .mid</button></div>`;
  } else if (cref) {
    const c = cref.c, a = assetOf(c.asset);
    clipHtml = `<div class="sect" style="margin-top:0" data-doc="editing">Clip <span class="muted">${esc(c.name || a?.name || '')}</span></div>
      <div class="sliders">
       <label title="Volume of this clip only"><span>Clip gain</span><input type="range" data-c="gain" min="-30" max="18" step="0.5" value="${c.gain || 0}"><em>${(+(c.gain || 0)).toFixed(1)} dB</em></label>
       <label title="Fade in length"><span>Fade in</span><input type="range" data-c="fadeIn" min="0" max="${Math.min(10, c.len).toFixed(2)}" step="0.01" value="${c.fadeIn || 0}"><em>${(+(c.fadeIn || 0)).toFixed(2)} s</em></label>
       <label title="Fade out length"><span>Fade out</span><input type="range" data-c="fadeOut" min="0" max="${Math.min(10, c.len).toFixed(2)}" step="0.01" value="${c.fadeOut || 0}"><em>${(+(c.fadeOut || 0)).toFixed(2)} s</em></label>
       <label title="Speed: like a tape or a record, faster is higher and shorter, slower is lower and longer (double-click: 1×)"><span>Speed / pitch</span><input type="range" data-c="rate" min="0.25" max="4" step="0.01" value="${c.rate || 1}"><em>${(+(c.rate || 1)).toFixed(2)}×</em></label></div>
      <label class="chk"><input type="checkbox" data-c="reverse" ${c.reverse ? 'checked' : ''}> Reverse (play backwards)</label>
      <div class="row wrap"><button data-t="pitch" class="primary" data-doc="pitch-editor" title="Change the pitch of single notes, the formants (voice character) and the timing, like Melodyne">Pitch &amp; Time…</button><button data-t="qfx" title="Open this clip in Quick FX, change it and put it back">Edit in Quick FX</button><button data-t="denoise" title="Remove background noise from this clip">Noise reduction…</button><button data-t="stems" title="Split this clip into vocals, drums, bass and music on new tracks">Split stems…</button><button data-t="norm" title="Make this clip as loud as possible without clipping">Normalize</button></div>
      ${a?.meta?.license ? `<div class="hint">${esc(a.meta.license)}${a.meta.author ? ' · by ' + esc(a.meta.author) : ''}${a.meta.url ? ` · <a href="${esc(a.meta.url)}" target="_blank" rel="noopener">source</a>` : ''}</div>` : ''}`;
  }
  const simplePick = `<div class="sect sm">Sound</div><div class="looks small">${['', ...Object.keys(PRESETS).filter(n => PRESETS[n].group !== 'Looks' || !['Clean up'].includes(n))].slice(0, 30).map(n => `<button data-look="${esc(n)}" title="${esc(n ? PRESETS[n].desc : 'No effects')}" class="${(t.look || '') === n ? 'on' : ''}">${ic(n ? PRESETS[n].icon : 'ban', 18)}<b>${esc(n || 'None')}</b></button>`).join('')}</div>
    <div class="hint">Want every knob? Switch to <a data-adv>Advanced view</a>.</div>`;
  el.innerHTML = clipHtml + `<div class="sect" data-doc="tracks">Track <span class="muted" style="color:${t.color}">${esc(t.name)}</span><span class="spacer"></span><button class="ghost" data-patch title="Channel patches: save or load this track's instrument, effects and levels">Patch ▾</button></div>
    ${t.type !== 'midi' ? `<div class="inrow" data-doc="inputs"><span>Input</span><select data-indev title="The device this track records and monitors (Preferences sets the default for every track)"><option value="">Default (${esc(devName(SET.input_device || ''))})</option>${(window.panDevices || []).filter(d => d.deviceId && d.deviceId !== 'default').map(d => `<option value="${esc(d.deviceId)}" ${t.inDev === d.deviceId ? 'selected' : ''}>${esc(d.label || 'Input ' + d.deviceId.slice(0, 5))}</option>`).join('')}</select><select data-inch title="Input channel or stereo pair">${inputOptions(t)}</select></div>` : ''}
${t.type === 'midi' ? `<div class="row"><button class="instb big" data-inst data-doc="instruments">${icc(instIcon(t.instrument), instColor(t.instrument), 15)} ${esc(instName(t))} ▾</button></div>` : ''}${volPan(t)}<div id="insVst">${vstHtml(t)}</div>${adv() ? sendsHtml(t) + '<div id="insChain"></div>' : simplePick}`;
  wireVolPan(el, t); if (adv()) wireSends(el, t); wireVst($('#insVst'), t, refreshVstUi);
  if (adv()) renderChain($('#insChain'), t.fx, onChain, { title: 'Track effects', before: checkpoint });
  else { $$('[data-look]', el).forEach(b => b.onclick = () => { checkpoint(); t.fx = b.dataset.look ? clonePreset(b.dataset.look) : []; t.look = b.dataset.look; changed('mix'); renderInspector(); renderStrips(); }); $('[data-adv]', el).onclick = async () => { await setSetting('advanced', true); render(); }; }
  $('[data-inst]', el)?.addEventListener('click', (e) => instrumentMenu(e, t));
  $('[data-indev]', el)?.addEventListener('change', async (e) => { t.inDev = e.target.value; markDirty(); try { if (t.monitor || t.arm) await engine.openInput(trackDev(t)); } catch { } await updateMonitors(); renderInspector(); });
  $('[data-inch]', el)?.addEventListener('change', async (e) => { t.inCh = +e.target.value; markDirty(); await updateMonitors(); renderHeads(); });
  $('[data-patch]', el).onclick = (e) => patchMenu(e, t);
  if (cref && cref.t.type === 'midi') {
    const c = cref.c;
    $('[data-mc=loop]', el).onchange = (e) => { checkpoint(); c.loop = e.target.checked; renderLanes(); changed(); };
    $('[data-mt=edit]', el).onclick = () => hooks.editMidi?.(c.midi, cref.t.id);
    $('[data-mt=render]', el).onclick = () => bounceTrack(cref.t);
    $('[data-mt=mid]', el).onclick = () => hooks.exportMid?.(c.midi);
  } else if (cref) {
    const c = cref.c; let st = false;
    $$('[data-c]', el).forEach(i => {
      const k = i.dataset.c, em = i.nextElementSibling;
      const upd = () => { if (k === 'reverse') { checkpoint(); c.reverse = i.checked; } else { if (!st) { checkpoint(); st = true; }
        if (k === 'rate') { const end = c.start + c.len; const srcLen = c.len * (c.rate || 1); c.rate = +i.value; c.len = Math.max(MIN_LEN, Math.min(srcLen / c.rate, ((assetOf(c.asset)?.duration || 1e9) - c.offset) / c.rate)); }
        else c[k] = +i.value;
        if (em) em.textContent = k === 'gain' ? (+c[k]).toFixed(1) + ' dB' : k === 'rate' ? c.rate.toFixed(2) + '×' : (+c[k]).toFixed(2) + ' s'; }
        refreshClip(c.id); };
      i.oninput = upd; i.onchange = () => { st = false; changed(); renderLanes(); };
      i.parentElement.ondblclick = (e) => { if (e.target === i || k !== 'rate') return; checkpoint(); const srcLen = c.len * c.rate; c.rate = 1; c.len = srcLen; renderLanes(); renderInspector(); changed(); };
    });
    $('[data-t=qfx]', el).onclick = () => hooks.editClipInQfx?.(cref.t.id, c.id);
    $('[data-t=pitch]', el).onclick = () => hooks.pitchEditor?.(cref.t.id, c.id);
    $('[data-t=denoise]', el).onclick = () => clipTool(c, 'denoise');
    $('[data-t=stems]', el).onclick = () => clipTool(c, 'stems');
    $('[data-t=norm]', el).onclick = () => clipTool(c, 'norm');
  }
}
function patchMenu(e, t) {
  const mine = Object.entries(SET.patches || {}), items = [['Save this track as a patch…', async () => {
    const v = await ask('Save channel patch', [{ label: 'Name', value: t.name }], 'Save'); if (!v || !v[0].trim()) return;
    await setSetting('patches', { ...(SET.patches || {}), [v[0].trim().slice(0, 40)]: JSON.parse(JSON.stringify({ type: t.type, instrument: t.instrument || null, fx: t.fx, vol: t.vol, pan: t.pan, look: t.look || '' })) }); toast('Patch saved');
  }]];
  if (t.type === 'midi') items.push(['Save the instrument as a preset…', async () => { const v = await ask('Save instrument', [{ label: 'Name', value: instName(t) }], 'Save'); if (!v || !v[0].trim()) return; await setSetting('instruments', { ...(SET.instruments || {}), [v[0].trim().slice(0, 40)]: t.instrument }); toast('Instrument saved'); }]);
  if (mine.length) items.push(null, ...mine.map(([n, p]) => [n, () => { checkpoint(); Object.assign(t, JSON.parse(JSON.stringify({ fx: p.fx, vol: p.vol, pan: p.pan, look: p.look, ...(t.type === 'midi' && p.instrument ? { instrument: p.instrument } : {}) }))); changed('mix'); render(); }, '', false, false, 'star']),
    null, ['Delete a patch…', async () => { const v = await ask('Delete patch', [{ type: 'select', label: 'Patch', value: mine[0][0], options: mine.map(([n]) => n) }], 'Delete'); if (!v) return; const x = { ...SET.patches }; delete x[v[0]]; await setSetting('patches', x); }]);
  menu(e, items);
}
const volPan = (t) => `<div class="sliders"><label title="Channel volume (double-click: 0 dB)"><span>Volume</span><input type="range" data-v="vol" min="-60" max="12" step="0.5" value="${t.vol}"><em>${(+t.vol).toFixed(1)} dB</em></label>
  <label title="Left / right (double-click: centre)"><span>Pan</span><input type="range" data-v="pan" min="-1" max="1" step="0.01" value="${t.pan || 0}"><em>${panTxt(t.pan)}</em></label></div>`;
const panTxt = (p) => !p ? 'C' : p < 0 ? 'L' + Math.round(-p * 100) : 'R' + Math.round(p * 100);
function wireVolPan(el, t) {
  let st = false;
  $$('[data-v]', el).forEach(i => { const k = i.dataset.v, em = i.nextElementSibling;
    i.oninput = () => { if (!st) { checkpoint(); st = true; } t[k] = +i.value; em.textContent = k === 'vol' ? t.vol.toFixed(1) + ' dB' : panTxt(t.pan); engine.update(); if (t.id) { syncStrip(t); const hv = $(`.mx-head[data-id="${t.id}"] [data-a=vol]`); if (hv) hv.value = t.vol; } };
    i.onchange = () => { st = false; markDirty(); renderStrips(); };
    i.parentElement.ondblclick = (e) => { if (e.target === i) return; checkpoint(); t[k] = 0; i.value = 0; em.textContent = k === 'vol' ? '0.0 dB' : 'C'; changed('mix'); renderStrips(); };
  });
}
function onChain(structural, commit) { engine.update(); if (commit) markDirty(); if (structural) renderStrips(); }
function refreshClip(id) { const d = $(`.clip[data-id="${id}"]`), r = clipRef(id); if (!d || !r) return; $(`.loopx[data-for="${id}"]`)?.remove(); d.outerHTML = clipHtml(r.t, r.c); drawClip($(`.clip[data-id="${id}"]`)); refreshXfades(r.t); }
function refreshXfades(t) { const lane = $(`.mx-lane[data-id="${t.id}"]`); if (!lane) return; $$('.xfade', lane).forEach(x => x.remove()); lane.insertAdjacentHTML('beforeend', xfadeMarks(t)); }

// ================================================================ selection & edits
function selectTrack(id, keepSet = false) { sel.master = false; sel.bus = null; if (!keepSet) sel.tracks = new Set([id]); sel.track = id; $$('.mx-head').forEach(h => h.classList.toggle('sel', isSelTrack(h.dataset.id))); $$('.mx-lane').forEach(h => h.classList.toggle('sel', isSelTrack(h.dataset.id))); renderStrips(); renderInspector(); }
function selectMaster() { sel.master = true; sel.bus = null; sel.tracks.clear(); sel.clips.clear(); renderHeads(); renderLanes(); renderStrips(); renderInspector(); }
function selectClips(ids, add = false) { sel.focus = 'clips'; if (!add) sel.clips.clear(); ids.forEach(id => sel.clips.add(id)); $$('.clip').forEach(c => c.classList.toggle('sel', sel.clips.has(c.dataset.id))); renderInspector(); }
export function addTrack(name, at = null) {
  checkpoint(); const mx = MX(), t = newTrack(name || `Audio ${mx.tracks.length + 1}`, mx.tracks.length);
  if (at === null) mx.tracks.push(t); else mx.tracks.splice(at, 0, t);
  sel.track = t.id; sel.master = false; changed('struct'); render(); return t;
}
async function renameTrack(t) { const v = await ask('Rename track', [{ label: 'Name', value: t.name }], 'Rename'); if (!v || !v[0].trim()) return; checkpoint(); t.name = v[0].trim().slice(0, 40); render(); }
function trackMenu(e, t) {
  const mx = MX(), i = mx.tracks.indexOf(t), targets = isSelTrack(t.id) ? selTracks() : [t], many = targets.length > 1, n = targets.length;
  menu(e, [['Rename…', () => renameTrack(t), '', many, false, 'pencil'], ['Colour…', () => colorMenu(e, t), '', false, false, 'palette'],
    [many ? 'Copy tracks' : 'Copy track', () => copySel(), 'Ctrl+C', false, false, 'clipboard-copy'], [clipboard?.kind === 'tracks' ? `Paste track${clipboard.tracks.length === 1 ? '' : 's'} below` : 'Paste', () => pasteSel(), 'Ctrl+V', !clipboard, false, 'clipboard-paste'],
    ['Duplicate track', () => { checkpoint(); const c = JSON.parse(JSON.stringify(t)); c.id = newId('t'); c.name += ' copy'; c.clips.forEach(x => x.id = newId('c')); mx.tracks.splice(i + 1, 0, c); changed('struct'); render(); }, '', many, false, 'copy'],
    ['Move up', () => { if (i < 1) return; checkpoint(); mx.tracks.splice(i - 1, 0, mx.tracks.splice(i, 1)[0]); changed('struct'); render(); }, '', i < 1 || many, false, 'arrow-up'],
    ['Move down', () => { if (i >= mx.tracks.length - 1) return; checkpoint(); mx.tracks.splice(i + 1, 0, mx.tracks.splice(i, 1)[0]); changed('struct'); render(); }, '', i >= mx.tracks.length - 1 || many, false, 'arrow-down'], null,
    ...fxItems(targets), ['Add a send to a bus…', () => addSend(targets), '', false, false, 'git-branch'], null,
    ...(adv() ? [['Apply crossfades between all clips…', () => crossfadeTracks(targets), '', targets.every(x => x.type === 'midi'), false, 'blend'], ['Strip silence on the whole track…', () => stripSilence(targets), '', targets.every(x => x.type === 'midi'), false, 'scissors-line-dashed'],
      ['Normalize region gain of every clip', () => normalizeGain(targets), '', targets.every(x => x.type === 'midi'), false, 'chevrons-up'], ['Show automation', () => { if (!autoOn()) toggleAuto(); }, 'A', autoOn(), false, 'spline'], null] : []),
    ['Bounce track (with its effects) to a new track', () => bounceTrack(t), '', many, false, 'file-audio'], ['Export track…', () => hooks.exportTrack?.(t), '', many, false, 'download'],
    [many ? `Add the ${n} selected tracks to the kit (bounced)` : 'Add track to kit (bounced)…', async () => { for (const x of targets) await hooks.trackToKit?.(x, many); }, '', false, false, 'package-plus'], null,
    [many ? `Delete ${n} tracks` : 'Delete track', () => deleteTracks(targets), 'Del', false, false, 'trash-2']]);
}
function clipMenu(e, c, t) {
  const audio = t.type !== 'midi';
  menu(e, [['Split at playhead', splitAtPlayhead, 'Ctrl+T', false, false, 'scissors'], ['Duplicate', duplicateSel, 'Ctrl+D', false, false, 'copy'], ['Rename…', async () => { const v = await ask('Rename clip', [{ label: 'Name', value: c.name || '' }]); if (v) { checkpoint(); c.name = v[0]; renderLanes(); } }, '', false, false, 'pencil'],
    [c.mute ? 'Unmute clip' : 'Mute clip', () => { checkpoint(); for (const r of [...sel.clips].map(clipRef).filter(Boolean)) r.c.mute = !c.mute; renderLanes(); changed(); }, '', false, false, 'volume-x'],
    ['Reverse', () => { checkpoint(); c.reverse = !c.reverse; renderLanes(); changed(); }, '', !audio, false, 'arrow-left-right'],
    ['Copy', () => copySel(), 'Ctrl+C', false, false, 'clipboard-copy'], ['Loop to the end of the cycle / song', () => loopTo(c, t), '', false, false, 'repeat'], ['Stop looping', () => { checkpoint(); if (audio) delete c.loopLen; else { c.loop = false; const m = midiOf(c.midi); if (m) c.len = Math.min(c.len, (m.beats || 4) * spb() - (c.offset || 0)); } renderLanes(); changed(); }, '', audio ? !(c.loopLen > c.len) : !c.loop, false, 'repeat-1'], null,
    ['Follow the project tempo (time stretch)…', () => retimeClip(c), '', !audio, !!c.follow, 'timer'], ['Pitch correction…', () => hooks.pitchCorrect?.(t.id, c.id), '', !audio, false, 'audio-lines'], null,
    ['Edit in Quick FX…', () => hooks.editClipInQfx?.(t.id, c.id)], ['Noise reduction…', () => clipTool(c, 'denoise')], ['Split into stems…', () => clipTool(c, 'stems')], ['Normalize (new audio file)', () => clipTool(c, 'norm')], null,
    ['Normalize region gain', () => normalizeGain(), '', !audio, false, 'chevrons-up'], ['Strip silence…', () => stripSilence(), '', !audio, false, 'scissors-line-dashed'], ['Crossfade with the next clip', () => crossfadeTracks([t], c), '', !audio, false, 'blend'], null,
    ['Export clip…', () => hooks.exportClip?.(t, c)], ['Delete', deleteSel, 'Del']]);
}
export function splitAtPlayhead() {
  const T = engine.position(), mx = MX();
  let targets = [...sel.clips].map(clipRef).filter(Boolean);
  if (!targets.length) targets = mx.tracks.filter(t => !sel.track || t.id === sel.track).flatMap(t => t.clips.map(c => ({ t, c })));
  targets = targets.filter(({ c }) => c.start + MIN_LEN < T && T < clipEnd(c) - MIN_LEN);
  if (!targets.length) return toast('Put the playhead over a clip to split it (click the ruler)');
  checkpoint();
  for (const { t, c } of targets) {
    const k = T - c.start, b = { ...c, id: newId('c'), start: T, len: c.len - k, fadeIn: 0 };
    b.offset = c.offset + k * (c.rate || 1);              // reversed clips play the reversed audio forwards, so this works for them too
    c.len = k; c.fadeOut = 0; t.clips.push(b); sel.clips.add(b.id);
  }
  renderLanes(); renderInspector(); changed();
}
function deleteSel() { if (!sel.clips.size) return; checkpoint(); for (const t of MX().tracks) t.clips = t.clips.filter(c => !sel.clips.has(c.id)); sel.clips.clear(); renderLanes(); renderInspector(); changed(); }
function duplicateSel() {
  const refs = [...sel.clips].map(clipRef).filter(Boolean); if (!refs.length) return; checkpoint();
  const span = Math.max(...refs.map(r => clipEnd(r.c))) - Math.min(...refs.map(r => r.c.start)); const ids = [];
  for (const { t, c } of refs) { const n = { ...c, id: newId('c'), start: c.start + span }; t.clips.push(n); ids.push(n.id); }
  selectClips(ids); renderLanes(); changed();
}
async function clipTool(c, tool) {
  const a = assetOf(c.asset); if (!a) return;
  // the part of the source the clip plays
  const src = sliceBuf(c.reverse ? a.rev() : a.buffer, c.offset, c.offset + c.len * (c.rate || 1));
  if (tool === 'norm') { checkpoint(); const id = addBufferAsset(normBuf(src, -1), a.name + ' (normalized)', a.meta); Object.assign(c, { asset: id, offset: 0, reverse: false }); renderLanes(); changed(); return; }
  if (tool === 'denoise') { const out = await denoise(src); if (!out) return; checkpoint(); const id = addBufferAsset(out, a.name + ' (clean)', a.meta); Object.assign(c, { asset: id, offset: 0, reverse: false }); renderLanes(); changed(); toast('Noise reduced. Ctrl+Z to undo.'); return; }
  if (tool === 'stems') {
    const stems = await splitStems(src); if (!stems) return;
    const r = await stemsResult(stems, [['tracks', 'Put the chosen stems on new tracks', true]]); if (!r) return;
    checkpoint(); const ref = clipRef(c.id), mx = MX(); let at = mx.tracks.indexOf(ref.t) + 1;
    for (const k of r.keep) { const lbl = STEMS.find(s => s[0] === k)[1].split(' ')[0]; const t = newTrack(`${ref.t.name} ${lbl}`, mx.tracks.length); const id = addBufferAsset(stems[k], `${a.name} - ${lbl}`, a.meta);
      t.clips.push({ id: newId('c'), asset: id, start: c.start, offset: 0, len: Math.min(c.len, stems[k].duration / (c.rate || 1)), gain: c.gain || 0, fadeIn: c.fadeIn, fadeOut: c.fadeOut, rate: c.rate || 1, name: lbl }); mx.tracks.splice(at++, 0, t); }
    ref.t.mute = true; changed('struct'); render(); toast('Stems added under the track. The original track is muted.');
  }
}
async function stretchClip(c, factor) {
  const a = assetOf(c.asset); if (!a || Math.abs(factor - 1) < 0.005) { renderLanes(); return; }
  const src = c.edit?.src || { asset: c.asset, offset: c.offset, len: c.len * (c.rate || 1), reverse: !!c.reverse };
  const sa = assetOf(src.asset), part = sliceBuf(src.reverse ? sa.rev() : sa.buffer, src.offset, src.offset + src.len);
  const stretch = (c.edit?.stretch || (c.len / src.len)) * factor;
  try {
    const out = await dsp('vocode', part, { stretch, semis: c.edit?.semis || 0, formant: c.edit?.formant || 0, keepFormants: true, ratio: c.edit?.ratio || null }, 'Stretching (pitch stays the same)');
    const buf = new AudioBuffer({ numberOfChannels: out.length, length: out[0].length, sampleRate: 44100 }); out.forEach((d, i) => buf.copyToChannel(d, i));
    checkpoint(); const id = addBufferAsset(buf, a.name.replace(/ \(stretch.*$/, '') + ` (stretch ${Math.round(stretch * 100)}%)`, a.meta);
    Object.assign(c, { asset: id, offset: 0, len: buf.duration, rate: 1, reverse: false, edit: { ...(c.edit || {}), src, stretch } }); renderLanes(); renderInspector(); changed();
  } catch (e) { toast(e.message, 'warn'); renderLanes(); }
}
async function bounceTrack(t) {
  const done = busy('Bouncing…', t.name);
  try { const buf = await renderMix(MX(), RES, { only: new Set([t.id]), master: false, from: 0 }); const id = addBufferAsset(buf, t.name + ' (bounce)');
    checkpoint(); const nt = newTrack(t.name + ' (bounce)', MX().tracks.length); nt.clips.push({ id: newId('c'), asset: id, start: 0, offset: 0, len: buf.duration, gain: 0, rate: 1, name: t.name + ' bounce' });
    MX().tracks.splice(MX().tracks.indexOf(t) + 1, 0, nt); t.mute = true; changed('struct'); render(); toast('Bounced. The original track is muted.'); }
  catch (e) { toast(e.message, 'warn'); } finally { done(); }
}

/** Put assets on the timeline. mode: 'here' (track + time), 'tracks' (one new track each at time t) */
export function placeMidi(midiId, trackId = null, t = null, instrument = null) {
  const m = midiOf(midiId); if (!m) return; checkpoint(); const mx = MX(); t = t ?? engine.position();
  let tr = trackId ? trackOf(trackId) : null; if (!tr || tr.type !== 'midi') { tr = newTrack(m.name || 'MIDI', mx.tracks.length, 'midi', instrument || m.instrument || cloneInstrument('Chip Square')); mx.tracks.push(tr); }
  const c = { id: newId('c'), midi: midiId, start: t, offset: 0, len: (m.beats || 4) * spb(), loop: false }; tr.clips.push(c);
  sel.track = tr.id; sel.clips = new Set([c.id]); changed('struct'); render(); return tr;
}
export function addMidiTrack(name, instrument) { checkpoint(); const mx = MX(), tr = newTrack(name || `MIDI ${mx.tracks.filter(t => t.type === 'midi').length + 1}`, mx.tracks.length, 'midi', instrument || cloneInstrument('Chip Square')); tr.color = instColor(tr.instrument); mx.tracks.push(tr); sel.track = tr.id; changed('struct'); render(); return tr; }
async function importMidiFile() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.mid,.midi'; inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return; try { const m = readMidi(new Uint8Array(await f.arrayBuffer())); if (!m.tracks.length) return toast('No notes in that MIDI file', 'warn');
      hooks.addMidiParts?.(m.tracks.map(tr => ({ name: tr.name, beats: tr.beats, notes: tr.notes, instrument: tr.drums ? cloneInstrument('808 Drums') : null })), m.bpm, f.name.replace(/\.midi?$/i, '')); }
    catch (e) { toast(e.message, 'warn'); } }; inp.click();
}
export function placeAssets(ids, trackId = null, t = null, alignedStems = false) {
  const midis = ids.filter(x => typeof x === 'object' && x?.midi); ids = ids.filter(x => typeof x === 'string');
  for (const m of midis) placeMidi(m.midi, trackId, t);
  if (!ids.length) return; checkpoint(); const mx = MX(); t = t ?? (alignedStems ? 0 : engine.position());
  if (trackId && trackOf(trackId)?.type === 'midi') trackId = null;
  let ti = trackId ? mx.tracks.findIndex(x => x.id === trackId) : -1; const added = [];
  ids.forEach((id, k) => {
    const a = assetOf(id); if (!a) return; let tr;
    if (k === 0 && ti >= 0) tr = mx.tracks[ti];
    else if (k === 0 && mx.tracks.length === 1 && !mx.tracks[0].clips.length && !alignedStems) tr = mx.tracks[0];
    else { tr = newTrack(a.name.slice(0, 30), mx.tracks.length); mx.tracks.splice(ti >= 0 ? ti + k : mx.tracks.length, 0, tr); }
    if (k === 0 && tr.name.startsWith('Audio ') && !tr.clips.length) tr.name = a.name.slice(0, 30);
    const c = { id: newId('c'), asset: id, start: t, offset: 0, len: a.duration, gain: 0, rate: 1, fadeIn: 0, fadeOut: 0, name: a.name }; tr.clips.push(c); added.push(c.id); sel.track = tr.id;
  });
  sel.clips = new Set(added); sel.master = false; changed('struct'); render();
}
async function importToTracks(aligned = false) { const ids = await importFiles(await pickFiles()); placeAssets(ids, null, aligned ? 0 : null, aligned); }

// ================================================================ pointer interaction on the lanes
function wireLanes() {
  const right = () => $('#mxRight');
  const x2t = (x) => (x - right().getBoundingClientRect().left) / pps();
  const laneAt = (y) => { const r = right().getBoundingClientRect(); return Math.floor((y - r.top - RULER) / TH()); };
  const lastDown = { id: null, t: 0 };
  root.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#mxRight') || e.button === 2) return;
    const R = right(), t = x2t(e.clientX);
    if (e.target.closest('.phh')) return scrub(e, R);
    if (e.target.closest('#mxRuler')) {
      const rr = $('#mxRuler').getBoundingClientRect();
      if (e.clientY - rr.top >= 13) return scrub(e, R);           // lower half: click or drag the playhead (like Logic)
      // upper half: the cycle area. Drag = new cycle region; click on the yellow bar = cycle on/off
      const L = MX().loop, onBar = L && L.b - L.a > 0.05 && t >= L.a && t <= L.b, a = snap(t); let moved = false; R.setPointerCapture(e.pointerId);
      const mv = (ev) => { const b = snap(x2t(ev.clientX)); if (Math.abs(b - a) * pps() < 4 && !moved) return; if (!moved) checkpoint(); moved = true; L.a = Math.min(a, b); L.b = Math.max(a, b); L.on = true; drawCycle(); renderBar(); };
      const up = () => { R.removeEventListener('pointermove', mv); R.removeEventListener('pointerup', up); if (moved) { markDirty(); if (engine.playing) engine.play(engine.position()); } else if (onBar) toggleCycle(); else seek(Math.max(0, t)); };
      R.addEventListener('pointermove', mv); R.addEventListener('pointerup', up); return;
    }
    if (autoOn() && e.target.closest('.autosvg') && tool !== 'hand') return autoDown(e, e.target.closest('.autosvg'));
    if (tool === 'hand') return handDrag(e);
    if (tool === 'zoom') { const r = right().getBoundingClientRect(), m = $('#mxMain'); zoom(e.altKey ? 1 / 1.6 : 1.6, e.clientX - r.left - m.scrollLeft); return; }
    const cdiv = e.target.closest('.clip');
    if (Math.abs(e.clientX - $('#mxPh').getBoundingClientRect().left) < 4 && tool === 'pointer' && !cdiv?.classList.contains('sel')) return scrub(e, R);
    if (!cdiv) {
      const lane = e.target.closest('.mx-lane'); if (!lane) return; const tr = trackOf(lane.dataset.id);
      if (tool === 'pencil') return pencilNew(e, tr, t);
      if (tool === 'eraser') return eraseDrag(e, R);
      return marqueeOrSeek(e, R, lane, t);       // empty lane: click = playhead, drag = select clips (rubber band)
    }
    const ref = clipRef(cdiv.dataset.id); if (!ref) return;
    if (tool !== 'pointer') return toolOnClip(e, ref, cdiv, R);
    const now = performance.now(); if (lastDown.id === cdiv.dataset.id && now - lastDown.t < 400) { lastDown.id = null; if (ref.t.type === 'midi') hooks.editMidi?.(ref.c.midi, ref.t.id); else hooks.pitchEditor?.(ref.t.id, ref.c.id); return; } lastDown.id = cdiv.dataset.id; lastDown.t = now;
    const { c } = ref; if (!sel.clips.has(c.id)) selectClips([c.id], e.shiftKey || e.ctrlKey); else if (e.shiftKey) { sel.clips.delete(c.id); selectClips([...sel.clips]); return; }
    selectTrack(ref.t.id);
    const r = cdiv.getBoundingClientRect(), lx = e.clientX - r.left, fadeH = e.clientY - r.top < 14;
    const mode = e.target.classList.contains('lz') ? 'loop' : e.target.classList.contains('fi') || (fadeH && lx < 12) ? 'fadeIn' : e.target.classList.contains('fo') || (fadeH && r.right - e.clientX < 12) ? 'fadeOut' : lx < 6 ? 'trimL' : r.right - e.clientX < 6 ? 'trimR' : 'move';
    const refs = [...sel.clips].map(clipRef).filter(Boolean), orig = refs.map(x => ({ ...x.c, ti: MX().tracks.indexOf(x.t) })), t0 = t, lane0 = laneAt(e.clientY);
    const copy = mode === 'move' && e.altKey; let moved = false, dt = 0, dl = 0;
    R.setPointerCapture(e.pointerId);
    const mv = (ev) => {
      const now = x2t(ev.clientX); if (!moved && Math.abs(now - t0) * pps() < 3 && laneAt(ev.clientY) === lane0) return; moved = true;
      if (mode === 'move') {
        const prim = orig.find(o => o.id === c.id); dt = snap(prim.start + (now - t0), ev) - prim.start;
        dl = Math.max(-Math.min(...orig.map(o => o.ti)), Math.min(MX().tracks.length - 1 - Math.max(...orig.map(o => o.ti)), laneAt(ev.clientY) - lane0));
        for (const o of orig) { const d = $(`.clip[data-id="${o.id}"]`); if (!d) continue; d.style.left = Math.max(0, o.start + dt) * pps() + 'px'; const gx = $(`.loopx[data-for="${o.id}"]`); if (gx) gx.style.display = 'none'; const lane = $$('.mx-lane')[o.ti + dl]; if (lane && d.parentElement !== lane) lane.appendChild(d); d.classList.toggle('copying', copy); }
      } else {
        const o = orig.find(x => x.id === c.id), a = assetOf(c.asset), rate = c.rate || 1, d = cdiv;
        if (mode === 'trimL') { const rr = ref.t.type === 'midi' ? 1 : rate; let s = snap(now, ev); s = Math.max(o.start - (o.offset || 0) / rr, Math.min(o.start + o.len - MIN_LEN, s)); c.start = s; c.offset = (o.offset || 0) + (s - o.start) * rr; c.len = o.len - (s - o.start); }
        if (mode === 'trimR') { let en = snap(now, ev); const maxLen = ref.t.type === 'midi' ? (c.loop ? 1e6 : ((midiOf(c.midi)?.beats || 4) * spb() - (c.offset || 0))) : MX().stretchMode ? o.len * 4 : ((a?.duration ?? 1e9) - o.offset) / rate; en = Math.max(o.start + MIN_LEN, Math.min(o.start + maxLen, en)); c.len = en - o.start; }
        if (mode === 'loop') {          // Logic's loop corner: MIDI parts repeat inside a longer clip; audio clips get repeats after them
          const en = Math.max(o.start + MIN_LEN, snap(now, ev));
          if (ref.t.type === 'midi') { c.loop = true; c.len = Math.max(MIN_LEN, en - o.start); }
          else { const L = en - o.start; if (L > o.len + 0.01) c.loopLen = L; else delete c.loopLen; $(`.loopx[data-for="${c.id}"]`)?.remove(); d.insertAdjacentHTML('afterend', loopGhost(ref.t, c)); }
        }
        if (mode === 'fadeIn') c.fadeIn = Math.max(0, Math.min(c.len - (c.fadeOut || 0), now - c.start));
        if (mode === 'fadeOut') c.fadeOut = Math.max(0, Math.min(c.len - (c.fadeIn || 0), clipEnd(c) - now));
        d.style.left = c.start * pps() + 'px'; d.style.width = c.len * pps() + 'px'; drawClip(d); const fi = $('.fi', d), fo = $('.fo', d); if (fi) fi.style.left = (c.fadeIn || 0) * pps() + 'px'; if (fo) fo.style.right = (c.fadeOut || 0) * pps() + 'px';
      }
    };
    const up = () => {
      R.removeEventListener('pointermove', mv); R.removeEventListener('pointerup', up);
      if (!moved) { if (!e.shiftKey && !e.ctrlKey) selectClips([c.id]); return; }
      if (mode === 'move') {
        // restore model, then apply as one undo step
        const mx = MX(); checkpoint(); const newIds = [];
        for (const o of orig) {
          const src = mx.tracks[o.ti], dst = mx.tracks[o.ti + dl], cur = src.clips.find(x => x.id === o.id);
          if (copy) { const n = { ...cur, id: newId('c'), start: Math.max(0, o.start + dt) }; dst.clips.push(n); newIds.push(n.id); }
          else { cur.start = Math.max(0, o.start + dt); if (dst !== src) { src.clips.splice(src.clips.indexOf(cur), 1); dst.clips.push(cur); } }
        }
        if (copy) sel.clips = new Set(newIds);
      } else {
        // the clip was edited live; put the original back first so undo has it
        const o = orig.find(x => x.id === c.id), now = { start: c.start, offset: c.offset, len: c.len, fadeIn: c.fadeIn, fadeOut: c.fadeOut, loop: c.loop, loopLen: c.loopLen };
        Object.assign(c, { start: o.start, offset: o.offset, len: o.len, fadeIn: o.fadeIn, fadeOut: o.fadeOut, loop: o.loop, loopLen: o.loopLen });
        if (mode === 'trimR' && MX().stretchMode && ref.t.type !== 'midi') { stretchClip(c, now.len / o.len); return; }
        checkpoint(); Object.assign(c, now); if (!c.loopLen) delete c.loopLen;
      }
      renderLanes(); renderInspector(); changed();
    };
    R.addEventListener('pointermove', mv); R.addEventListener('pointerup', up);
  });

  root.addEventListener('contextmenu', (e) => {
    const asvg = autoOn() && e.target.closest('.autosvg'); if (asvg) { e.preventDefault(); autoMenu(e, asvg); return; }
    const d = e.target.closest('.clip');
    if (d) { e.preventDefault(); const r = clipRef(d.dataset.id); if (!sel.clips.has(r.c.id)) selectClips([r.c.id]); clipMenu(e, r.c, r.t); return; }
    if (e.target.closest('.mx-lane, #mxRuler, .mx-newlane')) { e.preventDefault(); const lane = e.target.closest('.mx-lane'); const t = lane ? trackOf(lane.dataset.id) : null;
      menu(e, [['Tools…', () => toolMenu(e), 'T', false, false, TOOLS.find(x => x[0] === tool)[2]], null, ['Paste clip here', () => { }, '', true], ['Split at playhead', splitAtPlayhead, 'Ctrl+T', false, false, 'scissors'], ['Select all clips', () => selectClips(MX().tracks.flatMap(x => x.clips.map(c => c.id))), 'Ctrl+A', false, false, 'text-select'], null,
        ...(t ? [['New MIDI clip here', () => pencilNew({ clientX: e.clientX, button: 0, quick: true }, t, snap((e.clientX - $('#mxRight').getBoundingClientRect().left) / pps())), '', t.type !== 'midi', false, 'pencil']] : []),
        ['Add audio track', () => addTrack(), 'Ctrl+Shift+N', false, false, 'plus'], ['Add MIDI track', () => addMidiTrack(), '', false, false, 'piano'], ['Generate tracks…', () => hooks.generate?.(), '', false, false, 'wand-sparkles']].filter(x => !(x && x[0] === 'Paste clip here'))); }
  });
  root.addEventListener('dragover', (e) => { if (!e.target.closest('#mxRight') || !canDrop(e.dataTransfer)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; $$('.mx-lane.drop').forEach(l => l.classList.remove('drop')); e.target.closest('.mx-lane')?.classList.add('drop'); });
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) $$('.mx-lane.drop').forEach(l => l.classList.remove('drop')); });
  root.addEventListener('drop', async (e) => {
    if (!e.target.closest('#mxRight') || !canDrop(e.dataTransfer)) return; e.preventDefault(); e.stopPropagation(); $$('.mx-lane.drop').forEach(l => l.classList.remove('drop'));
    const lane = e.target.closest('.mx-lane'), t = snap(x2t(e.clientX), e);
    const ids = await resolveDrop(e.dataTransfer); placeAssets(ids, lane?.dataset.id || null, t);
  });
}

// ================================================================ tools (like Logic's tool menu: T)
export const TOOLS = [['pointer', 'Pointer', 'mouse-pointer-2', 'T then 1'], ['pencil', 'Pencil', 'pencil', 'T then 2'], ['eraser', 'Eraser', 'eraser', 'T then 3'], ['scissors', 'Scissors', 'scissors', 'T then 4'],
  ['glue', 'Glue', 'combine', 'T then 5'], ['mute', 'Mute', 'volume-x', 'T then 6'], ['fade', 'Fade', 'triangle-right', 'T then 7'], ['zoom', 'Zoom', 'zoom-in', 'T then 8'], ['hand', 'Hand', 'hand', 'T then 9']];
const TOOL_HELP = { pointer: 'select, move, trim and fade clips', pencil: 'click an empty MIDI lane to make a MIDI clip (drag for its length), click a clip to edit its notes', eraser: 'click or drag over clips to delete them',
  scissors: 'click a clip to split it there', glue: 'click to join the selected clips on a track (or a clip with the next one)', mute: 'click clips to mute or unmute them', fade: 'drag on a clip: left half = fade in, right half = fade out',
  zoom: 'click to zoom in, Alt+click to zoom out', hand: 'drag to move around the timeline' };
export function setTool(k) { tool = k; if (root) { root.dataset.tool = k; $$('[data-tool]', root).forEach(b => b.classList.toggle('on', b.dataset.tool === k)); } const d = TOOLS.find(x => x[0] === k); if (d) toast(`${d[1]} tool: ${TOOL_HELP[k]}`); }
export function toolMenu(e) {
  const items = TOOLS.map(([k, n, icn], i) => [n, () => setTool(k), String(i + 1), false, tool === k, icn]);
  if (e?.clientX) menu(e, items); else { const b = $('#mxTools'); b ? menuAt(b, items) : menu({ clientX: innerWidth / 2, clientY: innerHeight / 2 }, items); }
  pendingToolKey = true; setTimeout(() => { pendingToolKey = false; }, 1500);
}
let pendingToolKey = false;

// ================================================================ track selection, reorder, colours
const isSelTrack = (id) => !sel.master && !sel.bus && (sel.tracks.has(id) || sel.track === id);
const selTracks = () => { const ids = new Set([...sel.tracks, sel.track].filter(Boolean)); return MX().tracks.filter(t => ids.has(t.id)); };
const busName = (id) => (MX().buses || []).find(b => b.id === id)?.name || 'bus';
function headDown(e, h, t) { sel.focus = 'tracks';
  if (e.ctrlKey || e.metaKey) { sel.tracks.has(t.id) ? sel.tracks.delete(t.id) : sel.tracks.add(t.id); if (sel.track) sel.tracks.add(sel.track); sel.track = t.id; sel.master = false; sel.bus = null; renderHeads(); renderLanes(); renderInspector(); return; }
  if (e.shiftKey && sel.track) { const ts = MX().tracks, a = ts.findIndex(x => x.id === sel.track), b = ts.indexOf(t); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) sel.tracks.add(ts[i].id); sel.track = t.id; renderHeads(); renderLanes(); renderInspector(); return; }
  if (!isSelTrack(t.id)) { sel.tracks = new Set([t.id]); }
  selectTrack(t.id, true);
  // drag up/down to reorder the selected tracks
  const y0 = e.clientY; let drag = false, ind = null, to = 0; const heads = $$('.mx-head');
  const mv = (ev) => {
    if (!drag && Math.abs(ev.clientY - y0) < 6) return; drag = true; document.body.classList.add('rowdrag');
    if (!ind) { ind = document.createElement('div'); ind.className = 'rowind'; $('#mxLeft').appendChild(ind); }
    to = heads.length; for (let i = 0; i < heads.length; i++) { const r = heads[i].getBoundingClientRect(); if (ev.clientY < r.top + r.height / 2) { to = i; break; } }
    const ref = heads[Math.min(to, heads.length - 1)], rr = ref.getBoundingClientRect(), pr = $('#mxLeft').getBoundingClientRect();
    ind.style.top = (to < heads.length ? rr.top : rr.bottom) - pr.top + $('#mxMain').scrollTop - 1 + 'px';
  };
  const up = () => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); document.body.classList.remove('rowdrag'); ind?.remove(); if (!drag) return;
    const mx = MX(), moving = mx.tracks.filter(x => isSelTrack(x.id)), before = mx.tracks[to] && !moving.includes(mx.tracks[to]) ? mx.tracks[to] : null;
    checkpoint(); mx.tracks = mx.tracks.filter(x => !moving.includes(x)); const at = before ? mx.tracks.indexOf(before) : (to >= MX().tracks.length + moving.length ? mx.tracks.length : Math.min(mx.tracks.length, to));
    mx.tracks.splice(at < 0 ? mx.tracks.length : at, 0, ...moving); changed('struct'); render();
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
const NAMED = [['Green', '#5ebf56'], ['Blue', '#56a3c1'], ['Amber', '#e0a33a'], ['Purple', '#c36bd6'], ['Red', '#e06a5a'], ['Teal', '#4fc7b0'], ['Yellow', '#d6c74f'], ['Lavender', '#8a8ff0'], ['Pink', '#e46aa8'], ['Orange', '#e8873a'], ['Lime', '#a8d64f'], ['Grey', '#9a9a9a']];
function colorMenu(e, t) {
  const targets = isSelTrack(t.id) ? selTracks() : [t], apply = (c) => { checkpoint(); for (const x of targets) x.color = c; render(); markDirty(); };
  const mine = SET.custom_colors || [];
  menu(e, [...NAMED.map(([n, c]) => [n, () => apply(c), '', false, t.color === c, 'circle', c]),
    ...(mine.length ? [null, ...mine.map(c => [c, () => apply(c), '', false, t.color === c, 'circle', c])] : []), null,
    ['Custom colour…', () => { const inp = document.createElement('input'); inp.type = 'color'; inp.value = t.color; inp.style.cssText = 'position:fixed;left:-50px';
      document.body.appendChild(inp); inp.oninput = () => { for (const x of targets) x.color = inp.value; renderHeads(); renderLanes(); };
      inp.onchange = () => { apply(inp.value); setSetting('custom_colors', [inp.value, ...mine.filter(c => c !== inp.value)].slice(0, 8)); inp.remove(); }; inp.click(); }, '', false, false, 'palette']]);
}
async function deleteTracks(list) {
  const clips = list.reduce((n, t) => n + t.clips.length, 0);
  if (clips && !(await confirmBox(`Delete ${list.length === 1 ? `the track “${list[0].name}”` : list.length + ' tracks'} and ${clips} clip${clips === 1 ? '' : 's'}?`, 'Delete'))) return;
  checkpoint(); const mx = MX(); mx.tracks = mx.tracks.filter(t => !list.includes(t)); if (!mx.tracks.length) mx.tracks.push(newTrack('Audio 1', 0));
  sel.tracks.clear(); sel.track = mx.tracks[0].id; changed('struct'); render();
}

// ================================================================ copy / paste effects between channels
let fxClipboard = null;
export function copyFx(src) { fxClipboard = { fx: JSON.parse(JSON.stringify(src.fx || [])), look: src.look || '', name: src.name || 'Master' }; toast(`Copied ${fxClipboard.fx.length} effect${fxClipboard.fx.length === 1 ? '' : 's'} from ${fxClipboard.name}`); }
export function pasteFx(targets, add = false) {
  if (!fxClipboard) return toast('Copy the effects of a channel first');
  checkpoint(); for (const t of targets) { const c = JSON.parse(JSON.stringify(fxClipboard.fx)); t.fx = add ? [...(t.fx || []), ...c] : c; if (!add) t.look = fxClipboard.look; }
  changed('mix'); renderStrips(); renderInspector(); toast(`Pasted the effects of ${fxClipboard.name} on ${targets.length} channel${targets.length === 1 ? '' : 's'}`);
}
const fxItems = (targets) => [['Copy effects', () => copyFx(targets[0]), 'Ctrl+Shift+C', false, false, 'copy'],
  ['Paste effects (replace)', () => pasteFx(targets), 'Ctrl+Shift+V', !fxClipboard, false, 'clipboard-paste'], ['Paste effects (add to the end)', () => pasteFx(targets, true), '', !fxClipboard, false, 'list-plus']];
/** “+ effect” on a channel strip: add an effect right there */
function addFxMenu(anchor, target) {
  const add = (type) => { checkpoint(); target.fx = [...(target.fx || []), fxItem(type)]; changed('mix'); renderStrips(); renderInspector(); };
  const items = []; for (const [g, list] of FX_GROUPS) { items.push(null); for (const k of list) if (FX[k]) items.push([FX[k].label, () => add(k), '', false, false, FX[k].icon]); }
  const plug = Object.keys(FX).filter(k => k.includes(':')); if (plug.length) { items.push(null); for (const k of plug) items.push([FX[k].label, () => add(k), '', false, false, FX[k].icon || 'puzzle']); }
  if (MX().tracks.includes(target)) items.push(null, ...vstFxItems((p) => { addVstFx([target], p); renderStrips(); renderInspector(); }));
  items.push(null, ['Looks (whole chains)…', () => { checkpoint(); menuAt(anchor, Object.entries(PRESETS).map(([n, p]) => [n, () => { target.fx = clonePreset(n); target.look = n; changed('mix'); renderStrips(); renderInspector(); }, '', false, false, p.icon])); }, '', false, false, 'layers']);
  menuAt(anchor, items.slice(1));
}

// ================================================================ buses (aux) and sends
export function newBus(name) {
  const mx = MX(); mx.buses ||= []; const b = { id: newId('b'), name: name || `Bus ${mx.buses.length + 1}`, color: '#8a8ff0', vol: 0, pan: 0, mute: false, fx: [] };
  mx.buses.push(b); return b;
}
async function addSend(targets, busId = null) {
  if (!busId) {
    const opts = [...(MX().buses || []).map(b => ({ value: b.id, label: b.name })), { value: '__new', label: 'New bus with a reverb' }, { value: '__newe', label: 'New bus with an echo' }, { value: '__newp', label: 'New empty bus' }];
    const r = await ask('Add a send', [{ label: 'Send to', type: 'select', value: opts[0].value, options: opts }, { type: 'note', label: 'A send copies the sound of the track to a bus: one bus with a reverb can give many tracks the same room. The send level sets how much.' }], 'Add'); if (!r) return;
    checkpoint(); busId = r[0];
    if (busId.startsWith('__new')) { const b = newBus(busId === '__new' ? 'Reverb bus' : busId === '__newe' ? 'Echo bus' : null); if (busId === '__new') b.fx = [fxItem('reverb', { mix: 1, size: 2.2 })]; if (busId === '__newe') b.fx = [fxItem('echo', { mix: 1, time: 0.32, fb: 0.35 })]; busId = b.id; }
  } else checkpoint();
  for (const t of targets) { t.sends ||= []; if (!t.sends.some(x => x.bus === busId)) t.sends.push({ bus: busId, level: -8, pre: false, on: true }); }
  changed('struct'); render(); toast('Send added: set its level in the Inspector (Sends)');
}
function selectBus(id) { sel.bus = id; sel.master = false; renderHeads(); renderStrips(); renderInspector(); }
const sendsHtml = (t) => `<div class="sect sm" data-doc="sends">Sends &amp; output <span class="spacer"></span><button class="ghost" data-sendadd title="Send this track to a bus (shared reverb, echo…)">+ Send</button></div>
  ${(t.sends || []).map((x, i) => `<div class="sendrow"><select data-sbus="${i}">${(MX().buses || []).map(b => `<option value="${b.id}" ${b.id === x.bus ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
    <input type="range" data-slev="${i}" min="-60" max="6" step="0.5" value="${x.level ?? -8}" title="Send level"><em>${(+(x.level ?? -8)).toFixed(1)} dB</em>
    <label class="chk tiny" title="Pre-fader: the send ignores the track's volume fader"><input type="checkbox" data-spre="${i}" ${x.pre ? 'checked' : ''}>pre</label><i class="act" data-sdel="${i}" title="Remove this send">${ic('x', 12)}</i></div>`).join('')}
  <div class="inrow"><span>Output</span><select data-out style="grid-column: span 2"><option value="">Master</option>${(MX().buses || []).map(b => `<option value="${b.id}" ${t.out === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>`;
function wireSends(el, t) {
  $('[data-sendadd]', el).onclick = () => addSend([t]);
  $$('[data-sbus]', el).forEach(s => s.onchange = () => { checkpoint(); t.sends[+s.dataset.sbus].bus = s.value; changed('struct'); render(); });
  $$('[data-slev]', el).forEach(s => { s.oninput = () => { t.sends[+s.dataset.slev].level = +s.value; s.nextElementSibling.textContent = (+s.value).toFixed(1) + ' dB'; engine.update(); }; s.onchange = () => markDirty(); });
  $$('[data-spre]', el).forEach(c => c.onchange = () => { checkpoint(); t.sends[+c.dataset.spre].pre = c.checked; changed('struct'); });
  $$('[data-sdel]', el).forEach(x => x.onclick = () => { checkpoint(); t.sends.splice(+x.dataset.sdel, 1); changed('struct'); render(); });
  $('[data-out]', el).onchange = (e) => { checkpoint(); t.out = e.target.value || undefined; changed('struct'); render(); };
}
function busInspector(el, b) {
  el.innerHTML = `<div class="sect" style="margin-top:0" data-doc="buses">Bus <span class="muted">${esc(b.name)}</span><span class="spacer"></span><button class="ghost" data-brn>Rename</button><button class="ghost" data-bdel>Delete</button></div>
    <div class="hint">Tracks send to this bus from their Inspector (Sends). Its effects are shared by all of them: usually 100% wet reverb or echo.</div>
    <div class="hint">Sending: ${MX().tracks.filter(t => (t.sends || []).some(x => x.bus === b.id) || t.out === b.id).map(t => esc(t.name)).join(', ') || 'no track yet'}</div>
    ${volPan(b)}<label class="chk"><input type="checkbox" data-bmute ${b.mute ? 'checked' : ''}> Mute this bus</label><div id="insChain"></div>`;
  wireVolPan(el, b); renderChain($('#insChain'), b.fx, onChain, { title: 'Bus effects', before: checkpoint });
  $('[data-bmute]', el).onchange = (e) => { checkpoint(); b.mute = e.target.checked; changed('mix'); renderStrips(); };
  $('[data-brn]', el).onclick = async () => { const v = await ask('Rename bus', [{ label: 'Name', value: b.name }]); if (v && v[0].trim()) { checkpoint(); b.name = v[0].trim().slice(0, 30); render(); } };
  $('[data-bdel]', el).onclick = async () => { if (!(await confirmBox(`Delete “${b.name}”? Its sends are removed too.`, 'Delete'))) return; checkpoint(); const mx = MX(); mx.buses = mx.buses.filter(x => x !== b);
    for (const t of mx.tracks) { t.sends = (t.sends || []).filter(x => x.bus !== b.id); if (t.out === b.id) delete t.out; } sel.bus = null; changed('struct'); render(); };
}

// ================================================================ fix clipping (like a quick gain-staging pass)
async function fixClipping() {
  const mx = MX(); if (!projectEnd(mx)) return toast('Nothing to check yet: the arrangement is empty');
  const done = busy('Checking levels…', 'Playing every track silently to find the loudest moments'), peak = (b) => { let p = 0; for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > p) p = v; } } return p; };
  const dB = (x) => 20 * Math.log10(Math.max(1e-9, x)), changes = [];
  try {
    const before = JSON.parse(JSON.stringify({ t: mx.tracks.map(t => t.vol), m: mx.master.vol }));
    for (const t of mx.tracks) { if (t.mute || !t.clips.length) continue;
      const b = await renderMix(mx, RES, { only: new Set([t.id]), master: false, tail: 1 }), p = dB(peak(b));
      if (p > -1) { const cut = Math.ceil((p + 1) * 2) / 2; changes.push([t, cut]); } }
    if (changes.length) checkpoint();
    for (const [t, cut] of changes) t.vol = Math.max(-60, t.vol - cut);
    const all = await renderMix(mx, RES, { tail: 1 }), mp = dB(peak(all)); let mcut = 0;
    if (mp > -0.3) { if (!changes.length) checkpoint(); mcut = Math.ceil((mp + 0.3) * 2) / 2; mx.master.vol = Math.max(-60, mx.master.vol - mcut); }
    changed('mix'); render();
    if (!changes.length && !mcut) toast(`No clipping: the loudest moment of the mix is ${mp.toFixed(1)} dB`);
    else toast(`Fixed: ${changes.map(([t, c]) => `${t.name} −${c} dB`).join(', ')}${mcut ? `${changes.length ? ', ' : ''}master −${mcut} dB` : ''}. Ctrl+Z to undo.`);
    void before;
  } catch (e) { toast(e.message, 'warn'); } finally { done(); }
}

// ================================================================ feedback protection (input monitoring through speakers)
async function feedbackCheck(t) {
  let label = ''; try { const outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput'); label = (outs.find(d => d.deviceId === 'default') || outs[0])?.label || ''; } catch { }
  if (/head|ear|bud|airpod|cuffi|casque|kopfh|auricular/i.test(label) || (label && SET.fb_ok === label)) { t.monTrim = 0; return true; }
  const r = await choose('Feedback protection', `Pan can't tell if you are listening on headphones${label ? ` (output: <b>${esc(label)}</b>)` : ''}. Monitoring a microphone through speakers can make loud feedback (a howl). Pan also stops monitoring by itself if it hears feedback.`,
    [['cancel', 'Cancel'], ['low', 'Monitor at a safe low volume'], ['phones', "I'm using headphones", true]]);
  if (!r || r === 'cancel') return false;
  t.monTrim = r === 'low' ? -18 : 0; if (r === 'phones' && label) setSetting('fb_ok', label); return true;
}
let fbSince = 0;
function feedbackWatch(L) {   // a monitored track stuck near full scale while nothing plays = feedback: stop monitoring
  const mon = MX().tracks.filter(t => t.monitor); if (!mon.length || engine.playing) { fbSince = 0; return; }
  const loud = mon.some(t => (L[t.id] || 0) > 0.7); if (!loud) { fbSince = 0; return; }
  if (!fbSince) fbSince = performance.now(); else if (performance.now() - fbSince > 450) {
    fbSince = 0; for (const t of mon) t.monitor = false; updateMonitors(); renderHeads();
    choose('Feedback stopped', 'Pan heard feedback (a loud, steady howl) and switched input monitoring off. Use headphones, turn your speakers down, or monitor at a lower volume.', [['ok', 'OK', true]]);
  }
}


// ================================================================ playhead scrubbing, hand, marquee, tools on clips
function scrub(e, R) {
  const r = () => $('#mxRight').getBoundingClientRect(), was = engine.playing; if (was) engine.stop();
  R.setPointerCapture(e.pointerId); let pos = Math.max(0, (e.clientX - r().left) / pps());
  const show = (p) => { drawPlayhead(p); drawPos(p); };
  show(pos); document.body.classList.add('scrubbing');
  const mv = (ev) => { pos = Math.max(0, (ev.clientX - r().left) / pps()); show(pos); const m = $('#mxMain'); if (ev.clientX > m.getBoundingClientRect().right - 30) m.scrollLeft += 12; };
  const up = () => { R.removeEventListener('pointermove', mv); R.removeEventListener('pointerup', up); document.body.classList.remove('scrubbing'); seek(pos); if (was) { engine.play(pos); renderBar(); } };
  R.addEventListener('pointermove', mv); R.addEventListener('pointerup', up);
}
function handDrag(e) {
  const m = $('#mxMain'), x0 = e.clientX, y0 = e.clientY, sl = m.scrollLeft, st = m.scrollTop; document.body.classList.add('grabbing');
  const mv = (ev) => { m.scrollLeft = sl - (ev.clientX - x0); m.scrollTop = st - (ev.clientY - y0); drawRuler(); };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); document.body.classList.remove('grabbing'); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
function marqueeOrSeek(e, R, lane, t) {
  if (!e.shiftKey && !e.ctrlKey) selectTrack(lane.dataset.id);
  const r0 = R.getBoundingClientRect(), x0 = e.clientX - r0.left, y0 = e.clientY - r0.top; let box = null;
  R.setPointerCapture(e.pointerId);
  const mv = (ev) => {
    const x1 = ev.clientX - r0.left, y1 = ev.clientY - r0.top; if (!box && Math.hypot(x1 - x0, y1 - y0) < 5) return;
    if (!box) { box = document.createElement('div'); box.className = 'mx-box'; R.appendChild(box); }
    const L = Math.min(x0, x1), T = Math.min(y0, y1), W = Math.abs(x1 - x0), Hh = Math.abs(y1 - y0); Object.assign(box.style, { left: L + 'px', top: T + 'px', width: W + 'px', height: Hh + 'px' });
    const ids = []; for (const d of $$('.clip', R)) { const cr = d.getBoundingClientRect(), cx = cr.left - r0.left, cy = cr.top - r0.top; if (cx < L + W && cx + cr.width > L && cy < T + Hh && cy + cr.height > T) ids.push(d.dataset.id); }
    selectClips(ids, e.shiftKey || e.ctrlKey);
  };
  const up = () => { R.removeEventListener('pointermove', mv); R.removeEventListener('pointerup', up); if (box) box.remove(); else { if (!e.shiftKey && !e.ctrlKey) selectClips([]); seek(snap(t, e)); } };
  R.addEventListener('pointermove', mv); R.addEventListener('pointerup', up);
}
function eraseDrag(e, R) {
  const gone = new Set(); R.setPointerCapture(e.pointerId);
  const hit = (ev) => { const d = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.clip'); if (d && !gone.has(d.dataset.id)) { gone.add(d.dataset.id); d.style.opacity = '0.2'; } };
  hit(e); const mv = (ev) => hit(ev);
  const up = () => { R.removeEventListener('pointermove', mv); R.removeEventListener('pointerup', up); if (!gone.size) return; checkpoint(); for (const t of MX().tracks) t.clips = t.clips.filter(c => !gone.has(c.id)); sel.clips.clear(); renderLanes(); renderInspector(); changed(); };
  R.addEventListener('pointermove', mv); R.addEventListener('pointerup', up);
}
/** Pencil on an empty MIDI lane: a new MIDI clip (drag to set its length) */
function pencilNew(e, tr, t) {
  if (tr.type !== 'midi') return toast('The pencil draws MIDI clips on MIDI tracks: add one with Import ▾ › New MIDI track (or the right-click menu)');
  const bar = spb() * (MX().sig || 4), a = Math.max(0, Math.floor(t / bar) * bar), make = (len) => {
    const beats = Math.max(1, Math.round(len / spb())), id = hooks.newPart?.(tr.name, beats);
    if (!id) return; checkpoint(); const c = { id: newId('c'), midi: id, start: a, offset: 0, len: beats * spb(), loop: false }; tr.clips.push(c); sel.clips = new Set([c.id]); renderLanes(); renderInspector(); changed('struct'); return c;
  };
  if (e.quick) return make(bar);
  const R = $('#mxRight'), r = () => R.getBoundingClientRect(); let len = bar, ghost = document.createElement('div'); ghost.className = 'clip midi ghost'; ghost.style.cssText = `left:${a * pps()}px;width:${bar * pps()}px`;
  $(`.mx-lane[data-id="${tr.id}"]`)?.appendChild(ghost); R.setPointerCapture(e.pointerId);
  const mv = (ev) => { const en = Math.max(a + spb(), snap((ev.clientX - r().left) / pps(), ev)); len = Math.max(spb(), en - a); ghost.style.width = len * pps() + 'px'; };
  const up = () => { R.removeEventListener('pointermove', mv); R.removeEventListener('pointerup', up); ghost.remove(); make(len); };
  R.addEventListener('pointermove', mv); R.addEventListener('pointerup', up);
}
function toolOnClip(e, ref, cdiv, R) {
  const { t, c } = ref, x = (e.clientX - $('#mxRight').getBoundingClientRect().left) / pps();
  if (tool === 'pencil') { if (t.type === 'midi') hooks.editMidi?.(c.midi, t.id); else hooks.pitchEditor?.(t.id, c.id); return; }
  if (tool === 'eraser') return eraseDrag(e, R);
  if (tool === 'mute') { checkpoint(); const list = sel.clips.has(c.id) ? [...sel.clips].map(clipRef).filter(Boolean).map(r => r.c) : [c], to = !c.mute; for (const k of list) k.mute = to; renderLanes(); changed(); return; }
  if (tool === 'scissors') {
    const T = snap(x, e); const targets = (sel.clips.has(c.id) ? [...sel.clips].map(clipRef).filter(Boolean) : [ref]).filter(({ c: k }) => k.start + MIN_LEN < T && T < clipEnd(k) - MIN_LEN);
    if (!targets.length) return; checkpoint();
    for (const { t: tr, c: k } of targets) { const d = T - k.start, b = { ...k, id: newId('c'), start: T, len: k.len - d, fadeIn: 0 }; b.offset = (k.offset || 0) + d * (tr.type === 'midi' ? 1 : (k.rate || 1)); k.len = d; k.fadeOut = 0; tr.clips.push(b); }
    renderLanes(); changed(); return;
  }
  if (tool === 'glue') return glue(ref);
  if (tool === 'fade') {
    if (t.type === 'midi') return toast('Fades are for audio clips');
    const left = x < c.start + c.len / 2; checkpoint(); R.setPointerCapture(e.pointerId);
    // at a place where two clips meet, the fade tool makes a crossfade (like Logic): drag sideways to set its length
    const nb = t.clips.filter(k => k !== c && !k.mute).find(k => left ? Math.abs(clipEnd(k) - c.start) < 0.01 || (k.start < c.start && clipEnd(k) > c.start) : Math.abs(k.start - clipEnd(c)) < 0.01 || (k.start > c.start && k.start < clipEnd(c)));
    if (nb && Math.abs(x - (left ? c.start : clipEnd(c))) * pps() < 14) {
      const [A, B] = left ? [nb, c] : [c, nb], x0 = e.clientX;
      const mv2 = (ev) => { const L = Math.max(0.002, Math.abs(ev.clientX - x0) / pps() * 2 + Math.max(0, clipEnd(A) - B.start)); A.fadeOut = Math.min(A.len / 2, L); B.fadeIn = Math.min(B.len / 2, L); refreshClip(A.id); refreshClip(B.id); };
      const up2 = () => { R.removeEventListener('pointermove', mv2); R.removeEventListener('pointerup', up2); changed(); renderInspector(); };
      mv2(e); R.addEventListener('pointermove', mv2); R.addEventListener('pointerup', up2); return;
    }
    const mv = (ev) => { const now = (ev.clientX - $('#mxRight').getBoundingClientRect().left) / pps(); if (left) c.fadeIn = Math.max(0, Math.min(c.len - (c.fadeOut || 0), now - c.start)); else c.fadeOut = Math.max(0, Math.min(c.len - (c.fadeIn || 0), clipEnd(c) - now)); refreshClip(c.id); };
    const up = () => { R.removeEventListener('pointermove', mv); R.removeEventListener('pointerup', up); changed(); renderInspector(); };
    mv(e); R.addEventListener('pointermove', mv); R.addEventListener('pointerup', up);
  }
}
// ================================================================ Logic-style region tools (Advanced view)
const audioRefs = (tracks) => tracks ? tracks.filter(t => t.type !== 'midi').flatMap(t => t.clips.map(c => ({ t, c }))) : [...sel.clips].map(clipRef).filter(r => r && r.t.type !== 'midi');
const clipSrc = (c) => { const a = assetOf(c.asset); if (!a) return null; const buf = c.reverse ? a.rev() : a.buffer, sr = buf.sampleRate; return { buf, sr, i0: Math.max(0, Math.round(c.offset * sr)), i1: Math.min(buf.length, Math.round((c.offset + c.len * (c.rate || 1)) * sr)) }; };
/** Normalize region gain: set each clip's gain so its loudest peak reaches -1 dB (non-destructive, like Logic) */
function normalizeGain(tracks) {
  const refs = audioRefs(tracks); if (!refs.length) return toast('Select audio clips first'); checkpoint(); let n = 0;
  for (const { c } of refs) { const S = clipSrc(c); if (!S) continue; let pk = 0; for (let ch = 0; ch < S.buf.numberOfChannels; ch++) { const d = S.buf.getChannelData(ch); for (let i = S.i0; i < S.i1; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; } }
    if (pk < 1e-5) continue; c.gain = +(-1 - 20 * Math.log10(pk)).toFixed(1); n++; }
  renderLanes(); renderInspector(); changed(); toast(`Region gain set on ${n} clip${n === 1 ? '' : 's'}: the loudest peak of each is now at -1 dB`);
}
/** Crossfades: where clips on a track meet or overlap, fade the first out and the next one in (default 20 ms; overlaps use the overlap) */
async function crossfadeTracks(tracks, only = null) {
  let ms = SET.xfade_ms || 20;
  if (!only) { const r = await ask('Apply crossfades', [{ label: 'Crossfade length (ms) where clips touch; overlapping clips fade over the whole overlap', value: ms, type: 'number' }]); if (!r) return; ms = Math.max(1, Math.min(2000, +r[0] || 20)); setSetting('xfade_ms', ms); }
  checkpoint(); let n = 0; const L = ms / 1000;
  for (const t of tracks) { if (t.type === 'midi') continue; const cs = t.clips.filter(c => !c.mute).sort((a, b) => a.start - b.start);
    for (let i = 0; i + 1 < cs.length; i++) { const a = cs[i], b = cs[i + 1]; if (only && a !== only) continue; const gap = b.start - clipEnd(a); if (gap > 0.005) { if (only) toast('There is a gap after this clip: move the next clip against it, or over it, to crossfade'); continue; }
      const ov = Math.max(L, -gap); a.fadeOut = Math.min(a.len / 2, ov); b.fadeIn = Math.min(b.len / 2, ov); n++; } }
  renderLanes(); changed(); toast(n ? `${n} crossfade${n === 1 ? '' : 's'} applied` : 'No clips touch or overlap on this track');
}
/** Strip silence: cut the quiet parts out of audio clips, leaving one clip per sound (Logic's Strip Silence) */
async function stripSilence(tracks) {
  const refs = audioRefs(tracks); if (!refs.length) return toast('Select audio clips first');
  const o = SET.strip_silence || { thr: -40, min: 150, pre: 10, post: 60 };
  const r = await ask('Strip silence', [{ label: 'Threshold (dB): quieter than this counts as silence', value: o.thr, type: 'number' }, { label: 'Shortest silence to remove (ms)', value: o.min, type: 'number' },
    { label: 'Keep before each sound (ms, pre-attack)', value: o.pre, type: 'number' }, { label: 'Keep after each sound (ms, post-release)', value: o.post, type: 'number' }]);
  if (!r) return; const [thr, minS, pre, post] = r.map(Number); setSetting('strip_silence', { thr, min: minS, pre, post });
  checkpoint(); let made = 0, removed = 0; const lin = Math.pow(10, thr / 20);
  for (const { t, c } of refs) {
    const S = clipSrc(c); if (!S) continue; const rate = c.rate || 1, win = Math.max(1, Math.round(S.sr * 0.005)), loud = [];
    for (let i = S.i0; i < S.i1; i += win) { let pk = 0; for (let ch = 0; ch < S.buf.numberOfChannels; ch++) { const d = S.buf.getChannelData(ch); for (let k = i; k < Math.min(S.i1, i + win); k++) { const v = Math.abs(d[k]); if (v > pk) pk = v; } } loud.push(pk >= lin); }
    const segs = []; let st = -1, quiet = 0; const minW = Math.ceil(minS / 5);
    loud.forEach((L, k) => { if (L) { if (st < 0) st = k; quiet = 0; } else if (st >= 0 && ++quiet >= minW) { segs.push([st, k - quiet + 1]); st = -1; quiet = 0; } });
    if (st >= 0) segs.push([st, loud.length]);
    if (!segs.length) { t.clips = t.clips.filter(k => k !== c); removed++; continue; }
    const sec = (w) => w * win / S.sr / rate, parts = [];
    for (const [a, b] of segs) { const s0 = Math.max(0, sec(a) - pre / 1000), s1 = Math.min(c.len, sec(b) + post / 1000); if (parts.length && s0 <= parts[parts.length - 1][1]) parts[parts.length - 1][1] = s1; else parts.push([s0, s1]); }
    if (parts.length === 1 && parts[0][0] < 0.002 && parts[0][1] > c.len - 0.002) continue;
    t.clips = t.clips.filter(k => k !== c);
    for (const [s0, s1] of parts) { t.clips.push({ ...c, id: newId('c'), start: c.start + s0, len: s1 - s0, offset: c.offset + s0 * rate, fadeIn: Math.min(0.005, (s1 - s0) / 4), fadeOut: Math.min(0.01, (s1 - s0) / 4) }); made++; }
  }
  sel.clips.clear(); renderLanes(); renderInspector(); changed(); toast(`Strip silence: ${made} clip${made === 1 ? '' : 's'} kept${removed ? `, ${removed} silent clip${removed === 1 ? '' : 's'} removed` : ''}. Ctrl+Z to undo.`);
}
// ================================================================ loops and the clipboard (Ctrl+C / Ctrl+V / Ctrl+X)
function loopTo(c, t) {
  const L = MX().loop, end = L?.on && L.b > c.start + c.len ? L.b : Math.max(projectEnd(MX()), c.start + c.len * 4); checkpoint();
  if (t.type === 'midi') { c.loop = true; c.len = end - c.start; } else c.loopLen = end - c.start;
  renderLanes(); changed(); toast('Looping to ' + (L?.on && L.b > c.start ? 'the end of the cycle' : 'the end of the song') + '. Drag the clip\'s top-right corner to change it.');
}
let clipboard = null;
function copySel(cut = false) {
  const refs = [...sel.clips].map(clipRef).filter(Boolean), mx = MX();
  if (refs.length && sel.focus !== 'tracks') {
    const t0 = Math.min(...refs.map(r => r.c.start)), ti0 = Math.min(...refs.map(r => mx.tracks.indexOf(r.t)));
    clipboard = { kind: 'clips', items: refs.map(r => ({ dt: mx.tracks.indexOf(r.t) - ti0, type: r.t.type, c: JSON.parse(JSON.stringify(r.c)) })), t0 };
    if (cut) { checkpoint(); for (const r of refs) r.t.clips = r.t.clips.filter(x => x !== r.c); sel.clips.clear(); renderLanes(); changed(); }
    toast(`${refs.length} clip${refs.length === 1 ? '' : 's'} ${cut ? 'cut' : 'copied'} · Ctrl+V pastes at the playhead on the selected track`); return true;
  }
  const ts = selTracks(); if (!ts.length) return false;
  clipboard = { kind: 'tracks', tracks: ts.map(t => JSON.parse(JSON.stringify(t))), midis: Object.fromEntries(ts.flatMap(t => t.clips.filter(c => c.midi && midiOf(c.midi)).map(c => [c.midi, JSON.parse(JSON.stringify(midiOf(c.midi)))]))) };
  if (cut) { deleteTracks(ts); }
  toast(`${ts.length} track${ts.length === 1 ? '' : 's'} ${cut ? 'cut' : 'copied'} · Ctrl+V pastes ${ts.length === 1 ? 'it' : 'them'} below the selected track`); return true;
}
function pasteSel() {
  if (!clipboard) return toast('Nothing copied yet: select clips or tracks and press Ctrl+C'), true;
  const mx = MX(); checkpoint();
  const dupMidi = (id, src) => { const m = src?.[id] || midiOf(id); if (!m) return id; const nid = newId('m'); P.doc.midis[nid] = { ...JSON.parse(JSON.stringify(m)), name: (m.name || 'MIDI') + ' copy' }; return nid; };
  if (clipboard.kind === 'tracks') {
    const last = selTracks().pop(), at = last ? mx.tracks.indexOf(last) + 1 : mx.tracks.length, made = [];
    for (const src of clipboard.tracks) { const t = JSON.parse(JSON.stringify(src)); t.id = newId('t'); t.solo = false; if (mx.tracks.some(x => x.name === t.name)) t.name += ' copy';
      for (const c of t.clips) { c.id = newId('c'); if (c.midi) c.midi = dupMidi(c.midi, clipboard.midis); } made.push(t); }
    mx.tracks.splice(at, 0, ...made); sel.tracks = new Set(made.map(t => t.id)); sel.track = made[0].id;
    changed('struct'); render(); toast(`${made.length} track${made.length === 1 ? '' : 's'} pasted`); return true;
  }
  const base = mx.tracks.indexOf(trackOf(sel.track)), pos = engine.playing ? engine.position() : (engine.stopPos || 0), ids = [];
  if (base < 0) { toast('Select a track to paste into'); return true; }
  for (const it of clipboard.items) { const t = mx.tracks[base + it.dt]; if (!t) continue; if ((t.type === 'midi') !== (it.type === 'midi')) { toast(`${it.type === 'midi' ? 'MIDI' : 'Audio'} clips can only go on ${it.type === 'midi' ? 'MIDI' : 'audio'} tracks`, 'warn'); continue; }
    const c = { ...JSON.parse(JSON.stringify(it.c)), id: newId('c'), start: Math.max(0, pos + it.c.start - clipboard.t0) }; if (c.midi) c.midi = dupMidi(c.midi); t.clips.push(c); ids.push(c.id); }
  selectClips(ids); renderLanes(); changed(); return true;
}
/** Glue: join clips on one track into one clip (MIDI: one part with all the notes; audio: rendered into one sound) */
async function glue(ref) {
  const { t } = ref; let list = [...sel.clips].map(clipRef).filter(r => r && r.t === t).map(r => r.c);
  if (!list.includes(ref.c)) list = [ref.c];
  if (list.length < 2) { const next = t.clips.filter(k => k.start >= clipEnd(ref.c) - 1e-6).sort((a, b) => a.start - b.start)[0]; if (!next) return toast('Select two or more clips on the same track, or click a clip that has another one after it'); list = [ref.c, next]; }
  list.sort((a, b) => a.start - b.start); const a = list[0].start, b = Math.max(...list.map(clipEnd)), sp = spb();
  if (t.type === 'midi') {
    const notes = []; for (const k of list) for (const n of clipNotesBeats(k)) notes.push({ ...n, t: n.t + (k.start - a) / sp });
    const id = hooks.newPart?.(t.name, Math.max(1, Math.round((b - a) / sp)), notes); if (!id) return;
    checkpoint(); t.clips = t.clips.filter(k => !list.includes(k)); const c = { id: newId('c'), midi: id, start: a, offset: 0, len: b - a, loop: false }; t.clips.push(c); sel.clips = new Set([c.id]); renderLanes(); changed('struct'); return;
  }
  const done = busy('Gluing…');
  try {
    const tmp = { ...MX(), buses: [], master: { vol: 0, pan: 0, fx: [] }, tracks: [{ ...t, fx: [], vol: 0, pan: 0, mute: false, solo: false, sends: [], out: undefined, clips: list.map(k => ({ ...k, fadeIn: k === list[0] ? k.fadeIn : 0, fadeOut: k === list[list.length - 1] ? k.fadeOut : 0 })) }] };
    const buf = await renderMix(tmp, RES, { from: a, to: b, tail: 0, master: false }); const id = addBufferAsset(buf, (list[0].name || t.name) + ' (glued)');
    checkpoint(); t.clips = t.clips.filter(k => !list.includes(k)); const c = { id: newId('c'), asset: id, start: a, offset: 0, len: buf.duration, gain: 0, rate: 1, fadeIn: 0, fadeOut: 0, name: (list[0].name || t.name) + ' (glued)' };
    t.clips.push(c); sel.clips = new Set([c.id]); renderLanes(); changed('struct');
  } catch (err) { toast(err.message, 'warn'); } finally { done(); }
}
function clipNotesBeats(k) {   // the notes a MIDI clip actually plays, in beats from the clip start
  const m = midiOf(k.midi); if (!m) return []; const sp = spb(), out = [], loopB = m.beats || 4, off = (k.offset || 0) / sp, lenB = k.len / sp, reps = k.loop ? Math.ceil((lenB + off) / loopB) : 1;
  for (let r = 0; r < reps; r++) for (const n of m.notes) { const t = r * loopB + n.t - off; if (t < -1e-6 || t >= lenB) continue; out.push({ ...n, t, d: Math.min(n.d, lenB - t) }); }
  return out;
}

// ================================================================ follow tempo (time-aware time stretching)
async function retimeClip(c) {
  const a = assetOf(c.edit?.src?.asset || c.asset); if (!a) return;
  if (c.follow) { checkpoint(); c.follow = false; renderLanes(); markDirty(); return toast('The clip no longer follows the tempo'); }
  const src = c.edit?.src || { asset: c.asset, offset: c.offset, len: c.len * (c.rate || 1), reverse: !!c.reverse };
  const sa = assetOf(src.asset), part = sliceBuf(src.reverse ? sa.rev() : sa.buffer, src.offset, src.offset + src.len);
  let found = 0; try { found = (await dsp('tempo', part, {}, 'Finding the tempo of the clip')).bpm; } catch (e) { return toast(e.message, 'warn'); }
  const r = await ask('Follow the project tempo', [{ label: 'Tempo of this clip (BPM)', value: String(found) }, { type: 'note', label: `Pan found ${found} BPM. The project is at ${MX().bpm} BPM: the clip will be stretched to fit, without changing its pitch, and it keeps following when you change the tempo. If the found tempo is half or double the real one, type the right one.` }], 'Stretch');
  if (!r) return; const bpm = Math.max(30, Math.min(300, +r[0] || found)); checkpoint();
  c.tempo = bpm; c.follow = true; await stretchTo(c, bpm / MX().bpm);
}
async function stretchTo(c, abs) { const cur = c.edit?.stretch || ((c.edit?.src ? c.len / c.edit.src.len : 1)); await stretchClip(c, abs / cur); }
async function refollow() {
  const list = MX().tracks.flatMap(t => t.clips.filter(c => c.follow && c.tempo)); if (!list.length) return;
  for (const c of list) await stretchTo(c, c.tempo / MX().bpm);
  toast(`${list.length} clip${list.length > 1 ? 's' : ''} stretched to ${MX().bpm} BPM`);
}

// ================================================================ transport
function seek(t) { engine.seek(t); MX().pos = t; drawPlayhead(t); drawPos(t); }
export async function togglePlay() {
  stopPreview();
  if (recording) return toggleRecord();
  if (engine.playing) { engine.stop(); MX().pos = engine.stopPos; } else { engine.mx = MX(); await engine.play(engine.stopPos); meters(); }
  renderBar();
}
function toggleCycle() { const L = MX().loop; if (L.b - L.a < 0.1) { L.a = 0; L.b = spb() * (MX().sig || 4) * 4; } L.on = !L.on; drawCycle(); renderBar(); markDirty(); if (engine.playing) engine.play(engine.position()); }
function zoom(f, anchorX = null) {
  const main = $('#mxMain'), old = pps(), x = anchorX ?? (main.clientWidth - 210) / 2, tAt = (main.scrollLeft + x) / old;
  MX().zoom = Math.max(4, Math.min(800, old * f)); renderLanes(); main.scrollLeft = tAt * pps() - x; drawRuler(); drawPlayhead(engine.position());
}
function fit() { const end = Math.max(4, projectEnd(MX())); const vw = $('#mxMain').clientWidth - 230; MX().zoom = Math.max(4, Math.min(800, vw / end)); renderLanes(); $('#mxMain').scrollLeft = 0; }

// ---------------- recording
async function toggleRecord() {
  if (recording) {
    const r = recording; recording = null; engine.stop(); renderBar();
    const res = await engine.stopRecording(); $$('.recGhost').forEach(g => g.remove()); updateMonitors();
    if (!res) return toast('Nothing was recorded', 'warn');
    checkpoint(); const ids = []; let b = res.buffer, mono = false;
    for (const tid of r.tracks) {
      const t = trackOf(tid); if (!t) continue; b = res.buffers.get(trackDev(t)) || res.buffer; const ch = t.inCh ?? 0, n = b.numberOfChannels; if (n < 2) mono = true;
      const data = ch < 0 ? [b.getChannelData(Math.min(-ch - 1, n - 1)), b.getChannelData(Math.min(-ch, n - 1))] : [b.getChannelData(Math.min(ch, n - 1))];
      const buf = new AudioBuffer({ numberOfChannels: data.length, length: b.length, sampleRate: b.sampleRate }); data.forEach((d, i) => buf.copyToChannel(d, i));
      const take = t.clips.length + 1, id = addBufferAsset(buf, `${t.name} take ${take}`, { source: 'recording' }, 24); ids.push(id);
      t.clips.push({ id: newId('c'), asset: id, start: res.startPos, offset: 0, len: buf.duration, gain: 0, rate: 1, name: `take ${take}` });
    }
    renderLanes(); changed('struct'); toast(`Recorded ${fmtDur(b.duration)} on ${r.tracks.length} track${r.tracks.length > 1 ? 's' : ''}${mono && r.tracks.length > 1 ? ' (an input has only one channel)' : ''}`);
    await rawPrompt(ids, 'recording'); return;
  }
  const mx = MX(); let armed = mx.tracks.filter(x => x.arm && x.type !== 'midi');
  if (!armed.length) { const t = (trackOf(sel.track)?.type !== 'midi' && trackOf(sel.track)) || mx.tracks.find(x => x.type !== 'midi') || addTrack('Recording'); t.arm = true; armed = [t]; renderHeads(); }
  try {
    await engine.init(); engine.mx = mx;
    engine.recOffset = SET.rec_offset || 0;
    const rec = await engine.startRecording(armed.map(trackDev), () => { });
    recording = { tracks: armed.map(t => t.id), start: engine.stopPos };
    await engine.play(engine.stopPos); rec.startPos = engine.stopPos; recording.start = engine.stopPos; meters(); renderBar();
    for (const t of armed) $(`.mx-lane[data-id="${t.id}"]`)?.insertAdjacentHTML('beforeend', `<div class="clip recording recGhost" style="left:${recording.start * pps()}px;width:2px"><span class="cn">● ${inLabel(t)}</span></div>`);
  } catch (e) { recording = null; toast(e.name === 'NotAllowedError' ? 'Pan may not use the microphone / audio interface. Allow it in the address bar (lock icon) and try again.' : 'Recording failed: ' + e.message, 'warn'); }
}
function growRec(pos) { if (!recording) return; $$('.recGhost').forEach(g => g.style.width = Math.max(2, (pos - recording.start) * pps()) + 'px'); }

// ================================================================ keys (only while the Mixer is showing)
export function mixerKey(e) {
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (pendingToolKey && /^[1-9]$/.test(k) && !ctrl) { pendingToolKey = false; document.querySelector('.menu')?.remove(); setTool(TOOLS[+k - 1][0]); return true; }
  if (ctrl && e.shiftKey && k === 'c') { e.preventDefault(); const t = sel.master ? MX().master : sel.bus ? MX().buses.find(b => b.id === sel.bus) : trackOf(sel.track); if (t) copyFx(t); return true; }
  if (ctrl && e.shiftKey && k === 'v') { e.preventDefault(); pasteFx(sel.master ? [MX().master] : selTracks()); return true; }
  if (ctrl && k === 't') { e.preventDefault(); splitAtPlayhead(); return true; }
  if (ctrl && k === 'd') { e.preventDefault(); duplicateSel(); return true; }
  if (ctrl && !e.shiftKey && (k === 'c' || k === 'x')) { if (copySel(k === 'x')) { e.preventDefault(); return true; } return false; }
  if (ctrl && !e.shiftKey && k === 'v') { e.preventDefault(); return pasteSel(); }
  if (ctrl && k === 'a') { e.preventDefault(); selectClips(MX().tracks.flatMap(t => t.clips.map(c => c.id))); return true; }
  if (ctrl && e.shiftKey && k === 'n') { e.preventDefault(); addTrack(); return true; }
  if (ctrl || e.altKey) return false;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); return true; }
  if (k === 'enter' || k === 'home') { seek(MX().loop?.on ? MX().loop.a : 0); return true; }
  if (k === 'r') { toggleRecord(); return true; }
  if (k === 'c') { toggleCycle(); return true; }
  if (k === 'k') { MX().metro = !MX().metro; renderBar(); return true; }
  if (k === 'x') { toggleStrips(); return true; }
  if (k === 'a') { toggleAuto(); return true; }
  if (k === 'z') { fit(); return true; }
  if (k === 'delete' || k === 'backspace') { if (sel.clips.size) deleteSel(); else if (selTracks().length) deleteTracks(selTracks()); return true; }
  if (k === 't' && !e.shiftKey) { toolMenu(); return true; }
  if (k === 'escape' && !document.querySelector('.menu, .modal.open')) { toolMenu(); return true; }
  const t = trackOf(sel.track);
  if (t && k === 'm') { t.mute = !t.mute; render(); changed('mix'); return true; }
  if (t && k === 's') { t.solo = !t.solo; render(); changed('mix'); return true; }
  if (k === 'arrowleft' || k === 'arrowright') { seek(Math.max(0, engine.position() + (k === 'arrowleft' ? -1 : 1) * spb() * (e.shiftKey ? MX().sig || 4 : 1))); return true; }
  return false;
}
export const mixerSel = () => sel;
export function onShow() { engine.mx = MX(); engine.setProject(MX()); render(); requestAnimationFrame(() => { drawRuler(); }); }
export function onHide() { if (engine.playing && !recording) { engine.stop(); renderBar(); } }
export function resetSel() { sel = { track: null, tracks: new Set(), clips: new Set(), master: false, bus: null }; }
export { fmtDur };
