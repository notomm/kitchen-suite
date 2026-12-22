import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
[`<p>Pan can use your own <b>VST3</b> plug-ins: reverbs like ValhallaRoom, Native Instruments instruments, AIR Hybrid and Mini Grand, and so on.</p>`,
 `<p>Pan pu\u00f2 usare i tuoi <b>VST3</b>: riverberi come ValhallaRoom, strumenti Native Instruments, AIR Hybrid e Mini Grand, e cos\u00ec via.</p>`],
[`alt="A MIDI track with a VST3 instrument and a VST3 reverb (power, open window, move, remove)."`,
 `alt="Una traccia MIDI con uno strumento VST3 e un riverbero VST3 (alimentazione, apri finestra, sposta, rimuovi)."`],
[`<figcaption>A MIDI track with a VST3 instrument and a VST3 reverb (power, open window, move, remove).</figcaption>`,
 `<figcaption>Una traccia MIDI con uno strumento VST3 e un riverbero VST3 (alimentazione, apri finestra, sposta, rimuovi).</figcaption>`],
[`<li><b>Set up</b>: Preferences \u25b8 <i>Plug-ins</i> \u25b8 <i>Set up VST3 plug-ins\u2026</i> (or just use <b>+ VST</b> on a track). The first time, Pan asks before installing a small add-on (<i>pedalboard</i>, about 20 MB) into its data folder.</li>`,
 `<li><b>Configurazione</b>: Preferenze \u25b8 <i>Plug-ins</i> \u25b8 <i>Set up VST3 plug-ins\u2026</i> (o usa semplicemente <b>+ VST</b> su una traccia). La prima volta, Pan chiede prima di installare un piccolo add-on (<i>pedalboard</i>, circa 20 MB) nella sua cartella dati.</li>`],
[`<li><b>Scan</b>: Pan looks in <code>C:&#92;Program Files&#92;Common Files&#92;VST3</code> (add other folders in the scan window). Each plug-in is tried in its own process, so a broken one is just listed as \u201ccould not be loaded\u201d. Scan again after installing new plug-ins.</li>`,
 `<li><b>Scansione</b>: Pan cerca in <code>C:&#92;Program Files&#92;Common Files&#92;VST3</code> (aggiungi altre cartelle nella finestra di scansione). Ogni plug-in viene provato nel proprio processo, quindi uno rotto viene semplicemente elencato come \u201ccould not be loaded\u201d. Esegui di nuovo la scansione dopo aver installato nuovi plug-in.</li>`],
[`<li><b>Use them</b>: on a track, <b>+ VST</b> in the Inspector (or <b>+ effect</b> on a channel strip \u25be <i>VST3 effects</i>) adds an effect. On a MIDI track, the instrument menu \u25be <i>VST3 instruments</i> plays the track with that instrument instead of Pan's.</li>`,
 `<li><b>Usarli</b>: su una traccia, <b>+ VST</b> nell'Ispettore (o <b>+ effect</b> su un channel strip \u25be <i>VST3 effects</i>) aggiunge un effetto. Su una traccia MIDI, il menu degli strumenti \u25be <i>VST3 instruments</i> riproduce la traccia con quello strumento invece che con quello di Pan.</li>`],
[`<li><b>Edit them</b>: the window button (or double-click the plug-in) opens the plug-in's <b>own window</b>. While it is open, the track plays through it in a loop, so you hear every knob you turn. Close the window when you are done: Pan keeps the plug-in's settings in the project.</li></ol>`,
 `<li><b>Modificarli</b>: il pulsante della finestra (o doppio clic sul plug-in) apre la <b>finestra propria</b> del plug-in. Mentre \u00e8 aperta, la traccia suona attraverso di essa in loop, cos\u00ec senti ogni manopola che giri. Chiudi la finestra quando hai finito: Pan conserva le impostazioni del plug-in nel progetto.</li></ol>`],
[`<p><b>How it works</b>: like Logic's <i>Freeze</i>, Pan renders the track through its plug-ins and plays that render; Pan's own effects, pan, volume and automation still work live on top. After you change the notes, clips, tempo or a plug-in's settings, the track renders again by itself after a moment (its header shows <b>VST</b> blinking). Bounces and exports wait for the renders to be up to date. The order on a track is: VST instrument \u2192 VST effects (top to bottom) \u2192 Pan's effects \u2192 pan and volume.</p>`,
 `<p><b>Come funziona</b>: come il <i>Freeze</i> di Logic, Pan renderizza la traccia attraverso i suoi plug-in e riproduce quel render; gli effetti propri di Pan, pan, volume e automazione funzionano comunque dal vivo sopra. Dopo che cambi le note, le clip, il tempo o le impostazioni di un plug-in, la traccia si renderizza di nuovo da sola dopo un momento (la sua intestazione mostra <b>VST</b> lampeggiante). Bounce ed esportazioni aspettano che i render siano aggiornati. L'ordine su una traccia \u00e8: strumento VST \u2192 effetti VST (dall'alto verso il basso) \u2192 effetti di Pan \u2192 pan e volume.</p>`]
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS13:', a.slice(0, 70)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part13 done, missing', miss);
