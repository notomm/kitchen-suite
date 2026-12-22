import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
[`<h3 id="automation">Automation</h3>`, `<h3 id="automation">Automazione</h3>`],
[`<p>Automation draws how a setting changes over time, like in Logic. It is in the <b>Advanced</b> view: press <b>Automation</b> in the Mixer bar (or <kbd>A</kbd>). Each track then shows a yellow line, and the menu in its header chooses what the line changes:</p>`,
 `<p>L'automazione disegna come un'impostazione cambia nel tempo, come in Logic. \u00c8 nella vista <b>Avanzata</b>: premi <b>Automation</b> nella barra del Mixer (o <kbd>A</kbd>). Ogni traccia mostra allora una linea gialla, e il menu nella sua intestazione sceglie cosa cambia la linea:</p>`],
[`alt="Automation view: the yellow line on Chords changes its volume over time; the menu in each header picks the setting."`,
 `alt="Vista Automazione: la linea gialla su Chords cambia il suo volume nel tempo; il menu in ogni intestazione sceglie l'impostazione."`],
[`<figcaption>Automation view: the yellow line on Chords changes its volume over time; the menu in each header picks the setting.</figcaption>`,
 `<figcaption>Vista Automazione: la linea gialla su Chords cambia il suo volume nel tempo; il menu in ogni intestazione sceglie l'impostazione.</figcaption>`],
[`<li><b>Volume</b> and <b>Pan</b> of the track.</li>`, `<li><b>Volume</b> e <b>Pan</b> della traccia.</li>`],
[`<li><b>Any setting of the track's effects</b>, for example <i>Filter \u00b7 Cutoff</i> for a filter sweep, or the reverb's mix for a big ending. Add the effect first; its settings then appear in the menu.</li>`,
 `<li><b>Qualsiasi impostazione degli effetti della traccia</b>, per esempio <i>Filter \u00b7 Cutoff</i> per una spazzata di filtro, o il mix del riverbero per un finale grande. Aggiungi prima l'effetto; le sue impostazioni appaiono allora nel menu.</li>`],
[`<li><b>Velocity (MIDI)</b> on MIDI tracks: makes the notes softer or louder over time (100% = as written, up to 200%).</li></ul>`,
 `<li><b>Velocity (MIDI)</b> sulle tracce MIDI: rende le note pi\u00f9 piano o pi\u00f9 forti nel tempo (100% = come scritto, fino a 200%).</li></ul>`],
[`<p><b>Click</b> on the lane to add a point, <b>drag</b> a point to move it (hold <kbd>Shift</kbd> to move it only up or down), <b>double-click</b> or <kbd>Alt</kbd>+click a point to delete it. Points snap to the grid like clips (<kbd>Shift</kbd> while dragging = free). Right-click the lane to turn a line off without losing it, add a point on the line, or clear it. A \u25cf in the menu marks settings that have automation.</p>`,
 `<p><b>Fai clic</b> sulla corsia per aggiungere un punto, <b>trascina</b> un punto per spostarlo (tieni <kbd>Shift</kbd> per spostarlo solo su o gi\u00f9), <b>doppio clic</b> o <kbd>Alt</kbd>+clic su un punto per eliminarlo. I punti si agganciano alla griglia come le clip (<kbd>Shift</kbd> mentre trascini = libero). Clic destro sulla corsia per disattivare una linea senza perderla, aggiungere un punto sulla linea, o ripulirla. Un \u25cf nel menu segna le impostazioni che hanno automazione.</p>`],
[`<p>While a Volume or Pan line has points, it controls the track (the fader value is used where there is no automation). Automation is heard when you play and is included in bounces and exports.</p>`,
 `<p>Finch\u00e9 una linea Volume o Pan ha punti, controlla la traccia (il valore del fader \u00e8 usato dove non c'\u00e8 automazione). L'automazione si sente quando riproduci ed \u00e8 inclusa in bounce ed esportazioni.</p>`]
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS11:', a.slice(0, 70)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part11 done, missing', miss);
