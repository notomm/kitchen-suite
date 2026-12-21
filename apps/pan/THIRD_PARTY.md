# Third-party software in Pan

- **lamejs 1.2.1** (`static/vendor/lame.min.js`): JavaScript port of the LAME MP3 encoder, **LGPL-3.0**. License text: `static/vendor/LAMEJS-LICENSE.txt`. It is an unmodified, separate script file loaded only when you export MP3, so you can replace it with another build of lamejs.
- **Lucide icons** (`static/js/icons.js`): ISC license, see `static/assets/LUCIDE-LICENSE.txt`.

Everything else is Pan's own code (Python standard library only).

## Online services (optional, used only when you choose to)
- **Freesound** (freesound.org) and **Wikimedia Commons**: the Library tab. Each downloaded sound keeps its own author and license.
- **ElevenLabs** (elevenlabs.io): the ElevenLabs add-on, off by default, with your own API key. Generated audio is subject to your ElevenLabs plan's terms.
- **Demucs** (MIT) and **PyTorch** (BSD-3-Clause): installed only if you choose Demucs in Split stems and agree; Pan downloads them from PyPI into its data folder.

The sfx engine is Pan's own code, inspired by the classic sfxr design (no sfxr code is included).

## Icons
- **Lucide** (ISC) — https://lucide.dev
- **Tabler Icons** (MIT) — https://tabler.io/icons
- **IconPark** by ByteDance (Apache-2.0) — https://github.com/bytedance/IconPark

License texts: `static/assets/LUCIDE-LICENSE.txt` and `static/assets/ICON-LICENSES.txt`. The icon set is rebuilt with `node tools/build_icons.js <node_modules>` after `npm i @iconify-json/lucide @iconify-json/tabler @iconify-json/icon-park-outline`; `tools/emoji_map.json` maps the old emoji to icons.
(Flaticon was considered but not used: its free tier needs a visible attribution in every project and gives PNG files only, with SVG behind the paid plan, and it isn't an open-source license. Lucide, Tabler and IconPark are open-source SVG sets that may be shipped inside an open-source app.)

## Fonts (static/assets/fonts)
Inter, Space Grotesk, JetBrains Mono, Silkscreen, Press Start 2P and VT323, from Fontsource, all under the **SIL Open Font License 1.1** (https://openfontlicense.org). They may be used, bundled and shared freely; they may not be sold on their own.

## Windows app
- **Electron 33.4.11** (MIT) and **Chromium** (BSD and others): `LICENSE.electron.txt` and `LICENSES.chromium.html` in the app folder.
- **Python 3.12** from python-build-standalone (PSF License, plus the licenses of its bundled libraries in `resources/python`).

## VST3 support (installed only if you ask for it)
- **pedalboard** (Spotify, GPL-3.0) and **NumPy** (BSD-3-Clause): downloaded from PyPI into Pan's data folder (`pylib_vst`) the first time you set up VST3 plug-ins, and only then. They are not part of the Pan download. pedalboard uses JUCE and the Steinberg VST3 SDK (GPL-3.0 builds).
- VST is a trademark of Steinberg Media Technologies GmbH. Your plug-ins keep their own licenses.
