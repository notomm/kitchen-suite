import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
[`<h3 id="buses">Buses and sends</h3>`, `<h3 id="buses">Bus e send</h3>`],
[`<p>A <b>bus</b> (aux channel) is a channel without clips that other tracks feed. Use it to share one reverb or echo between many tracks, or to group tracks (all drums into one bus, then one fader and one compressor for the whole kit).</p>`,
 `<p>Un <b>bus</b> (canale aux) \u00e8 un canale senza clip che altre tracce alimentano. Usalo per condividere un riverbero o un eco tra molte tracce, o per raggruppare tracce (tutta la batteria in un bus, poi un fader e un compressore per l'intero kit).</p>`],
[`<li><b>+ Bus</b> in the channel strips (Advanced view) makes a bus; give it effects like any channel.</li>`,
 `<li><b>+ Bus</b> nei channel strip (vista Avanzata) crea un bus; dagli effetti come a qualsiasi canale.</li>`],
[`<li id="sends"><b>Sends</b>: in a track's Inspector, <i>Sends &amp; output</i> \u25be <b>+ Send</b> picks a bus and a level. <i>Post</i> (default) follows the track's fader; <i>Pre</i> sends the same amount whatever the fader says. Several tracks can send to the same bus. Right-click a track \u25be <i>Add a send to a bus\u2026</i> works on several tracks at once.</li>`,
 `<li id="sends"><b>Sends</b>: nell'Ispettore di una traccia, <i>Sends &amp; output</i> \u25be <b>+ Send</b> sceglie un bus e un livello. <i>Post</i> (predefinito) segue il fader della traccia; <i>Pre</i> invia la stessa quantit\u00e0 qualunque cosa dica il fader. Diverse tracce possono inviare allo stesso bus. Clic destro su una traccia \u25be <i>Add a send to a bus\u2026</i> funziona su pi\u00f9 tracce insieme.</li>`],
[`<li><b>Output</b>: a track (or bus) can play into a bus instead of the master; the header shows \u201c\u2192 bus name\u201d.</li></ul>`,
 `<li><b>Output</b>: una traccia (o un bus) pu\u00f2 suonare in un bus invece che nel master; l'intestazione mostra \u201c\u2192 nome del bus\u201d.</li></ul>`],
[`<p>Add the <b>Sidechain (ducking)</b> effect (in the <i>Routing</i> group) and choose in <b>Listen to</b> which track or bus pushes this one down. Whenever that track is louder than the <b>Threshold</b>, this one is turned down by up to <b>Amount</b> dB, with <b>Attack</b> and <b>Release</b> setting how fast. Classic uses: a bass or pad that \u201cpumps\u201d under the kick drum, music that gets out of the way of a voice.</p>`,
 `<p>Aggiungi l'effetto <b>Sidechain (ducking)</b> (nel gruppo <i>Routing</i>) e scegli in <b>Listen to</b> quale traccia o bus abbassa questa. Ogni volta che quella traccia \u00e8 pi\u00f9 forte della <b>Threshold</b>, questa viene abbassata fino a <b>Amount</b> dB, con <b>Attack</b> e <b>Release</b> che impostano la velocit\u00e0. Usi classici: un basso o un pad che \u201cpompa\u201d sotto la cassa, musica che si toglie di mezzo a una voce.</p>`],
[`<p><b>Fix clipping</b> in the Mixer bar listens to every track on its own, turns down the ones that go over 0 dB just enough (to about -1 dB), then checks the whole mix and turns the master down if it still clips. It changes only the volume faders, so <kbd>Ctrl+Z</kbd> undoes it, and it tells you what it changed.</p>`,
 `<p><b>Fix clipping</b> nella barra del Mixer ascolta ogni traccia singolarmente, abbassa quelle che superano 0 dB giusto quanto basta (fino a circa -1 dB), poi controlla l'intero mix e abbassa il master se clip ancora. Cambia solo i fader del volume, quindi <kbd>Ctrl+Z</kbd> lo annulla, e ti dice cosa ha cambiato.</p>`]
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS9:', a.slice(0, 70)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part9 done, missing', miss);
