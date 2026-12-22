import fs from 'fs';
import path from 'path';
const DIR = 'translation-kits/it';
const NS = ['common', 'whisk', 'pan', 'spatula', 'diffuser', 'colander', 'kitchen-suite-manager'];
const en = {}, it = {};
for (const ns of NS) {
  Object.assign(en, JSON.parse(fs.readFileSync(path.join('packages/suite-core/i18n/en/ui', `${ns}.json`), 'utf8')));
  for (const f of fs.readdirSync(path.join(DIR, 'done')).filter((f) => new RegExp(`^${ns}-\\d+\\.json$`, 'i').test(f)))
    Object.assign(it, JSON.parse(fs.readFileSync(path.join(DIR, 'done', f), 'utf8')));
}
const map = new Map();
for (const [k, v] of Object.entries(en)) if (it[k] && it[k] !== v) map.set(v, it[k]);
map.delete('Time');   // the app's Italian "Ora" is wrong for a duration (the Pitch & Time editor)
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const re = /<(b|i|td|th|strong|em|figcaption|dt|dd)>\s*([^<>]{2,60}?)\s*<\/(b|i|td|th|strong|em|figcaption|dt|dd)>/g;
let total = 0;
for (const f of fs.readdirSync(path.join(DIR, 'done')).filter((f) => f.endsWith('.html'))) {
  const p = path.join(DIR, 'done', f);
  let s = fs.readFileSync(p, 'utf8'), n = 0;
  s = s.replace(re, (m, o, text, c) => { const t = strip(text); if (!map.has(t)) return m; n++; return m.replace(text, () => map.get(t)); });
  if (n) { fs.writeFileSync(p, s); total += n; console.log(`${f}: ${n}`); }
}
console.log('total label replacements:', total);
