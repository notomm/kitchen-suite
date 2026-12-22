import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
[`<h3 id="clip-loops">Looping clips</h3>`, `<h3 id="clip-loops">Clip in loop</h3>`],
[`<p>Like in Logic, the <b>top-right corner</b> of a clip is its loop corner: the pointer turns into a loop arrow there. Drag it to the right and the clip repeats up to where you let go. A MIDI part repeats inside a longer clip (thin lines mark each repeat); an audio clip gets ghost repeats after it. The bottom-right corner still makes the clip longer or shorter as before. Right-click a clip \u25be <i>Loop to the end of the cycle / song</i> does it in one go, and <i>Stop looping</i> removes the repeats. Moving the clip moves its repeats too.</p>`,
 `<p>Come in Logic, l'<b>angolo in alto a destra</b> di una clip \u00e8 il suo angolo di loop: il cursore l\u00ec diventa una freccia di loop. Trascinalo a destra e la clip si ripete fino a dove lo lasci. Una parte MIDI si ripete dentro una clip pi\u00f9 lunga (linee sottili segnano ogni ripetizione); una clip audio riceve ripetizioni fantasma dopo di s\u00e9. L'angolo in basso a destra allunga o accorcia la clip come prima. Clic destro su una clip \u25be <i>Loop to the end of the cycle / song</i> lo fa in un colpo, e <i>Stop looping</i> rimuove le ripetizioni. Spostare la clip sposta anche le sue ripetizioni.</p>`],
[`<h3 id="clipboard">Copy and paste</h3>`, `<h3 id="clipboard">Copia e incolla</h3>`],
[`<p><kbd>Ctrl+C</kbd> copies the selected clips, or the selected tracks if you last clicked a track's header (with their clips, effects, plug-ins and automation; MIDI parts are copied too, so editing the copy does not change the original). <kbd>Ctrl+V</kbd> pastes tracks below the selected track, and clips at the playhead on the selected track (clips from several tracks keep their layout). <kbd>Ctrl+X</kbd> cuts. The track's right-click menu has <i>Copy track</i> and <i>Paste</i> too.</p>`,
 `<p><kbd>Ctrl+C</kbd> copia le clip selezionate, o le tracce selezionate se hai cliccato per ultimo l'intestazione di una traccia (con le loro clip, effetti, plug-in e automazione; anche le parti MIDI sono copiate, cos\u00ec modificare la copia non cambia l'originale). <kbd>Ctrl+V</kbd> incolla le tracce sotto la traccia selezionata, e le clip alla testina sulla traccia selezionata (le clip di pi\u00f9 tracce mantengono la loro disposizione). <kbd>Ctrl+X</kbd> taglia. Il menu di clic destro della traccia ha anche <i>Copy track</i> e <i>Paste</i>.</p>`]
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS10:', a.slice(0, 70)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part10 done, missing', miss);
