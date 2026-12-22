import fs from 'fs';
import path from 'path';
const DIR = 'translation-kits/it';
const W = new Set(['the','and','of','to','is','that','you','with','for','this','are','on','at','by','or','as','be','from','into','has','can','will','its','their','then','when','where','which','what','how','every','each','any','all','some','more','only','just','like','also','still','again','while','before','after','between','out','down','off','it','there','if','but','one','under','your','these','those','them','we','our','not','was','were','do','does','have','had','been','they','he','she','his','her','other','such','than','too','very','make','made','use','used','need','want','should','would','could','may','must','so','no','yes','new','old','same','first','next','last','left','right','top','bottom','up','over']);
const strip = (x) => x.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/"[^"]*"/g, ' ');
const score = (x) => { const m = strip(x).toLowerCase().match(/[a-z]{2,}/g) || []; return m.filter((w) => W.has(w)).length; };
const rows = [];
for (const f of fs.readdirSync(path.join(DIR, 'done')).filter((f) => f.endsWith('.html'))) {
  const tr = fs.readFileSync(path.join(DIR, 'done', f), 'utf8');
  const enPath = path.join(DIR, 'manuals', f);
  const en = fs.existsSync(enPath) ? fs.readFileSync(enPath, 'utf8') : '';
  const sTr = score(tr), sEn = score(en);
  const ratio = sEn ? +(sTr / sEn).toFixed(2) : 1;
  rows.push({ f, tr: sTr, en: sEn, ratio, bytesTr: tr.length, bytesEn: en.length });
}
rows.sort((a, b) => b.ratio - a.ratio);
for (const r of rows) if (r.ratio > 0.25 || r.bytesTr < r.bytesEn * 0.55) console.log(`${r.f}: EN-words ${r.tr}/${r.en} (${r.ratio}) bytes ${r.bytesTr}/${r.bytesEn}`);
console.log('checked', rows.length, 'files;', rows.filter((r) => r.ratio > 0.25).length, 'with >25% EN words');
