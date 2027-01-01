SPATULA 1.0.0-beta.12 - 2D and 3D rigging and animation for games (Windows x64)
==========================================================================

Start: double-click Spatula.exe (no installation, keep the whole folder together).
The first start adds a "Spatula" shortcut to the Start menu, so Windows search finds it as "Spatula" (it always points to
the version you opened last), and asks about a desktop shortcut, "open .spat / .uitheme files with Spatula" and the local
motion-capture model (see below).
To start Spatula from the desktop, use that shortcut (or Preferences > General): do NOT copy Spatula.exe on its own,
it needs the files next to it (that is why a copied .exe says DLLs are missing).
First start: Windows SmartScreen may say "Windows protected your PC" (the app is not code-signed): click "More info" -> "Run anyway".
To remove the shortcuts: delete Spatula from %APPDATA%\Microsoft\Windows\Start Menu\Programs and from the desktop.

Data (settings, themes, plug-ins, the mocap model, recovery copies) is saved in %APPDATA%\Spatula\SpatulaData
(Preferences > General > Open data folder). Deleting the Spatula folder does not delete your data.

MANUAL
- "Spatula Manual.pdf" in this folder, and inside the app: the ? button or F1. Hover any button for a tooltip with "Open in docs".
- The first start offers a guided tour (also on the start window: "Take the tour").
- The "examples" folder has arm.glb (a small rig with a Wave animation), kit.wsk (a Whisk kit), puppet.ora (a layered picture)
  arm.png (one picture to rig with 2D bones), figure.glb (a figure to auto-rig) and Walking.glb (a skeleton with Mixamo
  bone names and a test walk, to try retargeting), and Spat, the Spatula mascot, as spatula-mascot.ai (the original drawing,
  both faces as named groups) / .svg / .png / .glb.

THE LOCAL MOTION-CAPTURE MODEL (OPTIONAL)
- Spatula is the only Kitchen Suite program with an AI model: MediaPipe Pose Landmarker (full), by Google, Apache 2.0, about 9 MB.
  Optional second model for face tracking: MediaPipe Face Landmarker, Apache 2.0, about 3.7 MB (Preferences > Motion capture).
- It is downloaded ONCE, only if you agree (first start or Preferences > Motion capture), then installed and run on this
  computer: zero API calls, no account, your videos never leave your PC.
- If you don't install it, the Mocap workspace is disabled (its tab shows a lock). You can install it later, also from a
  .task file downloaded on another computer (Preferences > Motion capture > Install from a file).

THIS IS A BETA
- Thanks for testing! Things can break: save often (Ctrl+S). Spatula keeps a recovery copy of unsaved work
  (start window > Recover last session).
- Unzip into its own folder and keep the whole folder together.

NEW IN 1.35
- A model whose skeleton was removed and then auto-rigged in Spatula no longer shows its old skeleton over the new one;
  the new bones move the skin again.
- Playing an animation in Rest view warns that the characters stay in their rest pose (switch to Posed view).

NEW IN 1.34
- Kit view: clicking where a hidden character stands no longer selects it or switches the kit (only the Scene panel does).
- Lip-sync: mouth keys that older versions put into the cutscene no longer hold the mouth still; the face lane drives it.
- Rigged models from other apps: Rest view shows the rest pose (bone moves without keys are left out there); Remove the
  skeleton keeps the model's place and size (Reze no longer becomes huge).
- Director: an "in it" tick per character: who is in the cutscene. The others are hidden in the Director, left out of the
  video and of the Godot export of that cutscene.
- Godot export into a Godot project: models, pictures and sounds already in the project (same bytes, or the unchanged .glb a
  model came from) are linked instead of copied.
- Director: import a Godot scene (.tscn, desktop app): its models (also inside instanced scenes) and Camera3D nodes.
- Godot export: 3D rotations are written the way Godot reads them (rotated nodes came out turned the other way).

