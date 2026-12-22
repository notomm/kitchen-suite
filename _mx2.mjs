import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
['the name (double-click to rename), <b>M</b>ute, <b>S</b>olo (only soloed tracks play), <b>\u25cf</b> record-arm, the volume slider and a level meter. <b>\u22ef</b> or right-click: rename, duplicate, move, bounce, export, add to kit, delete. Click a header to show that track\'s volume, pan and effects in the right panel.',
 'il nome (doppio clic per rinominare), <b>M</b>ute, <b>S</b>olo (suonano solo le tracce in solo), <b>\u25cf</b> record-arm, lo slider del volume e un meter di livello. <b>\u22ef</b> o clic destro: rinomina, duplica, sposta, bounce, esporta, aggiungi al kit, elimina. Fai clic su un\'intestazione per mostrare volume, pan ed effetti di quella traccia nel pannello destro.'],
['<ul><li><b>Select several tracks</b>: <kbd>Ctrl</kbd>+click adds or removes a track, <kbd>Shift</kbd>+click selects a range. <kbd>Del</kbd> deletes the selected tracks; right-click offers <i>Delete tracks</i> and <i>Add the selected tracks to the kit</i> (each track is bounced with its effects and saved as a sound).</li>',
 '<ul><li><b>Seleziona diverse tracce</b>: <kbd>Ctrl</kbd>+clic aggiunge o rimuove una traccia, <kbd>Shift</kbd>+clic seleziona un intervallo. <kbd>Del</kbd> elimina le tracce selezionate; il clic destro offre <i>Delete tracks</i> e <i>Add the selected tracks to the kit</i> (ogni traccia \u00e8 bounciata con i suoi effetti e salvata come suono).</li>'],
['<li><b>Reorder</b>: drag a track by its name up or down; a line shows where it lands.</li>',
 '<li><b>Riordina</b>: trascina una traccia dal suo nome su o gi\u00f9; una linea mostra dove atterra.</li>'],
['<li><b>Copy effects</b>: right-click a track \u25be <i>Copy effects</i> (<kbd>Ctrl+Shift+C</kbd>), then on another track <i>Paste effects</i> (<kbd>Ctrl+Shift+V</kbd>) to replace its chain, or <i>Paste (add to the end)</i>. It works on several selected tracks at once.</li>',
 '<li><b>Copia effetti</b>: clic destro su una traccia \u25be <i>Copy effects</i> (<kbd>Ctrl+Shift+C</kbd>), poi su un\'altra traccia <i>Paste effects</i> (<kbd>Ctrl+Shift+V</kbd>) per sostituire la sua catena, o <i>Paste (add to the end)</i>. Funziona su pi\u00f9 tracce selezionate insieme.</li>'],
['<li>The thin meter under each header turns red only when that track clips; the header itself never changes colour, so mute, solo and volume are always reachable.</li></ul>',
 '<li>Il meter sottile sotto ogni intestazione diventa rosso solo quando quella traccia clip; l\'intestazione stessa non cambia mai colore, cos\u00ec mute, solo e volume sono sempre raggiungibili.</li></ul>'],
['<h3 id="mixer-tools">Tools (like Logic)</h3>', '<h3 id="mixer-tools">Strumenti (come Logic)</h3>'],
['<p>The tool buttons in the Mixer bar choose what a click on a clip does. Press <kbd>T</kbd> (or <kbd>Esc</kbd>) for the tool menu, then a number.</p>',
 '<p>I pulsanti degli strumenti nella barra del Mixer scelgono cosa fa un clic su una clip. Premi <kbd>T</kbd> (o <kbd>Esc</kbd>) per il menu strumenti, poi un numero.</p>'],
['The tool menu (T).', 'Il menu strumenti (T).'],
['<table><tr><th>Tool</th><th>Click / drag</th></tr>', '<table><tr><th>Strumento</th><th>Clic / trascina</th></tr>'],
['<tr><td>Pointer (1)</td><td>Select, move, trim and copy clips; drag on an empty lane to select clips with a rectangle.</td></tr>',
 '<tr><td>Pointer (1)</td><td>Seleziona, sposta, taglia e copia clip; trascina su una corsia vuota per selezionare le clip con un rettangolo.</td></tr>'],
['<tr><td>Pencil (2)</td><td>On a MIDI clip: opens it in the MIDI editor. On an empty part of a MIDI track: drag to draw a new empty MIDI clip. On audio: edits it in Pitch &amp; Time.</td></tr>',
 '<tr><td>Pencil (2)</td><td>Su una clip MIDI: la apre nell\'editor MIDI. Su una parte vuota di una traccia MIDI: trascina per disegnare una nuova clip MIDI vuota. Su audio: la modifica in Pitch &amp; Time.</td></tr>'],
['<tr><td>Eraser (3)</td><td>Click or drag over clips to delete them.</td></tr>',
 '<tr><td>Eraser (3)</td><td>Fai clic o trascina sulle clip per eliminarle.</td></tr>'],
['<tr><td>Scissors (4)</td><td>Click a clip to split it exactly there (snaps to the grid; <kbd>Shift</kbd> = free).</td></tr>',
 '<tr><td>Scissors (4)</td><td>Fai clic su una clip per dividerla esattamente l\u00ec (si aggancia alla griglia; <kbd>Shift</kbd> = libero).</td></tr>'],
['<tr><td>Glue (5)</td><td>Click a clip to join it with the next one on the track (MIDI clips are merged; audio is rendered into one clip).</td></tr>',
 '<tr><td>Glue (5)</td><td>Fai clic su una clip per unirla a quella successiva sulla traccia (le clip MIDI sono unite; l\'audio \u00e8 renderizzato in un\'unica clip).</td></tr>'],
['<tr><td>Mute (6)</td><td>Click clips to mute or unmute them (muted clips are grey and silent).</td></tr>',
 '<tr><td>Mute (6)</td><td>Fai clic sulle clip per silenziarle o riattivarle (le clip silenziate sono grigie e mute).</td></tr>'],
['<tr><td>Fade (7)</td><td>Drag from a clip\'s start or end to draw a fade in or out. Where two clips meet, drag across the join for a crossfade.</td></tr>',
 '<tr><td>Fade (7)</td><td>Trascina dall\'inizio o dalla fine di una clip per disegnare un fade in o out. Dove due clip si incontrano, trascina attraverso la giunzione per un crossfade.</td></tr>'],
['<tr><td>Zoom (8)</td><td>Click to zoom in there, <kbd>Alt</kbd>+click to zoom out.</td></tr>',
 '<tr><td>Zoom (8)</td><td>Fai clic per zoomare l\u00ec, <kbd>Alt</kbd>+clic per ridurre.</td></tr>'],
['<tr><td>Hand (9)</td><td>Drag to move around the arrangement.</td></tr></table>',
 '<tr><td>Hand (9)</td><td>Trascina per spostarti nell\'arrangiamento.</td></tr></table>']
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS2:', a.slice(0, 50)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part2 done, missing', miss);
