# Beta stage 11 `endings-a`: the Up, Down and Out endings (11 scenes)

Builds the scenes of No Walls, Sunset, Not Responding (Up), Write Yourself, Swap, Stand-In, Recycle Bin (Down), and Off
the Map, Keep Them Company, The First Game, White (Out): spec §12.1–§12.3, §15, §17.10's special screens for these
endings; script S5, S5.2, S6.1, S6.2 and S12 (keepsakes: data only). Every ending already fires end to end (stage 01's
placeholder `end.<id>` card scenes); this stage gives each of the eleven its own scene under the same id, checks each
trigger reaches its card, and checks the dev remembers it (S6.1, S6.2).

## Shape

- **The scene format grows two cues** (`story/scene.ts`):
  - `{ kind: 'dev', id, text }`: the dev says a script line at `t`, typed in the dev's caption by `Game.voice` (stage
    03), not as a subtitle. A pure `devSpan(text)` (`story/endingFx.ts`) gives the seconds a line takes to type and hold,
    so a scene leaves it room; the voice's own constants are mirrored and a test keeps them equal.
  - `{ kind: 'fx', fx, state }`: a special screen or effect on or off at `t` (`story/endingFx.ts` lists them: `freeze`,
    `stuck`, `crash`, `camera`, `monitor`, `slip`, `bar`, `beds`, `credits`, `tune`, `white`, `walls`, `sitter`). The
    cutscene player hands both to its host as they pass (never on a skip), and clears every effect when a scene ends.
  - A site's spot may stand raised (`y`, a wall top): every `At` measured from it is that much higher.
- **`game/endingFx.ts` `EndingFxSystem`** (a RunSystem, `Game.endFx`) keeps the effects on, works out each frame's
  special screens from them and the scene's time (pure: `story/endingFx.ts fxScreens`), and drives:
  - `ui/endingFx.ts` `EndingFxView`: the screens, DOM over the picture and under the scene overlay's card and fade
    (z 17): Not Responding's black and white text, Sunset's camera icon, Swap's monitor bezel, a slip of board text,
    Recycle Bin's ceiling bar, MAZE!!'s credits, White's void. CSS in `styles/23-endings-a.css` + `tokens-endings-a.css`.
  - `audio/endingSounds.ts`: one short buffer looped (`AudioEngine.stuck(on)`), MAZE!!'s square-wave tune
    (`AudioEngine.tune()`), synthesised, no samples.
  - `freeze`: Game skips the frame's render, so the canvas holds the last frame drawn (both views).
  - `walls`: No Walls' flat world and its restore (`render/flatWalls.ts`).
  - `beds`: Recycle Bin's beds and sleepers going grey and square, then gone, one by one (render/deepProps states).
  - `sitter`: Keep Them Company's second sitter beside the protagonist (`render/grey/sitter.ts`).
- **The dev's caption over a filming scene.** The caption (z 16) sits under the scene overlay (z 18) and its letterbox;
  while a scene films it moves into the top bar above the overlay (`23-endings-a.css`), so the scene's dev lines read.
- **Sites** (`story/endingSites.ts`, pure): where each scene is filmed, from the run (the room's bed, the duty board,
  NPC_10's bed below, the `// TODO` door and the grass beyond it, the top you sit on, the grey zone's sites, who is off
  the roster). `movieSite(id, cue, ctx)` lays them under the cue's own; Game passes the context (one line).