NEW IN 1.33
- Lip-sync panel in order: Character, its Voice (the cutscene's sounds, its own first, with when they play and where from),
  Make the lip-sync; the playhead goes to where it plays. Recordings are named "<character> voice N.wav". "Add a sound to
  the cutscene" is labelled for what it does.
- Leaving the Director stops a rehearsal or take and gives back the free view (no more being stuck in camera view).
- Perform: a jump lifts the actor (Jump height, 2D too).
- 2D actors in 3D with Double sided off: every part faces the same way (the body faced backwards).
- Rigged models from other apps: Shown pose -> rest pose, Bind pose -> rest pose, Clear pose edits, Bone map... (names not
  recognised) and Remove the skeleton (to rig it again with Auto-rig).

NEW IN 1.32
- Each character has its own clips: adding a second character with the same clip names no longer merges them (that made
  all characters walk together when one was performed). Old projects are split when they open ("<name> Walk").
- Cutscenes live in the Director only: they are not in the animation list elsewhere, and leaving the Director brings back
  the clip you had open. Godot: each character gets its own AnimationPlayer (+ FaceAnimationPlayer, AnimationTree) and a
  "Cutscene" AnimationPlayer calls play(clip, blend) on them; no character carries the cutscene.
- Director: just 3D or 2D (filmed by the current Camera3D / Camera2D). Cameras have a keyable "Current", one per space;
  Cut here keys it. Clips cross-fade (Blend, per key); Perform switches at once on input and blends (slider).
- Face lane: lip-sync and face capture make separate face animations played over the body clip (Idle no longer talks).
  Mocap asks before tracking: body and face separate (default) or together; Lips from the sound works alone too.
- 2D actors in 3D: drag one from the Scene panel onto the 3D view, or right-click > Add to the 3D scene (also in the 2D
  view). Its bones show in the 3D view (click to select and key them); its Sprite3D flags are in the Inspector on the
  actor and on its anchor; deleting the actor deletes its anchor.
- The kit view follows the character you pick and is off in the Director (face bones were added to a hidden character).
- The bone tool button lights up in 3D Edit skeleton too; adding face bones twice says so.

NEW IN 1.31
- Faber replaces Ratchet: the new hand-drawn pieces on the same rig and side-view clips (Preferences > General > Extra
  characters; the old setting carries over).
- Director: New asks the cutscene's name (Enter keeps Cutscene / Cutscene_2...). Camera view and Numpad 0 are one switch and
  always work: they show the cut camera, else the selected / first camera (Numpad 0 also right after clicking a tick box).
- Perform: Jump (Space / gamepad A) and Controls... to remap keys and gamepad buttons and add your own key -> clip actions
  (once or while held). Run with Shift is solid now; a drifting stick no longer fights the keyboard.
- 2D actors in the 3D scene: each one has its own anchor and Godot Sprite3D flags (Billboard, Y-Billboard, alpha cut,
  double sided, no depth test, fixed size, shaded, shadow, filter, priority, pixel size). Right-click > 3D flags...,
  Copy 3D flags, and Ctrl/Shift+click several nodes > Paste 3D flags (3D characters in the selection are skipped).
- Lip-sync: Record a voice... with the microphone (optionally over the playing cutscene), Strength and Smooth sliders.
- Mocap: "Lips from the sound" replaces the captured mouth with lip-sync from the take's voice.

NEW IN 1.30
- Director: Numpad 0 looks through the active camera; Lock camera to view (off by default): orbit / pan / zoom move the
  Camera3D (keyed with autokey). Rehearse plays on smoothly (it froze when the playhead was at the end) and the actor
  follows the input even where it already has keys.
- Sound: pausing stops every sound at once, playing from the middle starts it there; At playhead makes the sound node
  (Music / Sound, AudioStreamPlayer 2D/3D) and never replaces a sound already there (Music2...). Recorded sound sync:
  the measured mic/camera offset fills "Sound sync (ms)" in the Mocap track bar.
- Bound keys: lip-sync keys, a face take's keys and a clip placed with its sound follow the sound when you move or trim
  it. After a face take with sound Spatula asks whether to bind the sound to the face.
- Lip-sync from a sound (Director): Simple (built in, no AI, Rhubarb-style shapes) or the optional AI model (HeadAudio,
  MIT, 0.14 MB, installed from Preferences > Motion capture, never bundled). 3D faces get ARKit mouth controls, 2D
  characters get their mouth pictures (A-H/X or AI, E, O, U, MBP, FV, rest).
- Animation Tree: Face mask - a face clip on top of a Body-Mask (or of one body clip), exported to Godot as a FaceMask Blend2.
- Place in 3D Scene: a 2D actor (Spat 2D) on a board in the 3D world in one click (Board2D anchor, standing, facing the
  camera, sensible scale, top draw order); Godot: Sprite3D + SubViewport.

NEW IN 1.29
- Whisk levels follow Whisk's own source: GridMap item numbers in Whisk's MeshLibrary order (so a .meshlib made by Whisk fits
  the exported GridMap; metadata/whisk_meshlib names it), and the import asks the cell size (Whisk keeps it in its workspace).

NEW IN 1.28
- Director workspace (new tab; the other workspaces are unchanged): cutscenes. One timeline for the whole scene: actors play
  their clips (Animation Playback tracks), Camera3D / Camera2D with keyed position, rotation, field of view / zoom and
  camera cuts, sounds as music or from an actor. Modes 3D+3D, 2D+2D, 3D+2D (2D drawn over 3D) and 2D+3D (2D on a board
  in the 3D world). Camera view follows the cuts.
- Perform: drive an actor with WASD / the arrows / a gamepad while the cutscene plays (Idle / Walk / Run clips, Shift runs)
  and record the performance as keys.
- Render video: WebM (VP9 + Opus) or MP4 (H.264 + AAC when the computer has the encoders), any size, every frame through
  the cut camera, sounds mixed in.
- Whisk levels (.wsk Level Tester) come in as GridMap sets; Godot export writes a real GridMap (MeshLibrary built from a
  pieces .glb when the scene opens).
- Export the cutscene: Godot (.tscn with actors, cameras, GridMap, AudioStreamPlayer / 3D / 2D, AnimationPlayer with the
  flattened cutscene, AnimationTree); Unreal (models with their cutscene clip, level pieces, sounds, a .json and a Python
  script that builds a Level Sequence with CineCameraActors, camera cuts, actors and audio; notes for 2D fallbacks).
- Mocap: Record sound (microphone), off by default: the take's sound goes on the animation it makes, so lip-sync stays
  locked when the clip is used in a cutscene.

NEW IN 1.27
- Bone face rig: the corners of an open mouth are rounded (both lips ease into the corner, which follows the jaw half way)
  instead of pinned; a pucker or closed lips keep the jaw nearly shut (a kiss in face mocap no longer opens the mouth).
- Base meshes: the 1.26 teeth, tongue and mouth cavity are removed again (they clipped through the lips and left marks,
  including one on the back of the head); the mannequins are back to their clean closed-mouth skin.
  Face bones from before 1.27: Remove, then Add again.

NEW IN 1.26
- Bone face rig: the mouth opens as an oval, the lips parting right up to the corners (no more corners stuck shut);
  teeth and tongue meshes move as one piece with the head or the jaw. Face bones from before 1.26: Remove, then Add again.
- The male and female base meshes (Preferences extras) now have parted lips, teeth, a tongue and a dark mouth inside.

NEW IN 1.25
- The Face editor is now a dockable panel (Window > Face): it joins the layout next to Rig/Inspector the first time a
  character with a facial rig is selected; drag, split, float or close it like any panel. Without such a character it says so.
- Bone face rig: a wide-open mouth opens round (upper lip stays, lower lip drops in a U, corners follow a third of the way)
  instead of a slot pinched at the corners. Also fixed: the jaw took skin below the mouth line beyond the face in 1.24.
  Face bones from before 1.25: Rig > Face > Remove face bones, then Add face bones again.

NEW IN 1.24
- Face editor: a floating window for the selected character's face (Mood: angry/happy/sad/surprised; mouth open, smile-frown,
  pucker-wide, jaw side; each eye closed-wide, look; each brow down-up, worried), left/right link toggles, Key pose,
  Auto-key, Reset. Opens by itself for characters with face controls; smile button in the viewport bar.
