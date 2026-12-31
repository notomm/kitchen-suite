// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Builds Colander's manual: colander/docs/manual.html (shown inside the app with F1) and checks every tooltip anchor.
// Same printed layout as Whisk's manual: page 1 cover aligned left, page 2 contents in two columns, page 3 the title + chapter 1,
// one chapter per page. The PDF is printed from this file by tools/make_pdf.py (headless Chromium).
//   node tools/make_docs.mjs          builds the manual and runs the anchor check (fails on a missing anchor)
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = '1.0.0-beta.10';
const k = (s) => s.split('+').map(x => `<kbd>${x}</kbd>`).join('+');
const img = (f, cap) => `<figure><img src="img/${f}" alt=""><figcaption>${cap}</figcaption></figure>`;
const warn = (s) => `<div class="warn">${s}</div>`;
const tip = (s) => `<div class="tip">${s}</div>`;
const table = (head, rows) => `<table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
const VM = 'Running a cross-platform build via VM/compatibility layer. Best results and accurate crash/performance data happen natively (e.g., .exe on Windows, .dmg on macOS, native binary on Linux).';

// [group, id, title, html]
const CH = [
['Getting started', 'welcome', 'Getting started', `
<p>Colander tests a finished build of your game the way a monkey would: it starts the game, presses random keys, moves and clicks the mouse inside the game window, and watches what happens. When the game crashes or freezes, Colander keeps the video, the full log, a screenshot and a short summary, so you can see exactly what led to it. It is called Colander because it finds the holes.</p>
<p>Everything happens on your computer. The checks use no AI, there is no account and nothing is uploaded. The only exception is the optional <a href="#ai-testing">AI playtest critique</a>, which stays off until you add an OpenRouter key or connect Claude yourself.</p>
${warn('<b>This is version ' + VERSION + '</b>: six deterministic checks run one after another (Smoke, Asset / Log Audit, Input / Bounds, Monkey, Leak Watch, Soak), Pause / Resume, a label at the top of the screen while Colander uses the computer, engine favourites with version checks, Run Bundle cleanup, an optional AI critique; launching (natively, through Wine, WSL or VirtualBox, or an unexported Godot / Unreal project through its editor), seeded keyboard, mouse and gamepad input, crash and freeze detection, a live Preview, video, and a Run Bundle folder for every run.')}
<h3 id="first-start">The first start</h3>
<p>Colander needs no installation: unzip the folder and double-click <code>Colander.exe</code>. The first time, Windows SmartScreen may say “Windows protected your PC” because the program is not code-signed: click <b>More info › Run anyway</b>. Never copy <code>Colander.exe</code> alone somewhere else: it needs the files next to it. Use the desktop shortcut instead.</p>
<p>The <b>Welcome</b> dialog offers a desktop shortcut and to open theme files (<code>.uitheme</code>) with Colander. Both can be changed later in Preferences.</p>
${img('welcome.jpg', 'The Welcome dialog on the first start.')}
<h3 id="start-window">The start window</h3>
<p>Every time Colander opens it shows the start window: <b>Choose build…</b>, a drop zone, your <b>recent builds</b>, <b>Recover last run</b> (when there is one), the tour and the manual. Press <kbd>Esc</kbd> or <b>Close</b> to go to the Main workspace. Untick <b>Show this window at startup</b> to skip it; View ▾ › Start window shows it again.</p>
${img('start-window.jpg', 'The start window.')}
<h3 id="first-test">Your first test, step by step</h3>
<ol><li>Drop your game's <code>.exe</code> on the window (or press ${k('Ctrl+O')}).</li>
<li>Pick a preset in <b>Debug Options</b>: <i>Smoke test</i> is a good first choice.</li>
<li>Press <b>Start Run</b> (or <kbd>Space</kbd>). Watch the timer in the <b>Run</b> panel and the game's messages in the <b>Console</b>.</li>
<li>When it ends, the <b>Report</b> panel shows <i>pass</i>, <i>crash</i> or <i>freeze</i>, and buttons open the log and the recording.</li></ol>
<h3 id="engine-howto">Testing your Godot or Unreal game</h3>
<p>There are two ways. Both start the same way: drag something onto Colander’s window.</p>
${table(['', 'Quick: the project itself', 'Exact: the exported game'], [
  ['What you drop', 'The project folder (the one with <code>project.godot</code>, or with the <code>.uproject</code>)', 'The exported game: the <code>.exe</code> or the folder it is in'],
  ['What you need', 'Your Godot or Unreal editor (Colander finds it)', 'An export (a few clicks, see below)'],
  ['Good for', 'Everyday testing while you work', 'What your players get: test it before a release']])}
<p><b>Quick way.</b> Drop the project folder. The first time, Colander says it is a project and shows the Godot or Unreal editors it found on your computer, the one with the same version as the project first. Click <b>Use this Godot</b> (or <b>Use this Unreal Engine</b>), then <b>Start Run</b>. If it found nothing, click <b>Choose…</b> and pick the editor program (for example the <code>Godot_v4.2-stable_win64.exe</code> you downloaded, or <code>UnrealEditor.exe</code> in <code>Epic Games › UE_5.x › Engine › Binaries › Win64</code>). Colander remembers it.</p>
${img('project-setup.jpg', 'Dropping a Godot project: Colander found Godot and explains both ways.')}
<p><b>Exact way, Godot:</b> in Godot open <b>Project › Export…</b>, click <b>Add…</b> and choose <b>Windows Desktop</b> (or your system), tick <b>Export Console Wrapper</b> (so Colander sees the game’s messages), click <b>Export Project…</b> and save into a folder. Drop the <code>.exe</code> or that folder on Colander.</p>
<p><b>Exact way, Unreal:</b> in Unreal choose <b>Platforms › Windows › Package Project</b>, pick a folder and wait. Drop that folder on Colander: it finds the game inside.</p>
${tip('Not sure what you have? Just drop it. Colander tells you whether it is a game, a project or something else, and what to do next.')}
<h3 id="tour">The guided tour</h3>
<p>The first time you start Colander, a two-minute tour shows each part of the window. Press <b>OK</b> to go on, <b>Back</b> to go back or <b>Skip</b> to close it. Start it again from Workspace ▾ › Take the tour, the start window or Preferences.</p>
${img('tour.jpg', 'A step of the guided tour.')}`],

['Getting started', 'interface', 'The interface', `
${img('main-build.jpg', 'The Main workspace with a build loaded: Build on top, Debug Options in the middle, Run on the right, Console at the bottom.')}
<p>Colander's window has one job, like Adobe Media Encoder: drop a build, set a few options, run, read the results.</p>
${table(['Part', 'What it is'], [
  ['Top bar', 'The logo, the menus (File, Colander, View, Window, Workspace), the two workspace tabs, the loaded build, the run status (<i>Ready</i>, <i>No build</i>, <i>Check options</i>, <i>Running</i>), the Simple/Advanced switch and <b>?</b> for this manual.'],
  ['Build (top)', 'The drop target and the loaded build.'],
  ['Debug Options (centre)', 'Presets and every option of the run.'],
  ['Run (right)', 'Start Run, Stop, the timer, a summary of the setup and quick buttons.'],
  ['Console, Events, Report (bottom)', 'The live output, the crash and freeze log, and the summary of the last run.'],
  ['Status bar', 'Short hints for the workspace you are in.']])}
<h3 id="menus">Menus</h3>
${table(['Menu', 'What is in it'], [
  ['File ▾', 'Open build…, your recent builds, New run setup, Remove build, Open Run Bundles folder, Open data folder, Preferences…, Quit.'],
  ['Colander ▾', 'Start / Stop run, Recover / Continue last run, Re-run last run with the same seed, seed commands, the presets, Save options as preset…, Delete a preset….'],
  ['View ▾', 'Simple or Advanced view, the start window, Clear console, the manual.'],
  ['Window ▾', 'Shows or hides each panel; Reset panels.'],
  ['Workspace ▾', 'Main, Customize Theme, Reset layout, Take the tour.']])}
