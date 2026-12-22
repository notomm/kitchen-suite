import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
['<h3 id="inputs-panel">Inputs panel</h3>', '<h3 id="inputs-panel">Pannello Ingressi</h3>'],
['<p>Window \u25b8 Inputs (it is already open in the Recording workspace). It has the Low Latency Mode switch, the latency numbers, the audio buffer and recording offset, and every input device of the computer. Tick a device to open it and see a live level meter for each of its channels; <i>make default</i> uses it for every track set to Default. Meters turn red near 0 dB: turn the gain knob on your interface down a little.</p>',
 '<p>Finestra \u25b8 Ingressi (\u00e8 gi\u00e0 aperto nell\'area di lavoro Recording). Ha l\'interruttore della Modalit\u00e0 bassa latenza, i numeri della latenza, l\'audio buffer e il recording offset, e ogni dispositivo di ingresso del computer. Seleziona un dispositivo per aprirlo e vedere un meter di livello dal vivo per ciascuno dei suoi canali; <i>make default</i> lo usa per ogni traccia impostata su Default. I meter diventano rossi vicino a 0 dB: abbassa un po\' la manopola del gain sulla tua interfaccia.</p>'],
['<h3 id="meter-panel">Meter</h3>', '<h3 id="meter-panel">Meter</h3>'],
['<p>Window \u25b8 Meter shows the level of everything Pan plays (Mixer, Quick FX, MIDI, the sound screen, previews), left and right: the bright bar is the average (RMS) level, the faint bar the peaks, the white line the highest peak of the last moment. <b>clip</b> turns red when the sound went over 0 dB; click it to reset. It fits any place: tall and narrow, or wide at the bottom.</p>',
 '<p>Finestra \u25b8 Meter mostra il livello di tutto ci\u00f2 che riproduce Pan (Mixer, Quick FX, MIDI, lo schermo del suono, anteprime), sinistra e destra: la barra luminosa \u00e8 il livello medio (RMS), la barra tenue i picchi, la linea bianca il picco pi\u00f9 alto dell\'ultimo momento. <b>clip</b> diventa rosso quando il suono supera 0 dB; fai clic per reimpostarlo. Si adatta a qualsiasi posto: alto e stretto, o largo in basso.</p>'],
['<h3 id="tuner-panel">Tuner</h3>', '<h3 id="tuner-panel">Tuner</h3>'],
['<p>Window \u25b8 Tuner is a chromatic tuner. Choose the device and the input your instrument is plugged into, press the microphone button, and play one string or note at a time: it shows the nearest note, the frequency and how many cents you are off (green when you are within 5 cents). It works from about 30 Hz, so it also tunes 5-string basses. <i>A4</i> sets the reference pitch (440 Hz by default).</p>',
 '<p>Finestra \u25b8 Tuner \u00e8 un accordatore cromatico. Scegli il dispositivo e l\'ingresso in cui \u00e8 collegato il tuo strumento, premi il pulsante del microfono, e suona una corda o una nota alla volta: mostra la nota pi\u00f9 vicina, la frequenza e di quanti cent sei fuori (verde quando sei entro 5 cent). Funziona da circa 30 Hz, quindi accorda anche i bassi a 5 corde. <i>A4</i> imposta il tono di riferimento (440 Hz per impostazione predefinita).</p>'],
['<h3 id="tempo">Tempo, snap and cycle</h3>', '<h3 id="tempo">Tempo, aggancio e ciclo</h3>'],
['<ul><li><b>BPM</b> and the time signature set the bar ruler, the snap grid, the metronome and how fast MIDI clips play. Changing the tempo moves audio clips\' grid, not the audio: to make audio fit, use <a href="#stretch">time stretch</a>.</li>',
 '<ul><li><b>BPM</b> e il tempo (indicazione di tempo) impostano il righello delle battute, la griglia di aggancio, il metronomo e quanto velocemente suonano le clip MIDI. Cambiare il tempo sposta la griglia delle clip audio, non l\'audio: per far combaciare l\'audio, usa il <a href="#stretch">time stretch</a>.</li>'],
['<li><b id="snapping">Snap</b>: clips snap to bars, beats, eighths or sixteenths while you drag. Hold <kbd>Shift</kbd> to ignore it.</li>',
 '<li><b id="snapping">Snap</b>: le clip si agganciano a battute, battiti, ottavi o sedicesimi mentre trascini. Tieni <kbd>Shift</kbd> per ignorarlo.</li>'],
['<li><b id="cycle">Cycle</b> (<kbd>C</kbd>): drag in the <b>top half</b> of the ruler to draw the yellow cycle region; playback loops inside it. <b>Click the yellow bar</b> to switch the cycle on and off, like in Logic. Bounce and Add to kit then use only that region.</li>',
 '<li><b id="cycle">Cycle</b> (<kbd>C</kbd>): trascina nella <b>met\u00e0 superiore</b> del righello per disegnare la regione del ciclo gialla; la riproduzione va in loop al suo interno. <b>Fai clic sulla barra gialla</b> per attivare e disattivare il ciclo, come in Logic. Bounce e Add to kit allora usano solo quella regione.</li>'],
['<li><b>Playhead</b>: click or drag in the <b>bottom half</b> of the ruler, or grab the playhead itself, and move it while you hold the mouse button.</li>',
 '<li><b>Testina</b>: fai clic o trascina nella <b>met\u00e0 inferiore</b> del righello, o afferra la testina stessa, e spostala mentre tieni premuto il pulsante del mouse.</li>'],
['<li>The position display shows bars.beats.sixteenths; click it for minutes:seconds.</li></ul>',
 '<li>Il display della posizione mostra battute.battiti.sedicesimi; fai clic per minuti:secondi.</li></ul>']
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS6:', a.slice(0, 50)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part6 done, missing', miss);
