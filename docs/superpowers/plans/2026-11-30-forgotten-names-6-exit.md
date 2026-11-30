# The Maze of Forgotten Names, stage 6: the sealed zone, the box and the exit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chapters 3 and 4 run to the new exit.
- **The six pages are your own.** They are in your hand, written on the road you came in by. Dace and Wren took two of them out of your coat the day the base found you. The whisperers' mission ends with an outcome, `trust` or `confront`.
- **The root wall.** Ewan makes a firebrand. Grey root walls grow on a few walls by the sealed zone. Burning the one over the sealed door opens it. Burning a wrong one is ending 15, and after that Wren points out the right one.
- **The box.** It is set the day you pass the trial: the five wayfinders key one letter each, and Mara turns away to key hers. Once the exit is found, the wayfinders open it, and Mara tells you the rule of twenty.
- **The council.** Rook's council picks tomorrow night. At dusk on that night everyone follows you to the exit door.
- **The exit.** The door opens. Your twenty Husks rise on the grass beyond, each in its person's rag, and you hold a gun with twenty bullets. You aim by mouse or by touch. A hit frees that Husk's person, who walks out. A miss loses a bullet. A shot person is cut away, never shown. Endings 1, 2, 3, 4 and 8 fall out of the count.
- **The retry.** An exit ending's retry starts from the dawn before the exit. No dusk save is written any more.
- **Nobody dies on the way.** The old final run's death goes. A death happens only at the exit, or on stage 7's stolen-gun line.

**Architecture:**
- **Pure, in `src/story`:**
  - `rootWalls.ts`: where the root walls grow, and each one as a stage 8 `Breakable`.
  - `box.ts`: the box's place and its passwords.
  - `gun.ts`: aiming and hitting.
  - `exitStand.ts`: the stand's layout, the tally of shots, the arithmetic and the roll call.
  - **The beats:**
    - `beats/roots.ts`;
    - `beats/box.ts`;
    - `beats/council.ts`;
    - `beats/exit.ts`, which replaces `beats/final.ts`;
    - `beats/fire.ts` is re-cut to the brand alone.
- **The run, in `src/game`:**
  - The stand's look-only step, the `fire` input, and the touch controls' `aim` set.
  - The story's new cues, routed by `StorySystem`: `ignite`, `husks`, `huskDown` and `cut`.
  - `Game.ts` wires them.
- **Render:**
  - The `roots` and `box` story props.
  - `NightFlow.standAll`, which stands twenty Husks at once.
  - A flat landing beyond the exit door.
  - The `shot` sound.