${img('menu-colander.png', 'The Colander ▾ menu.')}
<h3 id="help">Tooltips and help</h3>
<p>Rest the mouse on any control for about half a second: a tooltip says what it does and its shortcut. Move onto the tooltip and click <b>Open in docs ›</b> to jump to the right part of this manual. <kbd>F1</kbd> opens the manual at the part under the mouse; the manual window has <b>Open PDF</b> for the printable version (<code>Colander Manual.pdf</code>, next to <code>Colander.exe</code>).</p>
<p>Right-click works like in any program: text fields have Cut, Copy, Paste and Select all; the Console, the build, panel tabs and options have their own menus. There is no browser menu anywhere.</p>`],

['Getting started', 'workspaces', 'Workspaces and panels', `
<p>Colander has exactly two workspaces, as tabs in the top bar:</p>
${table(['Workspace', 'What it is for'], [['Main', 'Everything about testing: build, options, run, results.'], ['Customize Theme', 'Colours, font, size, roundness and wallpaper of the whole interface (see <a href="#theme">Customize Theme</a>). Always the last tab.']])}
<h3 id="panels">Panels</h3>
<p>Like in Adobe programs, every part of the Main workspace is a <b>panel</b> shown as a tab in a dock (top, centre, right or bottom).</p>
<ul><li><b>Move</b> a panel: drag its tab onto another dock (the dock gets a dashed outline). Drop it on another tab to put it before that tab.</li>
<li><b>Resize</b> a dock: drag the line between docks. Double-click the line to reset its size.</li>
<li><b>Show or hide</b> a panel: Window ▾, or right-click its tab › Hide this panel.</li>
<li><b>Start over</b>: Window ▾ › Reset panels or Workspace ▾ › Reset layout.</li></ul>
<p>Colander remembers the layout.</p>
${img('menu-window.png', 'Window ▾ lists every panel.')}
<h3 id="simple-advanced">Simple and Advanced view</h3>
<p><b>Simple</b> shows what most people need. <b>Advanced</b> adds: the freeze timeout, the edge margin of the safe zone, the Esc key, the video frame rate, the telemetry interval, the working folder, the platform mode and a preview of the launch arguments. Switch with the button in the top bar, View ▾ or Preferences.</p>
${img('advanced.jpg', 'The Advanced view: more options in every card.')}`],

['Testing', 'build', 'The build', `
<p>The <b>Build</b> panel is the drop target. Drop the program anywhere on the window, click the drop zone, or press ${k('Ctrl+O')}. Recent builds are in File ▾ and on the start window.</p>
${table(['You drop', 'Colander sees', 'Runs natively on'], [
  ['<code>.exe</code>', 'Windows program (it reads the file: x64, x86 or ARM64; console or window)', 'Windows'],
  ['<code>.bat</code>, <code>.cmd</code>', 'Windows batch file', 'Windows'],
  ['<code>.app</code> folder', 'macOS app bundle (the program inside <code>Contents/MacOS</code>)', 'macOS'],
  ['<code>.dmg</code>', 'macOS disk image (the app inside it is what runs)', 'macOS'],
  ['a Mach-O program', 'macOS program', 'macOS'],
  ['an ELF program (e.g. Godot’s <code>.x86_64</code>)', 'Linux program', 'Linux'],
  ['<code>.AppImage</code>', 'Linux AppImage', 'Linux'],
  ['a script starting with <code>#!</code>', 'Shell script', 'macOS / Linux'],
  ['a build folder', 'The programs inside it; if there are several, Colander asks which one (the one for this computer first)', '—']])}
<p>Colander reads the first bytes of the file, not just its name, so a renamed file is still recognised. Libraries (<code>.dll</code>) and other files are refused with a message that says what to drop instead. The file is never changed.</p>
<p>The build card shows the name, the full path, the kind, platform and CPU, the size, and <b>Native</b> or <b>VM / compatibility layer</b>. <b>Change…</b> picks another build, <b>Show</b> opens its folder, <b>Remove</b> forgets it (the file is not touched).</p>
<h3 id="projects">Godot and Unreal projects (without exporting)</h3>
<p id="engine-favourite"><b>Your editor is found for you.</b> When Colander starts, it looks for Godot and Unreal editors in the usual places (Downloads, Desktop, Documents, Program Files, Steam, scoop, winget, the Epic Games launcher’s list, /Applications, ~/.local/bin, flatpak). The first time you drop a project it shows what it found, the one matching the project’s version first, and the one you pick becomes your <b>favourite</b>: Colander uses it automatically from then on. If the favourite is moved or deleted, Colander tells you and asks again from the editors it finds; if it finds none, the file picker opens so you can show it where the editor is. Preferences › Projects lists everything found, with <b>Scan for editors again</b>.</p>
<p id="unreal-epic"><b>Unreal from the Epic Games Launcher.</b> Most people start Unreal from the launcher and never see where it is installed. You don’t need to know: drop your <b>.uproject</b> (or the project folder) on Colander. Colander finds the engine by itself in three ways: the launcher’s own list of installed engines, the entries the launcher writes in the Windows registry, and the <i>Epic Games</i> folder on every drive. If it still isn’t found, the setup dialog has three buttons:</p>
<ul><li><b>Search my drives</b>: looks through every drive for Unreal Engine (up to a minute). What it finds shows up in the list.</li>
<li><b>Choose its folder…</b>: the engine’s folder, for example <code>C:\\Program Files\\Epic Games\\UE_5.4</code>. Any folder or file inside it works too.</li>
<li><b>Choose the program…</b>: <code>UnrealEditor.exe</code> itself (in <i>UE_5.x › Engine › Binaries › Win64</i>), or a shortcut to it.</li></ul>
<p>You can also drop an Unreal Engine shortcut (for example one on your desktop) on the dialog. The engine you choose becomes your favourite, so next time dropping the project is enough. To see which versions you have, open the launcher: <b>Unreal Engine › Library › Engine Versions</b>.</p>
<p id="engine-versions"><b>Versions are checked before every run.</b> Colander compares the project’s version (Godot: <code>config/features</code>; Unreal: <code>EngineAssociation</code>) with the editor’s own (Godot: <code>--version</code>; Unreal: <code>Engine/Build/Build.version</code>):</p>
${table(['Project vs editor', 'What Colander does'], [
  ['Same version', 'Runs it.'],
  ['Project older (e.g. 4.1 in Godot 4.2)', '<b>Warning</b>: a newer editor can update the project’s files when it opens it. Start anyway, or choose the matching editor. Keep a backup or use version control.'],
  ['Project newer (e.g. 4.3 in Godot 4.2)', '<b>Red, blocked</b>: the editor can’t open it safely. Start Run stays disabled until you choose a newer editor.'],
  ['Another major version (Godot 3 vs 4)', '<b>Red, blocked</b>: the editor would refuse it, or convert it and change its files.']])}
<p>Turn on Preferences › Projects and choose your engine’s editor; then you can drop a Godot project (its folder or <code>project.godot</code>) or an Unreal project (its folder or the <code>.uproject</code>). Colander runs it as a game with the editor’s command line, without an export:</p>
${table(['Mode', 'Godot', 'Unreal', 'Use it for'], [
  ['Window', '<code>--path &lt;project&gt;</code>', '<code>&lt;.uproject&gt; -game -windowed -ResX=1280 -ResY=720 -log</code>', 'Normal testing, with input, video and freeze checks.'],
  ['Low GPU', '+ <code>--rendering-driver opengl3</code> (Godot 4)', 'smaller window and the lowest scalability settings', 'Weak, old or virtual graphics cards (VMs, laptops).'],
  ['Headless', '+ <code>--headless</code>', '+ <code>-nullrhi -unattended</code>', 'No window and no rendering: only crashes, exit codes, deadlocks and logs are tested (no input, no video).']])}
${warn('An unexported project is not the game your players get: the first start can take long (imports, shader compiling: raise the freeze timeout if needed), editor-only code and debug settings are active, and rendering can differ from the export, especially in Low GPU and Headless modes. Test the real export before a release.')}
<p>On Windows, choose Godot’s <code>_console.exe</code> so the game’s output appears in the Console. The project files are never changed by Colander (the engine itself may update its import cache, as when you open the project).</p>
<h3 id="cross-platform">Builds for another platform</h3>
<p>A build made for another system (a <code>.dmg</code> on Windows, an <code>.exe</code> on Linux…) cannot run directly. Colander runs it inside a local <b>virtual machine or compatibility layer</b> when one is installed: Wine for Windows builds on Linux and macOS; QEMU, VirtualBox, Hyper-V or UTM for full virtual machines. Before such a run, and in the Run panel, Colander always shows this warning, which does not stop the run:</p>
<blockquote>${VM}</blockquote>
<p>If no VM or compatibility layer is found, Colander says what is missing and how to get it, and does not start the run.</p>
${img('cross-platform.jpg', 'A macOS disk image on Windows: the chip says VM / compatibility layer and the Run panel shows the warning.')}
<h3 id="compat-layers">Compatibility layers and virtual machines</h3>
<p>When the run starts, Colander looks for what is installed (Preferences lists it too, with <b>Check again</b>):</p>
${table(['Layer', 'Runs', 'On', 'How Colander uses it'], [
  ['Wine (or CrossOver)', 'Windows builds', 'Linux, macOS', 'Starts the .exe with Wine; Wine’s own messages are hidden (<code>WINEDEBUG=-all</code>) unless you set WINEDEBUG yourself.'],
  ['WSL', 'Linux builds', 'Windows', 'Starts the program in your default WSL distribution, in the build’s folder; Windows 11 shows its window (WSLg).'],
  ['VirtualBox', 'any build', 'any', 'Starts the program inside a VM you choose, through the Guest Additions (see below).'],
  ['Hyper-V, QEMU, UTM, Parallels', '—', '—', 'Detected and listed, but Colander can’t launch builds through them yet.']])}
