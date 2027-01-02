// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// "All layers": a switch, off in every project you open, that makes an edit on all the layers at once (the faces of a portrait, the frames of a move).
// Hidden layers change too; locked ones never do. Liquify, the effect gallery and, in the Raster workspace, Move, Flip, Clear and Puppet pins look at it.
import { $$, esc, toast } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, walk, piece } from './core/doc.js';
import { T } from './text.js';
export const ALL = { on: false };
export function every(v = !ALL.on, quiet = false) { if (ALL.on === v) return; ALL.on = v; if (!quiet) toast(T(v ? 'all.is_on' : 'all.is_off')); emit('every'); }
/** the layers of an artboard that are not groups, the one at the back first, without locked ones (or those in a locked group) */
export function leavesOf(p = piece()) { const out = []; const go = (L) => { for (const n of L) { if (n.locked) continue; if (n.type !== 'group') out.push(n); go(n.children); } }; if (p) go(p.nodes); return out; }
export const everyItem = () => [T('all.title'), () => every(), 'Ctrl+Shift+L', !P.doc, ALL.on, 'layers'];
export const everyButton = () => `<button data-every class="tog ${ALL.on ? 'on' : ''}" title="${esc(T('all.tip'))}">${ic('layers', 14)} ${esc(T('all.title'))}</button>`;
export function initEvery() { const show = () => $$('.pnl > [data-every]').forEach((b) => { b.classList.toggle('on', ALL.on); b.setAttribute('aria-pressed', ALL.on); }); $$('.pnl > [data-every]').forEach((b) => { b.innerHTML = ic('layers', 14) + ' ' + esc(T('all.title')); b.title = T('all.tip'); b.onclick = () => every(); }); on('every', show); on('open', () => every(false, true)); show(); }
