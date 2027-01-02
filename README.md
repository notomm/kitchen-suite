<div align="center">

<p align="center"><sub><b>English</b> · <a href="docs/readmes/README.it.md">Italiano</a> · <a href="docs/readmes/README.es.md">Español</a> · <a href="docs/readmes/README.de.md">Deutsch</a> · <a href="docs/readmes/README.fr.md">Français</a> · <a href="docs/readmes/README.pt-BR.md">Português (Brasil)</a> · <a href="docs/readmes/README.zh-CN.md">简体中文</a> · <a href="docs/readmes/README.ja.md">日本語</a> · <a href="docs/readmes/README.ko.md">한국어</a> · <a href="docs/readmes/README.ar.md">العربية</a> · <a href="docs/readmes/README.tr.md">Türkçe</a></sub></p>

<img src="packages/suite-core/branding/kitchen-suite-manager/icon-256.png" width="112" alt="Kitchen Suite">

# Kitchen Suite

**Free, open tools for making games.**<br>
3D kits, sound, animation, effects, interfaces and testing: six focused programs that work together, on Windows, macOS and Linux.

[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0--or--later-5665bf?style=flat-square)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/notomm/kitchen-suite?include_prereleases&sort=semver&style=flat-square&label=release&color=5665bf)](https://github.com/notomm/kitchen-suite/releases)
![Platforms](https://img.shields.io/badge/platforms-Windows%20·%20macOS%20·%20Linux-555?style=flat-square)
[![CI](https://img.shields.io/github/actions/workflow/status/notomm/kitchen-suite/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/notomm/kitchen-suite/actions)

<a href="docs/DOWNLOAD.md"><img src="https://img.shields.io/badge/Download-Kitchen%20Suite%20Manager-5665bf?style=for-the-badge" alt="Download Kitchen Suite Manager"></a>
&nbsp;
<a href="docs/DOWNLOAD.md#all-programs"><img src="https://img.shields.io/badge/Or%20pick%20one-program-333?style=for-the-badge" alt="All releases"></a>
&nbsp;
<a href="#official-plug-ins"><img src="https://img.shields.io/badge/Plug--ins-7-333?style=for-the-badge" alt="Official plug-ins"></a>
&nbsp;
<a href="#kitchen-easy-import"><img src="https://img.shields.io/badge/For%20Godot-Easy%20Import-478cbf?style=for-the-badge&logo=godotengine&logoColor=white" alt="For Godot: Kitchen Easy Import"></a>
&nbsp;
<a href="#kitchen-easy-import-unreal"><img src="https://img.shields.io/badge/For%20Unreal-Easy%20Import-4a4f63?style=for-the-badge" alt="For Unreal Engine: Kitchen Easy Import"></a>

https://github.com/user-attachments/assets/9fc2bfb4-9c2d-4b09-b3ba-3ddd3a0f5106


</div>

<br>

> [!IMPORTANT]
> **Kitchen Suite is in open beta.** Everything here works, but it's young: so far the programs have been used and tested on
> a single Windows PC. The macOS and Linux versions are built and checked automatically on every change, but have seen very
> little real use yet. Expect rough edges, and please tell us what breaks, what's confusing and what you miss: press the
> **bug** button in any program or [open an issue](https://github.com/notomm/kitchen-suite/issues). Every report makes the
> tools better, and so does every person who tries them.

## The programs

<table>
<tr>
<td width="50%" valign="top">

### <sub><img src="docs/images/readme/icons/whisk.png" width="44" height="42" alt=""></sub> Whisk
Low-poly pixel-art 3D **modular kits** for Godot, Unreal and Blender. Model, paint, shade and export a whole level kit.<br>
<sub><code>.wsk</code> · <a href="docs/VIDEOS.md#whisk">▶ video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Whisk">manual</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="docs/images/readme/icons/pan.png" width="44" height="42" alt=""></sub> Pan
**Sound** for games: effects, voices, creature cries, MIDI music, recording and a full mixer. Works offline.<br>
<sub><code>.pan</code> · <a href="docs/VIDEOS.md#pan">▶ video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Pan">manual</a> · <a href="#official-plug-ins">plug-ins</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/readme/whisk.webp" alt="Whisk"></td>
<td width="50%" valign="top"><img src="docs/images/readme/pan.webp" alt="Pan"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="docs/images/readme/icons/spatula.png" width="44" height="42" alt=""></sub> Spatula
2D and 3D **rigging and animation**, auto-rig, retargeting, sprite sheets and motion capture from video.<br>
<sub><code>.spat</code> · <a href="docs/VIDEOS.md#spatula">▶ video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Spatula">manual</a> · <a href="#official-plug-ins">plug-ins</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="docs/images/readme/icons/diffuser.png" width="44" height="42" alt=""></sub> Diffuser
Real-time **VFX**: particles, liquids, gas, shaders, scattered grass and trees, path tracing and renders for Godot and Unreal.<br>
<sub><code>.dfsr</code> · <a href="docs/VIDEOS.md#diffuser">▶ video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Diffuser">manual</a> · <a href="#official-plug-ins">plug-ins</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/readme/spatula.webp" alt="Spatula"></td>
<td width="50%" valign="top"><img src="docs/images/readme/diffuser.webp" alt="Diffuser"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="docs/images/readme/icons/colander.png" width="44" height="42" alt=""></sub> Colander
Zero-AI **monkey testing** of compiled game and app builds: random input, crash and freeze reports, video.<br>
<sub><a href="docs/VIDEOS.md#colander">▶ video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Colander">manual</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="docs/images/readme/icons/ladle.png" width="44" height="42" alt=""></sub> Ladle
**Interfaces, HUDs and motion design** that work in the game: draw, animate, add shaders and working buttons, export to Godot, Unreal and video.<br>
<sub><code>.ladl</code> · <a href="docs/VIDEOS.md#ladle">▶ video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Ladle">manual</a> · <a href="#official-plug-ins">plug-ins</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/readme/colander.webp" alt="Colander"></td>
<td width="50%" valign="top"><img src="docs/images/readme/ladle.webp" alt="Ladle"></td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

### <sub><img src="docs/images/readme/icons/kitchen-suite-manager.png" width="44" height="42" alt=""></sub> Kitchen Suite Manager
The hub: **install, update and launch** every program, switch release channels, manage plug-ins, one theme for all.<br>
<sub>optional · <a href="docs/VIDEOS.md#kitchen-suite-manager">▶ video</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Kitchen-Suite-Manager">manual</a></sub>
</td>
<td width="50%" valign="top"><img src="docs/images/readme/manager.webp" alt="Kitchen Suite Manager"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="docs/images/readme/icons/recipe.png" width="44" height="42" alt=""></sub> Recipe
A **scripting language** for games, written as text or as nodes: change one and the other follows. One script builds to GDScript, C# or Unreal C++, from VS Code, Godot or Unreal. It lives in its own repository.<br>
<sub>early preview · <code>.recp</code> · <a href="docs/VIDEOS.md#recipe">▶ video</a> · <a href="https://github.com/notomm/recipe/wiki">manual</a> · <a href="https://github.com/notomm/recipe">GitHub</a></sub>
</td>
<td width="50%" valign="top"><img src="docs/images/readme/recipe.webp" alt="Recipe"></td>
</tr>
</table>

<br>

<a id="official-plug-ins"></a>

## Official plug-ins

Free extras made by the same team. Install them in the program: *Preferences ▸ Plug-ins ▸ Official plug-ins*, or from Kitchen Suite Manager.

<table>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/character-creator"><img src="https://raw.githubusercontent.com/notomm/character-creator/main/docs/img/preview.webp" alt="Character Creator"></a>

<sub><img src="docs/images/readme/icons/spatula.png" width="22" height="21" alt=""></sub> [**Character Creator**](https://github.com/notomm/character-creator) <sub>for Spatula · <a href="docs/VIDEOS.md#character-creator">▶ video</a></sub><br>
Design characters in six styles, from anime to pixel sprites, rigged and ready to animate.
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/spatula-montage"><img src="https://raw.githubusercontent.com/notomm/spatula-montage/main/docs/img/preview.webp" alt="Montage"></a>

<sub><img src="docs/images/readme/icons/spatula.png" width="22" height="21" alt=""></sub> [**Montage**](https://github.com/notomm/spatula-montage) <sub>for Spatula · <a href="docs/VIDEOS.md#montage">▶ video</a></sub><br>
Edit video, titles and sound next to your rigged characters.
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/diffuser-vjing"><img src="https://raw.githubusercontent.com/notomm/diffuser-vjing/main/docs/img/preview.webp" alt="VJing"></a>

<sub><img src="docs/images/readme/icons/diffuser.png" width="22" height="21" alt=""></sub> [**VJing**](https://github.com/notomm/diffuser-vjing) <sub>for Diffuser · <a href="docs/VIDEOS.md#vjing">▶ video</a></sub><br>
Clips, nodes and projection mapping for live visuals, on the beat.
</td>
</tr>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-studio"><img src="https://raw.githubusercontent.com/notomm/pan-studio/main/docs/img/preview.webp" alt="Pan Studio"></a>

<sub><img src="docs/images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**Pan Studio**](https://github.com/notomm/pan-studio) <sub>for Pan · <a href="docs/VIDEOS.md#pan-studio">▶ video</a></sub><br>
12 effects, 6 guitar amps and 14 optional packs of recorded instruments.
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-score"><img src="https://raw.githubusercontent.com/notomm/pan-score/main/docs/img/preview.webp" alt="Score"></a>

<sub><img src="docs/images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**Score**](https://github.com/notomm/pan-score) <sub>for Pan · <a href="docs/VIDEOS.md#score">▶ video</a></sub><br>
Guitar tab, bass tab and piano score, Guitar Pro files, PDF, and recordings into notes.
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-live"><img src="https://raw.githubusercontent.com/notomm/pan-live/main/docs/img/preview.webp" alt="DJ / Live"></a>

<sub><img src="docs/images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**DJ / Live**](https://github.com/notomm/pan-live) <sub>for Pan · <a href="docs/VIDEOS.md#dj--live">▶ video</a></sub><br>
Clips and scenes for concerts, two DJ decks and a quick sampler.
</td>
</tr>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/ladle-print"><img src="https://raw.githubusercontent.com/notomm/ladle-print/main/docs/img/preview.webp" alt="Print"></a>
</td>
<td colspan="2" valign="middle">

<sub><img src="docs/images/readme/icons/ladle.png" width="22" height="21" alt=""></sub> [**Print**](https://github.com/notomm/ladle-print) <sub>for Ladle · <a href="docs/VIDEOS.md#print">▶ video</a></sub><br>
Books and magazines: twelve ready-made layouts, your text and pictures, InDesign files (<code>.idml</code>) and a PDF for the print shop.
</td>
</tr>
</table>

<a id="kitchen-easy-import"></a>

## For Godot: Kitchen Easy Import

<a href="https://github.com/notomm/godot-kitchen-easy-import"><img src="docs/images/readme/easy-import.webp" alt="Kitchen Easy Import brings .wsk, .dfsr, .spat, .ladl and .pan projects into Godot 4"></a>

[**Kitchen Easy Import**](https://github.com/notomm/godot-kitchen-easy-import) is a free Godot 4 plug-in (MIT) that brings Kitchen
projects into your game in a few clicks: Whisk MeshLibraries and GridMap levels, Diffuser effects and worlds, Spatula characters,
animations and cutscenes, Ladle interfaces, Pan audio kits, and rendered videos and pictures. It asks the installed program to do the
export, so what you get is the same as *File ▸ Export ▸ Godot* ([docs/EXPORT_JOBS.md](docs/EXPORT_JOBS.md)).

**Get it** from its [Releases](https://github.com/notomm/godot-kitchen-easy-import/releases): download `kitchen-easy-import.zip` and unzip it into your project.

<sub>[Godot logo](https://godotengine.org/press) © 2017 Andrea Calabró, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Kitchen Suite is not affiliated with the Godot project.</sub>

<a id="kitchen-easy-import-unreal"></a>

## For Unreal Engine: Kitchen Easy Import

<a href="https://github.com/notomm/unreal-kitchen-easy-import"><img src="docs/images/readme/easy-import-unreal.webp" alt="Kitchen Easy Import brings Whisk, Diffuser, Spatula, Ladle and Pan projects into Unreal Engine 5"></a>

[**Kitchen Easy Import for Unreal Engine**](https://github.com/notomm/unreal-kitchen-easy-import) is the same idea for Unreal 5.9 (free, MIT, in beta):
Whisk pieces become Static Meshes and Whisk levels Blueprints you drag into your map; Diffuser scenes bring their materials, shaders, fur, plants, lights
and baked particles; Spatula characters come with their animations, and cutscenes as Level Sequences; Ladle interfaces become Widget Blueprints with
working buttons; Pan kits become Sound Cues. It needs Kitchen Suite 1.0.0-beta.13 or newer. It was tested on Windows; macOS and Linux haven't been tried yet.

**Get it** from its [Releases](https://github.com/notomm/unreal-kitchen-easy-import/releases): download `kitchen-easy-import-unreal.zip` and unzip it into your project's `Plugins` folder.

<sub>Unreal and Unreal Engine are trademarks or registered trademarks of Epic Games, Inc. Kitchen Suite is not affiliated with Epic Games.</sub>

## Cross-platform

Every program runs on **Windows 10/11 (x64)**, **macOS (Apple Silicon)** and **Linux (x64)**, built from the same code by GitHub
Actions. Each release has, per program: a Windows installer (per user, no admin rights) and a portable .zip, a macOS .dmg and .zip,
and a Linux AppImage, .deb and .tar.gz.

Project files open with a double-click and have their own icons in Explorer, Finder and Linux file managers:

<p align="center">
<img src="packages/suite-core/branding/file-icons/wsk-128.png" width="64" alt=".wsk">
<img src="packages/suite-core/branding/file-icons/pan-128.png" width="64" alt=".pan">
<img src="packages/suite-core/branding/file-icons/spat-128.png" width="64" alt=".spat">
<img src="packages/suite-core/branding/file-icons/dfsr-128.png" width="64" alt=".dfsr">
<img src="packages/suite-core/branding/file-icons/ladl-128.png" width="64" alt=".ladl">
<img src="packages/suite-core/branding/file-icons/uitheme-128.png" width="64" alt=".uitheme">
</p>

## Kitchen Suite Manager

Like a creative-cloud app, but free and offline-friendly. **It is optional**: every program can be downloaded, installed and updated
on its own.

<table>
<tr>
<td width="50%"><img src="docs/images/readme/manager-themes.jpg" alt="Themes"></td>
<td width="50%"><img src="docs/images/readme/manager-recent.jpg" alt="Recent projects"></td>
</tr>
</table>

- **Apps**: install, update (or *Update all*), open, verify, repair and uninstall each program, in a folder you choose, with its disk use.
- **Release channels**: Stable, Release candidate or Beta, for the whole suite or per program.
- **Plug-ins**: the plug-ins of every program in one place, plus the official list.
- **Themes**: the same *Customize Theme* panel as the programs, every program's Dark and Light theme, *Default Dark* / *Default Light*
  (each program's own), and **Apply Theme to the Suite**. Each program can still choose its own.
- **Recent projects** from every program, with the preview saved inside each project. **Backup / restore** of all preferences.
- **Languages**: pick the language of the whole suite (English, Italiano, Español, Deutsch, Français, Português (Brasil), 简体中文, 日本語, 한국어,
  العربية, Türkçe), or one per program. Language Packs download once and are shared by every program.
- Starts with your computer if you like, waits in the tray, checks for updates in the background, and works offline.

## Godot-style open-source releases

Development happens in the open on `main`. Releases follow a simple cycle, the way [Godot](https://godotengine.org) does it:

| Stage | Tag | On GitHub | Who it's for |
|---|---|---|---|
| **dev** | (every commit to `main`) | CI builds | contributors |
| **beta** | `v1.1.0-beta.1`, `-beta.2`… | Pre-release | testers |
| **rc** | `v1.1.0-rc.1` | Pre-release | everyone who wants to help before release |
| **stable** | `v1.1.0` | **Latest release** | everyone |

The whole suite shares **one version** (kept in [`version.json`](tools/release/version.json)). Each program checks for a newer
version on its channel when it starts, and asks: *"Update to version X available. Would you like to install it right now?"*
(Install now · Later · Skip this version). Offline, nothing happens and nothing waits.

## Add-ons and official plug-ins

| | **Add-ons** | **Plug-ins** |
|---|---|---|
| What | features **inside** the program you downloaded | extensions **made separately**, by anyone |
| How | switch them on in *Preferences ▸ Add-ons* | install a `.zip`, a folder or a `.js` in *Preferences ▸ Plug-ins*, or pick one from the **official list** |
| Examples | Spatula's Faber and MakeHuman meshes, Diffuser's PBR Maker, Pan's ElevenLabs | your own tools, effects, exporters |

The [official plug-ins](#official-plug-ins) live in their own repositories and are listed in [`plugins-registry.json`](plugins-registry.json); every program
and the Manager can install them. How to make and publish one: [docs/PLUGINS.md](docs/PLUGINS.md).

## Contribute

Kitchen Suite is built in the open, and help is welcome: bug reports, fixes, translations, plug-ins.

- **Speak another language?** Every language other than English is a first draft made with AI, waiting for a native speaker.
  Fixing a few words is a great first contribution: see [How to translate Kitchen Suite](CONTRIBUTING.md#how-to-translate-kitchen-suite).

- **Found a bug?** Press the **bug** button at the top right of any program: it opens a ready-made issue here. Want to fix it?
  Tick *I'd like to fix this myself*, then follow [CONTRIBUTING.md](CONTRIBUTING.md) (claim it, send a pull request; it ships in the
  next beta → rc → stable).
- **Build from source**: [Node.js 22](https://nodejs.org) and [Python 3.12](https://www.python.org), then

  ```bash
  npm install
  npm run start:pan        # or start:whisk, start:spatula, start:diffuser, start:colander, start:ladle, start:manager
  npm test                 # suite-core and Manager tests + code checks for every program
  npm run package -- pan   # build installers for this computer's OS
  ```

- Guides: [the wiki](https://github.com/notomm/kitchen-suite/wiki) (every manual) · [the same manuals as PDF](docs/manuals/README.md) · [videos](docs/VIDEOS.md) · [MAINTAINER_GUIDE.md](docs/MAINTAINER_GUIDE.md) · [docs/KITCHEN_SUITE_GUIDE.md](docs/KITCHEN_SUITE_GUIDE.md) (style and
  architecture) · [docs/PORTING.md](docs/PORTING.md) · [docs/FILE_TYPES.md](docs/FILE_TYPES.md) · [docs/UPDATE_CONTRACT.md](docs/UPDATE_CONTRACT.md) · [docs/LOCALIZATION.md](docs/LOCALIZATION.md) ·
  [Code of Conduct](.github/CODE_OF_CONDUCT.md)

<details>
<summary>Repository layout</summary>

```
apps/<program>/              one folder per program: code, manual (docs/), packaging descriptor (kitchen.app.json)
apps/kitchen-suite-manager/  the Manager
packages/suite-core/         shared code: data folders, shortcuts, file types and icons, updates, themes, plug-ins,
                             the Kitchen Package save format, the shared interface kit (ui/), logos (branding/)
tools/                       packaging (electron-builder), CI checks, release and docs helpers
docs/                        guides, manuals index, schemas
suite-manifest.json          machine-readable list of programs and versions (read by the Manager)
plugins-registry.json        the official plug-ins
```
</details>

## How Kitchen Suite is made

Kitchen Suite is designed by people, for people. What each program does and how it should feel was thought out by hand, and
the logos were drawn by hand in Illustrator. Spatula's characters are hand-made too: Spat 2D and Faber were drawn in
Illustrator and Procreate, and the 3D Spat was modelled and textured in Blender.

The code was written with the help of an AI coding assistant (Claude), and we'd rather say so than have you find out. It was
used to build tools, not to make art: the goal is that artists, and beginners most of all, can make games with their own hands,
without needing AI to fill the gaps.

- **Nothing in Kitchen Suite makes your art for you.** Models, textures, rigs, animations, sounds and effects are made by you,
  with editing tools and procedural generators whose every setting you control. Pan's voices, for example, are a formant
  synthesizer, not a trained model.
- **No AI model or language model is installed unless you ask for one.** The only model any program can download is Spatula's
  motion-capture tracker, which follows a body in your video (it doesn't create anything). It's installed only when you press
  *Install*, and it runs on your computer.
- **The AI extras are optional and off until you turn them on**: Pan's ElevenLabs add-on (voices and sound effects, with your own
  ElevenLabs account and key), Colander's AI critique of a test run (with your own key or Claude), and the Claude connection
  behind the robot button (lets the Claude Code or [Claude Desktop](docs/CLAUDE_DESKTOP.md) you installed yourself use the program; it stays on your computer and installs
  nothing). You can use every program fully without ever touching them.
- **Free and open for good.** The GPL license means no one can take Kitchen Suite closed. We want it shaped more and more by real
  people: artists, developers, translators, testers. See [Contribute](#contribute).

## License

Kitchen Suite is **free software**: you can use, study, share and change it under the
[GNU General Public License v3.0 or later](LICENSE). Plug-ins may use any license thanks to the
[plug-in exception](docs/PLUGIN-EXCEPTION.md). The names and logos (Kitchen Suite, Whisk, Pan, Spatula, Diffuser, Colander, Ladle, the K) identify
the official releases: modified versions need their own name and icons, see [TRADEMARKS.md](docs/TRADEMARKS.md).
Third-party parts keep their own licenses: [docs/LICENSING.md](docs/LICENSING.md).

<p align="center"><sub>Made by the Kitchen Suite contributors.</sub></p>
