// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Link to game. Artboards that came from a Godot scene and that scene stay in step:
//   Ladle → game   saving writes what changed into the .tscn (io/tosource.js); new artboards go to res://ladle/, an Unreal project that was exported once gets its widgets again
//   game → Ladle   a scene that changed (in Godot, or by somebody who writes the files) is read again and merged (io/pull.js)
// doc.link = { on, moved: { old folder: folder on this computer } }. The link can be off: "Refresh" and "Update the game" do both by hand.
import { $, esc, toast, choose, NATIVE, menuAt } from './ui.js';
import { ic } from './icons.js';
import { P, piece, walk, checkpoint, changed, emit, setPiece } from './core/doc.js';
import { patchScene, remember, differs, gameSnap } from './io/tosource.js';
import { mergeScene } from './io/pull.js';
import { readScene, adoptParts } from './io/import.js';
import { penFiles } from './io/topen.js';
import { applyDraft, readScreens } from './io/import.js';
import { T } from './text.js';
const LOOKS = 'res://ladle/looks.gd', SCREENS = 'res://ladle/screens.ladlepen';
let io = null, busy = false, state = 'off', last = []; export const setup = (o) => { io = o; setInterval(tick, 1500); };
const enc = (t) => new TextEncoder().encode(t), dec = (b) => new TextDecoder().decode(b), local = (root, res) => root + '/' + res.slice(6), ours = () => (P.doc?.pieces || []).filter((p) => p.src?.file && (p.src.kind === 'tscn' || p.src.kind === 'pen'));
export const canSave = () => ours().length > 0 || !!P.doc?.out?.unreal, linked = () => !!P.doc?.link?.on;
const here = async (r, p) => !!r && await NATIVE.exists(r + '/project.godot') && await NATIVE.exists(local(r, p.src.file));
/** the game's folder on this computer, or null */
const rootOf = async (p) => { const was = p.src.root, moved = P.doc.link?.moved?.[was]; return await here(moved, p) ? moved : await here(was, p) ? was : null; };
/** asks where the game is now */
async function findGame() {
  const p = ours()[0]; if (!p) return null; const was = p.src.root; if (await choose(T('link.where'), esc(T('link.where_text', { path: was || '?' })), [['x', T('b.cancel')], ['ok', T('link.find'), true]]) !== 'ok') return null; const d = await NATIVE.dialog({ mode: 'folder', title: T('link.where') }); if (!d) return null;
  const r = await NATIVE.godotRoot(d + '/project.godot'); if (!r || !await here(r, p)) { toast(T('link.not_there', { file: p.src.file }), 'warn'); return null; } const L = (P.doc.link ||= { on: false }); L.moved = {}; for (const q of ours()) L.moved[q.src.root] = r; P.dirty = true; return r;
}
const seen = new Map();   // file → time of the last change that Ladle knows
const stamp = async (paths) => { const t = await NATIVE.times(paths); paths.forEach((f, i) => seen.set(f, t[i])); };
/** the files an artboard is made from: its scene and its pictures */
const filesOf = (p, root) => { const S = new Set([local(root, p.src.file)]); walk(p.nodes, (n) => { const a = P.doc.assets[n.asset]; if (a?.res) S.add(local(root, a.res)); }); return [...S]; };

