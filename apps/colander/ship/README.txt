COLANDER 1.0.0-beta.13  -  monkey testing for game and app builds
=============================================================
"It finds the holes in your code."  A free Kitchen Suite tool.

THIS IS A BETA. Thank you for testing it! Tell us what breaks, what is confusing and what you miss.

START
  Double-click Colander.exe. Nothing is installed and no admin rights are needed.
  The first time, Windows SmartScreen may say "Windows protected your PC" because Colander
  is not code-signed: click "More info", then "Run anyway".
  Do NOT copy Colander.exe somewhere else on its own: it needs the files next to it.
  Use the desktop shortcut that Colander offers on the first start (or in Preferences).

HOW IT WORKS
  1. Drop your game's build on the window: .exe (Windows), .app / .dmg (macOS),
     a Linux program or AppImage, or the whole build folder.
  2. Pick a preset in Debug Options (Smoke test, Standard, Stress, Soak, Menus only) and change anything.
  3. Press Start Run (Space). Read the Console, Events and Report panels.
  No AI, no cloud, no account: nothing leaves your computer.

NEW IN 0.6.2 BETA
  - Claude Code and Feedback buttons in the top right corner (like Whisk). Feedback makes a ready-made
    report (version, system, build, last run, recent errors) to copy or save; nothing is sent by itself.
  - Unreal from the Epic Games Launcher: Colander finds the engine through the launcher's list, the
    registry and the Epic Games folder on every drive. If not: Search my drives, Choose its folder...
    (Epic Games\UE_5.x), or drop an Unreal Engine shortcut on the dialog.

IN 0.6.1 BETA
  - The "Colander is using your computer" sign is now one small label at the top of the screen
    (a rounded pill on Windows and macOS), without the frame around the screen.

IN 0.6 BETA
  - Checks (Debug Options > Checks): Smoke / Launch, Asset / Log Audit, Input / Bounds Check, Monkey test,
    Resource / Leak Watch, Soak / Stability. Tick any or Run All: they run one after another, one run and
    one Run Bundle each. No AI. A check that finds problems ends as "issues".
  - Pause / Resume (Run panel or Ctrl+Alt+P anywhere): input stops and keys are released, the clock stops,
    the run continues with the same seed.
  - While Colander uses the computer, a label at the top of the screen says so and how to stop it.
  - Godot / Unreal editors are found at startup; the one you pick becomes your favourite. If it's moved
    or deleted Colander asks again (or opens the file picker). Project vs editor versions are checked:
    a warning for an older project, a red block when the project is newer than the editor.
  - Run Bundles panel, and Delete... in the Report: remove a run's video, screenshot, logs or the whole
    folder (to the Recycle Bin).
  - Optional AI playtest critique (off until you add an OpenRouter key or connect Claude over MCP in
    Preferences > AI testing): scores and notes on onboarding, fun, UI, difficulty, bugs, accessibility,
    juice and softlocks. It is a predictive AI opinion: check it with real people.

