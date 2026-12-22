import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
[`<h4 id="follow-tempo">Follow the project tempo</h4>`, `<h4 id="follow-tempo">Segui il tempo del progetto</h4>`],
[`<p>Right-click an audio clip \u25be <b>Follow the project tempo</b>. Pan finds the clip's tempo (you can correct it, for example if it found half or double), then stretches the clip to the project tempo without changing its pitch. The clip shows \u2669 and keeps following: change the BPM and every following clip is stretched again from the original.</p>`,
 `<p>Clic destro su una clip audio \u25be <b>Follow the project tempo</b>. Pan trova il tempo della clip (puoi correggerlo, per esempio se ha trovato la met\u00e0 o il doppio), poi allunga la clip al tempo del progetto senza cambiarne l'intonazione. La clip mostra \u2669 e continua a seguire: cambia il BPM e ogni clip che segue viene allungata di nuovo dall'originale.</p>`],
[`<h3 id="pitch-correction">Pitch correction</h3>`, `<h3 id="pitch-correction">Correzione dell'intonazione</h3>`],
[`<p>Right-click an audio clip \u25be <b>Pitch correction\u2026</b>, like Logic's Pitch Correction effect. Pan guesses the key (change it if needed), then pulls every note to the nearest note of the key and scale. <b>Amount</b> is how far (100% = exactly on the note), <b>Speed</b> how fast: slow keeps natural slides and vibrato, fast gives the robotic \u201cauto-tune\u201d effect. <b>Preview</b> lets you listen before <b>Apply</b>; the original stays in the project, so <kbd>Ctrl+Z</kbd> brings it back. For note-by-note changes use the Pitch &amp; Time editor below.</p>`,
 `<p>Clic destro su una clip audio \u25be <b>Pitch correction\u2026</b>, come l'effetto Pitch Correction di Logic. Pan indovina la tonalit\u00e0 (cambiala se serve), poi tira ogni nota alla nota pi\u00f9 vicina della tonalit\u00e0 e della scala. <b>Amount</b> \u00e8 quanto (100% = esattamente sulla nota), <b>Speed</b> quanto veloce: lento mantiene glissati e vibrato naturali, veloce d\u00e0 l'effetto robotico \u201cauto-tune\u201d. <b>Preview</b> ti fa ascoltare prima di <b>Apply</b>; l'originale resta nel progetto, cos\u00ec <kbd>Ctrl+Z</kbd> lo riporta indietro. Per cambiamenti nota per nota usa l'editor Pitch &amp; Time qui sotto.</p>`],
[`<p>Double-click an audio clip (or <i>Pitch &amp; Time\u2026</i> in the clip inspector) to open an editor inspired by Melodyne. Pan finds the notes of a single voice or instrument and draws them as blocks on a piano roll, with the pitch it hears as a grey line.</p>`,
 `<p>Doppio clic su una clip audio (o <i>Pitch &amp; Time\u2026</i> nell'ispettore della clip) per aprire un editor ispirato a Melodyne. Pan trova le note di una singola voce o strumento e le disegna come blocchi su un piano roll, con l'intonazione che sente come linea grigia.</p>`],
[`<li><b>Drag a note</b> up or down to change its pitch (<kbd>Alt</kbd> for cents). <b>Snap notes to key</b> moves every note to the nearest note of the chosen key and scale.</li>`,
 `<li><b>Trascina una nota</b> su o gi\u00f9 per cambiarne l'intonazione (<kbd>Alt</kbd> per i cent). <b>Snap notes to key</b> sposta ogni nota alla nota pi\u00f9 vicina della tonalit\u00e0 e scala scelte.</li>`],
[`<li><b>Pitch</b> and <b>Fine</b> move the whole clip; <b>Straighten</b> pulls each note towards its centre (from natural to "auto-tuned").</li>`,
 `<li><b>Pitch</b> e <b>Fine</b> spostano l'intera clip; <b>Straighten</b> tira ogni nota verso il suo centro (da naturale ad "auto-tuned").</li>`],
[`<li><b>Formant</b> changes the character of the voice without changing the notes (lower = bigger, deeper; higher = smaller). <i>Keep formants</i> makes pitch changes sound natural instead of like a chipmunk.</li>`,
 `<li><b>Formant</b> cambia il carattere della voce senza cambiare le note (pi\u00f9 basso = pi\u00f9 grosso, pi\u00f9 profondo; pi\u00f9 alto = pi\u00f9 piccolo). <i>Keep formants</i> rende naturali i cambi di intonazione invece che da chipmunk.</li>`],
[`<li><b>Time</b> makes the clip shorter or longer without changing the pitch.</li>`,
 `<li><b>Time</b> accorcia o allunga la clip senza cambiarne l'intonazione.</li>`],
[` <b>Edited</b> compare, <b>Apply</b> writes the result to the clip (undo with <kbd>Ctrl+Z</kbd>; opening it again starts from the original).</li></ul>`,
 ` <b>Edited</b> confronta, <b>Apply</b> scrive il risultato nella clip (annulla con <kbd>Ctrl+Z</kbd>; aprendolo di nuovo si parte dall'originale).</li></ul>`]
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS15:', a.slice(0, 70)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part15 done, missing', miss);
