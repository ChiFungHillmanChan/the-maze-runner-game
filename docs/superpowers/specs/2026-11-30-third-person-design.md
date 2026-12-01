# Third-person view and the start pick: design

Date: 2026-11-30. Status: direction given by the owner in conversation, and the owner opted out of further questions ("thats it"). Lines marked *(my call)* are the builder's choices, made in the owner's place.

## Intent

Some players don't like first person. Third person lets them see themselves: "just a different view and see itself". The owner compared five views from the same spot in the maze and picked **view 2, behind and above**, as "the best and standard". At the start of every game the player picks **man or woman** and **first or third person**, "so that it also works on video (cage coming up)": the opening scene shows the body they picked.

## Goals

1. **The start pick.** New Game shows one card before the opening scene. It asks Man or Woman, and Third person or First person, with Third pre-selected. Continuing a save that has no body asks for the body once, with the view choice beside it.
2. **Third person is the standard.** `Settings.view` defaults to `'third'`, and Settings → Game can switch it. A switch applies on the next frame. First person behaves exactly as it does today.
3. **View 2, the chase camera.** These numbers come from the preview the owner picked:
   - **Back:** the camera sits 3.2 m behind the player, measured flat.
   - **Height:** it sits on a line 13° down through a pivot over the player, 0.9 m above the head top (1.75 m) at full arm. So the camera is 2.65 m up, and the pivot is 2.65 − 3.2·tan 13° ≈ 1.91 m up.
   - **Aim:** it looks at the pivot.
   - **Crouching:** a crouch lowers the pivot by as much as the first-person eye drops.
   - **Pitch:** the mouse pitch swings the camera up and down around the pivot. The camera's down-angle is 13° minus the player's pitch, clamped to −10°…+65°. *(my call)*
   - **Narrow screens:** on a screen narrower than 16:9, a third-person talk frame and a frame of a scene's own third track (the trailer, the arrival) open their vertical fov to keep a 16:9 frame's width: 2·atan(tan(fov/2)·(16/9)/aspect), the tangent opened 1.5 times at most. Only the fov changes, so the walls measured from that place still hold. The plain chase, every first-person frame and a scene filmed as written (goal 11) keep their own fov. *(my call, R26; R29)*
4. **Your body.**
   - **Bodies:** Man is `Casual_Male` and Woman is `Casual_Female`. Both wear the player palette, which no one in the cast wears: skin `0xc89a72`, hair `0x2a1a10`, shirt `0x4e6070`, trousers `0x3e3a34`, accent `0x3a2a1e`, iris `0x3a2414`. *(my call: the preview's palette)*
   - **Dress:** the body is dressed as near people are, with the attire layers and the face layer.
   - **Motions:** the legs keep pace with the ground. The body's speed is how far it really moved over the ground since the last frame, over that frame's time, so walking into a wall stands, and a scene's "you" walks as fast as the scene moves it. Crouched, it plays crouchWalk, held still under 0.3 m/s. Standing, under 0.3 m/s it plays idle; otherwise it plays walk or jog, whichever needs the rate nearer 1. The two part at 1.61 m/s, the geometric mean of their natural speeds. A walk goes up to jog only past 1.69 m/s, and a jog drops back to walk only under 1.53 m/s, so a speed at the line does not flicker. A clip plays at the speed ÷ its natural speed, clamped to 0.5–2.2. The natural speeds are measured on the kit with the people's proportions on, and a test pins them: walk 1.03 m/s, jog 2.53 m/s, crouchWalk 1.02 m/s. These are the mean of the two bodies, which are within 5% of each other. So walking (4 m/s) jogs at 1.58×, a crouch (1.8 m/s) steps at 1.76×, and a slow 1.2 m/s step walks at 1.17×; the planted foot slides by under 0.1 m/s at each. A sprint (7 m/s) jogs at the 2.2× clamp, and the foot slides by 1.3–1.6 m/s. *(my call, R18)* A change of clip plays only once it has been picked two frames running. So a jump in where you are put, such as a scene's cut, its start off your spot, the hand-back or a reload, reads as one frame of speed and plays no step, and neither does one long frame. A real start or stop plays one frame later. *(my call, R23)*
   - **Shadow:** it casts a shadow on High, by the same rule as people.
   - **While it loads:** third person places the chase from the run's first frame, and your body appears once it is in (your figure built and the people's compile settled or past its deadline). A scene with a third track (the trailer, the arrival) waits for it, so the opening's black holds meanwhile; a scene filmed as written (goal 11) shows no body and starts at once. *(R29)* A frame is drawn first person only if the people's kit failed, or came without your body, or its compile deadline passed with no body; a body landing later brings third person back. *(my call, R27)*
