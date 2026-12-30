// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Illustrator's own data inside an .ai file: layers, groups, names and hidden objects, which the file's PDF part does not have. No DOM.
// It is a list of PostScript-like commands, several per line; Spatula's tools/ai_native.py reads the same format.
import { pathBounds, apply, boundsOf, parts } from '../core/geom.js';
import { unzstd } from './zstd.js';
const latin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return s; };
const utf8 = (s) => { const t = s.replace(/\\([0-7]{1,3}|[\s\S])/g, (_, c) => (/^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : { n: '\n', r: '\r', t: '\t' }[c] ?? c)); try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(t, (c) => c.charCodeAt(0))); } catch { return t; } };
/** Start_x20_button_1_ → Start button */
export const cleanName = (s) => utf8(s).replace(/_\d+_$/, '').replace(/_x([0-9A-F]{2,4})_/g, (_, c) => String.fromCharCode(parseInt(c, 16))).replace(/_/g, ' ').trim();

/** the text of the private data, or null when the file has none. unzlib = the program's own unpacker */
export function privateText(bytes, unzlib) {
  const s = latin(bytes), at = new Map(); for (const m of s.matchAll(/(?:^|[\r\n ])(\d+) 0 obj\b/g)) at.set(+m[1], m.index + m[0].length);
  const stream = (id) => { const from = at.get(id); if (from === undefined) return null; const k = s.indexOf('stream', from), head = s.slice(from, k), len = head.match(/\/Length (\d+)( 0 R)?/); if (!len) return null; const n = len[2] ? parseInt(s.slice(at.get(+len[1]), at.get(+len[1]) + 24).trim(), 10) : +len[1]; let a = k + 6; if (s[a] === '\r') a++; if (s[a] === '\n') a++; const d = bytes.subarray(a, a + n); return /FlateDecode/.test(head) ? unzlib(d) : d; };
  let hay = s; if (!/\/AIPrivateData1 /.test(hay)) { hay = ''; for (const [id, from] of at) if (/^\s*<<[^>]{0,400}\/ObjStm/.test(s.slice(from, from + 420))) { try { hay += latin(stream(id)) + '\n'; } catch { /* another one may have it */ } } }
  const ids = new Map(); for (const m of hay.matchAll(/\/AIPrivateData(\d+) (\d+) 0 R/g)) ids.set(+m[1], +m[2]); if (!ids.size) return null; const P = [...ids].sort((a, b) => a[0] - b[0]).map(([, id]) => stream(id)); if (P.some((x) => !x)) return null;
  const all = new Uint8Array(P.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of P) { all.set(x, p); p += x.length; } const tag = latin(all.subarray(0, 24)); return latin(tag.startsWith('%AI24_ZStandard_Data') ? unzstd(all.subarray(20)) : tag.startsWith('%AI12_CompressedData') ? unzlib(all.subarray(20)) : all);
}