<p>The order is: Wine for Windows builds, WSL for Linux builds, then the VirtualBox VM if one is set up. If nothing fits, Colander does not start; a dialog and the Run panel say exactly what is missing and how to get it.</p>
${img('missing-layer.jpg', 'A Windows build on a computer without Wine: Colander explains what to install.')}
<h3 id="vm-setup">Setting up a VirtualBox VM</h3>
<ol><li>Install VirtualBox and create a VM with the build’s system (for example Windows 11 for a Windows build). Install the <b>Guest Additions</b> inside it.</li>
<li>In the VM’s settings, add a <b>shared folder</b> for the folder where your builds are, with auto-mount. Note how the VM sees it (Windows guest: a drive such as <code>E:\</code>; Linux guest: <code>/media/sf_Builds</code>).</li>
<li>In Colander: Preferences › Virtual machine: choose the VM, type the guest user and password (<b>Save</b>), pick the shared folder on this computer and type how the VM sees it.</li></ol>
<p>If the VM is off, Colander starts it with its window and waits up to three minutes for a user to be logged in. The password is encrypted with the system’s key store (Windows DPAPI, macOS Keychain, Linux Secret Service) and is never written on a command line. A build outside the shared folder can’t run in the VM: Colander says so.</p>
${img('prefs-vm.jpg', 'Preferences ▸ Testing setup: what is installed, and the VirtualBox VM.')}
${img('prefs-addons.jpg', 'Preferences ▸ Add-ons: features that come with Colander, off until you switch them on.')}`],

['Testing', 'options', 'Debug Options', `
<p>The <b>Debug Options</b> panel sets up the run before you press Start Run. Every change is kept at once: there are no project files to save. ${k('Ctrl+Z')} undoes a change (about 80 steps), ${k('Ctrl+Y')} or ${k('Ctrl+Shift+Z')} redoes it.</p>
<h3 id="checks">Checks</h3>
<p>The <b>Checks</b> card at the top of Debug Options chooses <i>what</i> to test. Tick any combination, or press <b>Run All</b>. Start Run then runs the ticked checks <b>one after another, one run each</b>: every check gets its own game start, log, exit code, freeze timer, video and Run Bundle, so its result can’t be mixed up with another check’s and can be repeated. None of them uses AI.</p>
${table(['Check (order)', 'What it does', 'Issues found when…'], [
  ['Smoke / Launch', 'Starts the game with no input and waits (20 s by default).', 'no window appears, or the game crashes, freezes or quits.'],
  ['Asset / Log Audit', 'Gentle input for 60 s while reading everything the game prints.', 'lines about missing assets or files that failed to load, errors or exceptions. The Report lists them, grouped, with how often each came.'],
  ['Input / Bounds Check', 'The same fixed list every time: every key of the key set once, a 5×5 grid of clicks, right and double click, wheel up and down, a drag, the four corners of the safe zone, every pad button. Ends when all are sent.', 'the game crashes or freezes on one of them, its window disappears or leaves the screen. Window moves and size changes are noted.'],
  ['Monkey test', 'Random, seeded input with your Input fuzzing and Run duration settings (what Colander always did).', 'crash or freeze.'],
  ['Resource / Leak Watch', 'Random input for 10 min while memory is measured every 2 s.', 'memory keeps growing steadily: more than 10 MB/min (you can change it), at least 50 MB in total, after a warm-up.'],
  ['Soak / Stability', 'A long run (30 min) with slow input, at most 3 per second.', 'crash or freeze. Memory growth is noted.']])}
${img('checks.jpg', 'The Checks card with every check ticked (Run All).')}
<p>A check that finds problems ends as <span class="badge issues">issues</span>. If a check crashes, the next one still runs. <b>Stop</b> ends the current check and skips the rest. The lengths are in the Advanced view. The Report shows one button per check, so you can switch between their results.</p>
<h3 id="presets">Presets</h3>
<p>Pick a preset, then change anything; the name shows <i>(modified)</i>. <b>Reset</b> puts every option back to the preset. <b>Save preset…</b> (${k('Ctrl+S')}) keeps the current options under your own name; Colander ▾ › Delete a preset… removes one. A preset never changes the seed, the launch flags or the Run Bundle folder: those belong to the build.</p>
${table(['Preset', 'What it does'], [
  ['Smoke test', 'One minute, 5 inputs per second: does the build start and survive?'],
  ['Standard', 'Five minutes, 10 inputs per second, keyboard and mouse, video and logs.'],
  ['Stress', 'Fifteen minutes, 40 inputs per second, with telemetry: race conditions and leaks.'],
  ['Soak (until crash)', 'Slow input (4 per second) until a crash, a freeze or Stop, with telemetry every 15 s. Leave it running overnight.'],
  ['Menus only (mouse)', 'Three minutes of clicks only (3 per second): menus, buttons, UI flows.']])}
<h3 id="duration">Run duration</h3>
${table(['Option', 'Range', 'Default', 'What it does'], [
  ['1 / 5 / 15 min', '—', '5 min', 'The run stops by itself after this time. A crash or freeze ends it earlier.'],
  ['Custom', '0.25 – 1440 min', '30 min', 'Any length from 15 seconds to 24 hours.'],
  ['Until crash', '—', '—', 'Runs until the game crashes or freezes, or you press Stop.'],
  ['Freeze after (Advanced)', '3 – 120 s', '10 s', 'If the game window stops responding for this long, the run ends as a <i>freeze</i>.']])}
<h3 id="fuzzing">Input fuzzing (monkey testing)</h3>
<p>Random, seeded input sent only to the game. Switch <b>On</b> off to just launch and watch the game.</p>
${table(['Option', 'Range', 'Default', 'What it does'], [
  ['Keyboard', 'on / off', 'on', 'Random key presses from the key set.'],
  ['Mouse', 'on / off', 'on', 'Random moves, clicks, drags and wheel inside the game window.'],
  ['Gamepad', 'on / off', 'off', 'Random buttons, d-pad, sticks and triggers on a virtual Xbox 360 pad (see <a href="#gamepad">Gamepad input</a>). Without the driver the gamepad actions are skipped and the rest goes on.'],
  ['Intensity', '1 – 60 per second', '10', 'How many input actions per second: gentle (1–3) for menus, normal (4–12), fast (13–30), frantic (31+).'],
  ['Keys', 'Game keys / All keys / Custom list', 'Game keys', 'Game keys: W A S D Q E R F, Space, Enter, Shift, Ctrl, Tab, arrows, 1–4. All keys: letters, numbers, arrows, Space, Enter, Shift, Ctrl, Alt, Tab, F1–F12. Custom: key names separated by spaces.'],
  ['Safe zone', 'on / off', 'on', 'The pointer never leaves the game window and keys go only to it. Switch it off only inside a virtual machine you can throw away.'],
  ['Edge margin (Advanced)', '0 – 100 px', '8 px', 'Keeps the pointer away from the window edges, the title bar and the resize borders.'],
  ['Protection', 'on / off', 'on', 'Never presses keys that close the game, switch windows or touch files: Alt+F4, Alt+Tab, the Windows key, Ctrl+W / Q, Ctrl+S (save), Ctrl+O (open), Ctrl+N (new), Ctrl+P (print), Ctrl+E (export). Only one of Shift, Ctrl and Alt is held at a time, so Windows never switches your keyboard layout (Alt+Shift, Ctrl+Shift).'],
  ['When I use the PC (Windows)', 'Stop the run / Pause / Keep going', 'Stop the run', 'What happens when you move the mouse, click or press a key yourself during a run (see <a href="#stopping">Stopping a run</a>).'],
  ['Allow Esc (Advanced)', 'on / off', 'off', 'Many games open a quit menu with Esc. Allow it to test pause and quit menus.']])}
${warn('With the safe zone off, random clicks can reach other windows and the desktop. Colander warns you in the Run panel.')}
<h3 id="capture">Capture</h3>
${table(['Option', 'Range', 'Default', 'What it does'], [
  ['Record the game window', 'on / off', 'on', 'A video (.mp4) of the whole run in the Run Bundle.'],
  ['Capture stdout / stderr and crash logs', 'on / off', 'on', 'Everything the game prints, plus the crash report of the system.'],
  ['Screenshot on crash or exit', 'on / off', 'on', 'The last picture of the game window.'],
  ['CPU / RAM telemetry', 'on / off', 'off', 'The processor and memory use of the game’s processes, saved in telemetry.csv; the Report shows the average and peak. The frame rate can’t be measured from outside the game.'],
  ['End the run when the picture stays still (Advanced)', 'on / off', 'off', 'When the recorded picture doesn’t change for the freeze timeout, end the run as a freeze. Off: it is only noted in Events, because menus and pause screens can be still on purpose.'],
  ['Video FPS (Advanced)', '15, 24, 30, 60', '30', 'Frames per second of the recording.'],
  ['Telemetry every (Advanced)', '1 – 60 s', '5 s', 'Time between two telemetry snapshots.'],
  ['Run bundles', 'a folder', 'Documents\\Colander Runs', 'Every run gets its own folder here.']])}