IN 0.5.2 BETA (safety)
  - Stop a run anytime: move the mouse or press a key (Windows), or press Ctrl+Alt+S anywhere.
    Debug Options > When I use the PC: Stop the run / Pause until I'm away 10 s / Keep going.
  - Colander never presses save / open / new / print shortcuts, never holds two of Shift, Ctrl, Alt
    (Windows' keyboard-layout switch), and switches the keyboard layout back if it changed anyway.
  - Save / Open dialogs of the tested program pause the input and are closed like Cancel (Windows).
  - Before the first run of an application (Blender, an Electron app...) Colander explains the risks:
    test with copies of your files or in a virtual machine.
  - If the program is already open, Colander asks you to close it first (one-copy programs like
    Spatula hand over to the open copy and quit, which looked like "closed after 2 s").
  - Run on screen: move the game to your second screen when it opens (Windows, Linux).
  - A sound, a system notification and a flashing taskbar button when a run ends (Preferences).

IN 0.5.1 BETA
  - Testing a Godot or Unreal game is now drag and drop: drop the project folder and Colander finds
    your Godot / Unreal editor (the one matching the project's version first), explains the two ways
    to test (the project itself, or the exported game, with the export steps), and is ready after one
    click. "How do I test my Godot or Unreal game?" is on the drop zone and in the manual.
  - Colander warns before running a Godot project without a main scene, or an Unreal project whose
    C++ code isn't built.
  - The guided tour's cards never cover the highlighted area any more.
  - If Colander is force-closed during a run, the recorder (ffmpeg) now stops too.

IN 0.5 BETA
  - Record video switch in the Run panel. FFmpeg stays a separate program in resources\ffmpeg
    (GPLv3, with its license and source notes).
  - Preview panel: a live copy of the game window (2 pictures a second) with the run's status, or
    "Text/Logs only". The game keeps its own window (docking it inside Colander isn't safe for input focus).
  - The recording follows the game window when it moves or changes size (video.mp4, video-2.mp4, ...),
    and Colander warns when the game fills the screen (possible exclusive fullscreen = black video).
  - Gamepad input: a virtual Xbox 360 pad (Windows: install ViGEmBus; Linux: /dev/uinput; not on macOS).
    Without it the gamepad actions are skipped, with a clear message.
  - Unexported Godot / Unreal projects (opt-in, Preferences > Projects): drop project.godot or a .uproject
    and Colander runs it with your editor (Window, Low GPU or Headless mode).

IN 0.4 BETA (milestone 4: the evidence)
  - Every run is saved as a Run Bundle folder (Documents\Colander Runs by default), named with the
    build, the date and the result ("... - crash"):
      video.mp4       the game window, recorded with FFmpeg (bundled), playable even after a crash
      screenshot.png  the last picture before the crash, freeze or end
      run.log         everything the game printed and what Colander did, with times
      inputs.csv      every random input with its time and number (matches the video and the log)
      telemetry.csv   CPU and memory of the game (when telemetry is on)
      summary.txt / summary.json   result, exit, duration, seed, input range, error lines, events
  - The Report opens the video, screenshot, log, summary and folder; the Run panel opens the log and video.
  - Still-picture detection: a picture that doesn't change for the freeze timeout is noted in Events
    (and can end the run as a freeze: Advanced view > Capture). On macOS and Linux this catches games
    stuck in an endless loop.
  - Stop & Quit during a run still finishes the Run Bundle before Colander closes.

EARLIER: 0.3 seeded random input, freeze/crash detection, continue at the same input; 0.2 launcher,
Wine / WSL / VirtualBox, live output; 0.1 the interface, presets, themes, recovery.

KNOWN LIMITS
  - Exclusive-fullscreen DirectX games may record black: test in windowed or borderless mode.
  - The Windows gamepad (ViGEmBus) and the Linux one (uinput) could not be run here: please report.
  - The frame rate isn't measured (it needs hooks inside the game); CPU and memory are.
  - Runs through WSL or a VM get no input and no freeze detection (they are filmed).
  - macOS and Linux need ffmpeg installed for video (brew install ffmpeg / sudo apt install ffmpeg).
  - Checked on Linux with the same Electron version; the Windows and macOS input and recording
    could not be run here: please report how they behave.

SHORTCUTS
  Ctrl+O open build      Space start / stop run      Ctrl+Z / Ctrl+Y undo / redo
  Ctrl+S save preset     Ctrl+N new run setup        Ctrl+, preferences
  F1 manual              Esc closes menus first      F12 developer tools

YOUR DATA
  %APPDATA%\Colander\ColanderData   settings, presets, last run, VM settings (password encrypted)
  Documents\Colander Runs           Run Bundles (choose another folder in Debug Options > Capture)
  Deleting the Colander folder never deletes your data.

COMMAND LINE
  Colander.exe "path\to\Game.exe"     open with that build
  Colander.exe --theme "My.uitheme"   load a theme
  Colander.exe --version              print the version

Licenses: LICENSE.txt and THIRD-PARTY LICENSES.txt.
