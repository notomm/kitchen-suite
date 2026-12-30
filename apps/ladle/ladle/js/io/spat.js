// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spatula (.spat) → artboard: 2D nodes and sprites with their animations. Puppets come in as pictures in their rest pose.
import { unzip } from './ladl.js';
import { draft, node2D, settle, shiftKeys, convertTracks, animOf } from './draft.js';
import { rest, walk } from '../core/doc.js';
export async function importSpat(bytes, name) {
  let z, doc; try { z = await unzip(bytes); doc = JSON.parse(new TextDecoder().decode(z.get('project.json'))); } catch { throw new Error('not-spat'); } if (doc.format !== 'spatula-project') throw new Error('not-spat');
  const O = doc.objects || [], two = O.filter((o) => o.type === 'node2d' || o.type === 'sprite'); if (!two.length) throw new Error('no-2d'); const size = doc.view?.canvas || [1280, 720], D = draft(name || doc.name, size[0], size[1]), note = (k) => D.notes.add(k), ids = new Map(), assets = new Map(); if (O.some((o) => /3d$|^model$|gridmap/.test(o.type))) note('imp.3d');
  const pic = (id) => { if (assets.has(id)) return assets.get(id); const a = doc.assets?.[id], b = a && z.get(a.file); let r = null; if (b) { r = { id: 'i' + id, name: a.name.replace(/\.\w+$/, ''), ext: a.file.split('.').pop().toLowerCase(), bytes: b, w: a.meta?.w, h: a.meta?.h }; D.assets.push(r); } assets.set(id, r); return r; };
  const build = (parent, path) => two.filter((o) => (o.parent || null) === parent).sort((a, b) => (a.props?.z_index || 0) - (b.props?.z_index || 0)).map((o) => {
    const p = o.props || {}, base = { name: o.name, pos: p.position || [0, 0], rot: p.rotation || 0, scale: [...(p.scale || [1, 1])], mod: p.modulate || [1, 1, 1, 1], visible: p.visible !== false }; if (p.skew) note('imp.skew'); if (o.rig?.bones?.length || o.follow) note('imp.puppet'); let n; const a = o.type === 'sprite' && pic(o.asset);
    if (a) { const w = a.w || 100, h = a.h || 100, f = p.offset || [0, 0]; n = node2D('image', { ...base, asset: a.id, box: { x: f[0] - (p.centered === false ? 0 : w / 2), y: f[1] - (p.centered === false ? 0 : h / 2), w, h } }); if (p.flip_h) n.sx *= -1; if (p.flip_v) n.sy *= -1; } else n = node2D('group', base);
    const full = path ? path + '/' + o.name : o.name; ids.set(full, n.id); if (o.swap) { note('imp.swap'); } n.children = build(o.id, full); if (o.swap) for (const k of n.children) k.visible = k.name === p.expression || k.name.endsWith('_' + p.expression); return n; });
  D.nodes = build(null, ''); const byId = new Map(); walk(D.nodes, (n) => { byId.set(n.id, n); });
  for (const a of doc.anims || []) { if (a.name === 'RESET') continue; const T = []; for (const t of a.tracks || []) { if (t.enabled === false || !t.keys?.length) continue; const i = t.path.lastIndexOf(':'), node = ids.get(t.path.slice(0, i)), sub = t.path.slice(i + 1); if (!node) { note(/Skeleton2D/.test(t.path) ? 'imp.puppet' : 'imp.tracks'); continue; } if (t.type === 'bezier') T.push({ node, prop: sub, bezier: t.keys.map((k) => ({ t: k.t, v: k.v, in: k.in || [0, 0], out: k.out || [0, 0] })), keys: [] }); else if (t.type === 'value' && /^(position|rotation|scale|modulate|visible)$/.test(sub)) T.push({ node, prop: sub, keys: t.keys, step: t.update === 'discrete' || t.interp === 'nearest', cubic: /cubic/.test(t.interp || '') }); else note('imp.tracks'); }
    const tr = convertTracks(T, (id, p) => rest(byId.get(id), p), D.notes, note); if (tr.length) D.anims.push(animOf(a.name, a.length, a.loop, tr)); }
  shiftKeys(D.anims, settle(D.nodes)); return D;
}