<h3 id="launch">Launch flags</h3>
${table(['Option', 'What it does'], [
  ['Arguments', 'Passed on the game’s command line, e.g. <code>--windowed --skip-intro</code>. Quotes keep spaces: <code>"--level=boss fight"</code>. The Advanced view previews how they are split.'],
  ['Environment', 'Environment variables, one <code>NAME=value</code> per line. Lines starting with <code>#</code> are ignored; a wrong line is reported and stops the run.'],
  ['Working folder (Advanced)', 'The folder the game starts in. Empty = the folder of the build, which most games expect.'],
  ['Project mode', '<b>Window</b>, <b>Low GPU</b> or <b>Headless</b>, for unexported projects only (see <a href="#projects">Godot and Unreal projects</a>).'],
  ['Platform mode (Advanced)', '<b>Auto</b> runs native builds directly and other platforms’ builds in a VM or compatibility layer. <b>Native only</b> refuses builds for another platform. <b>Always VM / compatibility layer</b> runs even native builds in one (useful to keep random input inside a throw-away machine).']])}
<h3 id="seed">Seed</h3>
<p>The seed decides every random input. The same seed with the same options gives exactly the same <b>sequence</b> of inputs (which keys, which buttons, where), so a crash can be reproduced; the timing follows the game, so a crash that depends on exact timing may need a few tries. Each input is numbered: the Report shows which ones a run sent (for example <i>actions 0–1 240</i>). Leave it empty for a new random seed every run (it is still written in the run summary); click the dice to pick one and keep it. Numbers (0 – 4294967295) are used as they are; words work too (“bossfight” always gives the same seed).</p>`],

['Testing', 'run', 'Running a test', `
<p>The <b>Run</b> panel starts and stops the run.</p>
<h3 id="run-status">Run status</h3>
<p>The top shows the state (<i>Ready</i>, <i>Not ready</i>, <i>Ready to continue</i>, <i>Running</i>), the timer and the length of the run. Under the buttons, red boxes list what stops a run (no build, no input device ticked, an empty custom key list, a wrong environment line, a foreign build with Native only) and orange boxes list what is worth knowing. The pill in the top bar shows the same state.</p>
<ul><li><b>Start Run</b> (<kbd>Space</kbd>): starts the run. With a recovered run the button says <b>Continue run</b>.</li>
<li><b>Stop</b> (<kbd>Space</kbd> while running): ends the game cleanly and releases every key and mouse button Colander holds, immediately.</li></ul>
<p>The summary lists the build, the mode (native or VM), the duration, the input, what is captured, the seed and the Run Bundle folder. <b>Open log</b> and <b>Recording folder</b> open the last run’s files; <b>Open Run Bundles folder</b> opens the folder of all runs.</p>
<h3 id="launching">How Colander starts the game</h3>
<ul><li>The game starts in its own folder (or the <b>Working folder</b> of the Advanced view) with your arguments and environment variables.</li>
<li><b>macOS disk images</b> are opened read-only without Finder, the app inside runs, and the image is closed at the end.</li>
<li><b>Linux programs</b> that are not marked executable are marked (<code>chmod +x</code>), and the Console says so.</li>
<li>When the time is up, or on <b>Stop</b>, Colander asks the game to close (like closing its window). If it is still there after 3 seconds, Colander ends it, together with anything it started. When Colander closes, the game is always ended too: it never keeps running on its own.</li>
<li>While a run is going the setup is locked; the last-run record is updated every 5 seconds, so even if Colander itself crashes the run can be continued.</li></ul>
${img('running.jpg', 'A run in progress: the timer, the game’s output in the Console.')}
<h3 id="input-how">How the random input reaches the game</h3>
${table(['System', 'How', 'What you may need'], [
  ['Windows', 'A small helper (Windows PowerShell + Win32 SendInput, with scan codes so DirectInput and raw-input games see the keys) starts with the run.', 'Nothing. Some antivirus programs look twice at a script that sends input: allow Colander if yours asks.'],
  ['macOS', 'A small helper run by macOS’s own osascript posts Quartz mouse and keyboard events.', 'The first time, allow Colander in System Settings › Privacy &amp; Security › Accessibility, then start the run again.'],
  ['Linux', 'xdotool (X11 test events). Games under Wine work the same way.', 'xdotool (<code>sudo apt install xdotool</code>) and an X11 session; on Wayland only games running under XWayland can get input.']])}
<ul><li>Colander finds the game’s window from the game’s process and everything it started (launchers, child processes), and picks the biggest visible window.</li>
<li><b>Safe zone</b>: before <i>every</i> action Colander checks that the game is the window in front. If not, it lets go of every key and button, brings the game back to the front (once a second), and sends nothing until the game is in front again. After three failed tries the Console says input is paused.</li>
<li>Pointer positions stay inside the window’s client area, away from the edges by the <b>edge margin</b>. Until the game’s window appears, no input is sent.</li>
<li>Through WSL or a VirtualBox VM, Colander can’t reach the game’s window yet: those runs only watch the game (exit codes, output).</li>
</ul>
<h3 id="gamepad">Gamepad input</h3>
<p>With <b>Gamepad</b> ticked, Colander plugs in a virtual Xbox 360 controller for the run and presses its buttons (A, B, X, Y, bumpers, stick clicks, Back, Start; never the Guide button), the d-pad, the sticks and the triggers. Every engine reads it like a real pad. It is unplugged at the end, and every button and stick is released on Stop and on quit.</p>
${table(['System', 'What it needs', 'Status'], [
  ['Windows', 'The free <b>ViGEmBus</b> driver (github.com/nefarius/ViGEmBus/releases; install, then restart). Colander talks to it directly: nothing else to install.', 'Preferences › Virtual gamepad says whether it is installed.'],
  ['Linux', 'Write access to <code>/dev/uinput</code> and python3. For example a udev rule: <code>KERNEL=="uinput", MODE="0660", GROUP="input"</code>, then join the input group and log in again; <code>sudo modprobe uinput</code> if the device is missing.', 'Preferences says what is missing.'],
  ['macOS', 'Not possible without a third-party driver.', 'Gamepad actions are skipped.']])}
<p>Gamepad actions stay in the numbered input stream even when the pad is missing (they are skipped), so the same seed gives the same inputs on a computer that has the driver. The ViGEmBus project is no longer developed by its author but still installs and works on Windows 10 and 11.</p>
<h3 id="freeze">How freezes and crashes are detected</h3>
${table(['Detected as', 'When'], [
  ['crash', 'The game exits with an error code or a signal, or (Windows) Windows Error Reporting shows “… has stopped working” for it.'],
  ['freeze', 'Windows marks the window “Not responding” for longer than the <b>freeze timeout</b> (Advanced view, 10 s by default).'],
  ['freeze', 'The game uses no CPU and prints nothing for longer than the freeze timeout: everything is waiting (a deadlock).'],
  ['freeze', 'The game is suspended, or its window disappeared while its processes keep running.']])}
