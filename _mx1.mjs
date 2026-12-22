import fs from 'fs';
let s = fs.readFileSync('translation-kits/it/manuals/pan--mixer.html', 'utf8');
const R = [
['<h2 id="mixer">The Mixer</h2>', '<h2 id="mixer">Il Mixer</h2>'],
['<p>The Mixer is a small multitrack editor, modelled on Logic Pro\'s main window but kept simple. Each <b>track</b> is a row; the coloured blocks on it are <b>clips</b> (pieces of audio). Everything passes through each track\'s <b>channel</b> (volume, pan, effects) and then the <b>master</b>.</p>',
 '<p>Il Mixer \u00e8 un piccolo editor multitraccia, ispirato alla finestra principale di Logic Pro ma mantenuto semplice. Ogni <b>traccia</b> \u00e8 una riga; i blocchi colorati su di essa sono <b>clip</b> (parti di audio). Tutto passa attraverso il <b>canale</b> di ogni traccia (volume, pan, effetti) e poi il <b>master</b>.</p>'],
['The Mixer in Simple view: tools and zoom in the bar, tracks on the left, looks for the selected track on the right.', 'Il Mixer nella vista Semplice: strumenti e zoom nella barra, tracce a sinistra, look per la traccia selezionata a destra.'],
['<ul><li>Drag sounds onto a track from your computer, the <b>Kits</b> tab (cries and voices are rendered at 44.1 kHz; drop a kit folder to bring all its sounds), the <b>Library</b> or the <b>Files</b> tab. Drop below the last track to make a new one.</li>',
 '<ul><li>Trascina i suoni su una traccia dal tuo computer, dalla scheda <b>Kit</b> (versi e voci sono renderizzati a 44.1 kHz; trascina una cartella di kit per portare tutti i suoi suoni), dalla <b>Libreria</b> o dalla scheda <b>File</b>. Trascina sotto l\'ultima traccia per crearne una nuova.</li>'],
['<li><b>Import \u25be</b>: audio files (each on a new track at the playhead), audio files as <i>aligned stems</i> (all from the start, perfect for stems exported from another program), or projects from Ableton, Logic and GarageBand.</li>',
 '<li><b>Import \u25be</b>: file audio (ciascuno su una nuova traccia alla testina), file audio come <i>stem allineati</i> (tutti dall\'inizio, perfetti per gli stem esportati da un altro programma), o progetti di Ableton, Logic e GarageBand.</li>'],
['<li><b>Bounce\u2026</b> exports the mix (or just the cycle region when Cycle is on) as WAV or MP3. Right-click a track for <i>Export track</i>, <i>Bounce track</i> (renders its effects into a new track) and <i>Add track to kit</i>.</li></ul>',
 '<li><b>Bounce\u2026</b> esporta il mix (o solo la regione del ciclo quando Cycle \u00e8 attivo) come WAV o MP3. Clic destro su una traccia per <i>Export track</i>, <i>Bounce track</i> (renderizza i suoi effetti in una nuova traccia) e <i>Add track to kit</i>.</li></ul>'],
['<h3 id="tracks">Tracks</h3>', '<h3 id="tracks">Tracce</h3>'],
['Right-click a track: copy and paste effects, sends, crossfades, strip silence, add to kit, delete.', 'Clic destro su una traccia: copia e incolla effetti, send, crossfade, strip silence, aggiungi al kit, elimina.']
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS1:', a.slice(0, 50)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part1 done, missing', miss);
