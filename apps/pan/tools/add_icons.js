// Adds any Lucide icon that the code uses (ic('name') / icc('name')) but static/js/icons.js does not have yet.
//   npm i lucide-static   then   node tools/add_icons.js <path to node_modules>
// (The full original builder, tools/build_icons.js, also mapped Tabler and IconPark icons; Lucide covers new needs.)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), nm = process.argv[2] || 'node_modules';
const file = path.join(root, 'static/js/icons.js'), src = fs.readFileSync(file, 'utf8');
const m = src.match(/export const ICONS = (\{[\s\S]*?\});\n/); const ICONS = JSON.parse(m[1]);
const used = new Set(); const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js')) for (const x of fs.readFileSync(p, 'utf8').matchAll(/\bicc?\(\s*'([a-z0-9-]+)'/g)) used.add(x[1]); } };
walk(path.join(root, 'static/js'));
// menu items name their icon as the 6th entry: [label, fn, key, disabled, checked, 'icon']
const walk2 = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk2(p); else if (f.endsWith('.js')) for (const x of fs.readFileSync(p, 'utf8').matchAll(/(?:false|true|!?[\w.?()]+), (?:false|true|[\w.?()!=' ]+), '([a-z][a-z0-9-]+)'\]/g)) used.add(x[1]); } };
walk2(path.join(root, 'static/js')); for (const n of process.argv.slice(3)) used.add(n);
let added = [];
for (const n of used) {
  if (ICONS[n] || n.startsWith('tb-') || n.startsWith('ip-')) continue;
  const f = path.join(nm, 'lucide-static/icons', n + '.svg'); if (!fs.existsSync(f)) { console.log('not in Lucide:', n); continue; }
  const inner = fs.readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>[\s\S]*$/, '').replace(/\s*\n\s*/g, '').replace(/\s*\/>/g, '/>');
  ICONS[n] = [0, `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2">${inner}</g>`]; added.push(n);
}
const sorted = Object.fromEntries(Object.keys(ICONS).sort().map(k => [k, ICONS[k]]));
fs.writeFileSync(file, src.replace(m[0], `export const ICONS = ${JSON.stringify(sorted)};\n`));
console.log('added', added.length, added.join(' '));