<p>A frozen or crashed game is closed (forcefully after 3 seconds, together with its error dialog) and the run ends with that result.</p>
${warn('On macOS and Linux there is no “Not responding” signal Colander can read: a game stuck in an endless loop (100 % CPU, window not updating) shows up as a still picture (see <a href="#still">the recording</a>).')}
<h3 id="errors">Error lines</h3>
<p>Lines in the game’s output that look like errors (exception, fatal, assertion failed, panic, segmentation fault, stack trace, unhandled, crash, <code>error:</code>) are listed in <b>Events</b> (the first 30) and counted in the Report. They don’t end the run.</p>
<h3 id="stopping">Stopping a run</h3>
<p>Random input takes over the mouse and keyboard, so stopping must work even when you can't reach Colander’s window. There are three ways, all instant:</p>
<ul><li><b>Move the mouse or press any key</b> (Windows). Colander can tell your input from its own, and stops as soon as you touch anything. In Debug Options › Input fuzzing › <b>When I use the PC</b> you can choose <b>Pause until I’m away 10 s</b> instead (the random input waits and goes on 10 seconds after you stop), or <b>Keep going</b>.</li>
<li><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>S</kbd> anywhere, even while the game has the keyboard (<kbd>Cmd</kbd>+<kbd>Alt</kbd>+<kbd>S</kbd> on a Mac). Colander itself never holds two of Shift / Ctrl / Alt at once, so it can't press this by accident. On macOS and Linux this is the way to stop.</li>
<li><b>Stop Run</b> in the Run panel, or <kbd>Space</kbd> when Colander’s window is in front.</li></ul>
<p>Alt+F4 doesn’t stop a run: the random input keeps the game in front and can press keys at the same time. Use one of the ways above.</p>
<p>Stopping always releases every key and button, closes the game and saves its Run Bundle. If Ctrl+Alt+S doesn’t react at once, press it again: the random input may have let go of Ctrl or Alt at that very moment.</p>
<h3 id="pause">Pause and Resume</h3>
<p><b>Pause</b> in the Run panel, or <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>P</kbd> anywhere, stops the input at once: every held key and button is released and the run’s clock stops. The game keeps running and crashes and freezes are still watched. <b>Resume</b> (or Ctrl+Alt+P again) carries on from the same place in the seeded action stream, so the run stays repeatable. Paused time isn’t counted in the run’s length (the summary says how long it was paused). While paused, moving your mouse doesn’t stop the run.</p>
<h3 id="overlay">The label at the top of the screen</h3>
<p>While random input runs, a small dark label sits at the top centre of every screen: <i>“Colander is using your computer · move your mouse or press Ctrl+Alt+S to quit”</i> (it shows the keys that work on your system). Its dot pulses copper, and turns grey when the run is paused. Clicks go straight through it and it never takes the focus. On Windows and macOS it is kept out of the recording; on Linux it can appear at the top of the video when the game is there. Switch it off in Preferences.</p>
<h3 id="apps">Testing applications, not games</h3>
<p>Colander is made for games. It can test any program, but in a program that works with files (Blender, Krita, an office program, an Electron app like Spatula) random clicks reach real menus. To protect your work:</p>
<ul><li>Before the first run of such a program Colander shows what can happen and what to do. Tick <b>Don’t ask again for this program</b> once you have set it up safely.</li>
<li>Save and open shortcuts are never pressed, and when a <b>Save</b>, <b>Open</b> or other dialog of the program comes to the front, input pauses and Colander closes the dialog without choosing anything (like Cancel, Windows).</li>
<li>A click on <b>File › Save</b> or on a recent file inside the program’s own menu can still open or change files. Test with <b>copies</b> of your files, a fresh project, a second Windows user or a virtual machine.</li></ul>
${img('app-warning.jpg', 'The warning before the first run of an application.')}
${tip('<b>If a file was overwritten</b>: many programs keep the previous version. Blender keeps <code>name.blend1</code> next to <code>name.blend</code>: rename it to <code>.blend</code> (keep a copy of the current one first). Blender’s <b>File › Recover › Auto Save</b> has more.')}
<h3 id="already-open">When the program is already open</h3>
<p>Colander starts its own copy of the program. If it is already running, Colander asks you to save your work and close it first. Programs that allow only one copy (most Electron apps, many launchers) hand over to the copy that is open and quit at once, so the test would end after a second while the program stays on screen. If a run still ends like that, the report says so in plain words.</p>
<h3 id="screens">Running on another screen</h3>
<p>With two or more screens, Debug Options › Launch flags shows <b>Run on screen</b>: Colander moves the game’s window to that screen as soon as it opens (Windows and Linux; on a Mac move it yourself). Then you can watch the test there while you read Colander on the other screen.</p>
<p>A computer has only one mouse pointer and one keyboard focus, so you can’t use the PC normally while the random input runs: the input needs the game in front. If you want to keep working, run the test in a virtual machine (VirtualBox, Hyper-V) or on another computer, or choose <b>Pause until I’m away 10 s</b> so the test only runs while you’re away.</p>
<h3 id="notifications">When a run ends</h3>
<p>Colander plays a short sound when a run ends (two rising notes when it passed, two falling notes for a crash, freeze or a failed start). If you are in another window, it also shows a system notification with the result and flashes its taskbar button; click the notification to go to the report. Both can be switched off in Preferences.</p>
<h3 id="quit">Quitting during a run</h3>
<p>If you close Colander while a run is going, it asks: <i>“A test run is still in progress. Are you sure you want to quit?”</i></p>
<ul><li><b>Cancel</b> keeps the run going.</li><li><b>Stop &amp; Quit</b> ends the game cleanly, releases every key and button, keeps the run as the last run (with the time reached) and closes Colander.</li></ul>
${img('quit-dialog.jpg', 'The question when closing during a run.')}
<h3 id="bundle">Run Bundles</h3>
<p>Every run is saved as a folder in the Run Bundles folder (Debug Options › Capture; <code>Documents\\Colander Runs</code> by default), named after the build, the date and the result, for example <code>NeonBazaar 2026-12-19 14.02.11 - crash</code>. It is a plain folder you can zip and send to a teammate.</p>
${table(['File', 'What it is'], [
  ['video.mp4', 'The recording of the game window (H.264). It is written so that it plays even if Colander or the computer stops in the middle.'],
  ['screenshot.png', 'The last picture before the game crashed, froze or ended.'],
  ['run.log', 'Everything the game printed (stdout, stderr) and what Colander did, with times from the start of the run. Written as the run goes.'],
  ['inputs.csv', 'Every random input: time (ms from the start, the same clock as run.log and the video), its number, mouse or key, what. Use it to see what the monkey did just before a crash.'],
  ['telemetry.csv', 'CPU (%) and memory (MB) of the game’s processes, when telemetry is on.'],
  ['summary.txt', 'The result in plain words: build, result, exit, duration, seed, input range, error lines, CPU and memory, events.'],
  ['summary.json', 'The same for scripts (<code>"format": "colander-run"</code>), with every option of the run.']])}
