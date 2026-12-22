import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
[`<div class="warn">It works best on one voice or one instrument at a time (not on chords or a whole song), and big changes can sound a little "phasey". It is a simpler engine than Melodyne.</div>`,
 `<div class="warn">Funziona meglio su una voce o uno strumento alla volta (non su accordi o un intero brano), e cambiamenti grandi possono suonare un po' "fasey". \u00c8 un motore pi\u00f9 semplice di Melodyne.</div>`]
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS16:', a.slice(0, 70)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part16 done, missing', miss);