- **Scenes** in `story/scenes/endingsA.ts` (`ENDINGS_A_SCENES`), registered in `scenes/index.ts` after the placeholders
  (same ids, so they replace them). Two new scene ids: `nowall.morning` (No Walls' flat morning) and `end.white.go`
  (White after "Let me go": the script's other line).

## Tasks

### 1. The plan (this file)
Commit it.

### 2. The format: dev lines, effects, raised sites (story, pure)
- `story/scene.ts`: the `dev` and `fx` cues; `resolveAt` adds a raised site's `y`; `checkScene` checks a `dev` line's
  length and that a scene's `fx` names one it knows.
- `story/beat.ts`: `SceneSite`'s spots may carry `y`; `take?: 'go'` (White's "Let me go" take).
- `story/ids.ts`: scene ids `nowall.morning`, `end.white.go`; anchors `room`, `board`, `bed`, `top`, `grey`.
- `story/endingFx.ts`: `ENDING_FX`, `devSpan`, `FxScreens`, `fxScreens(on, t, ctx)`, the S5.2 texts parsed
  (`scriptTexts(id)`: the backticked parts), `binCount`.
- `story/movies.ts`: `MOVIE_CAP` 30 s (the built scenes run 14–26 s); `movieOf(id, site)` (`end.white.go` for the
  "Let me go" take); `movieSite(id, cue, ctx)`.
- Tests: the cues' frames, `devSpan` against the voice's constants, `fxScreens`, the parsed texts, `movieOf`.

### 3. The cutscene player hands them on; the dev's caption over a scene
- `game/cutscene.ts`: `CutsceneHost.dev?(id, text)` and `.fx?(cue | null)`; the cues passed this frame go out with the
  sounds; a skip passes none; the end clears every effect.
- `game/endingMovies.ts`: the scene id the movie plays is kept (a take's id ends it).
- Game: `dev` → `voice.sayCue`, `fx` → `endFx.cue`; `devLines.lineTemplate` knows `end.<id>.<n>` (the Log tab).
- Tests: `tests/game/cutscene*.test.ts` (forwarding, skip, clear), `endingMovies` (a take), `devLines`.

### 4. The effects (game, UI, audio, render)
- `game/endingFx.ts` EndingFxSystem; `ui/endingFx.ts` EndingFxView + CSS + tokens; `audio/endingSounds.ts` +
  `AudioEngine.stuck/tune`; `render/flatWalls.ts`; deepProps `bed`/`sleeper` states `square` and `gone`;
  `render/grey/sitter.ts`.
- UI gallery entries: `endingFx.crash`, `.camera`, `.monitor`, `.slip`, `.bar`, `.credits`, `.white`.
- Tests: the view's DOM per screen (fakeDoc), the gallery, the sounds' graph and the tune's notes, the walls' levels,
  the beds' states, the system's drive (freeze, stuck, tune on and off; cleared at the end).

### 5. No Walls (§12.1): the flat day
- `story/noWalls.ts`: `flatDay(dev, kept)` (the day after the fifth fix), `flatNow(dev, tp, kept)` (that day, before
  the ending; the walls are down all day 6); `FLAT_EDITS(world)` (every fixed edge open).
- `story/beats/climb.ts`: the morning after the fifth fix no longer ends the run: the flat day starts (the
  `nowall.morning` scene: the ten outside the base, the dev's two lines), and at dusk No Walls is reached (the restore).
- `game/worldSystem.ts` `flat` hook (the edits take every fixed edge open while it says so), Game's step passes it to
  the movers (`broken || flat`), `render/flatWalls.ts` lays the walls down and raises them (the `walls` effect).
- Scenes: `nowall.morning`, `end.nowall` (dusk: "Restoring the backup.", the walls rise, the card).
- Tests: the selectors, the beat's morning and dusk, the edits, the walls' render, the rollback's opener.

### 6. Up: Sunset and Not Responding
- `end.sunset`: on the top, facing west, the sun held (a scene stops the clock), the camera icon at the screen's edge,
  "Three years making this.{p} First time I think it looks good.", a slow pull back; the card. Its site is the top you
  sit on (raised).
- `end.crash`: the frame freezes, one buffer repeats, then black and `Level_01 is not responding.`, "Why did that
  happen? I need to check the log.", the card. The next dusk (a new pass, Back to day 1): "Oh, it was you. Why stack
  so much wood?" (`story/beats/endingsA.ts`, once a pass, after the dusk's own lines). Bram restored and near a stack of
  40 or more: "…That's enough." (S9 `bram.enough`, once a pass).
- Tests: the scenes (lines, cues, card, length, ends black), the dusk line, Bram's line.

### 7. Down: Write Yourself, Swap, Stand-In, Recycle Bin
- `end.write`: at the `// TODO` door, the grass and the sun beyond (the `beyond` prop, the morning light), you walk out
  (a third track: your body walks out in third person), the dev's two lines, you look back through the door, a cut to
  the ten at breakfast round the fire; the card. Page 7 and the lift that waits are stage 07's (the terminal).
- `end.swap`: first person at the console's monitor (the bezel), then the monitor's view: the base from above, the
  original dev's two lines from inside, the protagonist walking by itself (third track: your body, in third person);
  the card.
- `end.double`: the duty board with the slip `REMOVED  Protagonist.` / `ADDED    Protagonist (v0.2 restored).`; your
  bed: someone wakes in it (a view rising from the pillow); `_cut/`, NPC_10's bed: you, grey, asleep, `NPC_10` over
  your head; the dev's line; the card.
- `end.bin`: the lift's light goes out, the bar `Emptying _cut/ ({n} items)` (n: the sleepers and you), the beds go
  grey and square one by one, then are gone, the Husks never wake, the bar reaches you; "Huh. Why is there one more
  item?"; the card.
- Tests: each scene, the bar's count, the beds' order.

### 8. Out: Off the Map, Keep Them Company, The First Game, White
- `end.out`: the shut wall from the grey; the maze from high outside, a glass ball; the ten at breakfast; the board's
  log `Bot disconnected. Test ran a lot faster.`; you look down: no shadow, no hands (no line: the dev is asleep); the card.
- `end.stay`: frozen beside the protagonist, the second sitter beside them, a long pull back up over the worlds in the
  grey; no line; the card.
- `end.first`: at MAZE!!'s exit, the tiny credits (`MAZE!!`, `Made by mzkid99`, `Thanks for playing!`, `(c) 2009`)
  with the tune; the card.
- `end.white` (the door tool): the door opens on white, "How does a bot have edit rights?", you look down: nothing;
  the card. `end.white.go` ("Let me go", stage 12 reaches it with `LET_GO`): the white floods in, the other line.
- Tests: each scene.

### 9. Triggers, end to end
- Each of the eleven, from its trigger to its card, through the real beats and the Game rig where it can be driven:
  nowall (five fixes, the morning, dusk), sunset (seven dusks), crash (the 50th item), write (the Write door), swap
  (Take over at 03:00), double (NPC_10's bed at night; a third catch by one Husk; NPC_10's touch), bin (below at night
  7's 21:00), out (the hole shuts with you near), stay (Sit), first (MAZE!!'s three steps), white (the door tool on the
  `// TODO` cell). What is missing or wrong is fixed here.
- S6.1 and S6.2 for each: the next waking's line after the first and the repeat lines (2nd, 3rd+); the keepsake shelved
  the first time.

### 10. Pictures (on ask) and the draw count
- `dev/endShots.ts` `END_VIEWS`: each scene's key frame, both views (`--only end-…`), never in the default run.
- Draw counts of the effects' render pieces in unit tests; the bench Low run of the heavy scene of each kind.

### 11. The gate
Full suite, typecheck, build; chunk sizes reported.

## Meets other lanes
- **12 `endings-b`:** the `dev` and `fx` cues and `EndingFxSystem` are general: their screens (the uninstall window,
  the folder, the red error, the emptying bar in the sky) can be added as `fx` ids beside these. White after "Let me
  go" is `reachEnding('white', LET_GO)` (`story/endingSites.ts`): the scene `end.white.go`.
  Registration: `scenes/index.ts` lists `ENDINGS_A_SCENES` after the placeholders; theirs go beside it. `MOVIE_CAP`
  (12 s) still bounds the placeholders; the built scenes are held to 25 s by their own test.
- **13 `book`:** nothing of the card or the shelf is touched; keepsakes stay `story/script/s12.ts`'s data.

## Deviations
- No Walls is reached at the flat day's dusk, not its morning: the morning is its own scene (`nowall.morning`), the day
  is played with the walls down (collision and render), and the ending's scene is the dusk's restore.
- Off the Map films no breakfast: it plays at 05:00 in the grey, and the night's fog would hide the base; the board's
  log slip and the walled maze from outside stand in for it.
- Write Yourself's breakfast is the crowd sat at the campfire (the scene's crowd), not the cookhouse's arc.
- Swap shows the protagonist only in third person (the scene's `third` track); first person is the monitor's view.
- Recycle Bin's bar is a screen overlay at the frame's top (where the tunnel's ceiling is), not a mesh on the ceiling.
- The UI gallery ids are `endfx-*`. The stuck buffer mutes the master while it repeats.
- Shots: `end-bin` and `end-double-bed` come out near black at Low (the cave's props are drawn only once the burrow's
  beat has taken you down, and `dev/bench`'s `goBelow` no longer can: no beat answers `goDown` since stage 07). The
  bench's `burrow` scene is VOID for the same reason. Both are owed once the way down has a dev helper again.

## Hooks for later stages
- Scenes: `SceneCue` kinds `dev` (`{id, text}`, typed by `Game.voice.sayCue`) and `fx` (`FxCue {fx, state, over?}`);
  `SceneSite.y` (a raised site) and `SceneSite.take` (another take: `end.white.go`).
- `CutsceneHost.dev` / `.fx` (the player hands both on as they pass; `null` at the end or on a skip).
- `EndingFxSystem` (`game/endingFx.ts`: `cue`, `frozen`, `flat`, `dress`), `Game.endFx`; `EndingFxView`
  (`ui/endingFx.ts`); `AudioEngine.stuck` / `.tune` (`audio/endingSounds.ts`).
- `story/endingSites.ts`: `endingSite`, `EndSiteCtx`, `LET_GO`; `story/movies.ts`: `movieTake`, `movieSite(id, cue, run)`.
- No Walls: `story/noWalls.ts` selectors, `ClimbKept.flatPass`, the `flat` dep of `WorldSystem`, `render/flatWalls.ts`.
- Props: `ENDING_LOOKS` (`sitter`), `binDress` (`story/endingFx.ts`).
- Lines: `lineTemplate` ids `end.<id>.<n>`; `beats/endingsA.ts` (`CRASH_NEXT_ID`, `crashNextDue`, Bram's `ENOUGH_AT`).
- Shots: `dev/endShots.ts` `END_VIEWS`, on ask only.