5. **Facing.**
   - **Walking:** the body turns to face the way it walks, at up to 12 rad/s. *(my call)*
   - **Standing:** it eases to the camera's facing, so the mouse turns "you and the camera together".
   - **Rules unchanged:** the player's `yaw` stays the camera's facing, so interaction, the scream, the guide arrow, the minimap and the Husks' sight are all unchanged. The body's facing is drawn only.
6. **The mouse.**
   - **No button, or left held:** turns you and the camera together, as today.
   - **Right held:** you stop, and movement input is ignored. The camera orbits round the pivot (yaw unlimited, pitch within the clamp above), so you can see your face.
   - **Right released:** the orbit eases back to behind you in 0.35 s.
   - **Context menu:** the browser's context menu is suppressed during play.
   - **Touch:** looks as today and has no orbit. *(my call)*
7. **Walls.**
   - **The cut:** the arm from the pivot to the camera is cut where it meets a wall, door or prop, including moving ones (the `WallBox` boxes along the arm), and the camera stays 0.3 m clear.
   - **Corners:** a line behind you that passes only through a box's 0.3 m margin and comes out again does not cut the arm. It cuts where it meets the box itself, or where it ends inside the margin. So sliding off a corner keeps the chase. *(my call, the corner rule)*
   - **Trunks and posts:** a box no more than 0.8 m across on both sides does not cut the arm where the line crosses it. The camera never ends inside one grown by 0.3 m: where it would, it stops just short, at once as for walls, and an arm easing out passes it in one step when the cut leaves room beyond. A trunk right at your back can then stand between the camera and your body. *(my call, R28)*
   - **Easing:** the camera comes in at once and eases back out at no more than 4 m/s.
   - **Never in a margin:** wherever the camera is finally placed (after the ease out, after another box's cut, in a talk, in the hand-back blend and the ease into a scene, both of which start within the walls queried round you: 3.28 m of you at most, R30), it stands at least 0.3 m from every wall, door, prop and moving wall, thin or not. Where the ease would leave it inside a margin its line only passes through, it goes on past the margin in one step, or stops short of it when the cut leaves no room past. A blend frame that would stand in a margin ends the blend there. You standing inside the square of a wall end's margin keeps that margin too: with no room past it, the frame is first person. *(my call, re-review A)*
   - **Shortest arm:** 0.5 m. An arm that would be shorter is not clamped to 0.5 m: that frame is drawn in first person, the body hidden. *(my call, R1)* That is play's rule (the chase and a talk): a scene's frame is never cut so, since one filmed as written is first person's frame already and a third track's camera is drawn as made. *(R29)* Below 0.7 m the body is hidden too, because the camera is inside your head. *(my call)*
   - **People:** the arm is not cut by people. A frame drawn from the chase camera (play, a talk's two-shot, a scene's third camera, an ease into or out of a scene) leaves out anyone whose axis the camera stands within 0.6 m of, flat, and no more than 0.3 m above their head top: 1.75 m standing, 1.55 m sitting, 0.49 m lying, by the motion they play. Their figure and face are not drawn, so neither is their name tag, which shows only over a figure drawn. They are drawn again the frame the camera is clear. First person draws people exactly as before, even when you stand inside one. *(my call, R19)*
   - **Foliage:** boughs never cut the arm (only trunks are boxes). In a frame drawn third person, the trees' needle and leaf cards nearer the camera than the frame's subject plus 0.4 m fade out over the metre before that (`CONFIG.CHASE.see`), as third-person cameras do; the camera's place does not change for them. The subject is your head's pivot for the chase, the orbit and the blends into and out of a scene; the farther of the two heads for a talk's two-shot; your figure's head for a scene's third track. Their shadows stay: the shadow pass draws its own depth. Bark, grass, ivy and people never fade, and a frame drawn first person fades nothing. *(my call, R32)*
8. **The lantern.**
   - **Third person:** it hangs at your right hand: 0.25 m right of the body, 1.0 m up and 0.15 m ahead, by the body's facing. *(my call)*
   - **First person:** it stays on the camera.
   - **Always lit:** it is always in the scene, so the light count never changes.
9. **Talking in third person.**
   - **Framing:** a two-shot from the side. The camera stands 2.0 m from the midpoint between you and the partner, at eye height. It is 55° off the line through you both, on the side behind you, and it looks at the midpoint 1.2 m up. 55° is the smallest multiple of 5° at which the sight line to the partner's eyes clears your real head by 0.1 m, on either side, for both bodies, at every talk distance. *(my call, revised R16)*
   - **Side:** your right first. If walls stand in the way, or anything stands on the camera's flat line to your head or to the partner's (no margin; trunks and posts count here), your left. If both are blocked, the talk is drawn in first person. *(my call, revised R16)*
   - **Pitch:** `meetEyes` takes its pitch from the eye height, not the camera's y.
10. **Hiding in the vines.** While you are hidden, the view goes to first person and the body is hidden. It comes back when you leave. *(my call)*
11. **Scenes in third person** (the "video"). *(my call, R29: this replaces the first default, which stood you at each key's ground point and pushed the camera back)*
    - **Filmed as written:** a scene with no third track of its own is filmed in third person as it was authored, the frame first person draws: its own camera, no body, the lantern on the camera, the eye height, the people as first person draws them (no R19), the fov as written. Every third-person-only rule is off for those frames. Only the way in and the way out are third person's.
    - **The way in:** entered from third-person play, a scene whose first camera stands within 1.0 m of your eye (`CONFIG.CHASE.sceneNear`) is eased into: the camera blends from the chase you had to the scene's own over 0.6 s (`sceneBlend`), on the scene's real seconds. One that opens on a cut-away (its first camera further off), on a full fade's black, under the black before a New Game's first scene (R15), or behind another scene in the black between them (R25), is cut to.
    - **The way out:** the chase blends from the scene's last camera over 0.6 s, but only from a camera near you: for a scene filmed as written, within 1.0 m of your eye (`sceneNear`, as on the way in); for one with a third track, within the chase's full arm (3.28 m) of your head's pivot (the arrival's last key, the talk's two-shot, is 1.65 m off). A last camera further off (`finalStart`, which ends at a gate across the base and leaves you where you stood), a skipped scene, or one last drawn in first person hands back with a plain cut. *(my call, R8; R30)*
    - **Never a turn:** either ease also needs the two cameras to look within 45° of each other (`CONFIG.CHASE.sceneTurn`), each from its place to its look point: an ease is a push in or a pull out, never a turn. So `finalStart`, whose first camera stands at your eye but looks back at the gate, is cut to when you face away from it, and a scene whose last camera at your eye looks behind you hands back with a cut. A tilt counts: a level first camera is 13° off the chase standing level, past 45° when you look down more than 32°. Within the bound the blend cannot swing the look through the camera: each frame's look lies between the two ends'. The one exception is a scene a talk may follow (`Beat.talksOnEnd`: Rook after the arrival and the council, Ivo after `rescueFound`): the talk opens on the step after and ends the blend at its first frame, which is the scene's last camera to within a 400th of the way, so the arrival's last key, the talk's framing 53° off the chase, hands straight on to the talk. A pause landing on that seam holds the kept frame until play steps again, and if no talk has opened by that step, it cuts then. *(my call, R33; re-review 3)*
    - **Your body in those blends:** drawn only while the camera is at least `bodyArm` (0.7 m) from your head's pivot, so never a frame from inside your head, on the way in or out. It stands where you are, faces as you face, and its legs keep pace with how you move (goal 4), so nothing pops when it appears.
    - **Scenes with a third track:** only these show you. Their hand-made keys place both you and the camera; the camera is drawn as made, not cut by walls.
      - **`trailer` (the cage coming up):** the camera is above and behind you in the cage, looking down at you as the cage rises to the light.
      - **`arrival`:** the chase camera follows behind you as you step out.
      - Your legs keep pace with how fast the track moves you (goal 4) *(revised R18)*.
    - **A New Game's start:** each frame is black, as the trailer's own opening fade draws it, from the run's first frame until the trailer starts, in both views. Nothing opens under that black. *(my call, R15, R17)*
    - **Back to back:** when a scene ends and another is due at once (one already waiting, or one the story cues as the first ends, as the arrival after the trailer), each frame until it starts is that same black, in both views. A pause on the frames between (an Esc skip's lost pointer lock) keeps the black under the pause menu; if no scene comes after all, the first step of play ends it. A lone scene hands back as above. *(my call, R25; re-review B)*
    - **The HUD:** while a scene films, the play HUD is hidden in both views: the crosshair, the compass, the top stacks, the prompts, the bottom stack and the toast. A say line in play keeps it. *(my call, R24)*
    - **First person:** scenes stay exactly as today.

## Non-goals

- New animations: no strafe, backpedal or climb.
- Choosing an appearance beyond man or woman.
- Orbiting on touch.
- The MakeHuman people. They were dropped on 2026-11-30, and the original people stay.

## Constraints

- **Public repo:** no local paths, usernames or keys in commits. Main auto-deploys to Cloudflare, so merge only green work, only when the owner says so. Work on `feat/third-person` and open a PR.
- **First person unchanged:** with `view: 'first'`, every frame must be exactly as today. The existing first-person and scene tests must stay green unchanged. Two later changes apply to both views: the HUD hidden while a scene films (R24), and the black between two scenes back to back (R25).
- **Frame cost:** the camera rig and the body allocate nothing per frame.
- **Auto's graphics probe** (`src/render/gfx/probe.ts`) belongs to the graphics session. That session says the probe should draw a third-person frame, and it will make that change itself once this lands. The change is not in this plan.
- **Coordination:** the graphics session also owns `src/main.ts` enterRun, `src/ui/graphicsFlow.ts` and the graphics card. The pick goes between `title.newGame` and `flow.firstStart`/`enterRun`, so tell that session before touching those files.

## Where it lands (from a read of main at 9f11d23)

- **Settings:**
  - `src/core/save.ts:97` `Settings`, with defaults at `CONFIG.SETTINGS` (`src/config.ts:376`). New fields need no version bump: add one to the interface, `defaultSettings`, `loadSettings` and the object in `saveSettings`.
  - The panel is `SettingsPanel`, Game pane (`src/ui/menus.ts:582`, `:634-652`).
  - `Game` reads `opts.settings` live.
- **Save:**
  - `SaveData` v4 (`save.ts:46`) gets an optional `body?: 'man' | 'woman'`. The precedent is the optional `story?`, which needed no bump.
  - Validate it in `readSave` (`save.ts:187`), and set it in `startSave` (`src/game/runFlow.ts:179`), which needs a new parameter.
  - Copy it through `dawnSave` (`runFlow.ts:191`), `finalSave` (`:210`), `Game.ts:801` and `deathSave` (`save.ts:292`), or it is lost at the first dawn.
- **The flow:**
  - `TitleScreen` New Game (`menus.ts:281`) → `main.ts:211` → `flow.firstStart` (`graphicsFlow.ts:274`) → `enterRun` (`main.ts:244`) → `startRun`/`buildRun`/`new Game`.
  - The card to imitate is `GraphicsCard` (`src/ui/graphicsCard.ts:64`), on `Layer` (`menus.ts:229`), with styles in `src/ui/styles/06-menus.css` and the look-A tokens.
  - The opening scene plays on the first step of play (`openingBeat`).
- **Per frame:**
  - `Game.update` (`Game.ts:621`): `input.poll`, then `stepPlayer`, then `night.holdView`.
  - `Game.draw` (`:975`): the cutscene `shot`, then `placeCamera` or `placeEye` (`:1013-1020`), then `followShadow(p.x, p.z)`.
  - The mouse is pointer-lock `movementX/Y` in `src/game/input.ts`. Touch is `FingerTracker` in `src/game/touch.ts`.
- **Collision:**
  - `WallBox` (`src/core/wallBoxes.ts:9`) is a 2-D axis-aligned box.
  - `BoxSource(x, z)` gives the boxes of the 3×3 cells around a point, plus props, with moving pieces at their current pose.
  - There is no segment query yet. `segmentHitsBox` in `src/ui/nameTags.ts:32` is a slab test to reuse or share.
- **The lantern:** a child of the camera at `LANTERN_AT` (`src/render/scene.ts:183`, `:366-374`).
- **People:**
  - Today's figures are built in `PeopleView.setKit` (`src/render/people.ts:242`) with `makePerson`, `dressPerson`, `AnimationMixer`, `applyProportions` and the `FaceLayer`. They are moved in `update` (`:334`), with a `setMotion` crossfade of 0.25 s.
  - `figureYaw` is in `characters.ts:388`. Shadows follow `tierCasts`.
  - There is no "one more figure" API yet. A `PlayerFigure` is new.
- **Talking:** `meetEyes`/`easeLook` are at `src/game/people.ts:316-336`. They read the camera's world y. Pause reason `'talk'`.
- **Hiding:** `holdView` (`src/game/nightFlow.ts:361`).
- **Scenes:**
  - `CutscenePlayer.advance` (`src/game/cutscene.ts:214`) gives a `SceneFrame` with `cam`. `finish()` (`:341`) hands the player back.
  - Validation needs the last key within `CONFIG.SCENES.endEye` of the eye (`src/story/scene.ts:~495`).
  - `trailer` and `arrival` are in `src/story/scenes/opening.ts:64`, `:114`.
  - `Scene.cast` takes `NpcId`s only, so "you" is new.
- **First-person assumptions that are fine from a chase camera:**
  - `tellEye`, near detail, fog and people culling all key off the camera;
  - the trail and the HUD prompts key off the player.
  - Check the near-detail reach with the camera 3.2 m out.