<p>The Report panel opens each file; the Run panel has <b>Open log</b> and <b>Open video</b> for the last run.</p>
<h3 id="preview">Preview</h3>
<p>The <b>Preview</b> panel (next to Debug Options; Colander switches to it when a run starts) shows a live copy of the game window, two pictures a second, with the state, the time, the inputs sent and CPU / RAM under it. <b>Text/Logs only</b> hides the picture and shows the latest lines of the Console instead (lighter: no pictures are sent). The game always keeps its own window: putting a game’s window inside Colander would break its keyboard focus and screen scaling, so Colander shows a copy instead.</p>
${img('preview.jpg', 'The Preview panel during a run.')}
<h3 id="recording">How the recording works</h3>
<p><b>Record video</b> (the switch in the Run panel, or Debug Options › Capture) turns the video on or off. Colander films the game window’s area with ffmpeg as soon as the window appears (the whole screen if there is no window after 10 seconds, and for runs through WSL or a VM). On Windows ffmpeg comes with Colander; on macOS and Linux Colander uses the system’s ffmpeg (<code>brew install ffmpeg</code>, <code>sudo apt install ffmpeg</code>). macOS asks once for the Screen Recording permission. With video off but the screenshot on, Colander films at 2 frames per second only to keep the last picture, then deletes that film.</p>
<p>When the game’s window moves or changes size (for example from windowed to fullscreen), Colander waits until it settles and goes on filming the new area in the next file: <code>video.mp4</code>, <code>video-2.mp4</code>… The random input always uses the window’s current position.</p>
${warn('When the game fills a whole screen, Colander warns that it may be in exclusive fullscreen: exclusive-fullscreen DirectX games can record black or frozen on Windows. Windowed or borderless fullscreen works best.')}
<p id="still">While it films, Colander also watches whether the picture changes. A picture that stays the same for the freeze timeout is noted in Events (<span class="badge freeze">still</span>), and on macOS and Linux it is the only sign of a game stuck in an endless loop. Tick <b>End the run when the picture stays still</b> (Advanced) to treat it as a freeze.</p>`],

['Testing', 'console', 'Console, Events and Report', `
<h3 id="console-panel">Console</h3>
<p>Everything the game prints (stdout in white, stderr in red) and what Colander does (grey, warnings in orange), with the time. <b>All / Game / Colander</b> filter the lines; the buttons copy the whole log, save it as a text file or clear the Console (the run’s own log file is not affected). Text can be selected and copied; right-click for Copy, Copy whole log, Save log… and Clear.</p>
<h3 id="events">Events</h3>
<p>What happened during the run, with its time: started, running, error lines from the game’s output, freezes, crashes, and how it ended.</p>
<h3 id="bundles">Run Bundles panel and cleaning up</h3>
<p>The <b>Run Bundles</b> panel (next to Report) lists every run in the Run Bundles folder: result, check, name, length and size, with buttons to read its AI critique, play its video, open its folder or delete it. <b>Delete…</b> (also in the Report) removes the run’s <b>video</b>, <b>screenshot</b>, <b>logs</b> (run.log, inputs.csv, telemetry.csv) or the <b>whole Run Bundle</b>. After a quick question the files go to the Recycle Bin (Trash on macOS and Linux), so you can get them back; only if that isn’t possible does Colander ask again, and then deletes them permanently. When you delete single files, summary.json and summary.txt stay, so the run keeps its result, and summary.json notes what was removed. Colander only deletes folders that are Run Bundles, and never the run that is going.</p>
${img('bundles.jpg', 'The Run Bundles panel.')}
<h3 id="report">Report</h3>
<p>The summary of the last run: <span class="badge pass">pass</span> <span class="badge crash">crash</span> or <span class="badge freeze">freeze</span>, the build, the duration, the exit code, the seed, the platform mode and the Run Bundle folder.</p>
${table(['Result', 'Meaning'], [['pass', 'The run reached its end, or you stopped it, and the game was still working.'], ['crash', 'The game closed by itself with an error (a non-zero exit code or a signal).'], ['exit', 'The game closed by itself without an error (exit code 0) before the time was up: a quit menu, a finished level…'], ['failed', 'The game could not start (missing file, no permission).'], ['freeze', 'The game stopped responding for longer than the freeze timeout (see <a href="#freeze">How freezes and crashes are detected</a>).']])}
${img('report.jpg', 'The Report after a crash.')}
<p>After a check, the Report also lists <b>what the check found</b> (missing assets, error lines, memory trend, sweep notes). With several checks, one button per check switches between them.</p>
<h3 id="claude-code">The Claude Code button</h3>
<p><b>Claude Code</b> in the top right corner opens the Claude connection, as in Whisk. Tick <i>Allow Claude Code to read my runs</i>, copy the command, run it once in a terminal, then start <code>claude</code> while Colander is open. A small dot on the button shows the state: orange = on, waiting for Claude Code; green = connected. What Claude can do is described in <a href="#ai-testing">AI playtest critique</a>: it reads Run Bundles and writes critiques, nothing else.</p>
<h3 id="updates">Updates and the Manager</h3>
<p>When a newer version of Colander is out on your release channel, the start window says <i>“Update to version … available. Would you like to install it right now?”</i>: <b>Install now</b> downloads it from GitHub and installs it (Windows installer, AppImage, .dmg or .deb), <b>Later</b> asks again next time, <b>Skip this version</b> waits for the one after. Colander checks once when it starts (at most every 6 hours) and does nothing offline. Your channel is <i>Stable</i>, <i>Release candidate</i> or <i>Beta</i>: a beta version is on Beta; the optional <b>Kitchen Suite Manager</b> can change it.</p><p><b>Kitchen Suite Manager</b> (optional) installs, updates and opens every Kitchen Suite program, manages their plug-ins, lists recent projects and applies one theme to the whole suite. Customize Theme in Colander lists every program's <i>Dark</i> and <i>Light</i> theme; a theme applied from the Manager arrives here when you come back to the window, and you can still change it here.</p>
<h3 id="report-bug">Report a bug<span id="feedback"></span></h3>
<p>Every Kitchen Suite program has the same three buttons in the top-right corner: <b>Claude Code</b> (the robot), <b>Report a bug</b> (the bug) and <b>Help</b> (the question mark). <b>Report a bug</b> opens a short form: write a title, what you did and what happened, and press <b>Open on GitHub</b>. Your browser opens a new issue on <i>github.com/notomm/kitchen-suite</i> with Colander, its version and your system already filled in (you need a free GitHub account). Nothing is sent until you press <i>Submit</i> on GitHub; <b>Copy report</b> puts the same text on the clipboard if you prefer to send it another way. Colander adds what the developer needs: your system, the build and its engine, the checks and input settings, the last run’s result, the last lines of the Console and any recent errors; open <i>System information that is included</i> to see all of it. Want to fix it yourself? Tick <i>I'd like to fix this myself</i>: the project's CONTRIBUTING page explains how to send the fix as a pull request.</p>
<h3 id="ai-testing">AI playtest critique (optional)</h3>
<p>Colander’s checks never use AI. As an <b>option</b>, a language model can look at a finished run and give its opinion. It stays greyed out until you set it up in Preferences › AI testing, in one of two ways:</p>
<ul><li><b>OpenRouter</b>: paste an API key from openrouter.ai (saved encrypted with the system’s key store) and choose a model that reads images (<i>Models</i> loads the list; <code>openrouter/auto</code> lets OpenRouter choose). OpenRouter charges your account for each critique.</li>
<li><b>Claude (MCP)</b>: tick <i>Let Claude Code read my runs and write critiques</i> and run the command shown, once, in a terminal. Then, in Claude Code, ask for example “Critique my latest Colander run”. Claude can only read Run Bundles and save critiques: it can’t start, stop or delete anything. The connection listens only on this computer (127.0.0.1:47813) and needs the token in <code>ColanderData\mcp.json</code>.</li></ul>
<p>Tick <b>AI playtest critique after the checks</b> in the Checks card, or press <b>AI critique</b> in the Report for any run. It is sent a few frames of the video, the final screenshot, the end of run.log and the summary. It scores (1–10, or none when it can’t tell) and comments on: <b>onboarding clarity</b>, <b>fun / pacing</b>, <b>UI / UX friction</b>, <b>difficulty curve</b>, <b>bugs / edge cases</b>, <b>accessibility / readability</b>, <b>audio / juice cues</b> (from what is visible: sound isn’t recorded) and <b>softlock / dead-end risk</b>, with possible bugs and feature or tuning ideas. It is saved in the Run Bundle as <code>ai-critique.json</code> and <code>ai-critique.md</code>.</p>
${img('critique.jpg', 'An AI critique (opened from the Run Bundles panel; the Report shows the same), always under its disclaimer.')}
${warn('<b>Predictive AI opinion.</b> The critique is a guess from a few still frames of random or scripted input, not a measurement and not a real player. Take it with a grain of salt and get human playtesters to confirm it before making big changes. Colander labels it this way everywhere it appears.')}
<h3 id="exit-codes">Exit codes in plain words</h3>
${table(['Exit', 'Usually means'], [['0xC0000005', 'access violation: the game read or wrote memory it doesn’t own (Windows)'], ['0xC00000FD', 'stack overflow, usually endless recursion'], ['0xC0000409', 'fail-fast or stack buffer overrun'], ['0x80000003', 'a debug assert or breakpoint'], ['0xC0000374', 'heap corruption'], ['0xC0000135', 'a DLL is missing'], ['SIGSEGV / code 139', 'segmentation fault (macOS, Linux)'], ['SIGABRT / code 134', 'abort: an assert or an uncaught exception']])}
<h3 id="engines">Getting the game’s log in the Console</h3>
<p>Colander shows what the game prints. Some engines need a flag; when Colander recognises the engine (from the files next to the program) the Run panel offers it in one click:</p>
${table(['Engine', 'What to do'], [['Unity', 'Add <code>-logFile -</code> to the arguments: Unity then prints its log instead of writing Player.log.'], ['Godot (Windows)', 'The window build prints nothing: export with “Export Console Wrapper” and drop <code>Game.console.exe</code>.'], ['Unreal', 'Add <code>-stdout -FullStdOutLogOutput</code>.']])}`],

['Testing', 'recovery', 'Recovering the last run', `
<p>Colander has no project files. It keeps one small record of the most recent run that was stopped or interrupted: the build, the seed, the time reached and every Debug Option. When there is one, a bar appears under the top bar (and <b>Recover last run</b> on the start window):</p>
<ul><li><b>Continue last run</b>: loads that build and its options and continues from the time it reached, <b>and from the same input action</b>: the run goes on with the inputs that would have come next (the button in the Run panel says <i>Continue run</i>).</li>
<li><b>Re-run same seed</b>: loads the same and starts from the beginning with the same seed, to reproduce what happened. After a crash or a freeze this is the only choice, because continuing a crashed run makes no sense.</li>
<li><b>✕</b>: forgets it.</li></ul>
<p>Colander ▾ has the same commands. If the build was moved or deleted, its options and seed are still loaded and Colander asks you to drop the build again.</p>
${img('recover.jpg', 'The recovery bar above the panels.')}
<p>Your setup (build, preset and options) is also remembered between sessions, so Colander opens the way you left it. Preferences can switch off reopening the last build.</p>`],

['More', 'theme', 'Customize Theme', `
<p>The <b>Customize Theme</b> tab turns the right side into a theme editor and the rest of the window into a live preview. Everything is saved as you go.</p>
${img('theme.jpg', 'Customize Theme with the Neon Kadıköy theme.')}
<p>Ready themes: Colander Dark (the program’s own, copper accent), Whisk Blue, Game Boy, Blender Classic, Midnight, Daylight, Lilac, Forest, Neon Kadıköy and High contrast.</p>
<h3 id="theme-colours">Colours</h3>
<p>A colour picker for every colour: background, panels, raised areas, top bar and menus, buttons, button hover, main buttons, input fields, text, secondary text, accent, borders, panel edges, selected rows, plus Colander’s own <b>console background</b> and <b>crashes &amp; warnings</b>.</p>
<h3 id="theme-font">Font, size and roundness</h3>
<p>Bundled fonts (Inter, Space Grotesk, JetBrains Mono, Silkscreen, Press Start 2P, VT323; SIL Open Font License), the usual Windows fonts, <b>Installed font…</b> for any font on your computer, and <b>Font file…</b> to load a .ttf / .otf / .woff / .woff2 file (up to 3 MB) that is saved inside the theme. Font size 11–16 px, roundness 0–12 px.</p>
<h3 id="theme-wallpaper">Wallpaper</h3>
<p>A picture behind the whole window (reduced to 2560 px), with Fit (fill, fit, centre, tile) and sliders for the picture’s strength, darkening, blur and see-through panels. Menus and dialogs stay solid so they are always readable.</p>
<h3 id="theme-files">Theme files</h3>
<p><b>Save as my theme…</b> keeps a theme under a name (✕ deletes it). <b>Export .uitheme…</b> writes a theme file; <b>Load theme…</b> reads one, and so does dropping it on the window or double-clicking it once the file association exists. <code>.uitheme</code> files are shared by every Kitchen program (Whisk, Pan, Spatula, Colander): the other programs’ own colours are kept when Colander exports a theme. <b>Reset</b> goes back to Colander Dark, <b>Done</b> back to Main.</p>`],

['More', 'preferences', 'Preferences and data', `
<p>File ▾ › Preferences… (${k('Ctrl+,')}):</p>
${table(['Setting', 'What it does'], [
  ['Show the start window', 'Shows the start window when Colander opens.'],
  ['Load the last build again', 'Reopens the build you used last, with its options.'],
  ['Play a sound when a run ends', 'A short chime at the end of every run (see <a href="#notifications">When a run ends</a>).'],
  ['Show a notification…', 'A system notification and a flashing taskbar button when a run ends while you are in another window.'],
  ['Show “Colander is using your computer”…', 'The small label at the top of the screen while Colander controls the mouse and keyboard (see <a href="#overlay">The label at the top of the screen</a>).'],
  ['Projects', 'Allow Godot / Unreal projects; your favourite editors, what was found, <b>Scan for editors again</b> (see <a href="#projects">Godot and Unreal projects</a>).'],
  ['AI testing', 'Optional: critique with OpenRouter (key, model) or Claude (MCP switch and command). See <a href="#ai-testing">AI playtest critique</a>.'],
  ['Options shown', 'Simple or Advanced view.'],
  ['Compatibility layers', 'What is installed (Wine, WSL, VirtualBox, Hyper-V, QEMU, UTM, Parallels), with Check again.'],
  ['Virtual machine', 'The VirtualBox VM, guest user and password (encrypted), and the shared folder (see <a href="#vm-setup">Setting up a VirtualBox VM</a>).'],
  ['Run Bundles', 'The folder for Run Bundles (the same as in Debug Options › Capture).'],
  ['Desktop shortcut', 'Makes a Colander shortcut on the desktop (Windows).'],
  ['Open .uitheme files with Colander', 'Double-clicking a theme file opens it in Colander (Windows, for your user only, no admin rights).'],
  ['Open data folder', 'Opens Colander’s data folder.'],
  ['Take the tour again', 'Restarts the guided tour.']])}
