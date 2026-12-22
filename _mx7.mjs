import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
[`<h3 id="channel-strips">Channel strips and master</h3>`, `<h3 id="channel-strips">Channel strip e master</h3>`],
[`<p><b>Mixer</b> (<kbd>X</kbd>) shows a channel strip per track, like a mixing desk: the effects on the channel, the pan, the fader with its level meter, mute and solo. The <b>Master</b> strip on the right controls the whole mix; click it to put effects on everything (a compressor to glue the mix, or Pan Retro on the whole song). Double-click a fader or pan to reset it. <b>+ effect</b> on a strip adds an effect straight from the strip. Drag the bar above the strips to make them taller or shorter; the faders grow with them.</p>`,
 `<p><b>Mixer</b> (<kbd>X</kbd>) mostra un channel strip per traccia, come un banco di mixaggio: gli effetti sul canale, il pan, il fader con il suo meter di livello, mute e solo. Lo strip <b>Master</b> a destra controlla l'intero mix; fai clic per mettere effetti su tutto (un compressore per incollare il mix, o Pan Retro sull'intero brano). Doppio clic su un fader o un pan per reimpostarlo. <b>+ effect</b> su uno strip aggiunge un effetto direttamente dallo strip. Trascina la barra sopra gli strip per renderli pi\u00f9 alti o pi\u00f9 bassi; i fader crescono con essi.</p>`],
[`alt="Advanced view: channel strips (with + effect), a bus, and the master."`, `alt="Vista Avanzata: channel strip (con + effect), un bus, e il master."`],
[`<figcaption>Advanced view: channel strips (with + effect), a bus, and the master.</figcaption>`, `<figcaption>Vista Avanzata: channel strip (con + effect), un bus, e il master.</figcaption>`],
[`<h3 id="fx">Effects</h3>`, `<h3 id="fx">Effetti</h3>`],
[`<p>Every track, the master and Quick FX have an effect <b>chain</b>: effects work in order from top to bottom. <i>Presets \u25be</i> loads a look, <i>+ Add \u25be</i> adds one effect; each effect has an on/off switch (to compare), \u25b2\u25bc to reorder and \u2715 to remove. Double-click a parameter's name to reset it, and double-click an effect's title to fold it.</p>`,
 `<p>Ogni traccia, il master e Quick FX hanno una <b>catena</b> di effetti: gli effetti lavorano in ordine dall'alto verso il basso. <i>Presets \u25be</i> carica un look, <i>+ Add \u25be</i> aggiunge un effetto; ogni effetto ha un interruttore on/off (per confrontare), \u25b2\u25bc per riordinare e \u2715 per rimuovere. Doppio clic sul nome di un parametro per reimpostarlo, e doppio clic sul titolo di un effetto per piegarlo.</p>`],
[`<table><tr><th>Effect</th><th>What it does</th></tr>`, `<table><tr><th>Effetto</th><th>Cosa fa</th></tr>`],
[`</svg> EQ</td><td>Bass, middle and treble. Middle works around the Mid frequency.</td>`,
 `</svg> EQ</td><td>Bassi, medi e acuti. Il medio lavora intorno alla frequenza Mid.</td>`],
[`</svg> Filter</td><td>Low-pass (muffled), high-pass (thin) or band-pass (radio), 24 dB/octave, with resonance.</td>`,
 `</svg> Filter</td><td>Low-pass (ovattato), high-pass (sottile) o band-pass (radio), 24 dB/ottava, con risonanza.</td>`],
[`</svg> Compressor</td><td>Turns loud parts down so the sound is more even and punchy. Threshold, ratio, attack, release, make-up gain.</td>`,
 `</svg> Compressor</td><td>Abbassa le parti forti cos\u00ec il suono \u00e8 pi\u00f9 uniforme e incisivo. Threshold, ratio, attack, release, make-up gain.</td>`],
[`</svg> Drive</td><td>Saturation and distortion, with tone and dry/wet mix.</td>`,
 `</svg> Drive</td><td>Saturazione e distorsione, con tone e mix dry/wet.</td>`],
[`</svg> Bitcrusher</td><td>Lower bit depth and sample rate: the crunch of old consoles and of Pan's own synth.</td>`,
 `</svg> Bitcrusher</td><td>Profondit\u00e0 di bit e frequenza di campionamento pi\u00f9 basse: la croccantezza delle vecchie console e del synth proprio di Pan.</td>`],
[`</svg> Ring mod</td><td>Multiplies the sound with a tone: robots, aliens, metal.</td>`,
 `</svg> Ring mod</td><td>Moltiplica il suono con un tono: robot, alieni, metallo.</td>`],
[`</svg> Tremolo</td><td>Volume wobble, from pulsing to a stutter.</td>`,
 `</svg> Tremolo</td><td>Oscillazione di volume, da pulsante a balbettante.</td>`],
[`</svg> Echo</td><td>Delay with feedback and a tone control for darker repeats.</td>`,
 `</svg> Echo</td><td>Delay con feedback e un controllo di tono per ripetizioni pi\u00f9 scure.</td>`],
[`</svg> Reverb</td><td>Room sound: size (tail length), damping (darker walls), pre-delay and mix.</td>`,
 `</svg> Reverb</td><td>Suono della stanza: dimensione (lunghezza della coda), damping (pareti pi\u00f9 scure), pre-delay e mix.</td>`],
[`</svg> Gain</td><td>Volume and stereo width inside the chain.</td>`,
 `</svg> Gain</td><td>Volume e ampiezza stereo dentro la catena.</td>`]
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS7:', a.slice(0, 60)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part7 done, missing', miss);
