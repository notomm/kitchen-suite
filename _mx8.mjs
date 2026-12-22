import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
[`</svg> Amp</td><td>A digital guitar and bass amplifier with a speaker cabinet. <b>Model</b>: Clean, Crunch, Lead, Metal, Bass clean, Bass drive, Fuzz box. <b>Gain</b> drives the preamp, then Bass / Mid / Treble / Presence shape the tone like the knobs on a real amp. <b>Cabinet</b> imitates the speaker box (1\u00d712 combo, 2\u00d712, 4\u00d712 stack, Bass 4\u00d710, a tiny radio, or Off for a direct sound).</td>`,
 `</svg> Amp</td><td>Un amplificatore digitale per chitarra e basso con una cassa per altoparlante. <b>Model</b>: Pulito, Crunch, Lead, Metal, Bassi puliti, Bassi distorti, Fuzz box. <b>Gain</b> pilota il preamp, poi Bass / Mid / Treble / Presence modellano il tono come le manopole di un vero amplificatore. <b>Cabinet</b> imita la cassa (combo 1\u00d712, 2\u00d712, stack 4\u00d712, Bass 4\u00d710, una piccola radio, o Off per un suono diretto).</td>`],
[`</svg> Fuzz pedal</td><td>Square-wave fuzz with tone: the 60s and garage sound, great on bass too.</td>`,
 `</svg> Pedale fuzz</td><td>Fuzz a onda quadra con tone: il suono anni '60 e garage, ottimo anche sul basso.</td>`],
[`</svg> Chorus</td><td>Thickens the sound with a slightly detuned copy: 80s clean guitars, wide synths.</td>`,
 `</svg> Chorus</td><td>Ispessisce il suono con una copia leggermente scordata: chitarre pulite anni '80, synth ampi.</td>`],
[`</svg> Flanger</td><td>A short swept delay with feedback: the jet-plane sweep.</td>`,
 `</svg> Flanger</td><td>Un breve delay spazzato con feedback: la spazzata dell'aereo a reazione.</td>`],
[`</svg> Phaser</td><td>Swirling notches that move through the sound: funk and space rock.</td>`,
 `</svg> Phaser</td><td>Tacche vorticose che si muovono attraverso il suono: funk e space rock.</td>`],
[`</svg> Wah</td><td>A sweeping band-pass filter. <b>Auto</b> follows how hard you play (envelope or "touch" wah), <b>LFO</b> sweeps on its own, <b>Fixed</b> is a half-pressed pedal.</td>`,
 `</svg> Wah</td><td>Un filtro band-pass che spazza. <b>Auto</b> segue quanto forte suoni (wah a envelope o "touch"), <b>LFO</b> spazza da s\u00e9, <b>Fixed</b> \u00e8 un pedale premuto a met\u00e0.</td>`],
[`</svg> Noise gate</td><td>Silences the hiss and hum between notes, below the threshold. Put it first on a high-gain guitar.</td>`,
 `</svg> Noise gate</td><td>Silenzia il sibilo e il ronzio tra le note, sotto la soglia. Mettilo per primo su una chitarra ad alto gain.</td>`],
[`<tr><td>Sidechain (ducking)</td><td>Turns this track down while another track plays: see <a href="#fx-duck">Sidechain</a>.</td></tr>`,
 `<tr><td>Sidechain (ducking)</td><td>Abbassa questa traccia mentre un'altra traccia suona: vedi <a href="#fx-duck">Sidechain</a>.</td></tr>`],
[`<p>Effects are grouped in the <i>+ Add</i> menu (Tone, Dynamics, Distortion &amp; amps, Modulation, Space). The looks are grouped too: next to the general looks there are <b>Guitar</b> (Clean, Crunch, Lead, Metal, Fuzz pedalboard, Shoegaze, Funk), <b>Bass</b> (Bass DI, Bass amp, Growl, Fuzz bass) and <b>Vocal</b> (Clean, Doubler, Arena) chains to start from.</p>`,
 `<p>Gli effetti sono raggruppati nel menu <i>+ Add</i> (Tone, Dynamics, Distortion &amp; amps, Modulation, Space). Anche i look sono raggruppati: accanto ai look generali ci sono catene <b>Guitar</b> (Clean, Crunch, Lead, Metal, Fuzz pedalboard, Shoegaze, Funk), <b>Bass</b> (Bass DI, Bass amp, Growl, Fuzz bass) e <b>Vocal</b> (Clean, Doubler, Arena) da cui partire.</p>`]
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS8:', a.slice(0, 70)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part8 done, missing', miss);