<h3 id="data">Where Colander keeps things</h3>
${table(['Where', 'What'], [
  ['<code>%APPDATA%\\Colander\\ColanderData\\settings.json</code>', 'Settings, theme, layout, your presets, recent builds, the current setup and the VM settings (the password encrypted).'],
  ['<code>%APPDATA%\\Colander\\ColanderData\\lastrun.json</code>', 'The last stopped or interrupted run (one record, replaced by every run).'],
  ['<code>%APPDATA%\\Colander\\ColanderData\\desktop.json</code>', 'Your answers to the Welcome dialog.'],
  ['<code>%APPDATA%\\Kitchen\\apps\\colander.json</code>', 'Colander’s entry for the future Kitchen hub app (version, folder, recent builds).'],
  ['<code>Documents\\Colander Runs\\</code>', 'Run Bundles, one folder per run (you can choose another folder).']])}
<p>Deleting the Colander folder never deletes this data.</p>`],

['More', 'windows', 'Windows and the command line', `
<p>Colander installs nothing and needs no admin rights. On every start it updates a Start-menu shortcut named “Colander”, so Windows search finds it (and the shortcut follows the program if you move its folder). The desktop shortcut and the <code>.uitheme</code> association are offered on the first start and in Preferences. Only one Colander window runs at a time: opening a build or a theme with Colander while it is open sends it to that window.</p>
<h3 id="command-line">Command line</h3>
${table(['Command', 'What it does'], [
  ['<code>Colander.exe "C:\\Games\\MyGame\\MyGame.exe"</code>', 'Opens Colander with that build loaded.'],
  ['<code>Colander.exe "My theme.uitheme"</code>', 'Opens Colander and loads the theme.'],
  ['<code>Colander.exe --theme "My theme.uitheme"</code>', 'The same, for the Kitchen hub.'],
  ['<code>Colander.exe --version</code>', 'Prints the version and quits.']])}`],

['More', 'shortcuts', 'Keyboard shortcuts', `
${table(['Shortcut', 'Action'], [
  [k('Ctrl+O'), 'Open build…'], [k('Ctrl+N'), 'New run setup (no build, Standard preset)'], [k('Ctrl+S'), 'Save options as preset…'],
  ['<kbd>Space</kbd>', 'Start run / Stop run'], [k('Ctrl+Alt+S'), 'Stop the run from anywhere, even while the game is in front'], [k('Ctrl+Alt+P'), 'Pause / resume the run from anywhere'], [k('Ctrl+Z'), 'Undo'], [k('Ctrl+Y') + ' / ' + k('Ctrl+Shift+Z'), 'Redo'],
  [k('Ctrl+,'), 'Preferences'], ['<kbd>F1</kbd>', 'Manual (at the part under the mouse)'], ['<kbd>Esc</kbd>', 'Closes menus first, then dialogs and the start window'],
  [k('Ctrl+Q'), 'Quit (asks first during a run)'], ['<kbd>F12</kbd>', 'Developer tools']])}