- Bone face rig: the jaw hinge sits in front of the ears and the lip line is found on the mesh, so the mouth really opens
  between the lips; a blink closes the whole eye. (Face bones from 1.23: Remove face bones, then Add face bones again.)
- Face mocap: Strength slider (default 1.6) so strong expressions reach full; smoothing default 1.

NEW IN 1.23
- Face rigging (Rig panel > Face): blend shapes (glTF morph targets) are kept through import and rigging and matched to the
  52 ARKit face controls whatever their naming (ARKit, VRM, VRoid, Character Creator, MetaHuman, visemes), with a Remap list.
  Models without blend shapes get a small bone face rig (jaw, eyes, brows, lip corners). Expression presets (Neutral, Smile,
  Frown, Blink, Surprised, Angry, Sad, visemes A E I O U) key the timeline; sliders with keyboard steps and reset.
- Face mocap: a Face option in the Mocap window (optional MediaPipe Face Landmarker model, Apache 2.0, about 3.7 MB, downloaded
  only if you agree, runs locally). Calibrate Neutral, smoothing, dead zone, Eyes / Brows / Mouth masks, face-only recording
  into the open animation without touching its body keys.
- Export: blend-shape tracks to Godot, morph target animation in the .glb for Unreal and Blender.

NEW IN 1.22
- Edit skeleton: the panel says what to do next (start with the hips, which bones are not connected); with Mirror on,
  renaming a side bone renames its partner and a parent chosen for one side is chosen for the other. The manual has a
  step-by-step for a humanoid.

NEW IN 1.21
- Edit skeleton reworked (Blender-like): drag on the body to draw a bone inside it, click a dot to select a joint and move
  it with the gizmo or G (axis lock, typed numbers), E extrudes with the end following the mouse, Mirror makes the .L/.R
  partner, every step undoes with Ctrl+Z, and the bones are a draft kept in the project (leaving the mode or switching
  tools never loses them) until you Bind with automatic weights or Discard.

NEW IN 1.20
- Edit skeleton (3D): build a skeleton by hand (B or the bone tool on a model): E adds a bone, drag the dots, Del removes,
  Ctrl+C / Ctrl+V copy and paste, Ctrl+Shift+V pastes mirrored (LeftArm -> RightArm), Auto-parent on/off, Mirror, then
  Bind with automatic weights. The same mode fixes an auto-rig.
- Grab / rotate / scale: type exact numbers (r z 18), Backspace or Delete fix a digit (they no longer delete the object);
  the locked axis is drawn as a coloured line (X red, Y green, Z blue). Deleting a model or character always asks first.
- New characters open isolated in the Kits view; right-click a node > Show only its character.
- Weight painting button in the viewport bar; Ctrl+A selects the whole skeleton (every bone coloured; Shift smooths all).
- Apply rotation & scale in the Inspector too. A softer collarbone-to-arm blend at the top of the shoulder.

NEW IN 1.19
- Auto-rig skin weights: a raised arm no longer hunches the shoulder (no dip next to the neck) or pushes the chest out
  sideways. The collarbone keeps to the top of the shoulder, the deltoid follows the arm, forearms and hands keep off the
  chest, and the "bone heat" blending now works only where body parts meet (armpit, crotch, neck base).
- Softer blending between the spine bones (no sudden steps at the waist). Starter Wave: a gentler collarbone lift.

