import fs from 'fs';
import path from 'path';
const DIR = 'translation-kits/it';
const strip = (x) => x.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const sent = (x) => {
  const t = strip(x);
  return t.split(/(?<=[.!?;:])\s+|\n/).map((s) => s.trim()).filter((s) => s.split(' ').length >= 5);
};
let total = 0;
for (const f of fs.readdirSync(path.join(DIR, 'done')).filter((f) => f.endsWith('.html'))) {
  const ep = path.join(DIR, 'manuals', f);
  if (!fs.existsSync(ep)) continue;
  const en = new Set(sent(fs.readFileSync(ep, 'utf8')).map((s) => s.toLowerCase()));
  const it = sent(fs.readFileSync(path.join(DIR, 'done', f), 'utf8'));
  const same = [...new Set(it.filter((s) => en.has(s.toLowerCase())))];
  if (same.length) { total += same.length; console.log(`\n== ${f} (${same.length})`); for (const s of same.slice(0, 8)) console.log('   ' + s.slice(0, 150)); }
}
console.log('\nTOTAL identical sentences:', total);