**Tech Stack:** TypeScript, Vite, vitest and Three.js 0.187, with no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections:
- 8 and 8.1 (the gun, the box, the password, and the exit's arithmetic);
- 9.1 (the beats kept and changed);
- 9.2 chapters 3–4;
- 9.3 (Arlo comes after the root wall) and 9.5 (Wren's hint);
- 10.1 (the exit retry) and 10.3 (endings 1, 2, 3, 4, 8 and 15);
- 10.6 (a shot person is never shown);
- 5.4 (your pages are your own);
- 15 (an open core door counts as the root wall burned; the whisperers' flags pick the outcome);
- 17 (the arithmetic is tested for each exit ending).

Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`. This stage builds on what came before:
- **Stage 1:** `endingActions` and the exit retry.
- **Stage 2:** the graph, the board, `chapterSave` and `trustLow`.
- **Stage 3:** `arrived`, `barredCells`, and the story-triggered ending path, `reachEnding`.
- **Stage 4:** `HUSK_OWNERS`, `huskOf`, `ownerOf`, `HUSK_LOOKS` and `NightFlow.stand`.
- **Stage 5:** `StoryCtx.book`, and the six pages left to this stage (its Decision 15).
- **Stage 8:** `Breakable`, `BREAK_RULES`, `burntFlag`, `BreakSystem.ignite` and `BURN_SECONDS`.

**Branch:** `feat/forgotten-names`, the master plan's one branch. Nothing is pushed until the master plan's end; never push to `main`.

**Hot files this stage touches:**
- `src/story/missions.ts`: Task 1 only. It re-cuts the chapter 3–4 rows, adds the `box` row, and adds the optional `bookHint` field.
- `src/game/Game.ts`: two tasks, never at the same time.
  - Task 1 follows the types: `writeFinal` and `finalSave` go, and `endRun` takes the ending's number.
  - Task 9 wires the stage in.
- `src/ui/journal.ts`: Task 3 only, one string (the empty pages line).
- **Untouched:** `main.ts`, `menus.ts`, `config.ts` and `cast.ts`.

**Execution method (owner, 2026-11-30; see the roadmap):**
- **Where this stage runs:** wave 5 of the master plan, at the same time as stage 9. Its lanes branch from `feat/forgotten-names` once stages 4, 5 and 8 have merged. This stage merges before stage 9.
- **Subagents, as fast as possible, in four waves.** Each lane works in its own worktree, branched from `feat/forgotten-names`, and merges back in the order given.
  1. **Task 1** alone. It lays the shared ground, so every later lane compiles on its own:
     - the ids;
     - the beat types: uses, inputs, cues, `armed` and the gun HUD;
     - the mission rows;
     - `migrateOutcomes`;
     - the `win` flow event;
     - `StorySystem`'s new cues;
     - the stub beats and stub scenes.
  2. **Tasks 2, 3, 4, 5, 6 and 8** in parallel. Merge order: 2, 3, 4, 5, 6, 8.
  3. **Task 7:** the council and the exit beats. It needs 4 (the box), 5 (the gun), 6 (the stand) and 8 (`shot`, `standAll`).
  4. **Task 9** last: the wiring into `Game.ts`, `chapterSave`, and the full gate.
- **Hot files, one owner each at a time:** `missions.ts` is Task 1's, and `journal.ts` is Task 3's. `Game.ts` is Task 1's (types only), then Task 9's.
- **Shared files outside the hot list.** Each is edited by one task per wave, in small hunks:
  - **`story/ids.ts`:** Task 1. Task 8 adds `'shot'` to `STORY_SOUNDS` only.
  - **`story/beat.ts`, `game/story.ts`, `game/runFlow.ts`, `story/state.ts`, `story/missionBoard.ts` and `story/scenes/index.ts`:** Task 1.
  - **`story/beats/index.ts`:** Task 1 registers the stubs, and Task 7 swaps `makeFinalBeats` for the council and exit beats.
  - **`story/beats/final.ts`:**
    - Task 1 makes it compile;
    - Task 6 makes `exitSites` a re-export;
    - Task 7 deletes it.
  - **`story/scenes/act34.ts`:** Task 2 (the `coreDoor` lines), then Task 7 (`council`, `finalStart` and `ending`).
  - **The people's lines:** Task 2 has `ewan.ts`; Task 3 has `dace.ts`, `wren.ts`, `lio.ts` and `sol.ts`; Task 7 has `rook.ts`.
  - **Stage 8's files:** `people/breakables.ts` and `game/breaks.ts` are Task 2's.
  - **`game/gameUi.ts`, `game/runControl.ts`, `game/player.ts` and `styles.css`:** Task 5.
  - **`game/nightFlow.ts`, `render/storyProps.ts` and `audio/storySounds.ts`:** Task 8.
  - **`render/beyond.ts`:** Task 6.
  - **`game/chapterStart.ts`:** Task 9.
  - **`dev/shots.ts` and `dev/bench.ts`:** Task 7 (the `exitSites` import), then Task 9.
- **Where stage 9 meets these files** (it merges after this stage, and rebases on it):
  - `MISSION_IDS` gains `'box'` after `'exit'`, so stage 9's own row goes in after it;
  - `Game.ts` gains this stage's parts, the `armed` branch in the step, and `roots` on the break host;
  - `BreakHost` gains `roots`.
- **Between merges,** suites outside a task's own list may fail. Each task runs only its own tests and `npm run typecheck`, and the "watch it fail" step may be skipped for speed.
- **No review while building.** The stage ends with Task 9's `npm test && npm run typecheck && npm run build`.
- **There is no manual browser step.** The browser check and the frame-rate check on Low (at the exit with twenty Husks, spec 17) move to the master plan's end-to-end test.

## Global Constraints

- **Pure layers.** `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`.
- **Flags.** A flag is lower-case letters, digits and dots, at most 40 characters. The new flags are:
  - `box.set`;
  - `burnt.root.0` to `burnt.root.3`, which are stage 8's `burntFlag`;
  - `m.box`;
  - `m.whisper.trust` and `m.whisper.confront`.
- **Saves keep their shape.**
  - The save version stays 4, and the `shiftwall.*` keys are unchanged.
  - No `StorySave` field is added or removed: `trap`, `core` and `final.taken` stay, read and kept.
  - `SaveData.resume: 'dusk'` is still read, so an old dusk save still resumes at dusk. Nothing writes it any more.
  - `migrateOutcomes` gives an older save what it lacks (Task 1).
- **Nobody dies outside the exit and the gun line.**
  - No file under `src/story` calls `killNpc`.
  - A person shot at the exit is never staged falling: the screen cuts to black, and they are gone when it lifts (spec 10.6).
  - The dev key `loseIvo` (`debugKeys`) is a developer's tool and stays.
- **Never burn weak machines** (spec 2 and 17):
  - **The Husks:** the exit's twenty are stage 4's pooled Husk figures (`HUSK_POOL` 22), and no new Husk mesh is made.
  - **The new props:**
    - `roots` is at most one draw per wall, four walls, under 2,000 triangles in all;
    - `box` is two draws, the body and the lid;
    - both are built in the props' constructor on materials compiled at the run's start.
  - **No new light.**
  - **No gun model in view:** the crosshair and the sound carry the shot.
- **Every new action works by mouse, key or tap:**
  - burning, opening the box and the stand's choices go through E or the Use button;
  - a shot is the left mouse button under pointer lock, or the touch Fire button.
- **The player reads English** (spec 12):
  - **No retired words:** none of "runner", "cage", "three rules" or "Shiftwall" (stage 3's scan).
  - **No banned names:** nothing `tests/ip-names.test.ts` bans. "box" is always lower case in the player's text, so "The Box" never appears.
  - **Hollis:** no line about him matches `/\b(guns?|rifle|bullets?|child|daughter|son|baby|wife|husband|partner|maker)\b/i`. This stage writes no line about him.
- **Hot files:** before editing one, run `git log -3 --oneline -- <file>`. If it has moved since the lane branched, rebase and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits.
- **The review comes after the whole master plan,** not after each task.

## Review Focus

1. **The arithmetic gives the right exit ending.**
   - Twenty hits with no miss is 1.
   - One miss, with the last bullet spent on someone else so that you stay, is 4.
   - A miss or a shot person that strands or loses someone else is 2.
   - Lowering the gun with all four wayfinders' trust is 3. Without it, the gun stays up.
   - You freed, with bullets kept, someone left, and 7 and 12 in the book, is 8.
   - Test: Task 6 (`exitEnding`, scenarios A–I) and Task 7 (the beat end to end).
2. **Nobody dies before the exit, and a shot person is never shown.**
   - No `killNpc` in `src/story`.
   - The column of the old run is gone, so a Husk never takes anyone on the walk.
   - A person hit at the exit gets a `cut` cue and is hidden. They have no falling motion, and their Husk sinks.
   - Test: Task 7 (the source scan, and the hit person).
3. **The exit retry starts from the dawn before the exit.**
   - No dusk save is written: `finalSave`, `writeFinal` and the `finalSave` cue are gone.
   - After an exit ending, the slot still holds the dawn save of the exit's day, and the end screen offers the retry.
   - Test: Task 1 (`runFlow`'s `win`) and Task 9 (the slot after an exit ending).
4. **Aiming works by mouse and by touch, and each Husk reads as its person's.**
   - The left button under pointer lock, and the touch Fire button, each give one `fire` a press.
   - The `aim` set shows Fire and the look area, and hides the stick.
   - `aimAt` takes the nearest target in range.
   - The label names the Husk's person ("Cass's Husk"), and each figure wears its `HUSK_LOOKS` rag.
   - Test: Task 5 (the input, touch, `aimAt` and labels) and Task 8 (the stood figures' rags).
5. **The root wall and the box hold.**
   - **The right wall:** it opens the sealed door and completes `kill`. An open core door from an old save counts as burnt.
   - **A wrong wall:** burning it is ending 15, once. Afterwards the card and the HUD carry Wren's hint.
   - **The box:** it is set at the trial pass. Its password is your initial plus `LICO`, while the base knows `MICO`. The rule of twenty is told when it opens.
   - Test: Task 2 (the root walls and the hint) and Task 4 (the box).

## Decisions (where the spec leaves a choice; Claude's calls)

**Your pages**
1. **Your pages are notes you wrote on the road in, while the maze was still eating your memory** (5.4).
   - Pages 6 to 3 lie where you passed: the exit door, the sealed zone, and the two vaults.
   - Pages 1 and 2 were in your coat when the base found you. Dace and Wren each took one, and Lio wouldn't.
   - The old story of a missing writer's hut goes, from every line that told it.
   - `placePages` is unchanged.
2. **The whisperers' mission completes when you hold both pages,** no longer on hearing four fragments.
   - **The outcome:** `confront` if either page was confronted out of them (`confront.dace` or `confront.wren`), else `trust` (spec 15).
   - **An old save** with `m.whisper` and no outcome gets one by the same rule, on `m.whisper`'s day.

**The root wall**
3. **Four root walls.**
   - **The right one,** `root.0`, grows over the sealed door. It stands at the core door's outside cell, on `coreDoorSide`, at today's `socketSite`.
   - **Three decoys,** `root.1` to `root.3`, grow on permanent wall faces:
     - 3 to 8 cells (Manhattan) from `sealed.outside`;
     - outside `barredCells(world)` and off the pages' cells;
     - in three different cells, picked by `rngFor(seed, 'rootwalls')`.
4. **Root walls are stage 8 pieces** of a new kind, `'root'`. Its rule:

   | strikes | axe | fire | truck | mend |
   |---|---|---|---|---|
   | 0 | no | yes | no | no |

   - **What stage 8's system does with them:**
     - `BreakSystem` reads them from `host.roots`;
     - they are never anchored, drawn by the base's pieces layer, rammed or mended;
     - they have no owners, so a burn costs no trust and makes no toast.
   - **Fire only:** the spec's word is burn, so stage 8's note of Bram's axe is dropped.
5. **The burn is the story's own use.**
   - **When:** crouched within 2.2 m of a wall still grown, with a brand swing left, while `kill` is open.
   - **The use:** "Set the root wall alight". It spends a swing and cues `ignite`, which the game routes to `BreakSystem.ignite(id, false)`.
   - **Standing:** standing offers nothing, so no stray E press burns a wall.
6. **When the right wall burns:**
   - Once `burnt.root.0` is set, the `coreDoor` scene plays: the roots fall away, and the door is under them.
   - The scene's end cues `coreDoor`, which opens the door, and completes `kill`.
   - **An old save** whose core door is already open counts as burnt (spec 15). It completes `kill` with no scene.
7. **A wrong wall is ending 15 as its burn finishes.**
   - That is, when its `burnt.root.n` flag appears for a wall the beat set alight this session. Being an ordinary ending, it reloads the dawn before.
   - **A decoy's flag read from a save does nothing.** A burn caught by a dawn can never loop the ending.
   - "Overnight the walls grow into the base" is the ending's movie, which is stage 10's.
8. **Wren's hint** (spec 9.5) comes once ending 15 is in the book, in two places:
   - **The root wall card** adds "Wren knows every root: she says the right one grows over the sealed door itself.", through the new `bookHint` field.
   - **The HUD target** points at `root.0`.
   - Before ending 15, the card names only the sealed zone, and there is no arrow.
9. **"Get ready" is Ewan's brand.**
   - **The cost:** the same stores as today (`FIRE.resin` and `FIRE.logs`).
   - **What it gives:** `FIRE.brandSwings` swings. It completes `ready`.
   - **Pell and Bram** are named on the card as having worked out the zone. They get no new talk.
   - **The trap and the core** are gone from play, and swings still drive a Husk back.
10. **Retired, not deleted:**
    - the `trap`, `core` and `socket` props;
    - the `huskBurns` scene;
    - the use kinds `trapSet`, `trapLight`, `coreTake` and `socket`;
    - `StorySave.trap` and `core`;
    - `FINAL.brands` and `FINAL.catch`.

    The dev shots and the bench still read some of them. The master review deletes them, with their views, so this stage leaves `config.ts` and the dev views alone.

**The box**
11. **The box is a strongbox chained by the Chart House door.**
    - **Where:** `toWorld(chartHouse, 2.6, d / 2 + 0.45)`, facing out, so it is clear of the board's use at the door.
    - **Stage 7's keypad** uses the same site.
12. **It is set in a scene, `boxSet`, after the trial's `welcome` scene.** On the scene's end, skipped or not, `box.set` takes the day.
    - **Who keys:** the five wayfinders, in the order you, Mara, Ivo, Cass, Oren.
    - **The letters:**
      - your letter is the first A–Z letter of your typed name, upper case, or `A` when it has none;
      - Mara keys `L`, so the real password is your letter plus `LICO`;
      - the base knows `MICO`.
    - **An old save** past the trial gets `box.set` on `m.test`'s day.
13. **The box mission opens the morning after `exit`, by day.**
    - The use "Open the box with the others" plays `boxOpen`. That scene tells the rule of twenty, and its end completes `box`.
    - The gun goes back in the box until the exit night. Stage 6 keeps no gun in your pockets, and stage 7's theft adds one.

**The council and the exit night**
14. **The council picks tomorrow night only.**
    - **The choice:** 'Tomorrow night.' sets `council.tomorrow` and `story.final.day = day + 1`. 'Not yet.' leaves it.
    - **The flag that goes:** `council.tonight` is no longer in `TALK_SETS`.
    - **The retry:** the dawn save of the exit's day is written after the council, so a retry needs no second council.
15. **At dusk on that day everyone present follows you**, all of them, not the trusted few: alive and `arrived`, in cast order.
    - The old start beat's `dueAt`, missed-night toast and roll-over are kept.
    - The night is held, and the gates are held.
    - The night is not noisy, and the Husks take nobody from the column.
16. **The stand is staged at the door.**
    - **You:** 0.4 m inside the door's line, on its axis, facing out. You are inside the exit cell, so the run's cell, walls and Husk logic never leave the grid.
    - **The people:** in the exit cell behind you, 5 abreast and 4 deep (the old ending's block), facing out.
    - **The Husks:** on a flat landing beyond the door, in two arcs centred on you.
      - **The front arc:** 10 Husks at 10 m, at ±3.8°, ±11.4°, ±19°, ±26.6° and ±34.2°.
      - **The back arc:** 10 at 14 m, at ±7.6°, ±15.2°, ±22.8°, ±30.4° and ±38°.
      - Every back Husk shows whole between two front ones. All are within 38° of the axis, so the 2.4 m doorway shows them all.
      - Which Husk stands in which slot is seeded by `rngFor(seed, 'exitstand')`.
17. **Movement stops while armed.**
    - Only the look turns. The rule `armed` makes `Game` call `lookOnly` in place of `movePlayer`.
    - **A shot's recoil:** `GUN_RECOIL` 0.03 rad of pitch.
18. **A shot is a ray** from your eye (1.7 m) along your yaw and pitch, against upright cylinders:
    - **A Husk:** radius `0.35 × size`, height `1.9 × size`.
    - **A person:** radius 0.3, height 1.75.
    - The nearest hit within 20 m wins. Nothing hit is a miss.
19. **A person walking out is no longer a target.**
    - **The route:** through the door beside you, then sideways along the wall to 14 m off the axis, then away.
    - **Hidden:** once 12 s have passed and you can't see them (`c.seenBy`), so nobody vanishes in view.
    - The line of fire never takes them, so freeing one person can't kill another by accident.
20. **Your choices go through Use.**
    - **'Ask everyone not to fire'** (verb Lower), before the first shot only. With all four wayfinders at trust level `CONFIG.FINAL.trustLevel` (2) or more, Mara agrees, and it is ending 3. Otherwise she refuses, and the choice is gone.
    - **'Walk out'**, once your own Husk is down.
    - **'Stay behind, and let them go'** (verb Stay), after a shot while your Husk stands.

    `trustLow` cannot hold while all four trust you (the average of 19 can't fall under 10), so the trust check alone is spec 9.5's block.
21. **The stand ends** when:
    - every shown Husk is down;
    - the bullets run out;
    - Walk out or Stay is used;
    - or the gun is lowered and agreed.

    Six seconds later the beat completes `end` and cues `end` with the ending's number and the roll call.
22. **The arithmetic** (spec 8.1), first match wins:
    1. lowered and agreed → 3;
    2. every shown Husk down, no miss, nobody killed → 1;
    3. your Husk standing, every living other freed, nobody killed → 4;
    4. your Husk down, a bullet left, a living other not freed, and 7 and 12 in the book → 8;
    5. else → 2.
23. **The roll call:**
    - **out:** the people whose Husk is down;
    - **lost:** the people shot;
    - **stayed:** the rest of the column.

    Each list is in cast order, and you are in none. A shot person's Husk sinks with them and needs no bullet.
24. **The landing:**
    - **The slope beyond:** it is flat for its first 16 m (`STAND.landing`), so every figure stands on it. It falls, and rolls, after that.
    - **The light:** the held night is drawn in the ending's morning light while the world beyond is shown, as today.
25. **The scene ids `ending` and `finalStart` stay** (the dev views and the bench read them). `ending` is re-cut: the door opens on the twenty rising, and Mara hands you the gun. It ends on your stand spot.
26. **Missions.**
    - **Kept ids:**
      - `kill` is "The root wall", so stage 3's Arlo, who comes after `kill`, needs nothing new;
      - `final` is "The exit": open the door;
      - `end` is "Twenty bullets": spend them.
    - **The new id:** `box` comes after `exit` in `MISSION_IDS`.
    - **The `beat` numbers** stay as they are, and `box` takes 12.

## Tasks

### Task 1: The foundation: ids, types, rows, the flow event and the stubs

**Files:**
- **Create:**
  - `src/story/beats/roots.ts` and `src/story/beats/box.ts`, stubs: `makeRootBeats(): Beat[]` and `makeBoxBeats(): Beat[]`, each returning `[]`;
  - `src/story/scenes/box.ts`, with stub scenes `boxSet` and `boxOpen` (length 1, cast `[]`, one camera key on `player()`, lines `[]`), exported as `BOX_SCENES`;
  - `src/story/gun.ts`, holding only the `ShotTarget` type, `GUN_BULLETS = 20` and `GUN_RANGE = 20` (Task 5's interface). Task 5 fills the rest, and Task 6 can then count bullets in parallel with it.
- **Modify:**
  - `src/story/ids.ts`;
  - `src/story/beat.ts`;
  - `src/story/missions.ts` (hot) and `src/story/missionBoard.ts`;
  - `src/story/state.ts`;
  - `src/game/runFlow.ts`;
  - `src/game/story.ts`;
  - `src/game/Game.ts` (hot), the type-follow hunk only;
  - `src/story/beats/final.ts`, to compile;
  - `src/story/beats/index.ts` and `src/story/scenes/index.ts`, to register the stubs.
- **Test:**
  - modify `tests/story/ids.test.ts`, `tests/story/missions.test.ts`, `tests/story/missionBoard.test.ts`, `tests/story/state.test.ts`, `tests/story/oldSaves.test.ts`, `tests/story/scene.test.ts`, `tests/game/runFlow.test.ts` and `tests/game/story.test.ts`;
  - modify any test that counts `MISSION_IDS`, the main missions or `SCENE_IDS` (`grep -rln "MISSION_IDS\|SCENE_IDS" tests`).

**Interfaces:**
- **`ids.ts`:**
  - **`MISSION_IDS`:** `'box'` goes in after `'exit'`, so the main missions run `…, 'code', 'exit', 'box', 'council', 'final', 'end'`, and the count is 44.
  - **`SCENE_IDS`:** a new line, `// The box`, with `'boxSet', 'boxOpen'`, comes after the Acts 3 and 4 line.
  - **`STORY_PROPS`:** gains `'roots'` and `'box'`.
  - **`AnchorName`:** gains `'box'`.
  - **`StorySignal`:** `'buildTrap'` becomes `'makeBrand'`.
  - **`F`:** gains `boxSet: 'box.set'`, and loses `tonight`.
  - **`TALK_SETS`:** rook's is `[F.rules, F.tour, F.council, F.tomorrow]`, and ewan's is `[F.fire, { signal: 'makeBrand' }]`.
- **`beat.ts`:**
  ```ts
  export type StoryUseKind = /* today's */ | 'burnRoot' | 'openBox' | 'lowerGun' | 'walkOut' | 'stayBehind';
  // StoryInput gains:
  | { kind: 'fire'; yaw: number; pitch: number }
  /** A Husk stood still at the exit (NightFlow.standAll). */
  export interface HuskStand { id: number; x: number; z: number; yaw: number }
  // StoryCue: `finalSave` goes; `end` becomes { kind: 'end'; n: ExitEndingNo; ending: Ending }; it gains:
  | { kind: 'ignite'; id: string }               // BreakSystem.ignite(id, false)
  | { kind: 'husks'; stand: readonly HuskStand[] } // clear the night's Husks, stand these (an empty list sinks every stood one)
  | { kind: 'huskDown'; id: number }             // NightFlow.stand(id, null)
  | { kind: 'cut' }                              // a short cut to black (a shot person, never shown)
  export type ExitEndingNo = 1 | 2 | 3 | 4 | 8;
  // StoryRules gains `armed: boolean` (any one's); FREE_RULES.armed is false.
  // StoryHud gains `gun?: { bullets: number; targets: readonly ShotTarget[] } | null` (ShotTarget from ./gun).
  ```
- **`missions.ts`** (hot):
  - **`MissionDef`** gains `bookHint?: { ending: EndingNo; text: string }`: a line the card adds once that ending is in the book.
  - **The rows,** in graph order:
    - **`whisper`:**
      - objective 'Kit has seen something out of the way, by day. Find out what, and get your pages back.';
      - outcomes `['trust', 'confront']`;
      - the rest unchanged.
    - **`ready`:** objective 'Ask Ewan for a firebrand. Pell and Bram are working out which root wall seals the zone.' The rest is unchanged.
    - **`kill`:**
      - title 'The root wall';
      - objective 'One of the root walls by the sealed zone grows over its door. Crouch at it with a firebrand and burn it.';
      - where `zone('By the sealed zone')`, when null, stars 4, needs `['ready']`, opens 'now';
      - `bookHint: { ending: 15, text: 'Wren knows every root: she says the right one grows over the sealed door itself.' }`.
    - **`code`:** objective 'Find all six of your pages.' The rest is unchanged.
    - **`exit`:** unchanged.
    - **`box`** (new):
      - kind 'main', chapter 3, beat 12, title 'The box';
      - objective 'The door is found. Open the box with the other wayfinders.';
      - stars 3, where `base('By the Chart House door', 'chartHouse')`, when 'By day';
      - outcomes `[]`, needs `['exit']`, opens 'morning'.
    - **`council`:** objective 'Tell Rook the way out is found, at the evening fire.', and needs `['code', 'box']`. The rest is unchanged.
    - **`final`:**
      - title 'The exit';
      - objective 'At dusk on the night chosen, lead everyone to the exit door and open it.';
      - the rest unchanged.
    - **`end`:**
      - title 'Twenty bullets';
      - objective 'Twenty Husks, twenty bullets. Spend them.';
      - when null, the rest unchanged.
- **`missionBoard.ts`:** `missionCard(def, book: EndingsBook = {})`.
  - **`what`:** the objective, plus `' ' + bookHint.text` when `hasEnding(book, bookHint.ending)`.
  - **Callers:** `missionBoard` passes `i.book`.
- **`state.ts` `migrateOutcomes`** gains three marks. A flag already set keeps its day.
  1. **The whisperers' outcome:** `m.whisper` done with neither outcome gets `m.whisper.confront` if `confront.dace` or `confront.wren` is set, else `m.whisper.trust`, on `m.whisper`'s day.
  2. **The box set:** `m.test` done with no `box.set` gets `box.set` on `m.test`'s day.
  3. **The box opened:** `m.council` done with no `m.box` gets `m.box` on `m.council`'s day.
- **`runFlow.ts`:**
  - `FlowEvent`'s `win` becomes `{ kind: 'win'; n: ExitEndingNo; ending: Ending }`, and `case 'win'` returns `endingActions(e.n, true, e.ending)`.
  - `bridgeEnding` and `finalSave` go.
- **`game/story.ts` (`StorySystem`):**
  - **`StoryParts`:**
    - loses `writeFinal`;
    - `endRun` becomes `endRun(n: ExitEndingNo, e: Ending)`;
    - gains optional `ignite?(id: string): boolean`, `husks?(stand: readonly HuskStand[]): void`, `huskDown?(id: number): void` and `cut?(): void`. A part the host lacks does nothing.
  - **The cues:** each new cue calls its part, and `end` calls `endRun(cue.n, cue.ending)`.
  - **New:** `fire(yaw: number, pitch: number): void` queues `{ kind: 'fire', yaw, pitch }` for the next step, as `panel` does.
- **`Game.ts`** (hot, type-follow only):
  - `writeFinal` and its `finalSave` import go;
  - `endRun(n, e)` calls `this.flow({ kind: 'win', n, ending: e })`.
- **`beats/final.ts`** (until Task 7 deletes it):
  - the `finalSave` push goes;
  - the `F.tonight` branch goes, and 'Tonight.' is treated as no choice;
  - the end cue is `{ kind: 'end', n: 2, ending: endingFor(…) }`.

- [ ] **Step 1: Write the tests:**
  - **The ids:**
    - `MISSION_IDS.length` is 44, and `MISSION_IDS.indexOf('box')` is `MISSION_IDS.indexOf('exit') + 1`;
    - `SCENE_IDS` includes `'boxSet'` and `'boxOpen'`;
    - `STORY_PROPS` includes `'roots'` and `'box'`;
    - `isFlagName` holds for `F.boxSet`, `'burnt.root.3'` and `'m.whisper.confront'`;
    - `F` has no key `tonight`.
  - **The graph:**
    - the main missions in order end `['whisper', 'ready', 'kill', 'code', 'exit', 'box', 'council', 'final', 'end']`;
    - `kill`'s title is 'The root wall', and `box` needs `['exit']`;
    - with `m.exit` done on day 30, `box` is closed on day 30 and open on day 31;
    - `council` stays closed with `m.code` and without `m.box`;
    - `completeMission(st, 'whisper', 22)` with no outcome is false, and with `'trust'` is true and sets `m.whisper.trust`;
    - the graph's existing reachability test (spec 17) still passes with the new row.
  - **The card:**
    - `missionCard(def('kill'))` has `what` exactly equal to the objective;
    - with a book holding ending 15, `what` ends with " Wren knows every root: she says the right one grows over the sealed door itself.";
    - `missionBoard` with that book and `kill` open shows the hint on the main card.
  - **`migrateOutcomes`:**
    - flags `{ 'm.whisper': 24, 'confront.wren': 23 }` gain `m.whisper.confront` = 24;
    - `{ 'm.whisper': 24 }` gains `m.whisper.trust` = 24;
    - `{ 'm.test': 6 }` gains `box.set` = 6;
    - `{ 'm.council': 41 }` gains `m.box` = 41;
    - a save with `box.set` = 5 keeps 5.
  - **`runFlow`:** `{ kind: 'win', n: 4, ending: E }` gives exactly `[{ kind: 'ending', n: 4 }, { kind: 'end', won: true, ending: E, endingNo: 4, retry: true }]`. The same holds for n 1, 2, 3 and 8. The module has no export `bridgeEnding` or `finalSave`.
  - **`StorySystem`:**
    - a beat pushing `{ kind: 'ignite', id: 'root.2' }` calls the rig's `ignite` with `'root.2'`;
    - `husks`, `huskDown` and `cut` reach their parts;
    - a host lacking them doesn't throw;
    - `fire(0.5, -0.1)` reaches the next step's inputs as `{ kind: 'fire', yaw: 0.5, pitch: -0.1 }`;
    - `{ kind: 'end', n: 3, ending: E }` calls `endRun(3, E)`.
  - **The stub scenes:** the existing "every `SceneId` has a scene" test passes.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/ids.test.ts tests/story/missions.test.ts tests/story/missionBoard.test.ts tests/story/state.test.ts tests/story/oldSaves.test.ts tests/story/scene.test.ts tests/game/runFlow.test.ts tests/game/story.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): chapter 3 and 4's rows, the box mission, the exit's cues and flow event, and no dusk save".

### Task 2: The root walls, Ewan's brand and Wren's hint

**Files:**
- **Create:**
  - `src/story/rootWalls.ts`;
  - fill `src/story/beats/roots.ts`.
- **Modify:**
  - `src/people/breakables.ts`: the kind `'root'`, and its rule;
  - `src/game/breaks.ts`: `BreakHost.roots`;
  - `src/story/beats/fire.ts`: re-cut to the brand;
  - `src/people/lines/ewan.ts`;
  - `src/story/scenes/act34.ts`: the `coreDoor` scene's lines only.
- **Test:**
  - create `tests/story/rootWalls.test.ts` and `tests/story/roots.test.ts`;
  - modify `tests/story/fire.test.ts`, `tests/people/breakables.test.ts`, `tests/game/breaks.test.ts`, `tests/people/linesJunoBramTamsinEwan.test.ts` (Ewan) and `tests/story/scenesAct34.test.ts` (`coreDoor`).

**Interfaces:**
```ts
// src/story/rootWalls.ts
export const RIGHT_ROOT = 'root.0';
export const ROOT_DECOYS = 3;
export const ROOT_NEAR = 3;   // Manhattan cells from sealed.outside, at least
export const ROOT_FAR = 8;    // and at most
export const ROOT_REACH = 2.2;
export interface RootWall {
  id: string;        // 'root.0' .. 'root.3'
  right: boolean;
  cell: number;
  side: Dir;
  at: Pt;            // the use point, 0.6 m off the face
  spot: Spot;        // 1.4 m off the face, facing it
  wall: Spot;        // the face's centre, facing into the corridor: where the prop is drawn
}
/** [the right one, then the decoys], memoised per world. */
export function rootWalls(world: World): readonly RootWall[];
/** Each wall as a stage 8 piece: kind 'root', prop '', name 'the root wall', reach ROOT_REACH, owners [], box a 0.6 m slab on the face. */
export function rootBreakables(world: World): readonly Breakable[];
/** The right wall is burnt: its flag, or a core door already open (spec 15). */
export function rightBurnt(flags: Flags, coreDoorOpen: boolean): boolean;
```
- **`rootWalls`:**
  - **`root.0`** takes `socketSite(world)`'s `at`, `spot` and `wall`, on cell `sealed.outside` and side `coreDoorSide(sealed)`.
  - **The decoys:**
    - **The candidates:** every `(c, d)` with `d` in `permanentSides(world, c)`, where `c` is:
      - at Manhattan distance `ROOT_NEAR..ROOT_FAR` from `sealed.outside`;
      - not in `barredCells(world)`;
      - not a page's cell.
    - **The order:** cell, then `DIRS` order.
    - **The pick:** they are shuffled by `rngFor(world.seed, 'rootwalls')`, then the first three in different cells are taken.
    - **Their places:** `at`, `spot` and `wall` are built as `socketSite` builds them, from `cellCenter(c)` and `SIDE_UNIT[d]`.
  - **Too few candidates** throws, naming the seed, as `placePages` does.
- **`breakables.ts`:**
  - `BreakKind` gains `'root'`, and `BREAK_RULES.root = { strikes: 0, axe: false, fire: true, truck: false, mend: false }`.
  - `BASE_BREAKABLES` is unchanged.
- **`breaks.ts`:**
  - `BreakHost` gains `roots?: readonly Breakable[]`.
  - **`ignite(id)`** looks an id up in the base pieces, then in `roots`. A root piece burns for `BURN_SECONDS`, with the fire halfway from `at` to `spot`, the `fire` sound and charcoal chips. It ends in `setBroken(…, 'burnt')`.
  - **What a root piece never gets:**
    - an anchor;
    - a part in `BreakablesView`;
    - a ram hit;
    - a mend;
    - a trust charge or a toast.
  - `onDawn` finishes a root burn still going, as for any burn.
- **`beats/roots.ts`,** `makeRootBeats(): Beat[]`, one beat `'roots'`:
  - **`uses`:**
    - **When:** `kill` is open (`missionStatus`), `c.player.crouched`, `c.story.items.swings > 0`, and the nearest grown wall within `ROOT_REACH` of `at` is not burning.
    - **The use:** `{ use: 'burnRoot', x: at.x, z: at.z, reach: ROOT_REACH, priority: 2, prompt: 'Set the root wall alight', verb: 'Burn' }`.
  - **`step`,** on `use` `burnRoot`:
    - the swings go down by 1;
    - it cues `{ kind: 'ignite', id }` and `{ kind: 'sound', id: 'fire', at }`;
    - it adds the id to `memo.lit`.
  - **Each step:**
    - **The right wall:** when `rightBurnt(...)` holds and `kill` is not done:
      - with `c.run.coreDoorOpen`, it completes `kill` at once, with no scene and no cue;
      - otherwise, the first time, it cues `{ kind: 'scene', id: 'coreDoor', site: { socket: socketSite(world).spot } }`.
    - **The scene's end:** on `sceneDone` `coreDoor`, it cues `{ kind: 'coreDoor' }` and completes `kill`.
    - **A wrong wall:** a decoy whose `burnt.root.n` flag is set while it is in `memo.lit` cues `{ kind: 'ending', n: 15 }` once (`memo.fired`), and leaves `memo.lit`.
  - **`hud`:** with `kill` open and `hasEnding(c.book, 15)`, the target is `{ x: at.x, z: at.z, label: 'The root wall over the sealed door', mission: 'kill' }` on `root.0`. Otherwise it returns `{}`.
  - **`props`:** one `{ id: 'roots', key: wall.id, state, x: wall.wall.x, z: wall.wall.z, yaw: wall.wall.yaw }` per wall.
    - The state is `'burnt'` when its flag is set, or for `root.0` when `run.coreDoorOpen`.
    - Otherwise it is `'grown'`.
- **`beats/fire.ts`:**
  - **What goes:** the trap, the lure, the core, the socket use, and the `huskBurns` and `coreDoor` handling. `canBuildTrap` becomes `canMakeBrand` (the same stores test).
  - **The brand:** the `makeBrand` signal from Ewan, with the stores enough, spends `FIRE.resin` and `FIRE.logs` and adds `FIRE.brandSwings` swings. It sets `F.built`, completes `ready`, and toasts `You have a firebrand with ${FIRE.brandSwings} swings.`
  - **Kept:** the `swing` use (repel), `exit`'s completion on `player.cell === world.exit.cell`, `socketSite` and `trapSpot` (the dev shots read them).
  - **`itemsLine`:** `Firebrand ${swings}`, or null with no swings.
- **`ewan.ts`:**
  - the signal is `makeBrand`, and `build` is `[{ flag: F.fire }, { signal: 'makeBrand' }]`;
  - **`fire`'s lines:** 'Root burns. Hotter than any wood I have.', 'The sealed door is grown over with it, Dace says. A brand will light it.' and `${resin} resin. ${logs} logs. Then I make you one.`;
  - **`ready`'s:** "You've got what it takes." and 'Want a brand?';
  - **`built`'s:** 'Done. One brand.' and `${brandSwings} swings in it. Crouch at the wall and hold it to the root.`;
  - **`works`'s:** 'Hold it to the root, low down, and it takes.', 'Swing it at a Husk and it backs off. It will not burn one.' and `${brandSwings} swings.`;
  - **The core:** the `core` node and the 'And what is left?' reply go.
- **`coreDoor` scene:**
  - its camera stays;
  - its lines become `[{ t: 0.8, who: 'you', text: 'Under the roots, a door. It was there all along.' }]`;
  - no line matches `/socket|core/i`.

- [ ] **Step 1: Write the tests:**
  - **Placement,** for seeds 1..30 (Review Focus 5):
    - `rootWalls(createWorld(s))` has 4 walls, ids `['root.0', 'root.1', 'root.2', 'root.3']`, and only `root.0` right;
    - `root.0`'s `cell` is `sealed.outside` and its `side` is `coreDoorSide(sealed)`, with `at` and `spot` equal to `socketSite(world)`'s;
    - each decoy:
      - is in a different cell;
      - stands at Manhattan distance 3..8 from `sealed.outside`;
      - is not `inSealed`, not in `barredCells`, and not a page's cell;
      - has its `side` in `permanentSides`;
    - two calls give equal results, and seed 7 twice gives the same decoys;
    - `rootBreakables` gives kind `'root'`, owners `[]` and reach 2.2;
    - `isFlagName(burntFlag(id))` holds for each.
  - **The rule:** `canBreak('root', 'fire')` is true; `canBreak('root', 'axe')` and `canBreak('root', 'truck')` are false.
  - **`BreakSystem`,** with `roots: rootBreakables(W)`:
    - `ignite('root.1')` is true, and after 6.1 s of steps `lookOf(flags, 'root.1')` is `'burnt'`;
    - `anchors` holds no id starting `root.`;
    - `ram` at `root.1`'s `at` with radius 2 returns `[]`;
    - every trust is unchanged;
    - `ignite('root.1')` again is false.
  - **The use:**
    - crouched at `root.0`'s spot with `m.ready` done and 6 swings, `uses` holds exactly one `burnRoot` with prompt 'Set the root wall alight' and verb 'Burn';
    - standing, there is none;
    - with 0 swings there is none, and with `m.kill` done there is none.
  - **Burning:** the use leaves 5 swings, and cues `ignite` `'root.0'` and the `fire` sound.
  - **The right wall** (Review Focus 5):
    - with `burnt.root.0` set, a step cues the `coreDoor` scene once (a second step cues nothing);
    - `sceneDone` `coreDoor` cues `{ kind: 'coreDoor' }` and sets `m.kill`;
    - with `run.coreDoorOpen` true and no flag, a step sets `m.kill` and cues nothing;
    - `props` shows `root.0` `'burnt'`.
  - **A wrong wall:**
    - after the use at `root.2` and `burnt.root.2` set, a step cues `{ kind: 'ending', n: 15 }`;
    - the next step cues none;
    - a fresh beat whose first step finds `burnt.root.2` already set cues none.
  - **Wren's hint:**
    - with `kill` open and book `{}`, `hud` has no target;
    - with book `{ 15: … }`, the target is at `root.0`'s `at`, with label 'The root wall over the sealed door' and mission `'kill'`.
  - **The brand:**
    - the `makeBrand` signal from Ewan, with stores resin 3 and logs 4, empties them, sets 6 swings, completes `ready`, and toasts exactly 'You have a firebrand with 6 swings.';
    - with resin 2, nothing changes;
    - `itemsLine` is 'Firebrand 6'.
  - **The scripts:**
    - `checkScript(SCRIPTS.ewan)` passes, and no Ewan line matches `/trap|core|socket/i`;
    - the `coreDoor` scene's lines match neither `/socket|core/i`.
- [ ] **Step 2: Implement.** Remove the trap and core tests from `tests/story/fire.test.ts`, keeping the swing and exit tests.
- [ ] **Step 3: Run** `npx vitest run tests/story/rootWalls.test.ts tests/story/roots.test.ts tests/story/fire.test.ts tests/people/breakables.test.ts tests/game/breaks.test.ts tests/people/linesJunoBramTamsinEwan.test.ts tests/people/scripts.test.ts tests/story/scenesAct34.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the root walls: burn the one over the sealed door; a wrong one is ending 15, and Wren then points out the right one; Ewan makes a brand".

### Task 3: Your own pages, and the whisperers' outcome

**Files:**
- **Modify:**
  - `src/core/pages.ts`: `hintFor`'s six texts;
  - `src/story/fragments.ts`;
  - `src/ui/overlays.ts`: `PageOverlay`'s second line;
  - `src/ui/journal.ts` (hot): the empty pages line;
  - `src/story/beats/whisper.ts`: `whisper` completes on both pages;
  - `src/people/lines/dace.ts`, `wren.ts`, `lio.ts` and `sol.ts`;
  - `src/story/scenes/npc.ts`: `storySol`'s lines.
- **Test:** modify `tests/core/pages.test.ts`, `tests/ui/overlays.test.ts`, `tests/ui/journal.test.ts`, `tests/story/whisper.test.ts`, `tests/people/linesSolDaceLioWren.test.ts` (the four scripts and `FRAGMENTS`) and `tests/story/scenesNpc.test.ts`, plus any other file that pins these texts today (`grep -rln "FRAGMENTS\|No pages yet\|storySol\|Glyph " tests`).

**Interfaces and copy** (the texts are exact):
- **`hintFor`** (`spot`, `fromDoor` and `everyNth` are unchanged):
  1. 'This is my own hand. If you are reading it, you are me, and the maze has eaten the rest. I tore these notes in two on the road in. Whoever holds the other half talks in the middle of the day, quietly, where they think nobody listens. Listen first, then ask.'
  2. `` `They found me in a corridor and kept what was in my coat. The road I came in by passes a sealed dead end in ${spot(v.cell)}. Its door opens ${everyNth(v.period)}, between the second and third waves of the dark, and closes again before dawn. I left a page inside as I went by.` ``
  3. `` `You found this in the dark, so listen. At night the walls move. Look down: a wall that stands on a groove in the floor slides along it, and by morning the way you came is gone. Walls with no groove stay put. I left another page in a second sealed dead end, in ${spot(v.cell)}. Its door opens ${everyNth(v.period)}. Run when the wall starts to grind.` ``
  4. `` `I came in past the sealed door in ${spot(layout.base.sealed.outside)}. Grey roots grew over it behind me, and grey roots burn. Past it the walls stop moving. A page is in there, ${fromDoor(cells[4])}.` ``
  5. `` `Keep going. This is the road I came in by. Another page is ${fromDoor(cells[5])}. Mind your breath. Nothing here is as quiet as it looks.` ``
  6. `` `This is where I came in: a great carved door with a dial of six glyphs, set in the outermost wall, ${fromDoor(cells[6])}. The road in is the road out. All six glyphs, in order. Please get out.` ``
- **`FRAGMENTS`.** Each is 200 characters at most. The doc comment says what they carry now: your pages, the grown-over door, the root that burns, and which wall.
  1. '…not in any of the six. The new one wrote it on the way in and does not remember a word. Behind the sealed wall there is a door, and I think it is the way out.'
  2. '…the sealed door is grown shut. Grey root, wall to wall, like the dead stuff at the forest edge. Nobody has cut through it, and nobody has thought to try fire.'
  3. '…and root burns. I know it burns. I have the hand to show for it. But there is more than one wall of root out there, and only one of them is over that door.'
  4. '…six glyphs on the dial, and the pages give them in order. The quiet one by the fire saw us take them out of that coat. If that one talks…'
  5. Unchanged: "…we do not all carry one. …".
  6. '…we give them back when the time comes. But we have to be sure it is real first. If we are wrong, the whole base follows us out there, and none of them comes back.'
- **`PageOverlay.open`:** its second line is `` `In your own hand. Glyph ${page} of ${CONFIG.PAGES} for the way out.` ``
- **`journal.ts`:** `drawPages`'s empty text is 'No pages yet. You wrote them on the road in, and left them behind you.'
- **`whisper.ts`:**
  - **`whisper` completes** in the step that finds both `page.dace` and `page.wren` set, no longer on the fourth fragment.
  - **The outcome:** `confront` if `confront.dace` or `confront.wren` is set, else `trust`, via `completeMission(c.people, 'whisper', day, outcome, c.book)`.
  - The overhearing, the `page` cues and `code` are unchanged.
- **Dace:**
  - **The opener reply** (`heard.4` and `sol.told`): 'Sol told me what you took out of my coat. I have heard the rest.'
  - **`handOver`'s lines:** 'Sit a minute. I have decided something.', 'When we carried you in, there was a page in your coat. Torn at the edge, in your own hand.' and "I've kept it since. I think it's time it went back to you. Don't show it round."
  - **`found`'s third line:** "Here. It was yours before it was mine. The other half isn't mine to give."
- **Wren:**
  - **`handOver`'s second line:** "I've held a page of yours since the day they carried you in. It's in your hand, not mine, and I'd sooner it were in your pocket than in mine."
  - **`found`'s third line:** "Here. It was yours all along. Don't make me sorry."
  - **`sheets`' first three lines:**
    - "I'll tell you what was in your coat the day they carried you in. Not all of it. Enough."
    - 'Sheets, torn at the edges, written in a hurry, in your hand. Half a map of the road you came in by, a door, and under that: the walls do not move past here.'
    - 'At the bottom, six glyphs in order, and the words please get out. I read that last part three times. Then I folded the sheet into my coat as though I had never seen it.'
- **Lio** (the `boards` node keeps its id; its comment says "what was in your coat"). Its first three lines:
  - "The night they carried you in, I was sent back for your coat. It was lying in the corridor where you woke. Sorry. I wish I'd left it."
  - 'In the lining, two sheets tied with string, written in a hurry, torn, both in one hand. Yours. One of the others read the first aloud, very quietly, and then nobody said anything for a long time.'
  - 'I think about the string. It was tied so carefully. You thought somebody would find it. You were right.'
- **Sol:**
  - **`saw`'s first three lines** (it still names nobody):
    - 'The day they carried you in, I was by the fire. I saw what came out of your coat while you slept.'
    - 'Writing. In your own hand, I would guess. You had a pencil stub in your fist when they found you.'
    - 'I told Rook it ought to go back to you. He said you had enough to carry, and I should let it rest.'
  - **`told`'s second line:** 'The morning after they carried you in, three people went through your coat: Dace, Lio and Wren. They came away with their pockets heavy and their faces shut.'
  - **`waiting`'s first line:** "There's more I could tell you about your coat. I haven't forgotten it."
- **`storySol`'s lines,** at their times:
  - 4.7: "Six pages, in your own hand. You wrote them on the way in."
  - 8.6: 'I watched what came out of your coat. Nobody looks at the man who never talks.'
  - 19.1: 'Two you left shut away, in places that open only on certain nights.'
  - 23.3: 'And two past the sealed door, on the road you came in by.'
  - The rest are unchanged.

- [ ] **Step 1: Write the tests:**
  - **The pages:**
    - for `createWorld(SEED)`, page 1's hint is exactly the text above;
    - page 4's starts 'I came in past the sealed door in zone ' and contains ' the sealed door' twice;
    - page 6's contains 'The road in is the road out.';
    - no hint matches `/notes in two\. The other half is kept|I never dared|if the door ever opens/`.
  - **The fragments:**
    - there are 6, each at most 200 characters;
    - none matches `/socket|kill one|sheets that morning/i`;
    - fragment 3 contains 'only one of them is over that door'.
  - **The overlay:** `open(4, …)` shows 'In your own hand. Glyph 4 of 6 for the way out.'
  - **The journal:** with no pages, it shows 'No pages yet. You wrote them on the road in, and left them behind you.'
  - **The whisperers:**
    - with `page.dace` set and no `page.wren`, `m.whisper` is unset;
    - setting `page.wren` sets it on that day, with `m.whisper.trust`;
    - the same with `confront.dace` set gives `m.whisper.confront`;
    - hearing four fragments alone no longer sets it.
  - **The old story is gone:** for each of `SCRIPTS.dace`, `wren`, `lio` and `sol` and the `storySol` scene, `JSON.stringify` doesn't match `/that hut|under (the|those) boards|before Mara's time|socket/i`.
  - **The new lines:** Dace's `handOver` holds 'When we carried you in, there was a page in your coat. Torn at the edge, in your own hand.'
  - **The checks:** `checkScript` passes for all four, and `tests/ip-names.test.ts` passes.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/core/pages.test.ts tests/ui/overlays.test.ts tests/ui/journal.test.ts tests/story/whisper.test.ts tests/people/linesSolDaceLioWren.test.ts tests/people/scripts.test.ts tests/story/scenesNpc.test.ts tests/ip-names.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the six pages are your own, written on the road in; the whisperers end as trust or confront".

### Task 4: The box: its password scene and the rule of twenty

**Files:**
- **Create:** `src/story/box.ts`.
- **Fill:** `src/story/beats/box.ts` and `src/story/scenes/box.ts`.
- **Test:** create `tests/story/box.test.ts` and `tests/story/boxBeat.test.ts`.

**Interfaces:**
```ts
// src/story/box.ts
export const BOX_KEYERS = ['you', 'mara', 'ivo', 'cass', 'oren'] as const;
/** Mara's real letter (spec 6.4): she keys it, turned away. */
export const MARA_LETTER = 'L';
export const BOX_REACH = 1.6;
/** Your letter: the first A–Z letter of the typed name, upper case; 'A' with none (or no name yet). */
export function initialOf(name: string | null): string;
/** What the box opens to: your letter, then L, I, C, O. */
export function boxPassword(name: string | null): string;
/** What the base thinks it is: your letter, then M, I, C, O (ending 9 is stage 7's). */
export function knownPassword(name: string | null): string;
export function boxIsSet(flags: Flags): boolean;              // F.boxSet set
/** The box chained by the Chart House door: `at` its centre (yaw facing out), `spot` where you stand to use it, 1.4 m out, facing it. */
export function boxSite(): { at: Spot; spot: Spot };
export const RULE_TOAST = 'The rule of twenty: twenty bullets, twenty Husks. Every hit lets one person go.';
```
- **`boxSite`'s `at`:** `toWorld(chartHouse, 2.6, chartHouse.d / 2 + 0.45)`, facing the Chart House's front.
- **`beats/box.ts`,** `makeBoxBeats()`, two beats:
  - **`box.set`:**
    - **The cue:** on `sceneDone` `welcome`, with `box.set` unset, it cues `{ kind: 'scene', id: 'boxSet', site: { box: boxSite().spot } }`.
    - **The flag:** on `sceneDone` `boxSet`, skipped or not, it sets `F.boxSet` to the day.
  - **`box.open`:**
    - **`uses`:** with `box` open (`missionStatus`, with `c.book`) and the phase not night, `{ use: 'openBox', x: at.x, z: at.z, reach: BOX_REACH, priority: 3, prompt: 'Open the box with the others', verb: 'Open' }`.
    - **On the use:** it cues `{ kind: 'scene', id: 'boxOpen', site: { box: boxSite().spot } }`.
    - **On `sceneDone` `boxOpen`:** it completes `box` and toasts `RULE_TOAST`.
    - **`hud`:** with `box` open, the target is `{ x: at.x, z: at.z, label: 'The box', mission: 'box' }`.
    - **`props`:** `{ id: 'box', state, x: at.x, z: at.z, yaw: at.yaw }`. The state is `'open'` from the use until `boxOpen` ends, else `'shut'`.
- **The scenes,** anchored on `'box'`, with Mara, Ivo, Cass and Oren cast round it:
  - **`boxSet`,** 18 s:
    1. mara: 'Before you sleep. Wayfinders keep one box, and now you are one of us.'
    2. mara: 'What is in it comes out once, when we know the way out. Not before.'
    3. ivo: "Five letters. One each. Nobody keys anyone else's."
    4. cass: 'Yours first. The first letter of your name.'
    5. mara: 'Turn round, all of you. Mine is mine.'
    6. oren: 'She does this every time.'
    7. mara: 'Done. It opens for the five of us, and nobody else.'
  - **`boxOpen`,** 26 s:
    1. mara: 'The door is found. So the box opens. That was the promise.'
    2. ivo: 'Mine.'
    3. cass: 'Mine.'
    4. oren: 'Mine.'
    5. mara: 'Turn round.'
    6. mara: 'Twenty bullets. There are twenty of us, and twenty of them.'
    7. mara: 'Every Husk you hit lets one of us go. Miss once, and somebody stays.'
    8. oren: 'And if you hit one of us?'
    9. mara: 'Then we are one fewer, and the maze takes a stranger to make up the count.'
    10. mara: 'It goes back in the box until the night we leave.'

- [ ] **Step 1: Write the tests:**
  - **The letters:**
    - `initialOf('wren')` is 'W', `initialOf('  9lives')` is 'L', and `initialOf('')` and `initialOf(null)` are 'A';
    - `boxPassword('Sam')` is 'SLICO', and `knownPassword('Sam')` is 'SMICO';
    - the two never match for any name (Review Focus 5).
  - **The site:**
    - `boxSite().at` equals `toWorld(chartHouse, 2.6, chartHouse.d / 2 + 0.45)` (±1e-9);
    - `spot` is 1.4 m from `at`, facing it;
    - `at` is at least 2 m from `doorStep(chartHouse)`.
  - **The set:**
    - `sceneDone` `welcome` on day 6 cues `boxSet` once;
    - `sceneDone` `boxSet` with `skipped: true` sets `box.set` = 6;
    - a second `welcome` done with `box.set` set cues nothing.
  - **The opening:**
    - with `m.exit` done on day 30, on day 31 by day the player at the spot gets one `openBox` use;
    - at night, none; on day 30, none;
    - the use cues `boxOpen`, and `props` shows `'open'`;
    - `sceneDone` `boxOpen` sets `m.box` and toasts exactly `RULE_TOAST`;
    - `props` is `'shut'` after.
  - **The scenes:**
    - each line's speaker is in its cast;
    - `boxOpen` holds 'Every Husk you hit lets one of us go. Miss once, and somebody stays.';
    - no line in either matches `/\bThe Box\b|\bthe Box\b/`;
    - `tests/ip-names.test.ts` passes.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/box.test.ts tests/story/boxBeat.test.ts tests/story/scene.test.ts tests/ip-names.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the box: set by the five at the trial, opened once the door is found, and the rule of twenty".

### Task 5: The gun: aiming by mouse and touch, the crosshair and the count

**Files:**
- **Fill:** `src/story/gun.ts` (Task 1 left the `ShotTarget` type, `GUN_BULLETS` and `GUN_RANGE`).
- **Create:** `src/ui/gunHud.ts`.
- **Modify:**
  - `src/game/input.ts` and `src/game/touch.ts`;
  - `src/ui/touchControls.ts`;
  - `src/game/runControl.ts`;
  - `src/game/gameUi.ts`;
  - `src/game/player.ts`;
  - `src/styles.css`.
- **Test:**
  - create `tests/story/gun.test.ts` and `tests/ui/gunHud.test.ts`;
  - modify `tests/game/input.test.ts`, `tests/game/touch.test.ts`, `tests/game/pause.test.ts` (the touch controls' buttons) and `tests/game/player.test.ts`;
  - modify any literal `TouchTaps` or `TouchFrame` the new field breaks.

**Interfaces:**
```ts
// src/story/gun.ts
export const GUN_BULLETS = 20;
export const GUN_RANGE = 20;          // m
export const GUN_RECOIL = 0.03;       // rad of pitch a shot adds
export const HUSK_R = 0.35, HUSK_H = 1.9, PERSON_R = 0.3, PERSON_H = 1.75;
export type ShotTarget =
  | { kind: 'husk'; id: number; x: number; z: number; size: number }
  | { kind: 'person'; id: NpcId; x: number; z: number };
export interface Ray { x: number; y: number; z: number; dx: number; dy: number; dz: number }
/** From the eye at (x, eye, z) along yaw (0 faces -z) and pitch (up is +): dir (sin y·cos p, sin p, -cos y·cos p). */
export function aimRay(x: number, z: number, yaw: number, pitch: number, eye?: number): Ray; // eye defaults to CONFIG.PLAYER.eye
/** The nearest upright cylinder the ray enters within `range` with its height at that point in [0, h]; null for none. */
export function aimAt(ray: Ray, targets: readonly ShotTarget[], range?: number): ShotTarget | null;
/** "Cass's Husk", "Your own Husk", 'A Husk' (no owner), a person's name, or '' for null. */
export function aimLabel(t: ShotTarget | null): string;

// src/ui/gunHud.ts
export interface GunView { bullets: number; label: string; hint: string | null }
export const FIRE_HINT = 'Click to fire';
export function gunView(gun: { bullets: number; targets: readonly ShotTarget[] } | null, aim: ShotTarget | null, touch: boolean): GunView | null;
export class GunHud { constructor(root: HTMLElement); show(v: GunView | null): void; readonly el: HTMLElement; }
```
- **`aimAt`'s maths:**
  - the ray against each circle in xz, solving `|o + t·d − c|² = r²` with the 3-D unit direction, so `t` is in metres;
  - it takes the smaller root `t ≥ 0` with `y = o.y + t·dy` in [0, h], else the larger root under the same test;
  - the least `t ≤ range` wins.
- **`gunView`:**
  - null for null;
  - else `{ bullets, label: aimLabel(aim), hint: touch ? null : FIRE_HINT }`.
- **`GunHud`'s DOM:**
  - `.gun-hud`, which holds:
    - `.gun-cross`, the crosshair, fixed at the centre;
    - `.gun-bullets`, reading `Bullets ${n}`;
    - `.gun-aim`, reading the label;
    - `.gun-hint`;
  - it is hidden with `show(null)`.
- **`input.ts`:**
  - `InputFrame` gains `fire: boolean`: the left mouse button's press, once, while `locked` and not `filming`;
  - a `mousedown` listener records it, and `withTouch` ORs `t.fire`.
- **`touch.ts`:**
  - `TouchTaps` and `TouchFrame` gain `fire`;
  - `ControlsShown` gains `'aim'`;
  - `controlsShown(touch, reason, drawing, armed = false)` returns `'aim'` when `touch && reason === null && armed`.
- **`touchControls.ts`:**
  - **The Fire button:** a `touch-fire` button, 'Fire', a tap.
  - **In `'aim'`:**
    - shown: Fire, Use, Journal and Pause, and the look takes a drag anywhere off a button;
    - hidden: the stick, Crouch and Lantern.
  - **In `'all'`:** Fire is hidden.
- **`runControl.ts`:** its host gains optional `armed?: () => boolean`, defaulting to false, passed to `controlsShown`.
- **`gameUi.ts`:** it gains `readonly gun: GunHud`, built on the HUD root, and hidden at first.
- **`player.ts`:** `lookOnly(p, input, sensitivity)` applies the look exactly as `movePlayer` does, and nothing else. `movePlayer` calls it.
- **`styles.css`:** the `.gun-*` rules.
  - The crosshair is a 14 px ring.
  - The count and label sit below the centre, in the HUD's type.
  - `.touch-fire` sits bottom right, above Use.

- [ ] **Step 1: Write the tests** (Review Focus 4):
  - **Hits.** With `r = aimRay(0, 0, 0, 0)` (eye 1.7, facing -z):
    - `aimAt(r, [husk(4, 0, -10, 1)])` is that Husk;
    - `husk(4, 0.4, -10, 1)` is null, because 0.4 is more than 0.35;
    - `aimAt(aimRay(0, 0, 0, 0.05), [husk(4, 0, -10, 1)])` is null: the ray is over 1.9 m there;
    - `aimAt(aimRay(0, 0, 0, -0.1), …)` hits.
  - **Nearest:** a person `'mara'` at (0, -5) in front of that Husk is the hit.
  - **Range:** a Husk at (0, -25) is null.
  - **Yaw:** `aimAt(aimRay(0, 0, π / 2, 0), [husk(7, 10, 0, 1)])` hits.
  - **Size:** a Husk of size 1.02 at (0.36, -10) hits, because its radius is 0.357.
  - **Labels:**
    - `aimLabel` of Husk 4 is "Cass's Husk", of Husk 0 'Your own Husk', and of Husk 20 'A Husk';
    - of person `'mara'` it is 'Mara', and of null ''.
  - **`gunView`:** `(gun 20, Husk 4, false)` is `{ bullets: 20, label: "Cass's Husk", hint: 'Click to fire' }`, and with touch the hint is null.
  - **The HUD:** `GunHud.show` writes 'Bullets 20' and the label; `show(null)` hides `.gun-hud`.
  - **The mouse:**
    - a `mousedown` with button 0 while locked gives one frame with `fire: true`, and the next frame `false`;
    - unlocked, or button 2, or filming, it gives `false`.
  - **Touch:**
    - `controlsShown(true, null, false, true)` is `'aim'`, and `(true, 'menu', false, true)` is `'none'`;
    - in `'aim'`, the Fire button is shown and the stick zone is hidden;
    - a tap on Fire gives `fire: true` once;
    - in `'all'`, Fire is hidden.
  - **`runControl`:** its pass-through of `armed` is tested in Task 9, which owns `game.test.ts`.
  - **`lookOnly`:** from a frame with `forward: 1` and `lookDX: 10`, x and z are unchanged and yaw equals what `movePlayer` gives for the same look.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/gun.test.ts tests/ui/gunHud.test.ts tests/game/input.test.ts tests/game/touch.test.ts tests/game/pause.test.ts tests/game/player.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(gun): aim by mouse or by touch, a crosshair that names whose Husk it is on, and twenty bullets".

### Task 6: The stand and its arithmetic (pure), and the landing beyond the door

**Files:**
- **Create:** `src/story/exitStand.ts`.
- **Modify:**
  - `src/story/beats/final.ts`: `exitSites` becomes `export { exitSites } from '../exitStand'`;
  - `src/render/beyond.ts`: the landing.
- **Test:**
  - create `tests/story/exitStand.test.ts`;
  - modify `tests/render/beyond.test.ts`, or create it.

**Interfaces:**
```ts
// src/story/exitStand.ts
export const STAND = {
  inside: 0.4,        // m you stand inside the door's line, on its axis
  front: 10, back: 14, // the Husks' two arcs: m from you
  step: 7.6 * Math.PI / 180, // front at ±(0.5, 1.5, 2.5, 3.5, 4.5)·step, back at ±(1, 2, 3, 4, 5)·step off the axis
  rows: [1.5, 2.05, 2.6, 3.15] as const, abreast: 0.55,  // the people's block: m inside the line, and across
  side: 14,           // how far across a freed person walks before turning away
  away: 40,           // and how far out they walk
  landing: 16,        // the flat landing beyond the door (render/beyond)
} as const;
export function exitSites(exit: Pick<ExitPlacement, 'cell' | 'side'>): SceneSite;  // moved from final.ts unchanged
export interface Placed { x: number; z: number; yaw: number }
export interface StandLayout {
  you: Placed;
  husks: readonly (Placed & { id: number })[];   // in `huskIds` order; each faces `you`
  people: readonly (Placed & { id: NpcId })[];   // in `people` order; each faces out
}
/** Husk slots on the two arcs round `you` (STAND.front, STAND.back, STAND.step), shuffled by rngFor(seed, 'exitstand'). */
export function standLayout(exit: Pick<ExitPlacement, 'cell' | 'side'>, seed: number, huskIds: readonly number[], people: readonly NpcId[]): StandLayout;
/** A freed person's way out: through the door beside you, along the wall to STAND.side across, then STAND.away out. */
export function walkOutRoute(exit: Pick<ExitPlacement, 'cell' | 'side'>, from: Placed): Pt[];

export interface ExitTally {
  bullets: number;
  /** Husks down by a hit, in order. */
  freed: number[];
  missed: number;
  /** People shot, in order; their Husks are `gone`. */
  killed: NpcId[];
  gone: number[];
  asked: 'no' | 'refused' | 'agreed';
  choice: 'walk' | 'stay' | null;
}
export function newTally(): ExitTally;                    // bullets GUN_BULLETS
/** A shot: a bullet spent; a Husk hit is freed, a person hit killed (and their Husk gone), null a miss. Ignored at 0 bullets. */
export function fireAt(t: ExitTally, hit: ShotTarget | null): void;
/** What is still there to hit: the shown Husks not freed or gone, and the column not freed or killed (walkers are not). */
export function standTargets(t: ExitTally, layout: StandLayout): ShotTarget[];
export type StandUse = 'lowerGun' | 'walkOut' | 'stayBehind';
export function standUse(t: ExitTally): StandUse | null;
export function standOver(t: ExitTally, huskIds: readonly number[]): boolean;
/** The four wayfinders all at CONFIG.FINAL.trustLevel or more (spec 10.3; Decision 20). */
export function allTrust(people: PeopleSave): boolean;
export function exitEnding(t: ExitTally, huskIds: readonly number[], book: EndingsBook): ExitEndingNo;
export function exitRoll(t: ExitTally, column: readonly NpcId[]): Ending;
```
- **The frame.** With `[ux, uz] = SIDE_UNIT[side]` and `o = cellCenter(cell)`:
  - the door's line is at `o + u · CELL/2`;
  - across is `[-uz, ux]`;
  - a point `f` m past the line and `a` m across is `o + u · (CELL/2 + f) + across · a`.
- **The places:**
  - **You:** at `f = -STAND.inside`, `a = 0`, yaw along `u`.
  - **A Husk slot** at radius `r` and angle `θ` (positive towards across) is `you + r · (cos θ · u + sin θ · across)`.
  - **People:** slot `k` is row `STAND.rows[k / 5 | 0]` at `f = -row`, across `[0, -0.55, 0.55, -1.1, 1.1][k % 5]`.
- **`walkOutRoute(exit, from)`,** with `s` = 1 when `from` is at across ≥ 0, else −1, is the points (across, f):
  - `from`;
  - `(0.9s, -0.9)` and `(0.9s, 1.0)`;
  - `(STAND.side · s, 1.5)`;
  - `(STAND.side · s, STAND.away)`.
- **`standUse`:**
  - `'lowerGun'` while `asked === 'no'` and no shot has been fired (freed, missed and killed all empty);
  - else `'walkOut'` when 0 (your Husk) is in `freed`;
  - else `'stayBehind'` once a shot has been fired;
  - else null.
- **`standOver`:**
  - every id in `huskIds` is in `freed` or `gone`;
  - or `bullets === 0`;
  - or `choice !== null`;
  - or `asked === 'agreed'`.
- **`exitEnding`:** Decision 22's order, with:
  - "every living other" being the ids in `huskIds` but 0, not in `gone`;
  - "a living other not freed" being such an id not in `freed`.
- **`exitRoll`:**
  - **out:** the column whose Husk (`huskOf`) is freed;
  - **lost:** `killed`;
  - **stayed:** the rest of the column;
  - each list is in cast order;
  - with `asked === 'agreed'`, out is `[]` and stayed is the column.
- **`beyond.ts`:**
  - `export function slopeHeight(z: number, x: number): number` is 0 for `z ≤ STAND.landing`. Past it, it is the fall and the rolls measured from the landing's edge: `-(z - L) · FALL + ROLL_HEIGHT · min(1, (z - L) / ROLL_RAMP) · sin(…)`.
  - `slopeGeometry` uses it.

- [ ] **Step 1: Write the tests** (Review Focus 1). `H = ALL_HUSKS` (0..19), and `C` is the cast's 19 ids.
  - **A:** twenty hits on 0..19 give `standOver`, ending 1, and the roll `{ out: C, stayed: [], lost: [] }`.
  - **B:** a miss, then hits on 1..19, gives bullets 0, `standOver`, and ending 4. The roll is out C, stayed [].
  - **C:** a miss, then hits on 0..18, gives ending 2, with stayed `['hollis']`.
  - **D:** `asked = 'agreed'` gives ending 3, with out `[]` and stayed C.
  - **E:** hits on 0..17, then `choice = 'walk'`, gives bullets 2.
    - With book `{ 7: …, 12: … }`, it is ending 8, and stayed is `['arlo', 'hollis']`.
    - With book `{ 7: … }`, it is ending 2.
  - **F:** a hit on person `'cass'`, then Husks 0..3 and 5..19, gives bullets 0, `gone` `[4]`, `standOver`, ending 2, and lost `['cass']`.
  - **G:** hits on 1..5, then `choice = 'stay'`, gives ending 2.
  - **H:** hits on 1..19, then `choice = 'stay'`, gives bullets 1 and ending 4.
  - **I:** a hit on 0, then on `'mara'`, then Husks 1, 3..19 (bullets 0), gives ending 2 and lost `['mara']`, though no Husk was left standing.
  - **`standUse`:**
    - at the start it is `'lowerGun'`;
    - after a hit on 3 it is `'stayBehind'`, and after a hit on 0 `'walkOut'`;
    - with `asked = 'refused'` and no shot, it is null.
  - **`fireAt` at 0 bullets** changes nothing.
  - **`allTrust`:**
    - with Mara, Ivo, Cass and Oren at 60, it is true;
    - with Oren at 49, it is false.
  - **The layout,** for exit `{ cell: c, side: 'S' }` with `o = cellCenter(c)`:
    - `you` is `{ x: o.x, z: o.z + 1.6, yaw: π }` (±1e-9);
    - the twenty Husk places are, as a set (±1e-9), `(o.x − r·sin θ, o.z + 1.6 + r·cos θ)`:
      - for r 10 and θ in ±3.8°, ±11.4°, ±19°, ±26.6° and ±34.2°;
      - and for r 14 and θ in ±7.6°, ±15.2°, ±22.8°, ±30.4° and ±38°;
    - each Husk's yaw faces `you`;
    - every Husk is at most 38° (+1e-9) off the axis from `you`, and at most `GUN_RANGE` away;
    - **Nothing hides a back Husk.** Seen from `you`, each back Husk's angle is at least `asin(HUSK_R · 1.02 / 10) + asin(HUSK_R · 1.02 / 14)` from every front Husk's, with `HUSK_R` 0.35 written here as a number;
    - the people's 19 places are inside the exit cell (`cellOf` is `c`);
    - the same seed twice gives the same layout, and seed 1 and seed 2 put Husk 0 in different slots.
  - **The targets:**
    - after a hit on Husk 4, `standTargets` lacks Husk 4;
    - after a hit on person `'cass'`, it lacks `'cass'` and Husk 4.
  - **The route:** for `walkOutRoute` from a block place:
    - every point after the first is at least 0.5 m from `you`;
    - the last is `STAND.away` m out;
    - every point after the first is at least 3 m from every Husk place.
  - **`exitSites`:** it is unchanged, and `final.ts`'s re-export equals it.
  - **The landing:**
    - `slopeHeight(z, x)` is 0 for z in {0, 8, 16} and any x;
    - it is below 0 at z 40;
    - every vertex of the slope with z ≤ 16 + CELL/2 in the built geometry has y 0.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/exitStand.test.ts tests/render/beyond.test.ts tests/story/final.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(exit): the stand at the door, the tally of shots, and the arithmetic of endings 1, 2, 3, 4 and 8".

### Task 7: The council and the exit night

**Files:**
- **Create:**
  - `src/story/beats/council.ts`;
  - `src/story/beats/exit.ts`;
  - `tests/story/council.test.ts` and `tests/story/exitBeat.test.ts`.
- **Delete:**
  - `src/story/beats/final.ts`;
  - `tests/story/final.test.ts`, whose kept points move to the two new tests.
- **Modify:**
  - `src/story/beats/index.ts`;
  - `src/story/ending.ts`: `columnFor` and `endingFor` go, and `presentIds` stays;
  - `src/story/scenes/act34.ts`: `council`, `finalStart` and `ending`;
  - `src/people/lines/rook.ts`;
  - `src/dev/shots.ts` and `src/dev/bench.ts`: `exitSites` from `../story/exitStand`.
- **Test:** modify `tests/story/ending.test.ts`, `tests/story/scenesAct34.test.ts`, `tests/people/linesRookMaraPell.test.ts` (Rook), `tests/dev/shots.test.ts` and `tests/dev/bench.test.ts` (the import path).

**Interfaces:**
```ts
// src/story/beats/council.ts
export function makeCouncilBeats(): Beat[];   // 'council': today's final.council, re-cut (Decision 14)
// src/story/beats/exit.ts
export const RESOLVE_SECONDS = 6;
export const WALK_OUT_SECONDS = 12;
export const MISSED_TOAST: string;            // today's, unchanged
export const YOU_FREE = 'Your own Husk is down. You can walk out.';
export const AGREED = 'Then nobody fires. We stay. All of us, together.';
export const REFUSED = 'No. Not after all of this.';
export const STAND_PROMPTS: Readonly<Record<StandUse, { prompt: string; verb: string }>> = {
  lowerGun: { prompt: 'Ask everyone not to fire', verb: 'Lower' },
  walkOut: { prompt: 'Walk out', verb: 'Walk out' },
  stayBehind: { prompt: 'Stay behind, and let them go', verb: 'Stay' },
};
export function makeExitBeats(): Beat[];      // 'exit.start', 'exit.door'
```
- **`council`:** as today's `final.council`, without the brands.
  - **The talk:** after the `council` scene, Rook's talk runs.
  - **On `council.tomorrow`:**
    - it sets `story.final = { day: day + 1, live: false, column: [], taken: [] }`;
    - it completes `council`;
    - it toasts 'Tomorrow at dusk, everyone walks to the door with you.'
- **`exit.start`:** at the dusk of `final.day`, with the player in the base:
  - it cues `finalStart` (site `campfire`, crowd `presentIds`);
  - it sets `final.column`: the cast that is alive and `arrived` by that day, in cast order;
  - it sets `final.live = true`;
  - `dueAt`, `MISSED_TOAST` and the roll-over to tomorrow are as today.
  - **While live and walking:**
    - **`stage`:** `{ kind: 'column', index }` for each of the column;
    - **`rules`:** `{ holdNight: true, gatesHeld: true, exitLive: true }`.
- **`exit.door`'s phases** are `walk`, `open`, `stand`, `resolve` and `done`.
  - **`walk` → `open`,** on `panel` `win`:
    - **The layout:** `huskIds = [0, ...column.map(huskOf)]` sorted; `layout = standLayout(world.exit, seed, huskIds, column)`.
    - **The cues:**
      - `{ kind: 'husks', stand: layout.husks }`;
      - `{ kind: 'scene', id: 'ending', site: { ...exitSites(world.exit) } }`;
      - it completes `final`.
    - **`props`:** from here they include `{ id: 'beyond', state: 'on', … }`, as today's ending does.
  - **`open` → `stand`,** on `sceneDone` `ending`:
    - it cues `{ kind: 'place', spot: layout.you }`;
    - `tally = newTally()`.
  - **In `stand`:**
    - **`rules`:** `{ pace: 0, sprint: false, armed: true, holdNight: true }`.
    - **`hud.gun`:** `{ bullets, targets: standTargets(tally, layout) }`, and `hud.items` is null.
    - **`stage`:**
      - the column not freed or killed hold their block places (motion `'idle'`);
      - a freed person guides along `walkOutRoute`, and is hidden once `WALK_OUT_SECONDS` have passed and `c.seenBy(id)` is false;
      - a killed person is hidden.
    - **`uses`:** for `standUse(tally)`, one use at `layout.you`, reach 3, priority 10, with `STAND_PROMPTS`' prompt and verb.
    - **On `fire`:**
      - it takes `hit = aimAt(aimRay(c.player.x, c.player.z, yaw, pitch), standTargets(tally, layout))`, calls `fireAt(tally, hit)`, and cues the `shot` sound at the player;
      - **a Husk:** `huskDown` its id; when it is 0, it toasts `YOU_FREE`;
      - **a person:** it cues `{ kind: 'cut' }`, and `huskDown` their Husk;
      - **a miss:** nothing more.
    - **On `lowerGun`:**
      - **`allTrust(c.people)`:** `say` Mara `AGREED`, and `asked = 'agreed'`;
      - **else:** `say` Mara `REFUSED`, and `asked = 'refused'`.
    - **On `walkOut` and `stayBehind`:** `choice` becomes `'walk'` or `'stay'`.
    - **`standOver`** moves it to `resolve`.
  - **`resolve`:** after `RESOLVE_SECONDS` of steps:
    - it completes `end`;
    - it cues `{ kind: 'end', n: exitEnding(tally, huskIds, c.book), ending: exitRoll(tally, column) }`;
    - it moves to `done`.
  - **A reload mid-stand** starts again from the dawn save, where `final.live` is false.
- **The scenes** (Decision 25):
  - **`council`'s lines** (Rook at the fire, the crowd present):
    1. rook: 'Everyone. Sit.'
    2. rook: 'The door is found. Six glyphs, and the dial takes them.'
    3. mara: 'And the box is open. Twenty bullets. You all heard the rule.'
    4. tamsin: 'One for each of us.'
    5. bram: 'And if somebody misses?'
    6. mara: 'Then somebody stays. That is the rule of twenty.'
    7. rook: 'We go together, or we talk again. Nobody goes alone.'

    A line nobody present can say is dropped, as today.
  - **`finalStart`'s lines:**
    1. rook: 'It is time. Close behind, all of you.'
    2. mara: 'Nobody runs ahead. Nobody falls behind.'
    3. ivo: 'The gates are held. Walk.'

    Its beams stay.
  - **`ending`,** 10 s:
    - **Cast:** Mara at `door(-1.0, 0.9)` and Rook at `door(-1.0, -0.9)`, with no crowd.
    - **Camera:** `door(-0.4, 0, 1.7)` looking at `door(10, 0, 1.4)` throughout.
    - **Lines:**
      1. mara: 'Here. Twenty.'
      2. rook: 'Every one you hit, one of us walks.'
      3. mara: 'Know them by what they wear. Then take your time.'
    - **`endAt`:** `door(-0.4)`.
- **Rook:**
  - **`councilOffer`'s opener** needs `m.code` and `m.box` (it was `m.exit`). Its lines:
    - 'You found the door. And the box is open.'
    - 'Then we decide it here, all of us, at the fire.'
    - 'Twenty bullets, and twenty of us. It has to be all of us, or it is not leaving.'
  - **`choice`'s replies:**
    - 'Tomorrow night.' sets `council.tomorrow` and goes to `settled`;
    - 'Not yet.' goes to `end`;
    - 'Tonight.' goes.
  - **`settled`'s lines:** 'Tomorrow night, then. At dusk we walk to the door together.' and 'Sleep tonight. Nobody sleeps tomorrow.'

- [ ] **Step 1: Write the tests:**
  - **No death** (Review Focus 2):
    - no file under `src/story` contains `killNpc`, read with `fs` as `tests/purity.test.ts` reads sources;
    - on a walk with the column out and a catch event, nobody is `dead.*`.
  - **The council:**
    - its scene, then the talk; `council.tomorrow` on day 41 gives `final.day` 42, `m.council` 41, and no swings added;
    - `TALK_SETS.rook` lacks `council.tonight`;
    - `checkScript(SCRIPTS.rook)` passes, and the council scene holds 'Then somebody stays. That is the rule of twenty.'
  - **The start:**
    - at dusk on day 42 in the base, it cues `finalStart`, and the column is the 19 cast in cast order;
    - while live, `rules` has `holdNight`, `gatesHeld` and `exitLive`, and not `noisy`;
    - at that dusk out of the base, it toasts `MISSED_TOAST` and `final.day` becomes 43.
  - **The door:**
    - `panel` `win` cues `husks` with 20 entries equal to `standLayout(…)`'s Husks, then the `ending` scene, and sets `m.final`;
    - `props` shows `beyond` `'on'`.
  - **The stand:**
    - `sceneDone` `ending` cues `place` at `layout.you`;
    - `rules` has `pace` 0, `armed` true and `sprint` false;
    - `hud.gun.bullets` is 20, and the use is `lowerGun` with prompt 'Ask everyone not to fire'.
  - **A shot at a Husk:** `fire` with the yaw and pitch from `you` to Husk 4's chest (1.2 m) cues the `shot` sound and `huskDown` 4. Then:
    - bullets are 19;
    - Cass's stage call is `guide`;
    - after 12.1 s of steps with `seenBy('cass')` false, it is `hidden`, and with `seenBy` true it is still `guide`;
    - `standTargets` lacks Husk 4.
  - **A shot at a person** (Review Focus 2): `fire` aimed back at the block's first place (the column's first, Rook, in the front row's centre, chest high) cues `cut` and `huskDown` 1. Rook's stage call is `hidden` from that step, and no call ever gives him a motion other than `'idle'`, `'walk'` or hidden.
  - **Every Husk can be hit:** for each of the twenty, `aimAt` from `you` at its centre, chest high (1.2 m), among all twenty is that Husk (Review Focus 4).
  - **Arithmetic, end to end** (Review Focus 1):
    - firing at each of the 20 Husks in turn, then 6 s of steps, cues `{ kind: 'end', n: 1 }` with `out` the column, and sets `m.end`;
    - a fire at the empty sky first, then at Husks 1..19, cues `n: 4`;
    - `lowerGun` with the four wayfinders at 60 says `AGREED` and ends `n: 3`;
    - with Oren at 40, it says `REFUSED`, `uses` is empty, and the stand goes on;
    - hits on 0..17, then `walkOut`, with `c.book` holding 7 and 12, cue `n: 8`.
  - **The scenes:**
    - `ending`'s lines are exactly the three above, and its `endAt` resolves to `layout.you`'s spot;
    - no `council` or `finalStart` line matches `/code|rule three|trap|core/i`;
    - `tests/ip-names.test.ts` passes.
  - **The dev imports:** the shots and bench tests pass, with `exitSites` from `exitStand`.
- [ ] **Step 2: Implement.** Move `final.test.ts`'s points that still hold (`dueAt`, the missed toast, the held night, `exitSites`) into the new files.
- [ ] **Step 3: Run** `npx vitest run tests/story/council.test.ts tests/story/exitBeat.test.ts tests/story/ending.test.ts tests/story/scenesAct34.test.ts tests/people/linesRookMaraPell.test.ts tests/people/scripts.test.ts tests/dev/shots.test.ts tests/dev/bench.test.ts tests/ip-names.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(exit): the council picks tomorrow night, everyone walks to the door, and you spend twenty bullets on twenty Husks".

### Task 8: The props, twenty Husks at once, and the shot

**Files:**
- **Modify:**
  - `src/render/storyProps.ts`: `roots` and `box`;
  - `src/game/nightFlow.ts`: `standAll`, and a figure per id;
  - `src/audio/storySounds.ts`: `shot`;
  - `src/story/ids.ts`: `'shot'` in `STORY_SOUNDS`.
- **Test:** modify `tests/render/storyProps.test.ts`, `tests/game/nightFlow.test.ts`, `tests/audio/storySounds.test.ts` and `tests/story/ids.test.ts`.

**Interfaces:**
- **`roots`:**
  - **Built:** in the props' constructor, as one merged geometry per wall for each state, from a fixed seeded list of 12 tapered strands. The strands are grey-white, 0.06 to 0.16 m thick, and cover a 3 m by 5 m patch of the face. A key gives the same strands each time.
  - **The burnt state:** the same strands, cut to their lowest 0.6 m and charcoal (vertex colour), with soot.
  - **The material:** one `MeshStandardMaterial` with `vertexColors`, compiled with the rest.
  - **What is drawn:** one mesh per shown wall, for its state.
- **`box`:**
  - a strongbox 0.8 by 0.5 by 0.5 m, with a band and a chain to the wall;
  - **the meshes:** two, the body and the lid, the lid turned 100° about its back edge when `'open'`.
- **`NightFlow`:**
  - **`stand(id, at)`** keeps one figure per id, a `Map`, so many stand at once. Its other rules (stage 4) hold.
  - **`standAll(list: readonly HuskStand[])`:**
    - it stands each one;
    - it sinks every stood id not in `list`;
    - `standAll([])` sinks all.
- **`shot`:** a recipe in the existing pattern: a 0.02 s noise crack with a fast decay, under a 0.25 s low thump, and 0.5 s in all.

- [ ] **Step 1: Write the tests:**
  - **The draws** (Low stays light):
    - with the four `roots` views and the `box` view shown, the new meshes add at most 6 draws and under 2,000 triangles;
    - `roots` with key `'root.2'` builds the same vertex count twice;
    - `'burnt'` has fewer triangles above 0.6 m than `'grown'`;
    - `box` `'open'` turns the lid's rotation 100° (±0.5°).
  - **No mid-run compile:** the props' materials are among those built at the start, as the file's existing compile test checks for the others.
  - **The twenty** (Review Focus 4):
    - after `clear()`, `standAll` with 20 entries for ids 0..19 shows 20 figures;
    - each figure's rag colour is `huskLook(id).rag` and its scale `huskLook(id).size`;
    - `flow.husks` stays empty;
    - `stand(4, null)`, then `animate` for `SINK_SECONDS` plus 0.1 s, leaves 19 shown and the pool holds one more;
    - `standAll([])` sinks all.
  - **The sound:** `'shot'` is in `STORY_SOUNDS`, and its recipe exists and lasts at most 0.6 s, as the file's test for every sound checks.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/render/storyProps.test.ts tests/game/nightFlow.test.ts tests/audio/storySounds.test.ts tests/story/ids.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(world): root walls and the box drawn, twenty Husks stood at once, and the shot".

### Task 9: Into the run, a later chapter's start, and the stage's gate

**Files:**
- **Modify:**
  - `src/game/Game.ts` (hot);
  - `src/game/chapterStart.ts`.
- **Test:** modify `tests/game/game.test.ts` and `tests/game/chapterStart.test.ts`.

**Interfaces:**
- **`Game.ts`:**
  - **The break host:** `this.breaks`'s host gains `roots: rootBreakables(this.world)`.
  - **The story parts:**
    - `ignite: (id) => this.breaks.ignite(id, false)`;
    - `husks: (list) => { this.night.clear(); this.night.standAll(list); }`;
    - `huskDown: (id) => this.night.stand(id, null)`;
    - `cut: () => { this.ui.blackout.start(CUT_FADE, () => {}, null); }`, with `CUT_FADE = 0.12`.
  - **The step:** with `rules.armed`:
    - **The look:** `lookOnly` replaces `movePlayer`.
    - **A shot:** on `input.fire`, it calls `this.storySystem.fire(this.player.yaw, this.player.pitch)`, then raises the pitch by `GUN_RECOIL`, clamped to `MAX_PITCH`.
    - **The HUD:** `this.ui.gun.show(gunView(hud.gun, aimAt(aimRay(x, z, yaw, pitch), hud.gun.targets), this.control.touch))`.

    Otherwise it shows `ui.gun.show(null)`.
  - **`RunControl`'s host:** `armed: () => this.storySystem.rules().armed`.
- **`chapterStart.ts`:**
  - `CHAPTER_1_FLAGS` gains `F.boxSet`;
  - `CHAPTER_3_FLAGS` gains `outcomeFlag('whisper', 'trust')` and `burntFlag(RIGHT_ROOT)`;
  - the chapter's mission loop marks `box` already, as a chapter 3 main mission.

- [ ] **Step 1: Write the tests:**
  - **The roots:** `game.breaks.host.roots` holds 4 pieces, the first `'root.0'`.
  - **The story's cues reach the run:**
    - an `ignite` cue for `'root.1'` burns it, so `burnt.root.1` is set after `BURN_SECONDS` + 0.1 s of steps;
    - a `husks` cue of 20 leaves `game.night.husks` empty and 20 figures stood;
    - after `huskDown` 4, there are 19.
  - **Armed** (`vi.spyOn(game.storySystem, 'rules')` returning `{ ...FREE_RULES, pace: 0, sprint: false, armed: true }`):
    - a frame with `forward: 1` leaves x and z unchanged;
    - `lookDX` turns the yaw;
    - a frame with `fire: true` calls `storySystem.fire` once with the yaw and pitch, raises the pitch by 0.03, and shows `.gun-hud`;
    - with `armed` false, `.gun-hud` is hidden.
  - **The retry** (Review Focus 3):
    - **The touch set:** in touch mode with `armed` true and no pause, the touch controls show `'aim'` (`RunControl`'s new host field).
  - **The run:** a run loaded from the slot's dawn save at cycle 42, with `story.final = { day: 42, live: false, … }`.
    - **What it checks:** after `game.flow({ kind: 'win', n: 2, ending: E })`:
      - the slot's save still has cycle 42, and no `resume`;
      - the end summary has `endingNo` 2 and `retry` true;
      - nothing was written to the slot after the load.
  - **A later chapter's start:**
    - `chapterSave(4, SEED)` has `box.set`, `m.box`, `m.whisper.trust` and `burnt.root.0` among its flags, and `coreDoorOpen` true;
    - on day 40 `council` is open;
    - `chapterSave(3, SEED)` has `box.set` and not `m.box`.
- [ ] **Step 2: Implement.** Keep the `Game.ts` hunk to the imports, the parts, the host field, and the armed branch of the step.
- [ ] **Step 3: Run the stage's gate:** `npm test && npm run typecheck && npm run build`. Expected: all PASS, and the build writes `dist/`.
- [ ] **Step 4: Commit** with the message "feat(exit): the root walls, the box and the stand join the run".

## Self-review notes

- **Spec coverage:**
  - **8:**
    - the box and its password: Task 4;
    - the gun out only once the exit is found, kept in the box until the exit night: Tasks 4 and 7;
    - the right password working on a first play: stage 7's keypad, reading `boxPassword`.
  - **8.1:**
    - the Husks come at the exit: Tasks 7 and 8;
    - what a shot does: Tasks 6 and 7;
    - the arithmetic: Task 6;
    - recognisable Husks: Task 8's rags and Task 5's labels;
    - mouse and touch: Task 5.
  - **9.1:**
    - the whisperers' two pages, and the six-glyph panel unchanged: Task 3;
    - the council: Task 7;
    - the root wall: Task 2;
    - the final run becoming the exit scene: Task 7.
  - **9.2 chapters 3–4:** rows 12–18: Task 1, filled by Tasks 2, 3, 4 and 7.
  - **9.3:** Arlo after `kill`, unchanged by keeping the id.
  - **9.5:** Wren's hint: Tasks 1 and 2.
  - **10.1:** the exit retry from the dawn before: Tasks 1 and 9.
  - **10.3:** endings 1, 2, 3, 4 and 8's exit half: Task 6; ending 15: Task 2.
  - **10.6:** Task 7's `cut`.
  - **5.4:** Task 3.
  - **15:**
    - the core door as burnt: Task 2;
    - `trust` or `confront`: Tasks 1 and 3.
  - **17:** each exit ending tested: Task 6, scenarios A–I.
- **Stage hand-offs met:**
  - stage 5's Decision 15: Task 3;
  - stage 3's `killNpc`: Task 7 deletes `final.ts` and scans `src/story`;
  - stage 3's box scene at the trial: Task 4;
  - stage 8's `ignite`: Task 2;
  - stage 4's Husks by id, `ownerOf` and `HUSK_LOOKS`: Tasks 5, 7 and 8.
- **Left for later stages:**
  - **Stage 7:**
    - `gun.ts` (`aimRay`, `aimAt`, `aimLabel`, `GUN_BULLETS`, `GUN_RECOIL`);
    - `box.ts` (`boxPassword`, `knownPassword`, `boxSite`, `F.boxSet`);
    - the `box` prop's states;
    - `StoryRules.armed`, the `fire` input, `GunHud` and the touch `aim` set;
    - the `cut` cue for a person shot, never shown.
  - **Stage 9:** it rebases on `MISSION_IDS` (with `'box'`), `BreakHost.roots`, and `Game.ts`'s new hunks.
  - **Stage 10:**
    - the movie of ending 8 (the maker) after the `end` cue with `n` 8;
    - ending 15's movie, the walls growing into the base overnight;
    - each exit ending's movie, which may build on the `ending` scene's id.
- **For the master review:**
  - delete what Decision 10 retired, with the dev views that still draw it;
  - delete `SaveData.resume: 'dusk'` once no old save can hold one;
  - delete `FINAL.brands` and `FINAL.catch`.