NEW IN 1.18
- Auto-rig skin weights spread like heat over the skin (Blender's bone heat) on top of the body rules: armpits, the side of
  the chest and other places far from the bones now stretch smoothly. A raised arm looks natural on A- and T-pose bodies.
- Hip joints in the middle of the thighs (no more wide upper-leg bones). Starter Wave: the collarbone rises with the arm.
- Mocap: the Character list follows the character you are working on (Kits panel piece or selection).

NEW IN 1.17
- Auto-rig skin weights: no more seams and flaps at the shoulders and on the chest of A-pose bodies (the upper arm's area
  follows the arm's own direction, a collarbone-to-arm hinge, a soft blend down the side of the torso, smoothing that
  reaches the same distance on dense meshes). T-pose bodies keep their clean armpits.
- Guessed knees and ankles sit in the middle of the legs (wide or narrow stance), so the lower-leg bones match the mesh.
- The male and female base meshes are rebuilt with these fixes.

NEW IN 1.16
- Feet on the floor for 2D characters (Rig panel > Snap the feet to the floor; Mocap's Fix feet does it on 2D results).
- The extra characters come ready like Spat: the base meshes are rigged (fingers included) with Idle, Walk, Run, Wave and
  Sit Floor, Faber with the side-view moves, each with an Animation Tree.
- Mirror posing (flip button in the viewport bar): turning a bone also turns its partner on the other side, and keys it
  too. 3D and 2D.

NEW IN 1.15
- Finger bones read from the mesh's surface: each finger is followed from its tip down to its webbing, so the bones run
  inside every finger (checked from above, in T-pose, with the bones shown). Guessed markers also fit A-pose models.
- Preferences > General > Extra characters: unlock Faber and male / female base meshes (MakeHuman, CC0) in + Add.
- Assets panel: a small picture of every file (pictures and 3D models), which character uses it, a filter for the
  selected character's files, and Replace with another file (swap a body part for your own drawing).
- Motion capture on 2D characters (Auto-rig 2D front or side, Spat 2D): the 2D bones follow the tracked body.

NEW IN 1.14
- Auto-rig 2D (Rig panel, 2D picture or group of pictures selected): a humanoid skeleton fitted to the character,
  side view (side-scrollers) or front view, chibi or normal proportions. One picture bends with the bones; a
  character made of parts gets each part attached to its bone (by name, like "Head" or "ForeArmF").
- Adjust joints (Rig panel, auto-rigged 3D model): drag any joint to fix it by hand (Mirror for both sides),
  then Apply rebuilds the skin weights.
- Finger skin no longer follows the neighbouring finger's bones (a curled middle finger stops dragging the ring).
- New Starter: 2D Side-view Humanoid (Idle, Walk, Run, Jump, Fall, Land, Crouch, Punch, Hurt) for characters made
  with Auto-rig 2D, and Faber, a hand-drawn side-scroller test character.
- Spat 2D side-scroller moves: the top of an arm no longer shows on the other side of the handle.

NEW IN 1.13
- Finger bones follow each finger's own direction (the pinky's splay) and sit inside the fingers and the thumb.
- After re-rigging, Spatula asks right away to update the pack animations for the new bones.
- Arm space slider (Rig panel, per animation; like Mixamo): arms away from or towards the body, against hands going
  through the body or each other.
- The Kits panel shows the packs of the current workspace (2D or 3D). New Starter: 2D Side-scroller for Spat-like
  puppets: Jump, Fall, Land, Crouch, Attack, Hurt (one-click button for a selected 2D character).

NEW IN 1.12
- Re-rigging (Edit markers... on a character that already had a skeleton) while an animation was playing measured the
  posed model: arm bones in the wrong place and no finger bones. It now always measures the model at rest.
- Finger bones: the real wrist is found from the mesh (a wrist marker a few centimetres off no longer swaps the thumb
  into the pinky); the thumb side follows the T-pose; better guessed arm markers for T-poses.
- While placing markers the bones are hidden and the model is at rest; leaving restores them.
- Update pack animations for this skeleton (Rig and Kits panels): after re-rigging, every pack's animations are made
  again for the new bones (names stay, Animation Trees keep working).
- Installed packs (Universal Animation Library...) now have the bin (remove their animations from the character) and
  ask Replace / Keep both when applied again, like library packs; older applied clips are found by their names.
- Starter Sit Floor: leaning back on both hands, one leg out, one knee up, head level.

NEW IN 1.11
- Auto-rig finger bones like Mixamo (on by default): a thumb and four fingers per hand, three bones each plus a tip
  (LeftHandThumb1..4, Index, Middle, Ring, Pinky), found from the shape of the hand; each joint bends like a hinge in
  the skin weights. A hand without separate fingers keeps one bone. Re-run Auto-rig to add them.
- Retargeting carries fingers (Mixamo, Unreal/UAL, Godot, Rigify, 3ds Max names) and, when both skeletons have
  fingers, the whole hand orientation including the palm: a pistol grip or a fist from a pack now matches. Re-apply the
  pack (Replace) after re-rigging.
- Mocap: with the hips out of the picture the body stays upright (it no longer leans over); root motion follows the
  shoulders then.
- Starter Sit Floor: the forearms rest on the knees, arms close to the body.

NEW IN 1.10
- Mocap: tracking a second take (or any video right after the panel redraws) no longer fails with "Failed to set the
  'currentTime' property ... non-finite": the video stays loaded and tracking waits until its length is known.
  A bin in the Mocap toolbar closes the video (it leaves the project at the next save; its animations stay).
- Deleting animations: a bin next to the animation picker deletes the current one; the list button next to it (also
  Animation > Manage animations...) shows every animation with its character, length and pack: tick many (Shift+click
  for a range) and delete, duplicate or rename them. Ctrl+Z brings them back; Animation Tree states that use them are
  pointed out before deleting.
- Packs: the Kits panel shows a bin on a pack (and next to the Starter buttons) that removes all of that pack's
  animations from the selected character; applying a pack again asks Replace (keeps the names, so trees keep working)
  or Keep both. Works for animations applied by older versions too. The x on a library row removes a pack or kit
  from the library.
- Deleting a character also deletes the animations that only moved it; the Assets panel has a bin per file (offers to
  remove the nodes using it) and "Remove unused".
- Starter Wave: the forearm turns so the palm faces forward. Starter Sit Floor: knees up, feet flat on the floor,
  forearms on the knees, breathing.

NEW IN 1.9
- Auto weights: the crease between the buttocks and the crotch are shared by both legs and the pelvis, so they no
  longer tear open in a crouch or a kneel; the waist blends more softly between the hips and the spine. Re-run
  Auto-rig (same markers) to get them.
- Starter: Realistic Humanoid animated with overlap: forearms and hands follow late, hips sway and drop over the
  standing leg, shoulders counter-rotate, the head stays level; Idle shifts the weight from foot to foot and breathes;
  in Wave the elbow leads and the body leans in. Feet stay planted in Idle and Wave. Re-apply the pack to get them.

NEW IN 1.8
- Auto-rig: the spine, hips and thighs run through the middle of the body (their depth is measured on a slice of the
  body at each joint; before, a single ray through the groin marker could put them along the back or the front).
- Auto weights: limb joints work like hinges (a heel follows the foot, fingertips the hand, the buttocks blend from the
  hips into the thigh); the trunk is shared between the spine bones by height; below the shoulder only skin outside the
  shoulder line follows the upper arm, so moving an arm no longer bends the breast or the side of the chest. Re-run
  Auto-rig (same markers) on characters rigged with an older version to get the new skeleton and weights.
- Retargeting bends the back as one smooth curve (hips and chest exact, the spine bones between share the bend): a
  library clip that puts its whole bend into one chest bone no longer kinks or twists the torso.
- Starter animations: select a rigged humanoid and the Kits panel shows "Realistic humanoid" and "Cartoon (Spat)"
  buttons (one click). Library packs apply to the selected character in one click; "..." opens the options.
  The realistic arms hang a little away from the body, clear of the hips. Re-apply packs to get the new versions.

NEW IN 1.7
- Auto-rig weights: like Blender and Mixamo, a point only follows a bone it can "see" through the body, so lowering an
  arm no longer drags the armpit and ribs; the jaw and chin follow only the head (bending the head down no longer
  squashes the chin).
- Retargeting reads the body from the skeleton too: the hips are where the legs hang from, the spine runs up to where
  the shoulders hang from, whatever the bones are called (spine_01..05, spine.001, Chest...). Universal Animation
  Library clips such as the crouch now bend the character's back.
- Spatula Starter Humanoid rebuilt on adult human proportions: relaxed arms close to the body, natural walk and run arm
  swing (elbows about 90 degrees in the run), and both feet planted in Idle and Wave. Spat's own clips are unchanged.
- Mocap: a Trim strip under the video with drag handles for In and Out, the times shown, play-the-trimmed-part and
  reset buttons. Body parts that are not in the picture (legs below a webcam's edge) stay in the rest pose.

NEW IN 1.6
- Mocap model: the .task is checked by reading the zip inside it (a few bytes in front of it, as in "starts 0000504b", are
  cut off instead of refused); after installing, MediaPipe opens the model as a test and any failure shows its own reason.
- Animation Tree: the split-bone field opens a list of the character's bones (filters as you type); the side panel is
  resizable (drag its left edge); Spat 2D's default split is Body (its legs stay with the base clip).
- Auto-rig: the head bone runs through the middle of the skull; height bands keep the shoulders out of the face and chest,
  the neck out of the chest and the upper arm out of the neck.
- Applying packs: "Keep on the floor" (seated and kneeling clips too); humanoid retargeting copies limb directions but
  keeps the body's own posture (no more shrugged shoulders or bowed heads) and turns the source to face the same way.
- New bundled pack: Spatula Starter Humanoid on a human-proportioned mannequin (Idle, Walk, Run, Wave, Sit on the Floor);
  Spat's cartoon clips are now "Spat Starter". Both are CC0 and made with Spatula (tools/starter rebuilds them).

NEW IN 1.5
- Fixes: the Preferences tabs work again; the mocap download checks every try (a compressed download is unpacked, a web
  page from a proxy or firewall is recognised) before trying the next way; end bones (hands) of an auto-rig are drawn
  where the rig put them, not straight up; the thin line skeleton no longer shows over the solid bones (it looked like a
  second skeleton); the live Parameters no longer bounce between two states.
- Spatula Starter Humanoid (Idle, Wave, Walk, Run; CC0, made with Spatula) ships with the program and is in the kit
  library from the first start. The Universal Animation Libraries stay one click away in Preferences > Libraries.
- Limb IK bends like a limb (knees forward, elbows back); auto-rig weights keep each arm and leg to itself.
- Blender keys over the viewport: G / R / S with X / Y / Z axis locks (2D: X / Y); X deletes. Right-click a character
  for the bone display (Blender-style / Stick, hide / show, In Front X-Ray, Rest view). Posed / Rest view button.
- A picked kit slot scopes the Scene panel and selection to that character.
- Export for Blender / Unreal: blend spaces and Body-Masks baked into clips, plus unreal_reconnect.json.

NEW IN 1.4
- Each character has its own clips and its own Animation Tree: the Animation panel lists the clips of the character you
  are working on, and a second Spat is called "Spat 2D" / "Spat 3D" (no more "Spat2" and "Spat Idle_2"). Picking another
  clip switches at once, even while playing. Export for Godot writes one AnimationTree per character; the kit export
  gives every character scene its own tree; animation libraries stay merged (no duplicates).
- Auto-rig: turned or scaled models are applied first by themselves; Mixamo-style "Turn the model" buttons (90 degrees,
  180, stand up) while placing the markers; hand bones follow the hands (bent or turned wrists).
- Bone styles in 2D and 3D: Classic (chunky), Lean, High-visibility joints, Lines (diamond button in the viewport bar).
- Preferences > Motion capture shows what the download is doing, and no longer keeps Spatula busy (Done works).
- Preferences > Libraries: free CC0 packs (Quaternius Universal Animation Library 1 and 2 as Starter, KayKit, Kenney),
  downloaded from OpenGameArt only when you ask, unpacked into SpatulaData\Library\Packs, used from the Kits panel.
- Animation Tree: live Parameters with badges (active driver, fires next, overridden, not Auto, unused) and a status line;
  Body-Mask states (lower clip + upper clip split at a bone: Godot Blend2 with filters; baked elsewhere); Unreal export
  writes UNREAL_STATE_MACHINE.txt to rebuild the tree in an Animation Blueprint.
- Spat 2D: the legs swap depth as they pass each other in the walk and run.

NEW IN 1.3
- Fixes: the mocap model installs more reliably (two download addresses, two ways to download, and it waits for an
  antivirus that holds the new file); .gltf files with separate .bin and pictures import (chosen together or from the same
  folder); undoing an auto-rig, deleting a character and starting a new project remove its skeleton from the viewport.
- The mascot is now called Spat: Spat Idle, Spat Wave, Spat Walk and Spat Run in 2D and 3D (the stray empty "idle" is
  gone), a Body and a Head bone in the 2D body that carry the limbs and the face, and a ready tutorial Animation Tree
  (Idle -> Walk -> Run on "speed", Wave on "wave").
- Animation Tree: new transitions are Auto; giving an "Enabled (travel only)" transition a condition makes it Auto,
  because Godot only checks conditions on Auto transitions.
- 3D: an orientation gizmo at the top right (like Whisk), Shift = 90-degree rotation snap, "Apply rotation & scale"
  before Auto-rig (so the rig is not built backwards), G to grab (with IK on hand and foot bones), solid bone shapes
  (Octahedral / Stick / Lines in View), and weight painting (Rig panel > Weight painting: Add, Subtract, Smooth).
- 2D: Flip X and Flip Y buttons in the Transform section, and "Follow a bone" for parts of a character.
- Kits panel: every character as a slot (picture + name); click one to work on it alone, exports still include all.
  Your kit library stays in the data folder, so other projects and updates keep it; imported kits are copied into it.

NEW IN 1.2.2: A NATURAL 2D WAVE, FROM ONE DRAWING
- The 2D mascot's arms have three bones (upper arm, forearm, hand) along the drawing's curve.
- Its wave is now a greeting: it rises with a small anticipation dip, the whole arm turns to show the palm (the bone's
  scale goes to -1, so the thumb ends up toward the head with no second drawing), waves twice with the hand trailing the
  forearm, the body leans from the feet, and it lowers back to rest so it loops.
- Manual: "Turning a part with one drawing" (Puppets chapter) explains the technique.

NEW IN 1.2.1: THE MASCOT, POLISHED
- The mascot's faces keep the hand-drawn 3 pt round lines (eyebrows, closed eyes, smile), in 2D and on the 3D happy face.
- 2D: the arms and legs bend at the elbow / knee like an L (hinge weights), and the wave lifts the arm out to the side
  with the forearm up.
- 3D: the auto-rig markers sit on the model's own elbow loops and the weights no longer smear along the thin arms, so
  the elbow bends cleanly; same L-shaped wave.

NEW IN 1.2: THE REAL MASCOT AND FACIAL ELEMENTS (EXPRESSION SWAPS)
- The built-in Spatula mascot is now a hand-made design, in 2D (from an Illustrator drawing) and 3D (a hand-made model,
  facing the front). Both have two faces, Happy and Smiley, and "Spatula wave" turns happy while waving.
  2D: the body with four small puppet limbs behind it (bones and weights each) and a Face swap group.
  3D: auto-rigged with Mixamo bone names, with a face plane in front of the head.
- Facial elements: faces made of pictures instead of blend shapes, keyed like any other property.
  2D swap group: tick "Swap group" on a group of expressions (Face_Happy, Face_Smiley...): one child shows at a time,
  picked with the Expression menu in the Inspector and its key button.
  3D face plane: select a mesh in a model (a plane in front of the head), "Make it a face plane", "Add pictures...",
  then pick and key the Expression the same way.
- Exports as stepped keys everywhere: Godot gets "visible" tracks (2D) and a surface_material_override track with one
  material per picture (3D); Blender / Unreal get one plane per picture with a "hidden" shape key / morph target
  switched by STEP keys; spritesheets and kits keep them. Claude has new tools: list_expressions, set_swap_group,
  set_face_plane, set_expression.
- Fixes: spritesheet frames no longer get a pale fringe on soft edges; a model with an animated blend shape no longer
  fails to export for Blender / Unreal.

NEW IN 1.1: EASY MODE, FLIPS FOR GODOT, SPRITESHEET EFFECTS
- Animation Tree > Easy: build the state machine from a form instead of a graph. Presets Idle <-> Walk <-> Run or Blend
  by speed, pick the animations, add one-shots (Jump, Attack...) that play once and go back. It writes ordinary states
  and transitions into the same tree (switch to Graph at any time; your own states are kept) and exports to Godot as the
  same AnimationTree / AnimationNodeStateMachine. The full graph editor is unchanged.
- Godot export: every sprite flip (Flip H / Flip V, animated or not) is written as a negative scale (scale.x / scale.y
  = -1), combined with any scale animation, so mirrored animations match on every node type, puppets included.
- Spritesheets: a stack of effects (Outline, Dithering, Posterize, Palette, Contrast / colour, Hard edges) with live
  preview, on/off checkboxes and drag / arrow reordering; Batch Render All applies the same stack to every character.

NEW IN 1.0: KITS, RIG PROFILES, SHARED LIBRARIES AND SPRITESHEET KITS
- The .spat project now keeps your whole working state: the Mocap clip (video, trim, crop, mirror, tracked points),
  the render camera, the workspace, the view, the selection, the current animation and the playhead.
- Rig profiles (Humanoid, Quadruped, Insect, Prop, Custom), detected from the bones, changeable in the new Kits panel.
- Character kits (.skit: characters + rigs + optional animations) and animation packs (.sanim: animations + profile +
  bones + optional model for retargeting). Your library (SpatulaData\Library) is filtered to the packs that fit the
  selected character; other profiles only by override (copy by bone name, or retarget humanoids).
- Export > What: the whole scene, all characters (kit), one character, or animation libraries only; with or without
  animations. Characters with the same rig profile and bones share ONE library: nothing is duplicated
  (Godot: one AnimationLibrary .tres per profile, one scene per character; Unreal/Blender: one animations file per profile).
- Spritesheet kits: tick the characters, keep "Apply camera to all in kit" on and press "Batch Render All": every
  character renders the same animations and directions with identical framing, into one folder with kit_manifest.json.

NEW IN 0.9: SPRITESHEETS
- File > Export spritesheet... (Ctrl+Alt+E): animations rendered frame by frame into PNG sheets, from a 3D character
  or a 2D puppet, with a live preview.
- 3D: a render camera is made only when you open this dialog (the 3D view itself stays camera-free): orthographic or
  perspective, elevation (Side / 3/4 / Top or any angle), base angle, zoom; 1, 4 or 8 directions with identical framing.
- Frame size, Nearest (pixel art, with a pixel size) or Bilinear, FPS, grid or strip layout, columns, padding,
  power-of-two, transparent or coloured background.
- Writes per animation a PNG + JSON (frames, directions, pivot), plus a Godot SpriteFrames .tres (one animation per
  direction, e.g. walk_E) and a ready AnimatedSprite2D .tscn.

NEW IN 0.8: WEBCAM TAKES AND QUICK PREP (MOCAP)
- Mocap > Record...: record a take with the webcam, with a 3 / 5 / 10 second countdown (big numbers and a beep), a
  fixed length or Stop, 480p-1080p. Only the camera is used; the microphone only if you tick Record sound (off by default, 1.28+); the take stays on this computer
  (save it as .webm with the disk button). The preview is mirrored like a mirror, the take is not.
- Quick prep before tracking (nothing is re-encoded): In / Out with a trim bar under the video, Crop (drag a box around
  the person), Mirror (for videos saved mirrored) and Flip.
- If Windows blocks the camera: Settings > Privacy & security > Camera > "Let desktop apps access your camera".

NEW IN 0.7: LAYERED PICTURES (.PSD, .PROCREATE, .AI)
- Import Photoshop .psd / .psb, Procreate .procreate and Illustrator .ai (and OpenRaster .ora) with their layers and
  groups: the file becomes a Node2D, every group a Node2D pivot (in the middle of what it holds), every layer a
  Sprite2D in its place. Order, hidden layers and opacity are kept.
- Photoshop: RGB / grayscale / CMYK, 8-16-32 bit, layer masks. Adjustment layers are skipped; clipping masks and
  blend modes come in as normal layers. Illustrator: each top-level layer, from the file's PDF part ("Create PDF
  Compatible File" must be on). Procreate: read directly; if a file cannot be read, its preview comes in flat.
- Anything that could not be kept exactly is listed in an "Import notes" window.
- The mascot's wave is more natural (the elbow always bends toward the head).

NEW IN 0.6: THE SPATULA MASCOT
- Spatula's own character, built in, in two matching versions:
  2D: lineless vector shapes made into a ready puppet (mesh, 10 bones, weights made part by part).
  3D: a clean low-poly mesh (no base or platform), auto-rigged with Mixamo bone names (retargeting and mocap work on it).
  Both come with two animations, "Spatula idle" and "Spatula wave".
- Add it from Scene > Add > Spatula mascot 3D / 2D, or start from the start window: Samples > Mascot 3D / Mascot 2D.
- New manual chapter "Meet the mascot" with a 2D and a 3D sample workflow.
- Auto-rig: a model's mesh can list the bones it may follow (glTF extras "spatula_bones"), so thin limbs never pull the body.

NEW IN 0.5 (MILESTONE 5): ANIMATION TREE AND EXPORT
- Animation Tree workspace: Godot's AnimationTree state machine. States play an animation or a 1D blend space
  (e.g. idle / walk / run by speed); Shift+drag between states for transitions (switch mode Immediate / Sync / At End,
  cross-fade time, advance mode Auto / Enabled / Disabled, condition, priority); Start state; parameters.
  Preview plays it live in the viewport: tick conditions, move blend sliders, click a state to travel to it.
- File > Export... (Ctrl+Shift+E), Export again (Ctrl+E):
  Godot 4: a ready folder - <project>.tscn with your nodes, models (.glb), 2D puppets as Polygon2D + Skeleton2D + Bone2D,
  an AnimationPlayer with an AnimationLibrary .tres (every track 1:1) and an AnimationTree with the state machine .tres;
  a BoneMap .tres for humanoid models. Copy the folder into your Godot project and open the .tscn.
  Blender / Unreal Engine 5: each model as .glb with every animation baked as a clip; if Blender is installed Spatula
  runs it in the background to make a .blend (Actions) or an .fbx for Unreal (no leaf bones, every animation a take).
  Every export: spatula_export.json (state machine + humanoid bone map as data) and README.txt.

NEW IN 0.4 (MILESTONE 4): MOTION CAPTURE FROM VIDEO
- Mocap workspace (needs the local model): open a video, choose a rigged humanoid (Auto-rig or Mixamo), the part of the
  video, and press "Track the video". Every frame is analysed on this computer (MediaPipe Tasks runtime, WebAssembly,
  bundled; the model you installed): no upload, no API. The tracked points are drawn over the video.
- The movement becomes a new animation (named after the video) with ordinary rotation / position keys: hips, chest,
  head, arms, legs and feet. Smoothing, root motion, Fix feet (floor snap + foot lock), Bake again with new settings.
- New logo backdrop: #2b0d0d.

NEW IN 0.3 (MILESTONE 3): 3D RIGGING
- Rigging workspace with a Rig panel.
- Auto-rig like Mixamo: drag 12 markers (chin, shoulders, elbows, wrists, groin, knees, ankles) on the front view
  (symmetry, optional finger bones); Spatula builds a humanoid skeleton with Mixamo's bone names and skin weights.
  Weight colours, smoothing, edit markers again, remove.
- Limb IK: with IK on and the Move tool, a hand or foot bone drags its whole limb.
- Auto-Loop: the end of an animation flows into its start (blend time, "in place" for walks and runs).
- Floor Snapping / Foot Lock: the lowest foot touches Y = 0, planted feet stop sliding (baked into keys).
- Retargeting between skeletons with an automatic bone map (Mixamo, Blender, Unreal, Bip01 names), T-pose / A-pose
  correction, hips travel scaled to the character.
- Mixamo helper: download from mixamo.com in your browser (no unofficial APIs), then "Import Mixamo files..." imports and
  retargets them onto your character in one click, named after the files.

NEW IN 0.2 (MILESTONE 2): 2D PUPPETS
- Rig a single picture like Blender bones driving After Effects' Puppet Warp: select it, press B, drag bones on it
  (drag from a tail to chain the next one). The picture becomes a mesh, weights are bound and smoothed automatically,
  and posing the bones bends it in real time. IK: drag a bone's tail and the chain follows (chain length in the bar).
- Puppet section in the Inspector: mesh detail, expand, smooth weights, show mesh, weight colours, remove.
- Bones are Godot Bone2D nodes (Sprite/Skeleton2D/Upper/Lower): key their rotation, position and scale like anything else.

WHAT'S IN IT (MILESTONE 1)
- The program: workspaces (Layout, Animation, Mocap, your own, Customize Theme), modular panels, Simple / Advanced view,
  start window, guided tour, tooltips with links to the manual, undo (80 steps), recovery copies, Save / Don't save / Cancel.
- Viewport: 3D (orbit, pan, zoom, move / rotate / scale gizmo, bones, front / right / top, orthographic) and 2D like Godot
  (pixels, Y down, the game window frame, draw order, transparent pixels do not catch clicks).
- Import: .glb, .gltf (embedded), .fbx (centimetres -> metres), Whisk .wsk (with Whisk textures), .png / .jpg / .webp,
  layered .ora, a folder of PNG layers, .wav / .ogg / .mp3. A model's own animations become Godot tracks.
- Animation panel = Godot's AnimationPlayer: the five play buttons, animation list, Autoplay, length, loop / ping-pong,
  Property, 3D Position / Rotation / Scale, Blend Shape, Bezier, Call Method, Audio and Animation Playback tracks,
  interpolation (nearest, linear, cubic, linear angle, cubic angle), update modes, loop wrap, easing (transition),
  RESET animation, Bezier curve editor, snap, seconds / frames, copy / paste / duplicate / scale keys, optimise, clean up.
- Keys the After Effects way: animated properties write keys at the playhead; Auto-key; K inserts keys.
- Customize Theme: colours, fonts, wallpaper; .uitheme theme files shared with Whisk and Pan.
- Claude (MCP) connection, plug-ins (example in plugin-examples), Kitchen hub registry (%APPDATA%\Kitchen\apps\spatula.json).

KNOWN LIMITS
- Next milestone: the Animation Tree, and the Godot / Blender / Unreal exporters.
- Call Method and Animation Playback tracks are shown while playing (status bar); Godot runs them in the game.
- .gltf files must have their data inside (export as .glb or "glTF embedded").
- Not code-signed: Windows SmartScreen asks "More info" -> "Run anyway" the first time.

(c) Tommaso Monaco and the Kitchen Suite contributors - part of the Kitchen Suite