const TOKEN = /\((?:[^()\\]|\\[\s\S])*\)|\[[^\]]*\]|[^\s()[\]]+/g, NUM = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
/** → { root, boards: [{ name, x, y, w, h }] }. Every object: { type: group | path | image | text, name, hidden, locked, kids?, clip?, path?, box?, fill, stroke, w, op }, y down */
export function parsePrivate(s) {
  const boards = []; for (const m of s.matchAll(/\(PositionPoint1\)/g)) { const a = s.lastIndexOf('/Dictionary :', m.index), b = s.indexOf('%_; ,', m.index), d = s.slice(a, b < 0 ? a + 2000 : b), pt = (k) => d.match(new RegExp(`(-?[\\d.e+-]+) (-?[\\d.e+-]+) /RealPointRelToROrigin\\s+%_ \\(PositionPoint${k}\\)`)), p = pt(1), q = pt(2); if (!p || !q) continue; const nm = d.match(/\(((?:[^()\\]|\\.)*)\) \/UnicodeString \(Name\)/); boards.push({ name: nm ? utf8(nm[1]) : '', x: Math.min(+p[1], +q[1]), y: Math.min(0 - p[2], 0 - q[2]), w: Math.abs(q[1] - p[1]), h: Math.abs(q[2] - p[2]) }); }
  const root = { type: 'group', name: '', kids: [] }, stack = [root], st = { fill: [0, 0, 0], stroke: [0, 0, 0], w: 1, even: false, op: 1, hidden: false, locked: false }; let i = s.indexOf('%AI5_BeginLayer'), path = [], cur = null, comp = null, last = null, clip = false, newLayer = false; if (i < 0) return { root, boards };
  const put = (o) => { o.name ||= ''; o.hidden = !!(o.hidden ?? st.hidden); o.locked = st.locked; stack.at(-1).kids.push(o); last = o; return o; }, open = (o) => { put(o); stack.push(o); }, close = () => { if (stack.length > 1) last = stack.pop(); };
  const to = (x, y, c1, c2) => { if (!cur) return; const a = cur.pts.at(-1); if (c1) a.o = [c1[0] - a.x, -c1[1] - a.y]; cur.pts.push({ x, y: -y, i: c2 ? [c2[0] - x, y - c2[1]] : [0, 0], o: [0, 0] }); }, pen = () => { const a = cur.pts.at(-1); return [a.x, -a.y]; };
  const paint = (op) => {
    const fill = /[fFbB]/.test(op), line = /[sSbB]/.test(op); if (cur && /[fsbn]/.test(op)) shut(); const P = path.filter((p) => p.pts.length > 1); path = []; cur = null; if (!P.length) { clip = false; return; } const whole = { ...P[0], ...(P.length > 1 ? { subs: P.slice(1) } : {}) };
    if (clip) { clip = false; stack.at(-1).clip = whole; return; } if (comp) { comp.P.push(...P); if (fill || line) comp.look = look(fill, line); return; } if (fill || line) put({ type: 'path', path: rule(whole), box: pathBounds(whole), ...look(fill, line) });
  }, look = (fill, line) => ({ fill: fill ? [...st.fill, st.op] : null, stroke: line ? [...st.stroke, st.op] : null, w: st.w }), rule = (p) => (st.even ? { ...p, rule: 'evenodd' } : p), shut = () => { cur.closed = true; const f = cur.pts[0], l = cur.pts.at(-1); if (cur.pts.length > 2 && Math.hypot(f.x - l.x, f.y - l.y) < 1e-3) { f.i = l.i; cur.pts.pop(); } };
  const cmyk = (a) => a.slice(0, 3).map((v) => (1 - v) * (1 - a[3]));
  while (i < s.length) {
    let e = i; while (e < s.length && s[e] !== '\r' && s[e] !== '\n') e++; const line = s.slice(i, e); i = e + 1;
    if (line.startsWith('%%BeginData:')) { i += parseInt(line.slice(12), 10) || 0; continue; } if (line.startsWith('%AI5_BeginLayer')) { newLayer = true; continue; } if (line.startsWith('%%PageTrailer')) break;
    if (line.startsWith('%_/XMLUID')) { const m = line.match(/\/XMLUID : \((.*?)\)/); if (m && last && !last.name) last.name = cleanName(m[1]); continue; }
    if (/^(%_)?\/AI11Text :/.test(line)) { put({ type: 'text', name: '' }); continue; } if (line[0] === '%' || line[0] === '/') continue;
    let a = []; for (const t of line.match(TOKEN) || []) { if (NUM.test(t)) { a.push(+t); continue; } if (t[0] === '(' || t[0] === '[') { a.push(t); continue; }
      switch (t) {
        case 'm': cur = { closed: false, pts: [{ x: a[0], y: -a[1], i: [0, 0], o: [0, 0] }] }; path.push(cur); break; case 'l': case 'L': to(a[0], a[1]); break; case 'c': case 'C': to(a[4], a[5], [a[0], a[1]], [a[2], a[3]]); break; case 'v': case 'V': if (cur) to(a[2], a[3], pen(), [a[0], a[1]]); break; case 'y': case 'Y': to(a[2], a[3], [a[0], a[1]], [a[2], a[3]]); break;
        case 'h': if (cur) shut(); break; case 'W': clip = true; break; case 'f': case 'F': case 's': case 'S': case 'b': case 'B': case 'n': case 'N': paint(t); break;
        case 'Xa': if (a.length >= 3) st.fill = a.slice(-3); break; case 'XA': if (a.length >= 3) st.stroke = a.slice(-3); break; case 'k': if (a.length === 4) st.fill = cmyk(a); break; case 'K': if (a.length === 4) st.stroke = cmyk(a); break; case 'g': if (a.length === 1) st.fill = [a[0], a[0], a[0]]; break; case 'G': if (a.length === 1) st.stroke = [a[0], a[0], a[0]]; break;
        case 'w': if (a.length) st.w = a[0]; break; case 'D': case 'XR': st.even = a[0] === 1; break; case 'Xy': if (a.length > 1) st.op = a[1]; break; case 'Xw': st.hidden = a[0] === 1; break; case 'A': st.locked = a[0] === 1; break;
        case 'u': case 'q': open({ type: 'group', name: '', kids: [], op: st.op }); break; case 'U': case 'Q': close(); break; case '*u': comp = { P: [], look: null }; break;
        case '*U': if (comp?.look && comp.P.length) { const w = { ...comp.P[0], ...(comp.P.length > 1 ? { subs: comp.P.slice(1) } : {}) }; put({ type: 'path', path: rule(w), box: pathBounds(w), ...comp.look }); } else if (clip && comp?.P.length) stack.at(-1).clip = { ...comp.P[0], subs: comp.P.slice(1) }; clip = false; comp = null; break;
        case 'Xh': { const m = typeof a[0] === 'string' && a[0].match(/-?[\d.]+(?:e-?\d+)?/gi)?.map(Number); if (m?.length === 6 && a[1] && a[2]) put({ type: 'image', name: '', box: boundsOf([[0, 0], [a[1], 0], [a[1], a[2]], [0, a[2]]].map(([x, y]) => { const q = apply(m, x, y); return [q[0], -q[1]]; })) }); break; }
        case 'Lb': if (newLayer) { open({ type: 'group', layer: true, name: '', kids: [], hidden: a[0] === 0, op: 1 }); stack.at(-1).locked = a[2] === 0; newLayer = false; } break; case 'Ln': if (typeof a[0] === 'string') stack.at(-1).name = utf8(a[0].slice(1, -1)); break; case 'LB': close(); break;
      } a = []; } }
  return { root, boards };
}
export const move = (p, x, y) => { const c = structuredClone(p); for (const q of parts(c)) for (const t of q.pts) { t.x += x; t.y += y; } return c; };
