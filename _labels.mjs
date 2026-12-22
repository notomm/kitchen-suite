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
const map = new Map();   // English label → Italian
for (const [k, v] of Object.entries(en)) if (it[k] && it[k] !== v) map.set(v, it[k]);
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const out = [];
for (const f of fs.readdirSync(path.join(DIR, 'done')).filter((f) => f.endsWith('.html'))) {
  const s = fs.readFileSync(path.join(DIR, 'done', f), 'utf8');
  const seen = new Set();
  for (const m of s.matchAll(/<(b|i|td|th|strong|em|figcaption|li|p|dt|dd)>\s*([^<>]{2,60}?)\s*<\/(b|i|td|th|strong|em|figcaption|li|p|dt|dd)>/g)) {
    const txt = strip(m[2]);
    if (map.has(txt) && !seen.has(txt)) { seen.add(txt); out.push([f, txt, map.get(txt)]); }
  }
}
for (const [f, e, t] of out) console.log(`${f}: "${e}" → "${t}"`);
console.log('\nTOTAL label mismatches:', out.length, 'in', new Set(out.map((r) => r[0])).size, 'files');
