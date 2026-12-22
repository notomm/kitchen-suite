import fs from 'fs';
let s = fs.readFileSync('_mixer_tmp.html', 'utf8');
const R = [
[`<h3 id="region-tools">Fades, crossfades, strip silence and region gain</h3>`, `<h3 id="region-tools">Fade, crossfade, strip silence e guadagno di regione</h3>`],
[`<li><b>Fade tool</b> (<kbd>T</kbd> then <kbd>7</kbd>): drag from the start or end of a clip to draw a fade in or out. Where two clips touch or overlap, drag across the place where they meet to make a <b>crossfade</b> (one fades out while the next fades in).</li>`,
 `<li><b>Strumento Fade</b> (<kbd>T</kbd> poi <kbd>7</kbd>): trascina dall'inizio o dalla fine di una clip per disegnare un fade in o out. Dove due clip si toccano o si sovrappongono, trascina attraverso il punto in cui si incontrano per creare un <b>crossfade</b> (una svanisce mentre la successiva entra).</li>`],
[`<li><b>Seeing fades</b>: a fade is drawn as a white line over the clip, and a crossfade as a white <b>\u2715</b> where the clips meet (hover it for its length).</li>`,
 `<li><b>Vedere i fade</b>: un fade \u00e8 disegnato come una linea bianca sopra la clip, e un crossfade come una <b>\u2715</b> bianca dove le clip si incontrano (passaci sopra per la sua lunghezza).</li>`],
[`<li><b>Apply crossfades between all clips\u2026</b> (right-click a track, Advanced view): every place where clips meet gets a crossfade, 20 ms by default (you choose the length; overlapping clips fade over the whole overlap). Right-click a clip \u25be <i>Crossfade with the next clip</i> does just one.</li>`,
 `<li><b>Apply crossfades between all clips\u2026</b> (clic destro su una traccia, vista Avanzata): ogni punto in cui le clip si incontrano riceve un crossfade, 20 ms per impostazione predefinita (la lunghezza la scegli tu; le clip sovrapposte svaniscono per tutta la sovrapposizione). Clic destro su una clip \u25be <i>Crossfade with the next clip</i> ne fa uno solo.</li>`],
[`<li><b>Strip silence\u2026</b> (right-click a clip, or a track for all its clips): cuts the quiet parts out, leaving one clip per sound, like Logic's Strip Silence. <i>Threshold</i>: quieter than this counts as silence (-40 dB is a good start; raise it for noisy recordings). <i>Shortest silence</i>: shorter gaps are kept. <i>Keep before / after</i> keeps a little room so attacks and tails are not cut. Each new clip gets tiny fades, so there are no clicks.</li>`,
 `<li><b>Strip silence\u2026</b> (clic destro su una clip, o su una traccia per tutte le sue clip): ritaglia le parti silenziose, lasciando una clip per suono, come lo Strip Silence di Logic. <i>Threshold</i>: pi\u00f9 piano di questo conta come silenzio (-40 dB \u00e8 un buon inizio; alzalo per registrazioni rumorose). <i>Shortest silence</i>: le pause pi\u00f9 brevi sono mantenute. <i>Keep before / after</i> mantiene un po' di spazio cos\u00ec attacchi e code non vengono tagliati. Ogni nuova clip riceve piccoli fade, cos\u00ec non ci sono clic.</li>`],
[`<li><b>Normalize region gain</b>: sets each selected clip's gain so its loudest peak is at -1 dB. Nothing is rendered: change the clip's gain in the Inspector any time. (<i>Normalize (new audio file)</i> renders a normalized copy instead.)</li></ul>`,
 `<li><b>Normalize region gain</b>: imposta il guadagno di ogni clip selezionata cos\u00ec il suo picco pi\u00f9 forte \u00e8 a -1 dB. Nulla viene renderizzato: cambia il guadagno della clip nell'Ispettore in qualsiasi momento. (<i>Normalize (new audio file)</i> renderizza invece una copia normalizzata.)</li></ul>`]
];
let miss = 0;
for (const [a, b] of R) { if (!s.includes(a)) { console.log('MISS12:', a.slice(0, 70)); miss++; } s = s.split(a).join(b); }
fs.writeFileSync('_mixer_tmp.html', s);
console.log('part12 done, missing', miss);
