<div align="center">

<p align="center"><sub><a href="../../README.md">English</a> · <a href="../../docs/readmes/README.it.md">Italiano</a> · <a href="../../docs/readmes/README.es.md">Español</a> · <b>Deutsch</b> · <a href="../../docs/readmes/README.fr.md">Français</a> · <a href="../../docs/readmes/README.pt-BR.md">Português (Brasil)</a> · <a href="../../docs/readmes/README.zh-CN.md">简体中文</a> · <a href="../../docs/readmes/README.ja.md">日本語</a> · <a href="../../docs/readmes/README.ko.md">한국어</a> · <a href="../../docs/readmes/README.ar.md">العربية</a> · <a href="../../docs/readmes/README.tr.md">Türkçe</a></sub></p>

<img src="../../packages/suite-core/branding/kitchen-suite-manager/icon-256.png" width="112" alt="Kitchen Suite">

# Kitchen Suite

**Freie, offene Werkzeuge zum Spielemachen.**<br>
3D-Kits, Sound, Animation, Effekte, Interfaces und Tests: sechs spezialisierte Programme, die zusammenarbeiten, unter Windows, macOS und Linux.

[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0--or--later-5665bf?style=flat-square)](../../LICENSE)
[![Latest release](https://img.shields.io/github/v/release/notomm/kitchen-suite?include_prereleases&sort=semver&style=flat-square&label=release&color=5665bf)](https://github.com/notomm/kitchen-suite/releases)
![Platforms](https://img.shields.io/badge/platforms-Windows%20·%20macOS%20·%20Linux-555?style=flat-square)

<a href="../../docs/DOWNLOAD.md"><img src="https://img.shields.io/badge/Download-Kitchen%20Suite%20Manager-5665bf?style=for-the-badge" alt="Kitchen Suite Manager herunterladen"></a>
&nbsp;
<a href="../../docs/DOWNLOAD.md#all-programs"><img src="https://img.shields.io/badge/Or%20pick%20one-program-333?style=for-the-badge" alt="Alle Releases"></a>
&nbsp;
<a href="#official-plug-ins"><img src="https://img.shields.io/badge/Plug--ins-6-333?style=for-the-badge" alt="Offizielle Plug-ins"></a>

</div>

<br>

> [!NOTE]
> Diese Seite ist eine erste, mit KI erstellte Übersetzung und wurde noch nicht von Muttersprachlern geprüft. Maßgeblich ist das
> [englische README](../../README.md). Einen Fehler gefunden? [Hilf uns, ihn zu korrigieren](../../CONTRIBUTING.md#how-to-translate-kitchen-suite).

> [!IMPORTANT]
> **Kitchen Suite ist in der offenen Beta.** Alles funktioniert, aber es ist noch jung: Bisher wurden die Programme auf einem
> einzigen Windows-PC benutzt und getestet. Die macOS- und Linux-Versionen werden bei jeder Änderung automatisch gebaut und
> geprüft, wurden aber kaum wirklich benutzt. Rechne mit Ecken und Kanten und erzähl uns, was kaputtgeht, was verwirrt und was
> dir fehlt: Drücke in einem Programm den **Bug**-Knopf oder [eröffne ein Issue](https://github.com/notomm/kitchen-suite/issues).
> Jede Meldung macht die Werkzeuge besser, genauso wie jede Person, die sie ausprobiert.

## Die Programme

<table>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/whisk.png" width="44" height="42" alt=""></sub> Whisk
Low-Poly-Pixel-Art-3D-**Baukästen** für Godot, Unreal und Blender. Modelliere, bemale, shade und exportiere ein ganzes Level-Kit.<br>
<sub><code>.wsk</code> · <a href="../VIDEOS.md#whisk">▶ Video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Whisk">Handbuch</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/pan.png" width="44" height="42" alt=""></sub> Pan
**Sound** für Spiele: Effekte, Stimmen, Kreaturenrufe, MIDI-Musik, Aufnahme und ein vollständiger Mixer. Funktioniert offline.<br>
<sub><code>.pan</code> · <a href="../VIDEOS.md#pan">▶ Video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Pan">Handbuch</a> · <a href="#official-plug-ins">plug-ins</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../../docs/images/readme/whisk.webp" alt="Whisk"></td>
<td width="50%" valign="top"><img src="../../docs/images/readme/pan.webp" alt="Pan"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/spatula.png" width="44" height="42" alt=""></sub> Spatula
2D- und 3D-**Rigging und Animation**, Auto-Rig, Retargeting, Spritesheets und Motion Capture aus Video.<br>
<sub><code>.spat</code> · <a href="../VIDEOS.md#spatula">▶ Video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Spatula">Handbuch</a> · <a href="#official-plug-ins">plug-ins</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/diffuser.png" width="44" height="42" alt=""></sub> Diffuser
Echtzeit-**VFX**: Partikel, Flüssigkeiten, Gas, Shader, Pathtracing und Renderings für Godot und Unreal.<br>
<sub><code>.dfsr</code> · <a href="../VIDEOS.md#diffuser">▶ Video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Diffuser">Handbuch</a> · <a href="#official-plug-ins">plug-ins</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../../docs/images/readme/spatula.webp" alt="Spatula"></td>
<td width="50%" valign="top"><img src="../../docs/images/readme/diffuser.webp" alt="Diffuser"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/colander.png" width="44" height="42" alt=""></sub> Colander
**Monkey-Testing** ohne KI für kompilierte Spiele und Apps: Zufallseingaben, Berichte über Abstürze und Hänger, Video.<br>
<sub><a href="../VIDEOS.md#colander">▶ Video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Colander">Handbuch</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/ladle.png" width="44" height="42" alt=""></sub> Ladle
**Interfaces, HUDs und Motion Design**, die im Spiel funktionieren: zeichnen, animieren, Shader und funktionierende Buttons hinzufügen, nach Godot, Unreal und als Video exportieren.<br>
<sub><code>.ladl</code> · <a href="../VIDEOS.md#ladle">▶ Video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Ladle">Handbuch</a> · <a href="#official-plug-ins">plug-ins</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../../docs/images/readme/colander.webp" alt="Colander"></td>
<td width="50%" valign="top"><img src="../../docs/images/readme/ladle.webp" alt="Ladle"></td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/kitchen-suite-manager.png" width="44" height="42" alt=""></sub> Kitchen Suite Manager
Die Zentrale: jedes Programm **installieren, aktualisieren und starten**, Release-Kanäle wechseln, Plug-ins verwalten, ein Theme für alle.<br>
<sub>optional · <a href="../VIDEOS.md#kitchen-suite-manager">▶ Video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Kitchen-Suite-Manager">Handbuch</a></sub>
</td>
<td width="50%" valign="top"><img src="../../docs/images/readme/manager.webp" alt="Kitchen Suite Manager"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/recipe.png" width="44" height="42" alt=""></sub> Recipe
Eine **Skriptsprache** für Spiele, als Text oder als Nodes: Änderst du das eine, folgt das andere. Aus einem Skript wird GDScript, C# oder Unreal-C++, direkt in VS Code, Godot oder Unreal. Recipe hat ein eigenes Repository.<br>
<sub>frühe Vorschau · <code>.recp</code> · <a href="../VIDEOS.md#recipe">▶ Video</a> · <a href="https://github.com/notomm/recipe/wiki">Handbuch</a> · <a href="https://github.com/notomm/recipe">GitHub</a></sub>
</td>
<td width="50%" valign="top"><img src="../../docs/images/readme/recipe.webp" alt="Recipe"></td>
</tr>
</table>

<br>

<a id="official-plug-ins"></a>

## Offizielle Plug-ins

Kostenlose Extras vom selben Team. Installation im Programm: *Einstellungen ▸ Plug-ins ▸ Offizielle Plug-ins*, oder über den Kitchen Suite Manager.

<table>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/character-creator"><img src="https://raw.githubusercontent.com/notomm/character-creator/main/docs/img/preview.webp" alt="Character Creator"></a>

<sub><img src="../images/readme/icons/spatula.png" width="22" height="21" alt=""></sub> [**Character Creator**](https://github.com/notomm/character-creator) <sub>für Spatula</sub><br>
Figuren in sechs Stilen, von Anime bis Pixel-Sprite, fertig geriggt zum Animieren.
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/spatula-montage"><img src="https://raw.githubusercontent.com/notomm/spatula-montage/main/docs/img/preview.webp" alt="Montage"></a>

<sub><img src="../images/readme/icons/spatula.png" width="22" height="21" alt=""></sub> [**Montage**](https://github.com/notomm/spatula-montage) <sub>für Spatula</sub><br>
Video, Titel und Ton neben deinen geriggten Figuren schneiden.
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/diffuser-vjing"><img src="https://raw.githubusercontent.com/notomm/diffuser-vjing/main/docs/img/preview.webp" alt="VJing"></a>

<sub><img src="../images/readme/icons/diffuser.png" width="22" height="21" alt=""></sub> [**VJing**](https://github.com/notomm/diffuser-vjing) <sub>für Diffuser</sub><br>
Clips, Nodes und Projection Mapping für Live-Visuals, im Takt.
</td>
</tr>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-studio"><img src="https://raw.githubusercontent.com/notomm/pan-studio/main/docs/img/amp.jpg" alt="Pan Studio"></a>

<sub><img src="../images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**Pan Studio**](https://github.com/notomm/pan-studio) <sub>für Pan</sub><br>
12 Effekte, 6 Gitarrenverstärker und 14 optionale Pakete mit aufgenommenen Instrumenten.
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-score"><img src="https://raw.githubusercontent.com/notomm/pan-score/main/docs/img/tab.jpg" alt="Score"></a>

<sub><img src="../images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**Score**](https://github.com/notomm/pan-score) <sub>für Pan</sub><br>
Gitarren- und Basstabulatur, Klaviernoten, Guitar-Pro-Dateien, PDF und Aufnahmen zu Noten.
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-live"><img src="https://raw.githubusercontent.com/notomm/pan-live/main/docs/img/dj.jpg" alt="DJ / Live"></a>

<sub><img src="../images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**DJ / Live**](https://github.com/notomm/pan-live) <sub>für Pan</sub><br>
Clips und Szenen für Konzerte, zwei DJ-Decks und ein schneller Sampler.
</td>
</tr>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/ladle-print"><img src="https://raw.githubusercontent.com/notomm/ladle-print/main/docs/img/preview.webp" alt="Print"></a>
</td>
<td colspan="2" valign="middle">

<sub><img src="../images/readme/icons/ladle.png" width="22" height="21" alt=""></sub> [**Print**](https://github.com/notomm/ladle-print) <sub>für Ladle</sub><br>
Bücher und Zeitschriften: zwölf fertige Layouts, eigene Texte und Bilder, InDesign-Dateien (<code>.idml</code>) und ein PDF für die Druckerei.
</td>
</tr>
</table>

## Plattformübergreifend

Jedes Programm läuft unter **Windows 10/11 (x64)**, **macOS (Apple Silicon)** und **Linux (x64)** und wird mit GitHub Actions aus
demselben Code gebaut. Jedes Release enthält pro Programm: einen Windows-Installer (pro Benutzer, ohne Administratorrechte) und eine
portable .zip, eine .dmg und eine .zip für macOS sowie ein AppImage, eine .deb und eine .tar.gz für Linux.

Projektdateien öffnen sich per Doppelklick und haben eigene Symbole im Explorer, im Finder und in Linux-Dateimanagern:

<p align="center">
<img src="../../packages/suite-core/branding/file-icons/wsk-128.png" width="64" alt=".wsk">
<img src="../../packages/suite-core/branding/file-icons/pan-128.png" width="64" alt=".pan">
<img src="../../packages/suite-core/branding/file-icons/spat-128.png" width="64" alt=".spat">
<img src="../../packages/suite-core/branding/file-icons/dfsr-128.png" width="64" alt=".dfsr">
<img src="../../packages/suite-core/branding/file-icons/ladl-128.png" width="64" alt=".ladl">
<img src="../../packages/suite-core/branding/file-icons/uitheme-128.png" width="64" alt=".uitheme">
</p>

## Kitchen Suite Manager

Wie eine Creative-Cloud-App, aber kostenlos und offlinefreundlich. **Er ist optional**: Jedes Programm lässt sich auch einzeln
herunterladen, installieren und aktualisieren.

<table>
<tr>
<td width="50%"><img src="../../docs/images/readme/manager-themes.jpg" alt="Themes"></td>
<td width="50%"><img src="../../docs/images/readme/manager-recent.jpg" alt="Zuletzt verwendete Projekte"></td>
</tr>
</table>

- **Apps**: jedes Programm installieren, aktualisieren (oder *Alle aktualisieren*), öffnen, prüfen, reparieren und deinstallieren, in einem Ordner deiner Wahl, mit seinem Speicherbedarf.
- **Release-Kanäle**: Stabil, Release Candidate oder Beta, für die ganze Suite oder pro Programm.
- **Plug-ins**: die Plug-ins aller Programme an einem Ort, dazu die offizielle Liste.
- **Themes**: dasselbe Panel *Theme anpassen* wie in den Programmen, das dunkle und helle Theme jedes Programms, *Default Dark* /
  *Default Light* (das jeweils eigene) und **Theme auf die Suite anwenden**. Jedes Programm kann trotzdem sein eigenes wählen.
- **Zuletzt verwendete Projekte** aus allen Programmen, mit der im Projekt gespeicherten Vorschau. **Sichern / Wiederherstellen** aller Einstellungen.
- **Sprachen**: Wähle die Sprache der ganzen Suite (English, Italiano, Español, Deutsch, Français, Português (Brasil), 简体中文, 日本語, 한국어,
  العربية, Türkçe) oder eine pro Programm. Sprachpakete werden einmal heruntergeladen und von allen Programmen geteilt.
- Startet auf Wunsch mit dem Computer, wartet im Infobereich, sucht im Hintergrund nach Updates und funktioniert offline.

## Open-Source-Releases im Godot-Stil

Entwickelt wird öffentlich auf `main`. Releases folgen einem einfachen Zyklus, so wie bei [Godot](https://godotengine.org):

| Phase | Tag | Auf GitHub | Für wen |
|---|---|---|---|
| **dev** | (jeder Commit auf `main`) | CI-Builds | Mitwirkende |
| **beta** | `v1.1.0-beta.1`, `-beta.2`… | Pre-release | Testende |
| **rc** | `v1.1.0-rc.1` | Pre-release | alle, die vor dem Release helfen wollen |
| **stable** | `v1.1.0` | **Latest release** | alle |

Die ganze Suite hat **eine gemeinsame Version** (heute `1.0.0-beta.1`, in [`version.json`](../../tools/release/version.json)). Beim Start prüft jedes
Programm, ob es auf seinem Kanal eine neuere Version gibt, und fragt: *„Update auf Version X verfügbar. Möchtest du es jetzt
installieren?“* (Jetzt installieren · Später · Diese Version überspringen). Offline passiert nichts, und nichts wartet.

## Add-ons und offizielle Plug-ins

| | **Add-ons** | **Plug-ins** |
|---|---|---|
| Was | Funktionen **im** heruntergeladenen Programm | Erweiterungen, **separat gemacht**, von jedem |
| Wie | in *Einstellungen ▸ Add-ons* einschalten | eine `.zip`, einen Ordner oder eine `.js` in *Einstellungen ▸ Plug-ins* installieren oder eines aus der **offiziellen Liste** wählen |
| Beispiele | Spatulas Faber- und MakeHuman-Meshes, Diffusers PBR Maker, Pans ElevenLabs | eigene Werkzeuge, Effekte, Exporter |

Offizielle Plug-ins liegen in eigenen Repositories und stehen in [`plugins-registry.json`](../../plugins-registry.json); jedes Programm
und der Manager können sie installieren. Wie man eines baut und veröffentlicht: [docs/PLUGINS.md](../../docs/PLUGINS.md).

## Mitmachen

Kitchen Suite entsteht öffentlich, und Hilfe ist willkommen: Fehlermeldungen, Korrekturen, Übersetzungen, Plug-ins.

- **Du sprichst eine andere Sprache?** Jede Sprache außer Englisch ist ein erster, mit KI erstellter Entwurf und wartet auf
  Muttersprachler. Ein paar Wörter zu korrigieren ist ein toller erster Beitrag: siehe [Kitchen Suite übersetzen](../../CONTRIBUTING.md#how-to-translate-kitchen-suite).
- **Einen Fehler gefunden?** Drücke oben rechts in einem Programm den **Bug**-Knopf: Er öffnet hier ein fertiges Issue. Willst
  du ihn selbst beheben? Hake *Ich möchte das selbst beheben* an und folge [CONTRIBUTING.md](../../CONTRIBUTING.md) (reservieren, Pull
  Request schicken; die Korrektur kommt im nächsten Zyklus beta → rc → stable).
- **Aus dem Quellcode bauen**: [Node.js 22](https://nodejs.org) und [Python 3.12](https://www.python.org), dann

  ```bash
  npm install
  npm run start:pan        # or start:whisk, start:spatula, start:diffuser, start:colander, start:ladle, start:manager
  npm test                 # suite-core and Manager tests + code checks for every program
  npm run package -- pan   # build installers for this computer's OS
  ```

- Anleitungen (auf Englisch): [alle Handbücher](../../docs/manuals/README.md) · [MAINTAINER_GUIDE.md](../MAINTAINER_GUIDE.md) ·
  [docs/KITCHEN_SUITE_GUIDE.md](../../docs/KITCHEN_SUITE_GUIDE.md) · [docs/PORTING.md](../../docs/PORTING.md) · [docs/FILE_TYPES.md](../../docs/FILE_TYPES.md) ·
  [docs/UPDATE_CONTRACT.md](../../docs/UPDATE_CONTRACT.md) · [docs/LOCALIZATION.md](../../docs/LOCALIZATION.md) · [Verhaltenskodex](../../.github/CODE_OF_CONDUCT.md)

## Wie Kitchen Suite gemacht ist

Kitchen Suite wird von Menschen für Menschen gestaltet. Was jedes Programm tut und wie es sich anfühlen soll, wurde von Hand
durchdacht, und die Logos wurden von Hand in Illustrator gezeichnet. Auch Spatulas Figuren sind handgemacht: Spat 2D und Faber
wurden in Illustrator und Procreate gezeichnet, der 3D-Spat in Blender modelliert und texturiert.

Der Code wurde mit Hilfe eines KI-Programmierassistenten (Claude) geschrieben, und wir sagen das lieber selbst, als dass du es
herausfinden musst. Er wurde genutzt, um Werkzeuge zu bauen, nicht um Kunst zu machen: Ziel ist, dass Künstlerinnen und
Künstler, und vor allem Anfänger, Spiele mit ihren eigenen Händen machen können, ohne KI, die Lücken füllt.

- **Nichts in Kitchen Suite macht deine Kunst für dich.** Modelle, Texturen, Rigs, Animationen, Sounds und Effekte machst du
  selbst, mit Bearbeitungswerkzeugen und prozeduralen Generatoren, deren Einstellungen du vollständig steuerst. Pans Stimmen
  zum Beispiel sind ein Formant-Synthesizer, kein trainiertes Modell.
- **Kein KI-Modell und kein Sprachmodell wird installiert, wenn du es nicht willst.** Das einzige Modell, das ein Programm
  herunterladen kann, ist Spatulas Motion-Capture-Tracker, der einem Körper in deinem Video folgt (er erzeugt nichts). Er wird
  nur installiert, wenn du *Installieren* drückst, und läuft auf deinem Computer.
- **Die KI-Extras sind optional und aus, bis du sie einschaltest**: Pans ElevenLabs-Add-on (Stimmen und Soundeffekte, mit deinem
  eigenen ElevenLabs-Konto und Schlüssel), Colanders KI-Kritik eines Testlaufs (mit deinem eigenen Schlüssel oder Claude) und
  die Claude-Code-Verbindung hinter dem Roboter-Knopf (lässt das Claude Code, das du selbst installiert hast, das Programm
  benutzen; sie bleibt auf deinem Computer und installiert nichts). Du kannst jedes Programm vollständig nutzen, ohne sie je
  anzufassen.
- **Frei und offen, für immer.** Die GPL-Lizenz sorgt dafür, dass niemand Kitchen Suite verschließen kann. Wir wollen, dass sie
  immer mehr von echten Menschen geprägt wird: Künstlern, Entwicklern, Übersetzern, Testern. Siehe [Mitmachen](#mitmachen).

## Lizenz

Kitchen Suite ist **freie Software**: Du darfst sie nutzen, studieren, teilen und verändern unter der
[GNU General Public License v3.0 oder neuer](../../LICENSE). Plug-ins dürfen dank der [Plug-in-Ausnahme](../PLUGIN-EXCEPTION.md) jede
Lizenz verwenden. Die Namen und Logos (Kitchen Suite, Whisk, Pan, Spatula, Diffuser, Colander, Ladle, das K) kennzeichnen die offiziellen
Releases: Veränderte Versionen brauchen einen eigenen Namen und eigene Symbole, siehe [TRADEMARKS.md](../TRADEMARKS.md).
Teile von Dritten behalten ihre eigenen Lizenzen: [docs/LICENSING.md](../../docs/LICENSING.md).

<p align="center"><sub>Gemacht von den Mitwirkenden an Kitchen Suite.</sub></p>
