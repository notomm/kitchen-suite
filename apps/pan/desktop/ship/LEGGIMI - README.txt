PAN 1.0.0-beta.13 - sound effects, voices, music and mixing for games (Windows x64)
=============================================================================

Start: double-click Pan.exe (no installation, keep the whole folder together).
The first start adds a "Pan" shortcut to the Start menu, so Windows search finds it as "Pan" (it always points to the
version you opened last), and offers a desktop shortcut and "open .pan / .uitheme files with Pan".
To start Pan from the desktop, use that shortcut (or Preferences > General > Desktop shortcut): do NOT copy Pan.exe
on its own, it needs the files next to it (that is why a copied .exe says DLLs are missing).
First start: Windows SmartScreen may say "Windows protected your PC" (the app is not code-signed): click "More info" -> "Run anyway".
To remove the shortcuts: delete Pan from %APPDATA%\Microsoft\Windows\Start Menu\Programs and from the desktop.

Data (presets, kits, settings, themes, recovery copies) is saved in %APPDATA%\Pan\PanData
(Preferences > General > Open data folder). Deleting the Pan folder does not delete your data.

MANUAL
- "Pan Manual.pdf" in this folder, and inside the app: the ? button or F1. Hover any button for a tooltip with "Open in docs".
- The first start offers a guided tour (also on the start window: "Take the tour").

THIS IS A BETA
- Thanks for testing! Things can break: save often (Ctrl+S). Pan keeps a recovery copy of unsaved work
  (start window > Recover last session).
- Unzip into its own folder and keep the whole folder together.

WHAT'S IN IT
- Voice (text to speech), SFX, creature Cries, Quick FX (looks, trim scissors, noise reduction, stem splitter with EQ).
- Mixer like Logic: tools (pointer, pencil, eraser, scissors, glue, mute, fade, zoom, hand), buses, sends, sidechain,
  fix clipping, follow tempo, pitch correction, recording with several inputs, Low Latency Mode, feedback protection,
  automation (volume, pan, effect settings, MIDI velocity), fades and crossfades, strip silence, normalize region gain.
- Your own VST3 plug-ins (Valhalla, Native Instruments, AIR Hybrid / Mini Grand…): Preferences > Plug-ins > Set up VST3 plug-ins.
- MIDI workspace with tools, instruments, sampler and track generator.
- Kits and export (WAV / MP3 / MIDI), export for Logic Pro, GarageBand and Ableton Live (aligned stems + MIDI).
- Customize Theme: colours, fonts, wallpaper; .uitheme theme files shared with Whisk.
- Claude Code (MCP) connection, plug-ins, ElevenLabs add-on (off by default).

KNOWN LIMITS
- Demucs (the AI stem splitter) is installed on request inside Pan's data folder (about 1 GB, needs the internet).
- VST3 support is installed on request (about 20 MB). Only VST3, not VST2 (.dll). Tracks with plug-ins re-render a moment after each change;
  inside a plug-in's own window you hear changes live. Playing a VST instrument live from a MIDI keyboard is not possible yet.
- Logic / GarageBand / Ableton project files are closed formats: Pan exports a folder of aligned stems and MIDI instead.
- Not code-signed: Windows SmartScreen asks "More info" -> "Run anyway" the first time.