<p>Reloading (F5, Ctrl+R) and zooming the interface are switched off: Colander is a program, not a web page. Use Customize Theme › Font size to make the interface bigger.</p>`],

['More', 'troubleshooting', 'Troubleshooting', `
${table(['Problem', 'What to do'], [
  ['Windows says “Windows protected your PC”', 'Colander is not code-signed: click More info › Run anyway.'],
  ['“is not a program Colander can run”', 'Drop the game’s program itself: the .exe, the .app or .dmg, the Linux program or AppImage. Libraries (.dll), .pck / .pak data files and zips are not programs; unzip a zipped build first.'],
  ['“No program was found in the folder”', 'The folder has no program at its top level. Open the folder and drop the program inside it.'],
  ['The build shows “VM / compatibility layer”', 'It was made for another system. Test it on that system for accurate crash and performance data, or install a VM or compatibility layer (see <a href="#cross-platform">Builds for another platform</a>).'],
  ['Start Run is greyed out', 'Read the red box in the Run panel: it says what is missing.'],
  ['“No way to run a … build on this computer”', 'Install what the dialog lists (Wine, WSL, VirtualBox), or test the build on its own system.'],
  ['My keyboard types the wrong symbols after a run (for example - instead of \')', 'Windows switched the keyboard layout. Colander 0.5.2 never presses the layout shortcut and switches the layout back at the end, but to fix it now press Win+Space until your language shows (for example ITA). To stop it for good: Settings › Time &amp; language › Typing › Advanced keyboard settings › Input language hot keys › Change Key Sequence › Not Assigned, and remove keyboards you don’t use in Language &amp; region.'],
  ['“The program closed by itself after 2 s” but it is still open', 'It was already open: a one-copy program handed over to the open copy (see <a href="#already-open">When the program is already open</a>). Close it and start again. A launcher does the same: drop the real game’s program.'],
  ['A program saved or opened my files', 'See <a href="#apps">Testing applications, not games</a>. Use copies, a fresh project or a virtual machine.'],
  ['I can’t stop the run', 'Move the mouse, or press Ctrl+Alt+S, twice if needed (see <a href="#stopping">Stopping a run</a>).'],
  ['“The project is newer than this editor”', 'Choose a newer editor in the setup dialog (Set up…) or download the version the project needs (see <a href="#engine-versions">versions</a>).'],
  ['AI critique is greyed out', 'Add an OpenRouter key or switch on the Claude connection in Preferences › AI testing.'],
  ['OpenRouter: “refused the key” / “no credits”', 'Check the key at openrouter.ai › Keys, or add credits. “Doesn’t know that model”: pick one from Models (it must read images).'],
  ['Unreal isn’t found, but I start it from the Epic Games Launcher', 'In the setup dialog press <b>Search my drives</b>, or <b>Choose its folder…</b> and pick the <i>UE_5.x</i> folder inside <i>Epic Games</i> (see <a href="#unreal-epic">Unreal from the Epic Games Launcher</a>). If it’s still not found, send a Feedback report.'],
  ['Claude says it can’t find Colander', 'Switch on the connection in Preferences › AI testing, run the command shown once, then restart Claude Code. Colander must be open.'],
  ['Gamepad actions are skipped', 'Windows: install ViGEmBus and restart. Linux: allow /dev/uinput (see <a href="#gamepad">Gamepad input</a>). macOS: not possible.'],
  ['“This is a Godot / Unreal project”', 'Turn on Preferences › Projects and choose the editor, or export the game and drop the export.'],
  ['No input reaches the game', 'Linux: install xdotool. macOS: allow Colander under Accessibility. Make sure no other window keeps taking the front (the Console says when input is paused). Runs through WSL or a VM get no input yet.'],
  ['A run ends as “freeze” but the game was only loading', 'Raise the freeze timeout (Advanced view › Run duration › Freeze after).'],
  ['There is no video.mp4', 'Video is off, or ffmpeg is missing (macOS / Linux: install it), or the recording could not start: run.log says why.'],
  ['The video is black', 'Exclusive-fullscreen games on Windows: switch the game to windowed or borderless. macOS: allow Colander under Privacy & Security › Screen Recording.'],
  ['The Console stays empty', 'The game prints nothing, or only to a file: see <a href="#engines">Getting the game’s log</a>.'],
  ['The VM starts but the run never begins', 'Log in inside the VM; check the Guest Additions, the user and password in Preferences, and that the build is inside the shared folder.'],
  ['The game closes at once with 0xC0000135', 'A DLL is missing next to the game (often the Visual C++ runtime). Install it, or ship the DLL with the build.'],
  ['The recovery bar says the build was not found', 'The build was moved, renamed or deleted. Its options and seed are loaded: drop the build again.'],
  ['The taskbar icon is the old one', 'Windows caches icons per path: unzip new versions into a new folder, or unpin and pin the shortcut again.'],
  ['Where is my data?', '<code>%APPDATA%\\Colander\\ColanderData</code> (File ▾ › Open data folder).']])}`],

['More', 'credits', 'Credits and licenses', `
<p>Colander ${VERSION} · © Tommaso Monaco and the Kitchen Suite contributors. Free software under the GNU GPL v3.0 or later (<code>LICENSE.txt</code>, with a plug-in exception in <code>PLUGIN-EXCEPTION.txt</code>).</p>
<ul><li>Electron 33.4.11 and Chromium (MIT and the Chromium licenses, in <code>LICENSE.electron.txt</code> and <code>LICENSES.chromium.html</code>).</li>
<li>FFmpeg 6.0 (the Windows build by gyan.dev, as distributed by the ffmpeg-static project), GNU GPL version 3, in <code>resources\\ffmpeg</code>; it runs as a separate program. Source: ffmpeg.org and github.com/FFmpeg/FFmpeg (tag n6.0).</li>
<li>Icons: Lucide (ISC).</li>
<li>The ViGEmBus calls follow Nefarius’ ViGEmClient (MIT). The ViGEmBus driver itself is not included: users install it.</li>
<li>Fonts: Inter, Space Grotesk, JetBrains Mono, Silkscreen, Press Start 2P, VT323 from Fontsource (SIL Open Font License 1.1).</li></ul>
<p>All license texts are in <code>THIRD-PARTY LICENSES.txt</code> next to <code>Colander.exe</code>.</p>`],
];

const groups = [...new Set(CH.map(c => c[0]))];
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Colander manual</title><link rel="stylesheet" href="/kitchen-ui/kitchen-docs.css"><script src="/kitchen-ui/kitchen-docs.js" data-app="colander" defer></script>
<meta http-equiv="Content-Security-Policy" content="default-src 'self' app:; style-src 'self' 'unsafe-inline' app:; img-src 'self' app: data:; font-src 'self' app:; script-src 'none'">
<link rel="stylesheet" href="../css/fonts.css"><style>
:root{--acc:#bc6f57;--ink:#1d1d1d;--mut:#666}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font:14px/1.55 Inter,"Segoe UI",system-ui,sans-serif;color:var(--ink);background:#fff}
nav{position:fixed;top:0;left:0;bottom:0;width:250px;overflow:auto;background:#f4f1ef;border-right:1px solid #e2dcd8;padding:18px 14px}
nav .logo{display:flex;align-items:center;gap:10px;margin-bottom:14px}nav .logo img{width:26px}nav .logo b{font-size:17px}
nav h4{margin:14px 0 4px;font-size:11px;text-transform:uppercase;letter-spacing:.7px;color:var(--mut)}nav a{display:block;color:var(--ink);text-decoration:none;padding:3px 8px;border-radius:5px}nav a:hover{background:#e9e1dc}
main{margin-left:250px;padding:28px 46px 80px;max-width:1000px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:22px;margin:42px 0 10px;padding-top:12px;border-top:3px solid var(--acc)}h3{font-size:16px;margin:24px 0 6px}
a{color:#9a4f38}code{font:12.5px "JetBrains Mono",Consolas,monospace;background:#f3eeeb;padding:1px 4px;border-radius:3px}
kbd{font:12px Inter,sans-serif;border:1px solid #cfc7c2;border-bottom-width:2px;border-radius:4px;padding:0 5px;background:#faf8f7}
table{border-collapse:collapse;width:100%;margin:10px 0 14px;font-size:13px}th,td{border:1px solid #e2dcd8;padding:6px 9px;text-align:left;vertical-align:top}th{background:#f4f1ef}
figure{margin:14px 0}figure img{max-width:100%;border:1px solid #ddd;border-radius:6px;display:block}figcaption{color:var(--mut);font-size:12.5px;margin-top:5px}
.warn{background:#fdf1e7;border-left:4px solid #d98b3a;padding:9px 13px;border-radius:4px;margin:12px 0}.tip{background:#f2f6f0;border-left:4px solid #6b9a5b;padding:9px 13px;border-radius:4px;margin:12px 0}
blockquote{margin:10px 0;padding:9px 14px;border-left:4px solid var(--acc);background:#faf4f1;font-style:italic}
.badge{font-size:11px;font-weight:700;padding:1px 7px;border-radius:9px;color:#fff;text-transform:uppercase}.badge.pass{background:#4e8a43}.badge.crash{background:#c9473f}.badge.freeze{background:#b07b1e}
.sub{color:var(--mut);margin:0 0 18px}.cover,.toc{display:none}
@media print{
 @page{size:A4;margin:18mm 18mm 20mm}
 nav{display:none}main{margin:0;padding:0;max-width:none}body{font-size:11pt}
 .cover{display:block;height:250mm;padding-top:62mm;page-break-after:always}.cover img{width:34mm}.cover h1{font-size:40pt;margin:8mm 0 2mm}.cover p{margin:1mm 0;font-size:13pt;color:#444}.cover .quote{margin-top:6mm;font-style:italic;color:#777}
 .toc{display:block;page-break-after:always}.toc h1{font-size:24pt;margin-bottom:6mm}.toc ol{columns:2;column-gap:12mm;font-size:12pt;line-height:2}.toc a{color:var(--ink);text-decoration:none}
 h2{page-break-before:always;border-top:0;margin-top:0;padding-top:0;font-size:20pt}.first h2{page-break-before:avoid}
 .intro{margin-bottom:6mm}figure,table,tr,.warn{page-break-inside:avoid}figure img{max-height:120mm;width:auto;max-width:100%}a{color:var(--ink);text-decoration:none}
}
</style></head><body>
<nav><div class="logo"><img src="../assets/mark.svg" alt=""><b>Colander manual</b></div>
${groups.map(g => `<h4>${g}</h4>${CH.filter(c => c[0] === g).map(c => `<a href="#${c[1]}">${c[2]}</a>`).join('')}`).join('')}</nav>
<main>
<section class="cover"><img src="../assets/logo.svg" alt=""><h1>Colander</h1><p>Monkey testing for game and app builds</p><p>User manual · version ${VERSION}</p><p class="quote">“It finds the holes in your code.”</p></section>
<section class="toc"><h1>Contents</h1><ol>${CH.map(c => `<li><a href="#${c[1]}">${c[2]}</a></li>`).join('')}</ol></section>
<div class="intro"><h1>Colander manual</h1><p class="sub">Drop a build, pick a preset, run it: Colander sends random input, watches for crashes and freezes, and keeps the evidence. No AI, no cloud.</p></div>
${CH.map((c, i) => `<section id="${c[1]}" class="${i === 0 ? 'first' : ''}"><h2>${i + 1}. ${c[2]}</h2>${c[3]}</section>`).join('\n')}
</main></body></html>`;
fs.writeFileSync(path.join(ROOT, 'colander/docs/manual.html'), html);

// ---- anchor check: every data-doc / doc: in the page must exist; every #link and every picture must resolve
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
const src = ['colander/index.html', ...fs.readdirSync(path.join(ROOT, 'colander/js')).map(f => 'colander/js/' + f)].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
const used = new Set([...src.matchAll(/data-doc="([a-z0-9-]+)"/g), ...src.matchAll(/\bdoc: '([a-z0-9-]+)'/g), ...src.matchAll(/openDocs\('([a-z0-9-]+)'\)/g)].map(m => m[1]));
const missing = [...used].filter(a => !ids.has(a)), broken = [...html.matchAll(/href="#([^"]+)"/g)].map(m => m[1]).filter(a => !ids.has(a));
const pics = [...html.matchAll(/src="img\/([^"]+)"/g)].map(m => m[1]).filter(f => !fs.existsSync(path.join(ROOT, 'colander/docs/img', f)));
console.log(`manual: ${CH.length} chapters, ${ids.size} anchors; tooltips use ${used.size} anchors`);
if (missing.length || broken.length || pics.length) { console.error('missing anchors:', missing, 'broken links:', broken, 'missing pictures:', pics); process.exit(1); }
console.log('anchor check: OK');
