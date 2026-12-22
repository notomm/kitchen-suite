import fs from 'fs';
const en = fs.readFileSync('translation-kits/it/manuals/pan--mixer.html', 'utf8');
const it = fs.readFileSync('_mixer_tmp.html', 'utf8');
const tags = (s) => [...String(s).matchAll(/<\/?([a-z][a-z0-9]*)/gi)].map((m) => m[1].toLowerCase()).sort().join(',');
const pics = (s) => [...String(s).matchAll(/\bsrc="([^"]+)"/g)].map((m) => m[1]).sort().join(',');
const a = tags(it), b = tags(en);
const count = (t) => { const c = new Map(); for (const x of t.split(',')) c.set(x, (c.get(x) || 0) + 1); return c; };
const ca = count(a), cb = count(b); const keys = new Set([...ca.keys(), ...cb.keys()]);
let diff = 0; for (const k of keys) { const d = (ca.get(k) || 0) - (cb.get(k) || 0); if (d) { console.log('tag diff', k, d); diff += Math.abs(d); } }
console.log('tags equal:', a === b, 'totalDiff:', diff);
console.log('pics equal:', pics(it) === pics(en));
fs.writeFileSync('translation-kits/it/done/pan--mixer.html', it.replace(/\s*$/, '') + '\n');
console.log('written done/pan--mixer.html', fs.statSync('translation-kits/it/done/pan--mixer.html').size, 'bytes');
