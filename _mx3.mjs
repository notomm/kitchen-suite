import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
['The track header has the colour (click it to choose one of twelve colours or any colour you like; your own colours are kept for next time),', 'L\'intestazione della traccia ha il colore (fai clic per scegliere uno tra dodici colori o qualsiasi colore ti piaccia; i tuoi colori sono conservati per la prossima volta),'],
['<h3 id="mixer-zoom">Zoom</h3>', '<h3 id="mixer-zoom">Zoom</h3>'],
['<p>The two sliders in the Mixer bar zoom like Logic\'s: <b>\u2194</b> horizontal (how much time you see) and <b>\u2195</b> vertical (track height, so all tracks fit on screen). <b>fit</b> shows the whole song.</p>',
 '<p>I due slider nella barra del Mixer zoomano come quelli di Logic: <b>\u2194</b> orizzontale (quanto tempo vedi) e <b>\u2195</b> verticale (altezza della traccia, cos\u00ec tutte le tracce entrano nello schermo). <b>fit</b> mostra l\'intero brano.</p>'],
['<p><b>Mouse wheel</b> over the tracks zooms in and out around the mouse pointer, like the zoom tool, so the spot under the mouse stays put. <kbd>Ctrl</kbd>+wheel scrolls up and down, <kbd>Shift</kbd>+wheel scrolls sideways (trackpad swipes scroll as usual), and <kbd>Alt</kbd>+wheel changes the track height. Over the track headers the wheel scrolls. Prefer the wheel to scroll? Preferences \u25b8 General \u25b8 <i>Mixer wheel</i> \u25b8 <i>Scroll</i>; then <kbd>Ctrl</kbd>+wheel zooms.</p>',
 '<p><b>La rotella del mouse</b> sopra le tracce zooma dentro e fuori intorno al puntatore, come lo strumento zoom, cos\u00ec il punto sotto il mouse resta fermo. <kbd>Ctrl</kbd>+rotella scorre su e gi\u00f9, <kbd>Shift</kbd>+rotella scorre lateralmente (le swipe del trackpad scorrono come al solito), e <kbd>Alt</kbd>+rotella cambia l\'altezza della traccia. Sopra le intestazioni delle tracce la rotella scorre. Preferisci che la rotella scorra? Preferenze \u25b8 Generale \u25b8 <i>Mixer wheel</i> \u25b8 <i>Scroll</i>; allora <kbd>Ctrl</kbd>+rotella zooma.</p>'],
['<h3 id="editing">Editing clips</h3>', '<h3 id="editing">Modificare le clip</h3>'],
['<table><tr><th>To\u2026</th><th>Do this</th></tr>', '<table><tr><th>Per\u2026</th><th>Fai questo</th></tr>'],
['<tr><td>Move a clip (also to another track)</td><td>Drag it. Hold <kbd>Shift</kbd> to move freely without the grid.</td></tr>',
 '<tr><td>Sposta una clip (anche su un\'altra traccia)</td><td>Trascinala. Tieni <kbd>Shift</kbd> per spostarla liberamente senza la griglia.</td></tr>'],
['<tr><td>Copy (layer) a clip</td><td><kbd>Alt</kbd>+drag, or <kbd>Ctrl+D</kbd> to put a copy right after it.</td></tr>',
 '<tr><td>Copia (sovrapponi) una clip</td><td><kbd>Alt</kbd>+trascina, o <kbd>Ctrl+D</kbd> per mettere una copia subito dopo.</td></tr>'],
['<tr><td>Trim the start or end</td><td>Drag the left or right edge.</td></tr>',
 '<tr><td>Taglia l\'inizio o la fine</td><td>Trascina il bordo sinistro o destro.</td></tr>'],
['<tr><td>Fade in / out</td><td>Drag the small round handles at the top corners, or use the clip inspector.</td></tr>',
 '<tr><td>Fade in / out</td><td>Trascina le piccole maniglie tonde agli angoli superiori, o usa l\'ispettore della clip.</td></tr>'],
['<tr><td>Chop (split)</td><td>Put the playhead where you want to cut (click the ruler), then <kbd>Ctrl+T</kbd> or ', '<tr><td>Taglia (dividi)</td><td>Metti la testina dove vuoi tagliare (fai clic sul righello), poi <kbd>Ctrl+T</kbd> o '],
['. Without a selection it splits the clips of the selected track.</td></tr>', '. Senza una selezione divide le clip della traccia selezionata.</td></tr>'],
['<tr><td>Select several</td><td><kbd>Shift</kbd>+click; <kbd>Ctrl+A</kbd> selects all.</td></tr>',
 '<tr><td>Seleziona diverse</td><td><kbd>Shift</kbd>+clic; <kbd>Ctrl+A</kbd> seleziona tutto.</td></tr>'],
['<tr><td>Delete</td><td><kbd>Del</kbd>.</td></tr>', '<tr><td>Elimina</td><td><kbd>Del</kbd>.</td></tr>'],
['<tr><td>Change one clip\'s sound</td><td>Double-click it to open it in Quick FX, change it, press <b>Apply to clip in Mixer</b>.</td></tr></table>',
 '<tr><td>Cambia il suono di una clip</td><td>Doppio clic per aprirla in Quick FX, cambiala, premi <b>Apply to clip in Mixer</b>.</td></tr></table>'],
['<p>The <b>clip inspector</b> (right panel, when a clip is selected) has clip gain, fades, <b>Speed / pitch</b> (like a tape: faster is higher and shorter), <b>Reverse</b>, and the tools Noise reduction, Split stems and Normalize. Everything can be undone with <kbd>Ctrl+Z</kbd>.</p>',
 '<p>L\'<b>ispettore della clip</b> (pannello destro, quando una clip \u00e8 selezionata) ha guadagno della clip, fade, <b>Speed / pitch</b> (come un nastro: pi\u00f9 veloce \u00e8 pi\u00f9 alto e pi\u00f9 breve), <b>Reverse</b>, e gli strumenti Noise reduction, Split stems e Normalize. Tutto pu\u00f2 essere annullato con <kbd>Ctrl+Z</kbd>.</p>']
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS3:', a.slice(0, 50)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part3 done, missing', miss);