/** game → Ladle. only = artboards to look at; → { changed, added, removed, kept } */
export async function pull(only = null, quiet = false) {
  const L = (only || ours()).filter((p) => p.src.kind === 'tscn'), sum = { changed: 0, added: 0, removed: 0, kept: [], boards: 0 }; let first = true; const cur = P.cur; for (const p of L) { const root = await rootOf(p); if (!root) return null; const path = local(root, p.src.file); let d; try { d = await readScene(path); } catch (e) { console.warn(e); toast(T('link.unreadable', { name: p.name, why: e.message }), 'warn'); continue; } if (first) { checkpoint(); first = false; } await adoptParts(d); const r = mergeScene(p, d); await stamp(filesOf(p, root)); for (const k of ['changed', 'added', 'removed']) sum[k] += r[k]; sum.kept.push(...r.kept.map((n) => `${p.name} › ${n}`)); if (r.changed + r.added + r.removed) sum.boards++; }
  const base = !only && ours()[0] ? await rootOf(ours()[0]) : null, drawn = base ? await pullScreens(base) : 0, n = sum.changed + sum.added + sum.removed; if (n) { if (P.cur !== cur) setPiece(cur); emit('piece'); emit('select'); changed(); toast(T('link.pulled', { n: sum.boards })); } else if (!quiet && !drawn) toast(T('link.same')); if (sum.kept.length) await choose(T('link.kept'), `${esc(T('link.kept_text'))}<ul class="notes">${sum.kept.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>`, [['ok', 'OK', true]]); return sum;
}
/** the screens that were written down in the running game (F7): new ones become artboards, known ones are replaced unless they have changes that are not saved */
async function pullScreens(root, quiet) {
  const f = local(root, SCREENS); if (!await NATIVE.exists(f)) return 0; const t = (await NATIVE.times([f]))[0]; seen.set(f, t); const L = await readScreens(await NATIVE.readFile(f), root + '/project.godot'), calls = (nodes) => { const S = new Set(); walk(nodes, (n) => { if (n.pen) S.add(n.pen.t.replace(/\.at\("[^"]*"\)/g, '')); }); return S; }, cur = P.cur; let n = 0, first = true; const kept = [];
  for (const d of L) { if (!d.src) continue; const A = calls(d.nodes), like = (p) => { const B = calls(p.nodes); let k = 0; A.forEach((x) => { if (B.has(x)) k++; }); return k / Math.max(1, A.size + B.size - k); }, p = ours().filter((q) => q.src.kind === 'pen' && q.src.screen === d.src.screen && q.src.file === d.src.file).map((q) => [q, like(q)]).filter(([, k]) => k >= 0.5).sort((a, b) => b[1] - a[1])[0]?.[0]; if (first) { checkpoint(); first = false; }
    if (!p) { await applyDraft(d, { step: false }); n++; continue; } if (JSON.stringify(shape(p.nodes)) === JSON.stringify(shape(d.nodes))) continue; if (differs(p)) { kept.push(p.name); continue; } await adoptParts(d); const mine = p.nodes.filter((q) => q.extra); p.nodes = [...d.nodes, ...mine]; p.bg = d.bg; Object.assign(p.src, d.src, { root: p.src.root }); remember(p); n++; }
  if (n) { if (cur && P.doc.pieces.some((p) => p.id === cur)) setPiece(cur); emit('piece'); emit('select'); changed(); toast(T('link.screens', { n })); } if (kept.length) toast(T('link.screen_kept', { name: kept.join(', ') }), 'warn'); return n;
}
const shape = (L) => { const r = []; walk(L, (n) => { if (!n.extra) r.push([n.type, n.text, n.x, n.y, n.w, n.h, n.rot, n.style?.fill, n.style?.size, n.mod]); }); return r; };
/** the version from before the first save, and the one from before this save */
async function backup(root, path, bytes) { const f = root + '/.ladle/backup/' + path.slice(root.length + 1).replace(/[\\/]/g, '__'); if (!await NATIVE.exists(f + '.first')) await NATIVE.writeFile(f + '.first', bytes); await NATIVE.writeFile(f + '.last', bytes); }
/** Ladle → game. all = the whole project, else the open artboard. → { n, notes } or null */
export async function push(all = true, quiet = false) {
  io.end(); const L = (all ? ours() : ours().filter((p) => p.id === P.cur)).filter(differs), notes = [], fresh = all && ours().length ? P.doc.pieces.filter((p) => !p.src && p.nodes.length && !p.comp) : []; let n = 0, root0 = null; const written = new Set(), penDone = new Set();
  for (const p of L) { const root = await rootOf(p); if (!root) return null; root0 = root; const path = local(root, p.src.file); if (p.src.kind === 'pen') { if (penDone.has(p)) continue; const at = local(root, LOOKS), old = await NATIVE.readFile(path), text = dec(old); if (!text.includes('LadlePen')) { notes.push({ kind: 'convert', key: 'pen.no_pen', vars: { name: p.name, file: p.src.file } }); continue; } const same = [p, ...ours().filter((q) => q !== p && q.src.kind === 'pen' && q.src.file === p.src.file && q.src.screen === p.src.screen)], r = penFiles(same, P.doc, text, await NATIVE.exists(at) ? dec(await NATIVE.readFile(at)) : ''); notes.push(...r.notes); if (r.changed) { for (const [f, v] of r.files) { const to = local(root, f); if (f === p.src.file) await backup(root, path, old); if (!written.has(f) || typeof v === 'string') { written.add(f); await NATIVE.writeFile(to, await io.bytes(v)); } } n++; emit('change'); } for (const q of same) { remember(q); penDone.add(q); } await stamp([path]); continue; }
    if (seen.has(path) && (await NATIVE.times([path]))[0] !== seen.get(path)) await pull([p], true);   // the game changed in the meantime: both, not only the last one
    const old = await NATIVE.readFile(path), r = patchScene(dec(old), p, P.doc); r.notes.forEach((q) => notes.push({ ...q, vars: { ...q.vars, name: q.vars.name ? `${p.name} › ${q.vars.name}` : p.name } })); for (const [f, v] of r.files) if (!written.has(f)) { written.add(f); await NATIVE.writeFile(local(root, f), await io.bytes(v)); }
    if (r.changed) { await backup(root, path, old); await NATIVE.writeFile(path, enc(r.text)); n++; } for (const [a, g] of r.made) a.gd = g; if (Object.keys(r.covered).length) p.src.cover = r.covered; else delete p.src.cover; remember(p); const d = await readScene(path); p.src.game = await asKept(d); await stamp(filesOf(p, root)); }
  if (fresh.length) { const root = root0 || await rootOf(ours()[0]); if (!root) return null; const r = await io.godot(fresh); for (const [f, b] of r.files) { const to = `${root}/ladle/${f}`, was = await NATIVE.exists(to) ? await NATIVE.readFile(to) : null; if (!was || was.length !== b.length || was.some((v, i) => v !== b[i])) { await NATIVE.writeFile(to, b); if (f.endsWith('.tscn')) n++; } } }
  if (all && P.doc.out?.unreal && await NATIVE.exists(P.doc.out.unreal)) { const r = await io.unreal(P.doc.pieces.filter((p) => !p.comp)); await io.write(P.doc.out.unreal, r.files); n++; }
  last = notes; io.title(); if (n) toast(T('link.pushed', { n }) + (notes.some((q) => q.kind === 'convert') ? ' ' + T('link.see_notes') : '')); else if (!quiet) toast(T('link.same')); return { n, notes };
}
/** the file as it is now, with the ids and names that the project gives its parts */
async function asKept(d) { await adoptParts(d); return gameSnap(d.nodes, d.anims, d.bg); }

export async function save() { if (linked() && ours().length) { const r = await guarded(() => push(true, true)); if (r === null) setState('lost'); else return r; } }
async function guarded(f) { if (busy) return; busy = true; setState('busy'); try { const r = await f(); setState(linked() ? (r === null ? 'lost' : 'on') : 'off'); return r; } catch (e) { console.warn(e); toast(T('err.save', { why: e.message }), 'warn'); setState('lost'); } finally { busy = false; } }
/** looks at the game's files */
async function tick() { if (!NATIVE || busy || !linked() || !ours().length || P.playing || document.querySelector('.modal:not([hidden]) .mini')) return; const p0 = ours()[0], root = await rootOf(p0); if (!root) return setState('lost'); if (state === 'lost') setState('on'); const all = new Map(); for (const p of ours()) if (p.src.kind === 'tscn') for (const f of filesOf(p, root)) { if (!all.has(f)) all.set(f, []); all.get(f).push(p); } const F = [...all.keys()], t = await NATIVE.times(F), hit = new Set(); F.forEach((f, i) => { if (!seen.has(f)) seen.set(f, t[i]); else if (t[i] && seen.get(f) !== t[i]) all.get(f).forEach((p) => hit.add(p)); }); const sf = local(root, SCREENS), st = (await NATIVE.times([sf]))[0]; if (!seen.has(sf)) seen.set(sf, st); else if (st && seen.get(sf) !== st) await guarded(() => pullScreens(root)); if (hit.size) await guarded(() => pull([...hit], true)); }
/** turns the link on: finds the game, then brings both sides together */
export async function link() {
  if (!ours().length) return toast(T('link.none'), 'warn'); if (!await rootOf(ours()[0]) && !await findGame()) return; const L = (P.doc.link ||= {}); const mine = ours().filter(differs).length; let theirs = 0; for (const p of ours()) if (p.src.kind === 'tscn') try { const d = await readScene(local(await rootOf(p), p.src.file)); if (JSON.stringify(await asKept(d)) !== JSON.stringify(p.src.game)) theirs++; } catch { /* said later */ }
  if ((mine || theirs) && await choose(T('link.meet'), esc(T('link.meet_text', { mine, theirs })), [['x', T('b.cancel')], ['ok', T('link.merge'), true]]) !== 'ok') return; L.on = true; P.dirty = true; await guarded(async () => { const r = theirs ? await pull(null, true) : {}; return r && await push(true, true); }); io.title(); if (state === 'on') toast(T('link.on'));
}
export function unlink() { if (P.doc.link) P.doc.link.on = false; P.dirty = true; setState('off'); toast(T('link.off')); }
export const refresh = async () => { if (await guarded(() => pull(null)) === null) { if (await findGame()) await guarded(() => pull(null)); } };
export const update = async (all) => { if (!canSave()) return toast(T('link.none'), 'warn'); if (await guarded(() => push(all)) === null) { if (await findGame()) await guarded(() => push(all)); } };
const setState = (s) => { if (s === state) return; state = s; button(); };
export const menu = () => [[linked() ? T('link.stop') : T('link.start'), () => (linked() ? unlink() : link()), '', !ours().length, linked(), 'link'], null, [T('link.refresh'), refresh, 'Ctrl+Alt+R', !ours().length, false, 'download'], [T('link.update'), () => update(true), 'Ctrl+Alt+S', !canSave(), false, 'upload'], [T('link.update_one'), () => update(false), '', !piece()?.src, false, ''], null, [T('link.folder'), async () => { if (await findGame() && linked()) await link(); }, '', !ours().length, false, 'folder-open'], [T('link.notes'), () => io.agree(last, 'Godot'), '', !last.length, false, 'message-square']];
export function button() { const b = $('#backBtn'); if (!b) return; b.hidden = !NATIVE || !canSave(); if (b.hidden) return; const s = linked() ? (state === 'off' ? 'on' : state) : 'off'; b.className = 'icb link-' + s + (linked() ? ' on' : ''); b.innerHTML = `${ic('link', 15)} ${esc(T('link.' + { off: 'button', on: 'is_on', lost: 'is_lost', busy: 'is_busy' }[s]))}`; b.title = T('link.tip'); b.onclick = () => (s === 'lost' ? link() : menuAt(b, menu())); }
