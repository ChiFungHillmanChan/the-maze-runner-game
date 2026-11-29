# Living maze, Phase 4: The story — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The living maze gets its story. A New Game opens on a 10-second trailer. The 15 beats of spec §7 then play out across four acts: arrival and the three rules, the first night, gate blocks, the runner test and your name, the first run, the rescue, the whisperers, the fire trap and the core door, the code, the council, the final run as a live column, and the ending. Short movies play in the engine and can always be skipped. A Missions tab tracks the story, and every conversation is written to the end.

**Architecture:**
- **A new pure folder, `src/story/`.** It follows the rules of `src/core/**` and `src/people/**`.
  - **Beats.** Each beat is a small pure object. Its `step(ctx, inputs, out)` reads the run (`StoryCtx`), changes only the story, people and runner state, and emits `StoryCue`s for the game to carry out: play a scene, open a talk, give a page, lure a Husk. Its other parts (`uses`, `stage`, `rules`, `hud` and `props`) are worked out from saved state every step, so a reload rebuilds them.
  - **Missions** are a data table over the people flags (`m.<id>`).
  - **Scenes** are data (`Scene`). The pure `sceneFrame(scene, t, anchors)` turns a scene and a time into a camera, actor marks, a subtitle and overlay values. The game only applies those frames, so a scene is tested without a GPU.
- **Game side.**
  - `CutscenePlayer` (a `RunSystem` with a new pause reason `'scene'`) plays scenes.
  - `StorySystem` builds `StoryCtx`, runs the beats and carries out cues through `storyHost.ts`.
  - The pure `Director` stages people over their routines.
- **Phase 3's runner life, map, deaths and board** are already built when Phase 4 starts. Phase 4 calls them by their real names (see **Consumes from Phase 3**).

**Tech Stack:** TypeScript 7, three 0.187, Vite 8, and Vitest 5 in the `node` environment. Tests have no DOM, so every decision goes in a pure helper, and that helper is what gets tested.

**Spec:** `docs/superpowers/specs/2026-11-26-living-maze-design.md`.
- It implements §7 (the spine), §11 (short movies), §12 (controls), §13 (sound) and §16 (verification).
- §2's anti-goals bind every scene. §8, §9 and §10 bind the seams and the saves.
- The Phase 2 plan is the house style. Read the part of the spec your task implements.

## Decisions

From the brief (binding):
- **P4-R1 Scope:**
  - Phase 4 builds:
    - the cutscene player, the trailer and every scene;
    - the 15 beats;
    - overhearing;
    - the fire trap and the core door;
    - the pages and code split;
    - the council, the final run and the endings;
    - the rest of the writing.
  - Phase 2's P2-R2 hands Phase 4 two things: the trust lost at the gate scenes, and the Missions tab.
  - Phase 3 owns the runner test, the runner role, the map stages, the Chart House board, the schedule, the charting and NPC deaths. Phase 4 calls these through Phase 3's seams and never re-implements them.
- **P4-R2 Parts:**
  - **4a** is the cutscene player, the trailer, the scene system and the mission tracker core.
  - **4b** is the other beats, overhearing, the fire trap, the core door, the council, the final run, the endings and the last writing.
  - Each part ends in a playable game that passes the green gate.
- **P4-R3 Tests:** the §16 story playthrough (every mission's prerequisites, both rescue branches, no stranding) is a pure test suite (Task 33).
- **P4-R4 Cutscenes** are built in code and skippable. The scene format is named, and a scene is tested without a GPU.
- **P4-R5 Parallel lanes:** tasks are file-disjoint within a wave. Pure-core work comes first. The shared hot files are touched by as few tasks per wave as possible. The writing is cut per character group.

Planner's calls (the cost if wrong in brackets):

**Scenes and pacing**
- **C1** `src/story/**` is pure, and `tests/purity.test.ts` scans it. [one folder]
- **C2 The scene format.**
  - A `Scene` (in `src/story/scene.ts`) is a set of keyed tracks:
    - camera keys;
    - an actor cast and marks, plus an optional crowd block;
    - subtitle lines;
    - one-shot cues: sound, fade, flash, lights, prop, card.
  - Every position is an `At` relative to an anchor (`'player'`, a place slot, an NPC, or a site point the beat passes), never a world coordinate. So one scene fits every seed.
  - `sceneFrame` is pure. A scene is tested by asserting frames at chosen times, and by `checkScene`, which flags:
    - a camera that does not end on the player's eye;
    - lines that are too long or overlap;
    - unknown speakers;
    - actors that end inside a solid;
    - a scene that runs too long.
  - The game side only applies frames. [a timeline editor later]
- **C3 Scenes are filmed from beside the player, with no player body.** Every scene's last camera key is the player's eye at the scene's end spot (within 0.05 m), so handing back control is seamless. [a player model]
- **C4 Skipping.**
  - Hold Space or Esc, or the touch Skip button, for 0.5 s, and a ring fills. A press that skips must be let go before it can count again, so a hold never carries into the next scene.
  - Watching a scene and skipping it end in the same state. Beats act only on `sceneDone`, and scene cues are presentation only.
  - Time stops: the new pause reason `'scene'` outranks talk, menu and focus. A scene keeps the pointer lock, and a lost lock never pauses a scene. If Esc frees the mouse, the run waits for a click once the scene ends.
  - Scenes wait in a queue while a talk, menu, blackout, hidden tab or hiding spot is up, and two scenes never play at once. [one pause reason]
- **C5 Missions** are data. A mission is done when its flag `m.<id>` is set; ids are lowercase to fit `FLAG_NAME`.
  - Earliest days, taken verbatim from the spec: test 6 (Phase 3's `RUNNER_TEST.day`), rescue 15, whisper 20, Pell's forecast 22 (Phase 3's `MAP.pellDay`), council 40. A later window never closes.
  - The act is derived by `actFor`, and only Phase 4 writes `story.act`:
    - act 1 to start;
    - act 2 once you are a runner: `runnerStatusOn` is not `'none'`, so from the day after the pass;
    - act 3 once the whisper mission opens;
    - act 4 once the council opens. [a table]
- **C6 Story choices are talks:** Ivo's help or leave, Rook's evening, the whisperers' pages, and Ewan's build. Walking away leaves a choice open. Beats read flags, and a choice that can be repeated (Ewan's build, the first run) is a talk *signal*. [one Effect kind]

**Act 1 and the runner test**
- **C7 Earn your place** means duty flags with three different partners. These are Phase 2's `duty.<npc>` flags. [one number]
- **C8 Gate blocks.**
  - They are Phase 4's. They happen while `runnerStatusOn` is `'none'` (through the pass day), when you cross a gate's trigger line (2 m inside the opening, heading out) while the gate is open.
  - There are four variants, played in turn: Rook & Bram, Kit & Fen, Tamsin & Ewan, Juno & Rook.
  - Each costs trust `rule` −4 with both blockers, at most once a day with each.
  - You end 4 m inside the gate, facing in. [four pairs]
- **C9 The runner test is Phase 3's** (its C5): the course along the south wall, three pairs of posts, the 27 s limit, the sprint slam, free retries, the run line and every fail line. Phase 4 adds only the story:
  - Phase 3's post stays bare (`canOfferTest`) until Mara has set the test (`mara.test`). After a pass it stays open for reruns.
  - `testIntro` plays when Mara sets it.
  - A pass heard through `onTestResult` completes `test` and plays the flash or `testPass` (C10). Any pass under `STORY.fastTest` (23 s, against Phase 3's two-burst run of about 24 s) sets `test.fast`, so Oren comes round.
  - `m.test` also completes from the runner block alone (Alt+T, an old save), with no scene. [a time]
- **C10 Your name.**
  - You type it in the flash. The suggestion is seeded from 24 original names.
  - It is 1–16 characters: letters, spaces, apostrophes and hyphens. `{name}` in lines reads "newcomer" until then.
  - The flash comes with the test's pass. It comes earlier at the first `onSlam(true)`, a sprint into anything in the base. The slam that ends the test belongs to the pass, so it never brings a second flash.
  - The welcome scene plays only at the test. Otherwise everyone's next talk greets you by name for 3 days. [one overlay]
- **C11 Map stage 1 comes at the test,** as §8's table says and Phase 3's S1 rules, not at the first run, where §7 beat 6 puts the mini map. Mara teaches the map on the first run. [one day earlier]
- **C12 The first run** is on Phase 3's `'first'` day, when the rota puts you and Mara on zone A.
  - Mara waits until t 300 at the gate nearest zone A's first landmark. Her talk starts the run with signal `firstRun`, offered that day only.
  - She guides you there and back, waiting whenever you fall more than 8 m behind. Her stage role wins over Phase 3's maze pose for her.
  - The run is done when you re-enter the base after reaching the landmark. A first run not made that day completes on your next return from the maze, on your own, because from then on the rota sends Mara elsewhere. [one route]

**The rescue (Act 2)**
- **C13 When the rescue starts.**
  - It needs a day ≥ 15 on which `runnerStatusOn` is `'runs'`, with you outside the base in the zone Phase 3's rota gives you (`StoryCtx.zone`), at day t ≥ 420.
  - It also needs the "you can't both get back" window: your path home must be longer than `secondsLeft × walk × 0.5` but no longer than `(secondsLeft − 20) × walk`.
  - Ivo is placed 6–14 path steps away and out of sight. The cache is a dead end 3–8 steps from him.
  - Once he is found, `keepOut(ivo, day)` stops him coming home or charting that dusk.
  - His cry sounds every 6 s. Reaching 3 m from him plays the scene, then his choice.
  - If you don't reach him by dusk, or you go back into the base first, nothing happened, and it tries again on the next runner day. [a window]
- **C14 How the rescue ends.**
  - **Help:** you move at half pace with no sprint, and Ivo follows 1.2 m behind. E at the cache settles him.
  - **The night:**
    - Husks around the cache step too: a second watch centre.
    - Every 30 s, and at once when you are noisy within 16 m of him, the nearest patrolling Husk within 20 cells is drawn to him.
    - A Husk within 1.5 m of him while you are more than 12 m away means he is lost.
  - **Safe at dawn,** he comes out, and once he is home: `rescue.home`, +15 trust with everyone present, the rescue's forecast (`grantForecast(runner, 'rescue')`, map stage 2), and Sol talks.
  - **Lost:** `rescue.lost`, `killNpc(ivo)`, a dawn scene of the open slab, and Sol still talks, because you stayed out.
  - **Leave** is settled when you enter the base: `rescue.left`, `killNpc(ivo)`, −10 trust with Mara, Cass, Oren, Juno, Kit and Rook, and Sol stays silent.
  - **Undecided:** he stays pinned at the site, and the same night rules apply.
  - Death reloads the morning. [the trust list]
- **C15 Pell's forecast, "later and with less" (§7.8, §8).** It covers the rescue's nights, tomorrow and the two after: Phase 3 sets `MAP.forecast.pell` to 3, the same as `rescue`. "With less" means later, with no trust jump, and Sol stays silent.
  - Phase 3 grants it itself, by trust, from day 22 (`pellForecastDue`, then `grantForecast(r, 'pell')` with Pell's toast).
  - Phase 4 gates it on the branch through that seam: `pellForecastDue` also needs the rescue settled without Ivo home (`rescue.left` or `rescue.lost`). So a player who brings Ivo home has the rescue's grant, and Pell's never comes ahead of a rescue still to happen.
  - Phase 4 writes no forecast talk for Pell. [one condition]

**The whisperers, the fire and the code (Act 3)**
- **C16 Overhearing.**
  - It starts after Kit's tip.
  - You must be crouched, unseen by all three, not hidden, and within 8 m of their meeting spot while they meet.
  - 10 s of listening, kept through the meeting, gives the next of six fragments, one a day. Four fragments finish beat 9.
  - Fragments go in the journal under **Overheard** on the Pages tab. [one meter]
- **C17 The whisperers' pages.** Dace holds page 1 and Wren page 2; Lio holds none. There are two ways to get them:
  - by trust: a reply at trust level 2;
  - by confronting them: four fragments plus what Sol told you, or all six fragments, at a cost of trust `confront` −5. [two holders]
- **C18 The page split.**
  - Pages 1–2 are held by the whisperers (cell −1). Pages 3–4 are in the two vaults, and pages 5–6 in the sealed zone.
  - The hint chain stays: page n hints at n + 1. The held pages hint at the meetings without naming anyone. The sealed pages are described by `compassWord` from the core door.
  - A Phase 2 save keeps its page numbers, and each glyph follows its number. [re-placing pages]
- **C19 Ewan builds** after the whisper beat. Resin 3 and logs 4 make one trap and a firebrand of 6 swings. He builds again later at the same cost. [tuning]
- **C20 The trap.**
  - Set it in any dead end of zones A–F: not a vault, the sealed zone, the exit or a hide spot. Light it after dark.
  - It burns until dawn, drawing Husks within 30 m every 10 s.
  - A Husk within 1.5 m of it burns (a scene) and drops its core. E picks up the core; E at the core door's socket opens the door (a scene) through `Doors.openCoreDoor()`, and Phase 3's `mapStage` follows `run.coreDoorOpen` to stage 3.
  - Only one trap can be set at a time. Phase 1's six-pages door opener is removed. [one trap]
- **C21 Firebrand.** E or Use swings it (priority 3) while a Husk is within 3 m and in view. Husks within 3.5 m ahead flee for 4 s. Swings are 2 s apart, and there is no new key. [one priority]
- **C22 The exit panel** answers only at night in the final run.
  - By day, the prompt is "The dial is cold. It wakes only after dark."
  - At night before the final run, it is "Not without the others."
  - `m.exit` is set by entering the exit's cell. [two lines]

**The council, the final run and the ending (Act 4)**
- **C23 The council.**
  - Rook offers it once code and exit are done and the day is ≥ 40.
  - The council scene plays at the campfire, with everyone present.
  - Then Rook asks when: Tonight (by day only), Tomorrow night, or Not yet (he asks again at your next talk).
  - Ewan hands out three firebrands. [one choice]
- **C24 The final run.**
  - **Start.** At dusk t 0 of the chosen day, with you in the base (if you are not, it moves a day):
    - the final save is written (`resume: 'dusk'`, with you 4 m inside the gate nearest the sealed zone);
    - then the jamming scene plays.
  - **The column.** Everyone present, alive (`isAlive`) and at trust level ≥ 2 follows you, highest trust first, 1.4 m apart on your trail.
  - **The run.**
    - The gates are held open, but Husks never enter the base. Phase 3's locks stay shut.
    - The night holds at t 148, and the column counts as noise.
    - A Husk within 1 m of the last follower takes them: a short scream, `killNpc`, and the Husk leaves. They stay staged `hidden`, since Phase 3's `absentAt` drops a non-runner only from the next day.
    - The panel stays live with no pause, and a wrong code locks it for 3 s.
    - Death reloads the final save, and there is no sleep. [the held moment]
- **C25 The ending.**
  - Beyond the door is a grass slope under an open dawn sky, and the scene walks the column out.
  - The end screen gives the roll call: out, stayed, lost.
  - The slot is cleared, as on a win today. [the set]

**Engine and wiring**
- **C26 Saves stay Phase 3's v4.** They gain an optional, leniently read `story` block and `resume: 'dusk'`, with no v5.
  - Why no v5: both fields are optional. A missing `story` is derived by `migrateStory`, and a missing `resume` means dawn. So a v4 save from Phase 3 loads with no migration step, and nothing needs a version to tell it apart. A v5 would add a migration and an import check for nothing.
  - The slot keys, the export's `v` and `importSave`'s check stay Phase 3's.
  - `migrateStory` marks:
    - trailer, arrival and the first night done for a save past cycle 0;
    - place and test done for a save whose runner block has a pass;
    - ready and kill done for a save with the core door open. [two fields]
- **C27 Talk engine additions.**
  - `{name}` in lines.
  - Conditions `rescue`, `stores` and `allFlags`.
  - Effects `scene` and `signal`.
  - Flag chains `x.1..n` count as one flag in `checkScript`.
  - `offers()`, which finds the path to a reply. [engine growth]
- **C28 Staging order:**
  - a playing scene's actors win;
  - then beat roles (hold, follow, guide, column, hidden);
  - then the routine.
  - After a scene, an actor holds until it has been out of view for 0.5 s, or 20 s pass. [one rule]
- **C29 New sounds** are synthesised one-shots in `audio/storySounds.ts`. Voices stay murmurs. [tuning]
- **C30 No adapter.** Phase 4 starts from Phase 3's finished code and calls it by its real names (**Consumes from Phase 3**).
  - `src/story/**` imports only Phase 3's pure modules: `people/runner.ts`, `lives.ts`, `rota.ts`, `runnerPlaces.ts`, and the types of `runnerTest.ts`.
  - The game side reaches `RunnerSystem` through `StoryParts`.
  - Phase 4 has no stubs, and no flags or save fields of its own for runner state, map stages or deaths. [none]
- **C31 Derived, not cued.** Story props, your pace, the held night, held gates, column noise and sleep all come from beats' `rules`, `props` and `stage`, worked out from saved state. A reload rebuilds them. [none]
- **C32 4a carries beats 1–2** (the trailer, and arrival with Rook's tour) as the scene system's proof; 4b carries the other 13. [one beat earlier]
- **C33 Rook's tour.** After the rules, Rook offers a walk round with five stops: cookhouse, fields, healer, Chart House, campfire. A subtitle plays at each stop. Saying no, or walking more than 25 m off, ends it. [five stops]

**Reconciled with Phase 3** (Phase 3's plan wins on every seam; this plan was first written before it existed):
- **The seam stubs are gone.** Task 1 makes no `seams.ts` and no `runner`, `map.N` or `lost.<id>` flags, because Phase 4 starts from Phase 3's finished code (C30).
- **The runner test is Phase 3's.** Task 14 drops its course, slam and run (`courseFor`, `isSlam`, `stepRun`), CONFIG's `TEST` block, the `testStart` use, the `testPosts` prop, the HUD timer and `formatTimer`. It keeps only the name, beat 5's scenes and the story's hooks on `onSlam`, `onTestResult` and `canOfferTest` (C9, C10). Its file becomes `story/testHooks.ts`, so it is not mistaken for Phase 3's `people/runnerTest.ts`.
- **`isRunner` and `makeRunner` go.** Phase 3's RunnerSystem calls `becomeRunner` on a pass. "A runner" in the act and the gate blocks means `runnerStatusOn` is not `'none'` (C5, C8).
- **`mapStage` and `grantMapStage` become Phase 3's derived `mapStage(r, coreDoorOpen)`.** Stage 1 comes with the pass, stage 2 with `grantForecast(r, 'rescue')` at home (Task 20), and stage 3 with the core door (Task 22). Phase 4 grants no stage itself.
- **Pell's forecast is Phase 3's grant, 3 nights, by the controller's ruling.** Phase 4 gates it through `pellForecastDue` on the rescue's branch, and drops the `pell.forecast` flag, its talk and Task 21's forecast beat (C15, Task 20).
- **`playerZoneToday` becomes `zoneOf` on Phase 3's rota,** carried as `StoryCtx.zone`. The first run is on Phase 3's `'first'` day (C12, C13).
- **`loseNpc` and `isLost` become `killNpc`, `isAlive` and `lost`.** The rescue keeps Ivo out with `keepOut`. The final run stages a taken follower `hidden` for the rest of the night, since `absentAt` drops a non-runner only from the next day (C13, C14, C24).
- **Hurt Ivo leaves the sim through Phase 3's `PeopleSim.absent`,** which Task 12 wraps. The director stands him where the beat says (Tasks 9, 12).
- **Gate blocks and held gates stay Phase 4's,** by the controller's ruling. `RunWalls.gatesHeld` is optional, `wallsAt(world, tp, run)` keeps its signature, and Phase 3's locks stay shut under held gates (Task 16).
- **Saves stay v4,** with optional story fields and no v5 (C26). `finalSave` and `dawnSave` carry Phase 3's runner block (Task 2).
- **Pell shows the board through Phase 3's panel.** A `board` signal and cue, through `ChartBoardPanel.open` and `boardLines`, replace Pell's forecast talk (Tasks 1, 27, 34).
- **The journal and HUD fit Phase 3's.** Missions comes after Phase 3's Schedule tab, and a scene hides the mini map and closes the board (Tasks 9, 10, 12).
- **Lanes start from Phase 3's final head.** Phase 4 creates none of Phase 3's files. It edits one of Phase 3's source files, `people/runner.ts`, with three of its tests, all in Task 20.

## Consumes from Phase 3

Phase 4 starts from Phase 3's finished code and uses these by the names and signatures of the Phase 3 plan. It stubs, re-implements or saves none of them.

**The runner test and the name flash (beat 5)**
- `RunnerSystem.onSlam: (inBase: boolean) => void`, fired on every sprint into any wall (`inBase` is `isYard(cell)`). Task 12 turns it into a `slam` input, and Tasks 14 and 19 play the early flash from it.
- `RunnerSystem.onTestResult: (e: TestEvent) => void`, with `TestEvent` from `people/runnerTest.ts` (`go`, `flag`, `wallWalking`, `pass` with `seconds`, `fail` with `reason`). Task 12 turns it into a `test` input, and Tasks 14 and 19 act on `pass`.
- `RunnerSystem.canOfferTest: (tp: TimePoint) => boolean`. Task 12 sets it to Task 14's `offerTest`.
- `becomeRunner(r: RunnerSave, day: number, seconds: number): void`. Phase 3's RunnerSystem calls it on a pass, and Alt+T does too. Phase 4 never calls it in play; Task 33's rig calls it to stand in for a pass.
- `COURSE` (`people/runnerPlaces.ts`): Task 24 films `testIntro` and `testPass` at `COURSE.post`.
- `CONFIG.RUNNER_TEST.day`: Task 3's `test` window.

**Runner state and the save**
- `RunnerSave { passedOn: number | null; best: number | null; forecast: number }`, `newRunner()` and `hasMap(r)`: Task 1's `StoryCtx.runner`, Task 2's `migrateStory`, Tasks 19 and 33.
- `runnerStatusOn(r, day): PlayerRun`, which is `'none'` through the pass day, `'first'` the day after, then `'runs'`:
  - Task 12 (`actFor`'s `runner` is "not `'none'`");
  - Task 19 (gate blocks while `'none'`, the first run on `'first'`);
  - Task 20 (the rescue only on `'runs'`).
- `SaveData` v4 with `runner: RunnerSave`; `readSave` (v2, v3 and v4); `startSave(seed)`; `dawnSave(seed, cycle, run, player, seen, people, runner: RunnerSave)`. Task 2 adds the story after `runner`.
- `Game.runner: RunnerSave`: Task 12's `StoryParts`.

**The rota (beats 6–8)**
- `RunnerSystem.rotaOn(day: number): Rota` and `zoneOf(rota, who): number | null`: Task 12's `StoryCtx.zone`, which Tasks 15 and 20 read.
- `rotaFor(seed, day, moved, player: PlayerRun, alive: (id: RunnerId) => boolean): Rota` and `movedLastNight(world, day): number[]`: Task 33's rig, which has no RunnerSystem.

**Map stages (beats 8 and 11)**
- `mapStage(r, coreDoorOpen): MapStage`: the assertions of Tasks 20, 22 and 33.
- `grantForecast(r, from: 'pell' | 'rescue'): void`: Task 20 at home; Task 33's rig for Pell's day.
- `pellForecastDue(r, people: PeopleSave, day): boolean`: Task 20 adds the branch gate (C15).
- `MAP.forecast` (`pell` 3 and `rescue` 3, by the controller's ruling) and `MAP.pellDay` (22): read, never edited.
- `Doors.openCoreDoor()` sets `run.coreDoorOpen`, and `mapStage` follows it: Task 22's socket, through the `coreDoor` cue (Task 34).

**Deaths and absence (beats 8, 14 and 15)**
- `killNpc(s: PeopleSave, id: NpcId, day: number): void`: Task 20 (leave, lost) and Task 23 (taken).
- `isAlive(s, id)`: Task 23's column. `aliveOn(s, id, day)`: Task 33's rota. `lost(s): NpcId[]`: Task 23's `endingFor`.
- `keepOut(s, id, day)` and `keptOut(s, id, day)`: Task 20, from the moment Ivo is found.
- `absentAt(s, id, day, cs)`: Task 23 relies on its rule that a non-runner leaves only on the next day.
- The flags `dead.<id>` and `out.<id>.<day>` save with the people block, so Task 2 adds no field for them. Phase 3 already leaves the dead out of the poses, the rota, the chart, talk and the People tab.
- `PeopleSim.absent: (id, day, cs) => boolean`, set by RunnerSystem: Task 12 wraps it for Ivo while the rescue holds him.

**The board (beat 6)**
- `GameUi.board: ChartBoardPanel` with `open(lines: readonly string[])` and `close()`: Task 34's `board` cue; Task 12 closes it during a scene.
- `boardLines(v: BoardView, tp, world): string[]` and `RunnerSystem.knowledge(tp).board`: Task 34's `board` cue.

**Walls, the journal and the keys**
- `wallsAt(world, tp, run)`, with Phase 3's locks inside and `WallOptions.locks` required: Tasks 15 and 20 path on it, and Task 16 adds the optional `RunWalls.gatesHeld`.
- `JournalTab` with Phase 3's `'schedule'` after `'map'`, its locked tabs and `nextTab`: Task 10 appends `'missions'`. Phase 3's Q row in `controls.ts`: Task 9 adds Missions.
- The mini map (`MiniMap.show`): Task 12 hides it during a scene.
- Phase 3's debug keys Alt+T, Alt+Y and Alt+L stay. Phase 4's Alt+C and Alt+X do not clash (Task 9).
- `story.act`: Phase 3 never writes it, and Task 12's `actFor` owns it.

Phase 4 does not use `runnerRoute`, `mazePoseAt`, `PeopleSim.mazePose`, `boardView` or `nightView`. Its first-run guide waits for the player, which a timed route cannot do.

## Global Constraints

**Branches and the repo**
- Each task runs on the lane branch the controller names. W0's branch is cut from Phase 3's final head, and each later wave's from the merge of every earlier wave. **Never merge, rebase or push, and never touch main.**
- The repo is **public**: commit no personal details and no local or scratchpad paths.

**Code rules**
- `src/core/**`, `src/people/**` and `src/story/**` stay pure: no `three`, no DOM, and randomness only through `rngFor`.
- No new npm dependencies. No browser `alert`, `confirm` or `prompt`; the name entry is an overlay.
- **Green gate before every commit:** `npx vitest run`, `npx tsc --noEmit`, `npx tsc --noEmit -p tsconfig.test.json` and `npm run build`.
  - The full run stays under 40 s on this Mac.
  - To get there, cut seed and day loops; never delete a property.
- **Every commit message ends with exactly:**
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FhFR5RyQNZaz7tUzS5mz77
  ```
- **Tests are layout-independent.** Build positions from `MID`, `CONFIG.YARD_MIN/MAX`, `BASE_PROPS`, `BASE_SOLIDS`, `placeSpot`, `stationSpot`, `SPAWN`, `cellCenter`, Phase 3's `COURSE` and `CHART_BOARD`, or a generated world. Never use literal cells or base metres.

**Copy**
- Plain English in the pages' tone: plain, anxious, human.
- Never Maze Runner names, places, slang, job titles, scenes or recognisable lines (spec §2, §17 item 1).
- No scene restages a film or book scene. Specifically:
  - no faces at the hatch;
  - no slipping through closing doors;
  - no crushing between walls;
  - no exit where Husks come from;
  - no hurt friend tied in ivy;
  - no monsters storming an open base;
  - no lab, organisation or test reveal.

**Numbers from the spec, verbatim**
- Trailer 10 s; skip held 0.5 s.
- The three rules, verbatim (already in Rook's lines).
- The runner test around day 6; the rescue around day 15; Act 3 days 20–40; the council day 40+.
- Pages 2 whisperers / 2 vaults / 2 sealed; today's 6-glyph panel; Pell's forecast around day 22.
- Either forecast covers "tomorrow and the two nights after" (Phase 3's `MAP.forecast`).
- Talk 2–4 replies, personal stories 3–4 steps.
- 250 draw calls at 60 fps on High; 30 fps on Low on a phone.

**CONFIG and saves**
- New CONFIG blocks: `STORY`, `SCENES`, `NAME`, `ESCORT`, `GATES`, `FIRST_RUN`, `RESCUE`, `OVERHEAR`, `FIRE`, `FINAL`, plus four `TRUST` events (Task 1).
  - These are starting values: tune them within what the tests pin.
  - `src/config.ts` changes only in Task 1 (and in Task 36's tuning).
  - Phase 3's `LOCKS`, `RUNNER_TEST`, `RUNNERS` and `MAP` are read, never edited.
- Saves load from v2, v3 and v4, through Phase 3's `readSave`. An old save never loses play; it is marked forward (C26).

## Review Focus

1. **A save from anywhere in the story** must load into the same moment:
   - mid-rescue (Ivo cached overnight), a set or lit trap, a carried core, the final run's dusk save;
   - a day-40 v3 or v4 save with no story block, or a damaged story block.

   Tests:
   - Task 2: "a damaged story block clamps; it never makes the save unreadable"; "a day-40 v3 save, read as v4, marks the opening done".
   - Task 20: "a dawn save taken with Ivo cached reloads into the same phase".
   - Task 33: "dying in the final run reloads the dusk save and the column is whole again".
2. **A scene that wants to start while something else is up** (a talk, the journal, the pen, the exit panel, a blackout, a hiding spot, a hidden tab) waits, then plays. Two scenes never overlap, and none is lost.

   Tests:
   - Task 4: "sceneMayStart waits for talk, menu, blackout, hiding and a hidden tab"; "SceneQueue never plays two at once and drops a duplicate".
   - Task 9: "a scene queued during a talk plays when the talk closes".
3. **Husks with the gates held open** never path into the base, and a chase at a gate turns back at the line.

   Tests:
   - Task 17: "with every gate open no Husk path enters the Yard"; "a chasing Husk stops at the gate line".
4. **Layout extremes for story sites.** Across seeds 1..10, these all exist, or fail to "try again later" and never strand the player:
   - the rescue site and its cache;
   - the first-run route;
   - the trap dead ends;
   - pages 5–6 in the sealed zone.

   Tests:
   - Task 15: "every seed has a first-run route and trap dead ends in every zone"; "a seed with no rescue site returns null (a retry), never throws".
   - Task 16: "pages 5–6 lie in the sealed zone and are reachable once it opens, seeds 1..10".
   - The runner course is Phase 3's, pinned by its Task 5 ("the course runs clear").
5. **One press, two meanings:**
   - the slam that ends the runner test must not also play the early name flash;
   - a skip hold must not carry into the next scene;
   - Space must not also click a focused button;
   - Enter in the name entry must not also pick a reply;
   - E must not swing the firebrand and also hide or talk.

   Tests:
   - Task 14: "a slam and a pass in one step belong to the pass: the flash plays once".
   - Task 4: "SkipHold fires once after 0.5 s held and not again until released".
   - Task 32: "Enter confirms the name and is consumed".
   - Task 34: "the swing outranks hiding and talking only while a Husk is within reach".

## File map

| Where | New (pure unless noted) |
|---|---|
| `src/story/` | `ids.ts`, `beat.ts`, `state.ts`, `names.ts`, `missions.ts`, `scene.ts`, `escort.ts`, `testHooks.ts`, `sites.ts`, `director.ts`, `tour.ts`, `ending.ts`, `fragments.ts`, `beats/{index,opening,act1,rescue,whisper,fire,final}.ts`, `scenes/{index,opening,act1,act2,act34,npc}.ts` |
| `src/game/` | `cutscene.ts` (CutscenePlayer), `story.ts` (StorySystem), `storyHost.ts` (cue executors) |
| `src/render/` | `shaft.ts`, `storyProps.ts`, `beyond.ts` |
| `src/ui/` | `cutscene.ts` (overlay), `missionsTab.ts`, `nameEntry.ts` |
| `src/audio/` | `storySounds.ts` |

Phase 3's new files all exist when Phase 4 starts (among them `game/runner.ts`, `people/runner.ts`, `lives.ts`, `rota.ts`, `ui/mapSketch.ts`, `miniMap.ts` and `chartBoard.ts`). Phase 4 creates none of them. Its only edit to one is Task 20's to `people/runner.ts` and its tests.

## Parallel lanes and waves

A lane is one agent's stream of tasks, in order. Within a wave, no two tasks touch the same file.

| Lane | Tasks (wave) | Files owned | Needs from other lanes |
|---|---|---|---|
| FOUND | 1 (W0) | `config.ts`; `story/ids.ts`, `beat.ts`, `state.ts` types, `names.ts`, `fragments.ts`, `beats/*` and `scenes/*` stubs; `tests/purity.test.ts` | none |
| SAVE | 2 (W1) → 33 (W3) | `story/state.ts`, `core/save.ts`, `game/runFlow.ts` → `tests/story/harness.ts`, `playthrough.test.ts` | T1 types → every beat, T13 `offers` |
| TRACK | 3 (W1) → 11 (W2) | `story/missions.ts` → `beats/opening.ts`, `scenes/opening.ts`, `story/tour.ts` | T4 `Scene`, T5 guide |
| SCENE | 4 (W1) → 24 (W2) | `story/scene.ts`, `scenes/index.ts` → `scenes/act1.ts` | T1 ids |
| ESCORT | 5 (W1) → 20 (W2) | `story/escort.ts` → `beats/rescue.ts`, `people/runner.ts` and its three test files | T15 sites, T3 missions |
| RENDER | 6 (W1) | `render/scene.ts`, `render/base.ts`, `render/shaft.ts` | none |
| PROPS | 18 (W1) → 26 (W2) | `render/storyProps.ts`, `render/beyond.ts`, `render/props.ts` → `scenes/act34.ts`, `scenes/npc.ts` | T1 `PropView`, T4 |
| AUDIO | 7 (W1) → 25 (W2) | `audio/storySounds.ts`, `audio/audio.ts`, `tests/audio/*` → `scenes/act2.ts` | T1 `StorySound`, T4 |
| UI | 8 (W1) → 10 (W2) → 32 (W3) | `ui/cutscene.ts`, `styles.css` → `ui/missionsTab.ts`, `journal.ts`, `hud.ts`, `game/gameUi.ts`, `styles.css` → `ui/nameEntry.ts`, `menus.ts`, `styles.css` | T3 `MissionRow`, T1 `StoryHud`, `Ending` |
| GAME | 9 (W2) → 12 (W3) → 34 (W4) | `game/cutscene.ts`, `pause.ts`, `runControl.ts`, `input.ts`, `touch.ts`, `ui/touchControls.ts`, `ui/controls.ts`, `game/system.ts`, `debugKeys.ts`, `render/people.ts`, `game/people.ts`, `Game.ts` → `game/story.ts`, `storyHost.ts`, `story/director.ts`, `Game.ts`, `game/people.ts`, `interact.ts`, `gameUi.ts` → `game/story.ts`, `storyHost.ts` | T4, T6, T7, T8 (W1); T10, T11 (W2); T17, T18, T19–23, T32 |
| TALK | 13 (W1) → 27 (W2) | `people/talk.ts`, `people/state.ts` → lines of Rook, Mara, Pell | T1 ids |
| TEST | 14 (W1) → 19 (W2) | `story/testHooks.ts`, `names.ts` → `beats/act1.ts` | T15 gate lines, T5, T3 |
| SITES | 15 (W1) → 22 (W2) | `story/sites.ts` → `beats/fire.ts` | T1 |
| PAGES | 16 (W1) → 21 (W2) | `core/pages.ts`, `core/timeline.ts`, `core/shiftWalls.ts`, `core/placements.ts`, `game/interact.ts` → `beats/whisper.ts` | T3 |
| HUSKS | 17 (W1) → 23 (W2) → 35 (W4) | `core/husk.ts`, `game/nightFlow.ts` → `beats/final.ts`, `story/ending.ts` → `Game.ts`, `interact.ts`, `runControl.ts`, `player.ts`, `ui/exitPanel.ts`, `ui/controls.ts`, `runFlow.ts` | T5 column; T12 StorySystem |
| WRITE-B…E | 28, 29, 30, 31 (W2) | their NPCs' `people/lines/<id>.ts`; T29 also `story/fragments.ts` | T13 engine, T1 `F`, `TALK_SETS` |
| FINISH | 36 (W5) | `people/lines/index.ts`, `story/scenes/index.ts`, `tests/ip-names.test.ts`, `README.md`, tuning in `config.ts` | everything |

**Waves** (W0 starts from Phase 3's final head; a later wave starts when every task it needs has merged):
- **W0:** 1.
- **W1 (13 in parallel, pure first):** 2, 3, 4, 5, 6, 7, 8 (4a) · 13, 14, 15, 16, 17, 18 (4b).
- **W2 (16):** 9, 10, 11 (4a) · 19–31 (4b: the beats, the scenes, the writing).
- **W3:** 12 (**Part 4a is playable here**) · 32, 33.
- **W4:** 34, 35.
- **W5:** 36 (**Part 4b is playable here**).

**Hot files, by wave.** Each file is touched by one task per wave, with none at all in the waves not listed.

| File | Wave and task |
|---|---|
| `config.ts` | W0 T1; W5 T36 |
| `Game.ts` | W2 T9; W3 T12; W4 T35 |
| `controls.ts` | W2 T9; W4 T35 |
| `styles.css` | W1 T8; W2 T10; W3 T32 |
| `save.ts` | W1 T2 |
| `runFlow.ts` | W1 T2; W4 T35 |
| `interact.ts` | W1 T16; W3 T12; W4 T35 |
| `gameUi.ts` | W2 T10; W3 T12 |
| `game/people.ts` | W2 T9; W3 T12 |

---

# Part 4a: the scene system and the mission tracker

### Task 1: Foundation: CONFIG, the story's shared names, purity (W0)

**Files:**
- Create:
  - `src/story/ids.ts`, `src/story/beat.ts`, `src/story/state.ts` (types and `newStory` only), `src/story/names.ts`, `src/story/fragments.ts`;
  - `src/story/beats/index.ts`, plus stubs `beats/{opening,act1,rescue,whisper,fire,final}.ts`;
  - `src/story/scenes/index.ts`, plus stubs `scenes/{opening,act1,act2,act34,npc}.ts`.
- Modify: `src/config.ts`, `tests/purity.test.ts`
- Test: `tests/story/ids.test.ts`, `tests/story/names.test.ts`, `tests/story/beats.test.ts`

**Interfaces — Consumes** Phase 3's `RunnerSave` and `TestEvent` types. **Produces** (every later task's vocabulary):
- **`ids.ts`**, each list `as const` with its type:
  - `SCENE_IDS` / `SceneId`:
    - Act 1: `trailer, arrival, firstNight, gate1, gate2, gate3, gate4, testIntro, testPass, nameFlash, welcome, firstRun`;
    - Act 2: `rescueFound, cacheSettle, dawnSafe, dawnLost, rescueHome`;
    - Acts 3–4: `huskBurns, coreDoor, council, finalStart, ending`;
    - the NPC story scenes: `storyEwan, storyFen, storySol`.
  - `STORY_SOUNDS` / `StorySound`: `chains, breath, hatch, flash, cry, slab, fire, blaze, burn, coreHum, timber, crowd, swing`, plus the engine's own `scream, bell, horn, cageLift, doorOpen, murmur`.
  - `SCENE_MOTIONS` / `SceneMotion`: the 12 `Motion` names, copied, because pure code cannot import render.
  - `STORY_PROPS` / `StoryPropId`: `shaft, cage, stone, slab, trap, core, socket, timber, beyond`. The course posts are Phase 3's `runnerProps`.
  - `MISSION_IDS` / `MissionId`: `trailer, arrival, night1, place, test, firstrun, rescue, forecast, whisper, ready, kill, code, exit, council, final, end`.
  - `type StorySignal = 'buildTrap' | 'firstRun' | 'board'`.
  - `type RescueOutcome = 'none' | 'home' | 'lost' | 'left'`.
  - `type AnchorName = 'player' | 'cage' | 'campfire' | 'gate' | 'site' | 'cache' | 'trap' | 'socket' | 'exit' | 'beyond'`.
  - `F`, the story's flags:
    - Act 1 and the test: `rules 'rook.rules'`, `tour 'rook.tour'`, `test 'mara.test'`, `fast 'test.fast'`, `named 'name'`.
    - The rescue: `help 'ivo.help'`, `leave 'ivo.leave'`, `found 'rescue.found'`, `helped 'rescue'` (Phase 2's Sol already keys on it), `home 'rescue.home'`, `lost 'rescue.lost'`, `left 'rescue.left'`.
    - The whisperers and the fire: `tip 'kit.tip'`, `told 'sol.told'`, `pageDace 'page.dace'`, `pageWren 'page.wren'`, `confrontDace 'confront.dace'`, `confrontWren 'confront.wren'`, `fire 'ewan.fire'`, `built 'ewan.built'`.
    - The council: `council 'rook.council'`, `tonight 'council.tonight'`, `tomorrow 'council.tomorrow'`.
    - Two builders: `heard(n) → 'heard.<n>'` and `mission(id) → 'm.<id>'`.
  - `TALK_SETS: Partial<Record<NpcId, readonly (string | { signal: StorySignal })[]>>`, what each script must offer:
    - `rook`: `rules`, `tour`, `council`, `tonight`, `tomorrow`;
    - `mara`: `test`, `{ signal: 'firstRun' }`;
    - `ivo`: `help`, `leave`;
    - `kit`: `tip`;
    - `sol`: `told`;
    - `dace`: `pageDace`, `confrontDace`;
    - `wren`: `pageWren`, `confrontWren`;
    - `ewan`: `fire`, `{ signal: 'buildTrap' }`;
    - `pell`: `{ signal: 'board' }`.
  - `GATE_PAIRS: readonly [NpcId, NpcId][]` = `[['rook','bram'], ['kit','fen'], ['tamsin','ewan'], ['juno','rook']]`. `GATE_SCENES = ['gate1','gate2','gate3','gate4']`.
- **`beat.ts`**, types only:
  - `type Pt = { x: number; z: number }` (the story's point; `Spot` is `people/places`').
  - `StoryPlayer { x; z; yaw; cell; crouched; sprinting; hidden; inBase }`. Phase 3's `SlamWatch` judges slams, so the player carries no slam fields.
  - `HuskView { id; x; z; mode: HuskMode }`.
  - `StoryCtx { seed; world: World; tp: TimePoint; dt; people: PeopleState; runner: RunnerSave; zone: number | null; story: StorySave; run: Readonly<RunState>; walls: Walls; player: StoryPlayer; poses: readonly NpcPose[]; husks: readonly HuskView[]; seenBy(id: NpcId): boolean; talking: NpcId | null }`:
    - `runner` is Phase 3's block, which beats may pass to `grantForecast`;
    - `zone` is the player's zone in today's rota (`zoneOf(rota, 'player')`), null on a day they don't run;
    - `walls` is `wallsAt`'s, Phase 3's locks included.
  - `StoryInput`:
    ```ts
    | { kind: 'sceneDone'; id: SceneId; skipped: boolean }
    | { kind: 'use'; use: StoryUseKind }
    | { kind: 'clock'; e: ClockEvent }
    | { kind: 'signal'; signal: StorySignal; npc: NpcId }
    | { kind: 'talkClosed'; npc: NpcId }
    | { kind: 'named'; name: string }
    | { kind: 'panel'; result: 'win' | 'wrong' | 'incomplete' }
    | { kind: 'slam'; inBase: boolean }  // Phase 3's onSlam
    | { kind: 'test'; e: TestEvent }     // Phase 3's onTestResult
    ```
  - `StoryUseKind = 'cache' | 'trapSet' | 'trapLight' | 'coreTake' | 'socket' | 'swing'`.
  - `StoryUse { use; x; z; reach; priority; prompt; verb }`.
  - `SceneSite = Partial<Record<AnchorName, Spot>> & { crowd?: readonly NpcId[] }`.
  - `StoryCue`:
    ```ts
    | { kind: 'scene'; id: SceneId; site?: SceneSite }
    | { kind: 'talk'; npc: NpcId }
    | { kind: 'say'; who: NpcId | null; text: string }
    | { kind: 'toast'; text: string }
    | { kind: 'sound'; id: StorySound; at?: Pt }
    | { kind: 'place'; spot: Spot }
    | { kind: 'page'; page: number }
    | { kind: 'coreDoor' }
    | { kind: 'removeHusk'; id: number }
    | { kind: 'repel'; x; z; yaw; reach; seconds }
    | { kind: 'lure'; x; z; radius; nearest: boolean }
    | { kind: 'watch'; at: Pt | null }
    | { kind: 'nameEntry'; suggestion: string }
    | { kind: 'finalSave'; spot: Spot }
    | { kind: 'end'; ending: Ending }
    | { kind: 'board' }                  // open Phase 3's Chart House board
    ```
  - `StageRole`:
    ```ts
    | { kind: 'hold'; spot: Spot; motion?: SceneMotion }
    | { kind: 'follow'; spacing: number }
    | { kind: 'guide'; route: readonly Pt[] }
    | { kind: 'column'; index: number }
    | { kind: 'hidden' }
    ```
  - `StageCall { id: NpcId; role: StageRole }`.
  - `StoryRules { pace; sprint; holdNight; gatesHeld; noisy; sleep; exitLive }`, with `FREE_RULES` = `{1, true, false, false, false, true, false}`.
  - `StoryHud { objective: string | null; meter: { label: string; value: number } | null; items: string | null }`. The test's timer is Phase 3's run line.
  - `PropView { id: StoryPropId; state: string; x; z; yaw }`.
  - `Beat { id: string; uses?(c): readonly StoryUse[]; step(c, inputs: readonly StoryInput[], out: StoryCue[]): void; stage?(c): readonly StageCall[]; rules?(c): Partial<StoryRules>; hud?(c): Partial<StoryHud>; props?(c): readonly PropView[] }`.
  - `Ending { out; stayed; lost: readonly NpcId[] }`.
- **`state.ts`**:
  ```ts
  interface RescueState {
    day: number; ivo: number; cache: number; slab: number;
    phase: 'calling' | 'pinned' | 'carried' | 'cached' | 'free' | 'lost';
  }
  interface StorySave {
    name: string | null;
    gateBlocks: number;
    rescue: RescueState | null;
    trap: { cell: number; lit: boolean } | null;
    core: { cell: number } | 'carried' | null;
    items: { traps: number; swings: number };
    final: { day: number; live: boolean; column: NpcId[]; taken: NpcId[] } | null;
  }
  ```
  Plus `newStory(): StorySave`.
- **`names.ts`**:
  - `NAME_PATTERN = /^[A-Za-z][A-Za-z' -]{0,15}$/`;
  - `cleanName(raw: string): string | null` trims, collapses spaces and matches the pattern;
  - `withName(text: string, name: string | null): string` replaces `{name}`, or "newcomer" while the name is null.
- **`beats/index.ts`**:
  - `makeBeats(): Beat[]`, which concatenates `makeOpeningBeats()`, `makeAct1Beats()`, `makeRescueBeats()`, `makeWhisperBeats()`, `makeFireBeats()` and `makeFinalBeats()`. Each stub returns `[]`.
  - `runBeats(beats, c, inputs): { cues; uses; stage; rules: StoryRules; hud: StoryHud; props }`, which merges every beat's output:
    - `pace` is the minimum;
    - `sprint` and `sleep` are AND;
    - the other flags are OR;
    - for each `hud` field, the first non-null wins;
    - for each NPC, the first stage call wins.
- **`scenes/index.ts`**: `SCENES`, merged from each act file's export (`OPENING_SCENES`, `ACT1_SCENES`, `ACT2_SCENES`, `ACT34_SCENES`, `NPC_SCENES`). Each stub exports a plain `{}`. Task 4 types `SCENES` as `Partial<Record<SceneId, Scene>>`, and each scene task annotates its own export.
- **`fragments.ts`**: `FRAGMENTS: readonly string[] = []`.
- **`CONFIG`** (starting values):
  ```
  STORY    { windows: { rescue: 15, whisper: 20, council: 40 }, placePartners: 3, greetDays: 3, fastTest: 23 }
  SCENES   { skipHold: 0.5, letterbox: 0.12, barsIn: 0.4, readRate: 15, readMin: 1.5, trailerMax: 10, gateMax: 8,
             sceneMax: 90, endEye: 0.05, releaseUnseen: 0.5, releaseMax: 20 }
  NAME     { min: 1, max: 16 }
  ESCORT   { spacing: 1.2, columnSpacing: 1.4, guideWait: 8, trailStep: 0.25, trail: 400, tourReach: 4, tourLeave: 25 }
  GATES    { trigger: 2, placeIn: 4 }
  FIRST_RUN { waitUntil: 300, reach: 6 }
  RESCUE   { minT: 420, leaveSpare: 20, ivoSteps: [6, 14], cacheSteps: [3, 8], reach: 3, cryEvery: 6, pace: 0.5,
             guard: 12, breach: 1.5, drawEvery: 30, noiseNear: 16, drawCells: 20, catch: 1.0 }
  OVERHEAR { range: 8, seconds: 10, fragments: 6, needed: 4 }
  FIRE     { resin: 3, logs: 4, lureEvery: 10, hear: 30, burnRadius: 1.5, brandSwings: 6, swingReach: 3,
             repelReach: 3.5, repelSeconds: 4, swingCooldown: 2, useReach: 2 }
  FINAL    { trustLevel: 2, holdAt: 148, catch: 1.0, wrongLock: 3, gateIn: 4, brands: 3 }
  TRUST    + rescue: 15, abandon: -10, rule: -4, confront: -5
  ```

- [ ] **Step 1: Write the failing tests:**
  - `ids.test.ts`:
    - "SCENE_MOTIONS equals the keys of CLIP_NAMES";
    - "every flag in F, every heard(1..6) and every mission flag matches FLAG_NAME";
    - "every TALK_SETS flag is in F".
  - `names.test.ts`:
    - "cleanName keeps 'Ash', \"O'Neil\" and 'Jo-Ann' and refuses '', '1ash' and 17 letters";
    - "withName says newcomer before a name".
  - `beats.test.ts`:
    - "runBeats merges rules: the slowest pace wins and any held night holds";
    - "the first stage call for an NPC wins".
  - `purity.test.ts`: "src/story is pure".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** the files above. The stubs return `[]` or `{}`.
- [ ] **Step 4: Green gate, then commit** `feat: the story's shared names and CONFIG`.

### Task 2: Story state and saves (W1, SAVE)

**Files:**
- Modify: `src/story/state.ts`, `src/core/save.ts`, `src/game/runFlow.ts`
- Test: `tests/story/state.test.ts`, `tests/core/save.test.ts`, `tests/game/runFlow.test.ts`

**Interfaces:**
- Consumes: T1's `StorySave` and `newStory`, plus `cleanName`; Phase 3's v4 `SaveData`, `RunnerSave` and `dawnSave`'s `runner` parameter.
- Produces:
  - **`state.ts`:**
    - `readStory(raw: unknown): StorySave`, which is lenient:
      - a bad name becomes null;
      - cells outside `0..CELL_COUNT-1` drop their block;
      - items are clamped to 0..99, and `gateBlocks` to 0..1000;
      - unknown NPCs are left out of `column` and `taken`.
    - `copyStory(s): StorySave`.
    - `migrateStory(people: PeopleSave, cycle: number, coreDoorOpen: boolean, runner: RunnerSave): StorySave`:
      - it sets `m.trailer`, `m.arrival` and `m.night1` when `cycle > 0`;
      - it sets `m.place` and `m.test` when `runner.passedOn` is set;
      - it sets `m.ready` and `m.kill` when the core door is open;
      - it returns `newStory()`.
  - **`save.ts`:**
    - Phase 3's v4 `SaveData` gains `story?: StorySave` and `resume?: 'dusk'`, with no version bump (C26). `readSave` reads both leniently, and the writers keep them.
    - The slot label is `Day d · evening` for a dusk save.
  - **`runFlow.ts`:**
    - `continueTime(cycle: number, resume?: 'dusk'): TimePoint`, where a dusk resume gives `{ day: cycle, phase: 'dusk', t: 0 }`.
    - `startSave` includes `story: newStory()`.
    - `dawnSave(…, runner, story?: StorySave)` takes the story as an optional last parameter, after Phase 3's `runner`, so no call site breaks.
    - `finalSave(seed, day, run, spot: SavedSpot, memory, people, runner, story): SaveData` returns `cycle: day` and `resume: 'dusk'`.

- [ ] **Step 1: Write the failing tests:**
  - "a story block round-trips through readStory".
  - "a damaged story block clamps; it never makes the save unreadable": trust 250, rescue cell −7 and name '<b>' still load.
  - "a day-40 v3 save, read as v4, marks the opening done".
  - "a v4 save whose runner block has a pass counts place and test done".
  - "a save with the core door open counts ready and kill done".
  - "a v4 save without a story block reads with none, and the version stays 4".
  - "a dusk save round-trips through exportText and importSave".
  - "the slot of a dusk save reads `Day 41 · evening`".
  - "continueTime(41, 'dusk') is day 41 dusk t 0".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the story block in saves, read leniently; the dusk save`.

### Task 3: The mission tracker (W1, TRACK)

**Files:**
- Create: `src/story/missions.ts`
- Test: `tests/story/missions.test.ts`

**Interfaces:**
- Produces:
  - `interface MissionDef { id: MissionId; beat: number; title: string; from: number | 'dayAfterTest'; needs: readonly MissionId[]; hidden?: boolean }`.
  - `MISSIONS`, in story order. Each row is "id beat from [needs]":
    - Act 1:
      - `trailer 1 1 []` (hidden);
      - `arrival 2 1 [trailer]`;
      - `night1 3 1 [trailer]` (hidden);
      - `place 4 1 [arrival]`;
      - `test 5 RUNNER_TEST.day [place]` (Phase 3's day 6).
    - Act 2:
      - `firstrun 6 dayAfterTest [test]`;
      - `rescue 8 windows.rescue [firstrun]`;
      - `forecast 8 windows.rescue [rescue]`.
    - Act 3:
      - `whisper 9 windows.whisper [rescue]`;
      - `ready 10 windows.whisper [whisper]`;
      - `kill 11 windows.whisper [ready]`;
      - `code 12 windows.whisper [whisper]`;
      - `exit 12 windows.whisper [kill]`.
    - Act 4:
      - `council 13 windows.council [code, exit]`;
      - `final 14 windows.council [council]`;
      - `end 15 windows.council [final]`.
  - `OBJECTIVES: Record<MissionId, string>`, one plain line each (for example place: "Work a duty with three different people.").
  - The functions:
    - `missionFlag(id): string`;
    - `missionStatus(id, flags: Record<string, number>, day: number): 'locked' | 'open' | 'done'`;
    - `openMissions(flags, day): MissionId[]`;
    - `completeMission(st: PeopleSave, id: MissionId, day: number): boolean`, which returns false when the mission is not open;
    - `actFor(flags, day, runner: boolean): 1 | 2 | 3 | 4`;
    - `rescueOutcome(flags): RescueOutcome`, where home outranks lost, and lost outranks left;
    - `interface MissionRow { id; title; objective; done: boolean }`;
    - `missionRows(flags, day): MissionRow[]`, which gives open missions first, then done ones, and leaves out hidden and locked ones.

- [ ] **Step 1: Write the failing tests:**
  - "a mission opens only when its day comes and its needs are done".
  - "a later window never closes: open on day 20 is open on day 400".
  - "every need exists and comes earlier in MISSIONS".
  - "firstrun opens the day after m.test was set, not on it".
  - "the act is 1, then 2 as a runner, 3 once whisper opens, 4 once council opens".
  - "completeMission refuses a locked mission".
  - "missionRows hides trailer and night1 and lists open before done".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the mission tracker: windows, needs, acts`.

### Task 4: The scene format (W1, SCENE)

**Files:**
- Create: `src/story/scene.ts`
- Modify: `src/story/scenes/index.ts`
- Test: `tests/story/scene.test.ts`

**Interfaces:**
- Consumes: T1 ids; `Spot` and `placeSpot` from `people/places`; `BASE_SOLIDS`; `core/wallBoxes`; `TALK_LIMITS`.
- Produces:
  - **Positions:**
    - `At { ref: AnchorName | { place: PlaceId; slot: number } | { npc: NpcId }; fwd?; right?; up?; turn? }`, in metres along the reference's facing.
    - `AnchorCtx { player: Spot; npc(id): Spot; place(p, slot): Spot; site: SceneSite }`.
    - `resolveAt(at, a: AnchorCtx): { x; y; z; yaw }`.
  - **The Scene's tracks:**
    - `CamKey { t; eye: At; look: At; fov?; cut? }`. Keys ease with smoothstep; a `cut` jumps.
    - `ActorMark { who: NpcId; t; to?: At; speed?; motion?: SceneMotion; face?: At }`. The default speed is 1.4 m/s, in a straight line.
    - `Crowd { at: At; to?: At; t?; rows; gap; motion: SceneMotion }`. It places `site.crowd`.
    - `SubLine { t; who: NpcId | 'you' | { crowd: number } | null; text; for? }`. `for` defaults to `readFor(text)`.
    - `SceneCue`, one of:
      - `sound` (id, at?);
      - `fade` (to, over);
      - `flash` (over);
      - `lights` (level, over);
      - `prop` (id, state, at?);
      - `card` (text, for).
  - **The Scene:**
    - `Scene { id; length; letterbox: boolean; cast: { who; at: At; motion? }[]; crowd?: Crowd; camera: CamKey[]; marks: ActorMark[]; lines: SubLine[]; cues: SceneCue[]; endAt?: At }`.
    - `SceneFrame { cam: { x; y; z; lookX; lookY; lookZ; fov }; actors: { who; x; z; yaw; motion }[]; line: { who; text } | null; fade; flash; lights; letterbox; card: string | null; props: PropView[] }`.
  - **The functions:**
    - `sceneFrame(s, t, a): SceneFrame`;
    - `cuesBetween(s, t0, t1): SceneCue[]`, the one-shot cues in `(t0, t1]`;
    - `sceneEnd(s, a): Spot`;
    - `readFor(text): number` = `max(readMin, chars / readRate)`;
    - `interface SceneProbe { anchors: AnchorCtx; blocked(x, z): boolean }`;
    - `checkScene(s, probes: readonly SceneProbe[]): string[]`;
    - `class SkipHold { update(held: boolean, dt: number): boolean; readonly progress: number; reset(): void }`;
    - `SceneCall { id: SceneId; site?: SceneSite }`;
    - `class SceneQueue { push(c: SceneCall): void; next(may: boolean): SceneCall | null; readonly size: number }`;
    - `sceneMayStart(s: { talking; menuOpen; blackout; hidden; tabHidden: boolean }): boolean`;
    - `placeholderScene(id): Scene`, a 3 s card naming the moment;
    - `sceneFor(id): Scene`, which returns `SCENES[id]` or the placeholder.
  - **What `checkScene` flags:**
    - the length is over `sceneMax`, or over `trailerMax` for `trailer`, or over `gateMax` for `gate*`;
    - the keys are not sorted, or the first is not at 0;
    - the last eye is more than `endEye` from the player's end eye, unless the scene ends at fade 1;
    - a line is over `TALK_LIMITS.line`, two lines overlap, or a line runs past the length;
    - a speaker is not in the cast, the crowd or `'you'`;
    - an actor appears twice in the cast;
    - an actor's start or mark is `blocked`.

- [ ] **Step 1: Write the failing tests** (pure scenes built in the test):
  - "sceneFrame at t 0 is the first key, at length the last".
  - "a cut key jumps; others ease (the midpoint eye lies between the keys)".
  - "an actor walks to its mark at its speed and stops facing its face target".
  - "a line shows from its t for readFor and not after".
  - "cuesBetween fires each one-shot cue once across any split of frames".
  - "checkScene flags a camera that does not end on the player's eye".
  - "checkScene flags: too long, a 201-character line, overlapping lines, an unknown speaker, an actor ending inside a BASE_SOLID".
  - "SkipHold fires once after 0.5 s held and not again until released".
  - "SceneQueue never plays two at once and drops a duplicate".
  - "sceneMayStart waits for talk, menu, blackout, hiding and a hidden tab".
  - "sceneFor gives a placeholder that passes checkScene".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** `blocked` in tests uses `BASE_SOLIDS` and `fixed` walls through `core/wallBoxes`.
- [ ] **Step 4: Green gate, then commit** `feat: scenes as data: frames, checks, skip and queue`.

### Task 5: Escort: trail, follow, guide (W1, ESCORT)

**Files:**
- Create: `src/story/escort.ts`
- Test: `tests/story/escort.test.ts`

**Interfaces:**
- Consumes: `bfsDistances` (core/pathfind), `cellCenter`, `CONFIG.ESCORT`.
- Produces:
  - `class Trail { constructor(max = ESCORT.trail); push(x, z): void; pointBehind(dist: number): Pt | null; clear(): void; readonly length: number }`. It keeps a point every `trailStep`.
  - `followAt(trail, index: number, spacing: number): Pt | null`. Index 0 stands one spacing back.
  - `interface Guide { route: readonly Pt[]; i: number; x; z; waiting: boolean; done: boolean }`.
  - `newGuide(route, from: Pt): Guide`.
  - `stepGuide(g, player: Pt, dt, speed = PLAYER.walk): void`. The guide waits while the player is more than `guideWait` behind.
  - `routeCells(walls: Walls, from: number, to: number): number[] | null`, a shortest path by BFS.
  - `routePoints(cells): Pt[]`.

- [ ] **Step 1: Write the failing tests:**
  - "a follower 1.2 m back walks the player's path round a corner, not across it".
  - "column member i stands (i + 1) spacings back".
  - "a guide waits while the player is 8 m or more behind and walks on when they close".
  - "routeCells finds the gate-to-landmark path for seeds 1..5".
  - "the trail keeps at most ESCORT.trail points".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: escort: a trail to follow, a guide who waits`.

### Task 6: Render: the scene camera, the lights, the shaft and the cage (W1, RENDER)

**Files:**
- Create: `src/render/shaft.ts`
- Modify: `src/render/scene.ts`, `src/render/base.ts`
- Test: `tests/render/scene.test.ts`, `tests/render/shaft.test.ts`, `tests/render/base.test.ts`

**Interfaces:**
- Produces:
  - `SceneKit.placeCamera(c: SceneFrame['cam']): void`. It updates the projection only when the fov changes.
  - `SceneKit.dimLights(level: number): void`. It scales the sun and hemisphere lights after `applySky`; 1 leaves them as they are.
  - `createShaft(): { group: THREE.Group; setLift(lift: number): void; setLamp(level: number): void; dispose(): void }`. This is a 4 m square shaft 40 m deep under the cage: ribbed panels and two caged lamps, at most 6 draws. It is hidden by default.
  - `flickerAt(t: number, seed: number): number`, pure, in 0..1.
  - `CageView.storyPose(lift: number, hatch: number): void`. Lift 0 is 40 m down and 1 is at the ground; hatch 0 is shut and 1 is open.

- [ ] **Step 1: Write the failing tests:**
  - "placeCamera puts the camera at the eye looking at the target".
  - "a new fov updates the projection; the same fov does not".
  - "dimLights(0) leaves the lights at 10% or less".
  - "the shaft draws at most 6 times and starts hidden".
  - "flickerAt stays in 0..1 and is the same for the same t".
  - "the cage's storyPose at lift 0 is 40 m down with the hatch shut".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: render a scene's camera, its dark and the cage shaft`.

### Task 7: Story sounds (W1, AUDIO)

**Files:**
- Create: `src/audio/storySounds.ts`, `tests/audio/fakeAudio.ts` (moved out of `audio.test.ts`)
- Modify: `src/audio/audio.ts`, `tests/audio/audio.test.ts`
- Test: `tests/audio/storySounds.test.ts`

**Interfaces:**
- Produces:
  - `STORY_SOUND_LENGTH: Record<StorySound, number>`.
  - `playStorySound(ctx: BaseAudioContext, out: AudioNode, id: StorySound, when: number, gain = 1): number`. It returns the sound's length.
  - `AudioEngine.story(id: StorySound, at?: Pt): void`. It pans and fades with distance, as footsteps do, and the engine's own ids go to its existing methods.
  - The sounds are synthesised: chains grinding, held breathing, the hatch sliding, a memory flash, a far cry, stone dragging, fire catching, a blaze, a Husk burning, the core humming, timber thudding, a crowd's murmur, a swung brand.

- [ ] **Step 1: Write the failing tests:**
  - "every StorySound schedules nodes that all stop by its STORY_SOUND_LENGTH".
  - "chains and breath last the trailer's 10 s".
  - "a sound 40 m away is quieter than one 5 m away".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: synthesised story sounds`.

### Task 8: The cutscene overlay (W1, UI; owns `styles.css` this wave)

**Files:**
- Create: `src/ui/cutscene.ts`
- Modify: `src/ui/styles.css`
- Test: `tests/ui/cutscene.test.ts`

**Interfaces:**
- Produces:
  - `interface OverlayFrame { letterbox: number; line: { who: string | null; text: string } | null; fade; flash; card: string | null; skip: number; live: { who: string | null; text: string } | null }`. `live` is the subtitle strip for `say` cues.
  - `class CutsceneOverlay { constructor(root: HTMLElement); show(f: OverlayFrame): void; hide(): void; dispose(): void }`.
  - `speakerName(who: NpcId | 'you' | null, name: string | null): string | null`. For `'you'` it gives the name, or null before one is set.
  - `skipLabel(touch: boolean): string`, either 'Hold Space to skip' or 'Hold Skip'.
  - `letterboxPx(height: number, share: number): number`.

- [ ] **Step 1: Write the failing tests:**
  - "speakerName uses the cast's names and yours";
  - "skipLabel by mode";
  - "letterboxPx is share × height, rounded".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** The bars ease in over `SCENES.barsIn`. Subtitles are centred under the top of the lower bar. The skip ring sits bottom right.
- [ ] **Step 4: Green gate, then commit** `feat: the cutscene overlay: bars, subtitles, the skip ring`.

### Task 9: The cutscene player and the scene pause (W2, GAME)

**Files:**
- Create: `src/game/cutscene.ts`
- Modify:
  - `src/game/system.ts`, `src/game/pause.ts`, `src/game/runControl.ts`, `src/game/input.ts`, `src/game/touch.ts`;
  - `src/ui/touchControls.ts`, `src/ui/controls.ts`;
  - `src/game/debugKeys.ts`, `src/render/people.ts`, `src/game/people.ts`, `src/game/Game.ts`.
- Test: `tests/game/cutscene.test.ts`, `tests/game/pause.test.ts`, `tests/game/input.test.ts`, `tests/game/touch.test.ts`, `tests/ui/controls.test.ts`

**Interfaces:**
- Consumes: T4 `sceneFrame`, `SkipHold`, `SceneQueue` and `sceneMayStart`; T6 `placeCamera`, `dimLights`, `createShaft` and `storyPose`; T7 `story()`; T8 `CutsceneOverlay`.
- Produces:
  - **The run system and the pause:**
    - `RunSystem.filming?(): boolean`.
    - `PauseReason` gains `'scene'`. It sits below `'ended'` and above `'talk'`, `'menu'` and `'focus'`, and `PauseState.filming` drives it.
    - `soundHeld('scene', s)` is `s.tabHidden`. `viewHeld('scene')` is false.
    - `controlsShown(touch, 'scene', …)` shows only Skip.
  - **Input:**
    - `InputFrame.skipHeld` and `TouchFrame.skipHeld`: Space or Esc held, or the Skip finger.
    - Mouse look is ignored while filming.
  - **Staging:**
    - `PeopleSystem.stage(layer: 'scene' | 'story', poses: readonly StagePose[] | null)`, where `StagePose { id; x; z; yaw; motion: SceneMotion }`. The scene layer wins.
    - A staged pose stands even for a person the sim leaves out, as Phase 3's `PeopleSim.absent` does for hurt Ivo (Task 12).
    - The people view takes a pose's `motion` override.
  - **The player:**
    - `cutsceneStep(t: number, realDt: number, length: number, skip: boolean, tabHidden: boolean): { t: number; done: 'end' | 'skip' | null }`, pure.
    - `class CutscenePlayer implements RunSystem { play(c: SceneCall): void; filming(): boolean; onDone: ((id: SceneId, skipped: boolean) => void) | null; setProps(v: { apply(p: readonly PropView[]): void } | null): void; draw(dt, realDt): void; dispose(): void }`.
    - It takes `{ kit, overlay, people, audio, anchors: () => AnchorCtx, player, input: () => InputFrame, gate: () => SceneGate, name: () => string | null, touch: () => boolean }`.
    - At the end or a skip it places the player at `sceneEnd`.
    - The `shaft`, `cage` and `lights` cues are handled here; other props go to `setProps`.
  - **Game.draw:** while filming, `placeCamera(frame.cam)` and `followShadow(cam)` instead of `placeEye`.
  - **Controls:**
    - `GAME_CONTROLS` gains `Space or Esc (hold)`: "Skip a short movie".
    - `TOUCH_CONTROLS` gains `Skip (hold)`.
    - Phase 3's Q row ("Map, then Schedule, then Pages, then Code, then People") gains ", then Missions".
  - **Debug:**
    - Alt+C plays the next of `SCENE_IDS`.
    - `DebugHost.story?: { nextMission(): string }` drives Alt+X, wired by T12.
    - Phase 3's Alt+T, Alt+Y and Alt+L stay as they are.

- [ ] **Step 1: Write the failing tests:**
  - "a scene outranks talk, menu and focus; ended outranks a scene".
  - "sound plays through a scene unless the tab is hidden".
  - "Space held gives skipHeld; Esc held does; a touch Skip finger does".
  - "during a scene only Skip shows".
  - "cutsceneStep runs on real seconds, stops in a hidden tab, and a skip ends at once".
  - "a scene queued during a talk plays when the talk closes".
  - "every Skip control is listed in both tables".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, and wire a `CutscenePlayer` into `Game.systems` after base life and Phase 3's RunnerSystem.
- [ ] **Step 4: In Chrome** (dev server), Alt+C plays a placeholder card. Holding Space skips it, and the eye returns where it was.
- [ ] **Step 5: Green gate, then commit** `feat: the cutscene player: time stops, hold to skip`.

### Task 10: The Missions tab, Overheard and the story HUD (W2, UI; owns `styles.css` this wave)

**Files:**
- Create: `src/ui/missionsTab.ts`
- Modify: `src/ui/journal.ts`, `src/ui/hud.ts`, `src/game/gameUi.ts`, `src/ui/styles.css`
- Test: `tests/ui/missionsTab.test.ts`, `tests/ui/hud.test.ts`

**Interfaces:**
- Consumes: T3 `MissionRow`; T1 `StoryHud`; Phase 3's journal (`'schedule'`, its locked tabs and `nextTab`).
- Produces:
  - **The journal:**
    - `JournalTab` gains `'missions'`, so `TABS` is `map, schedule, pages, code, people, missions`, with the name 'Missions'. Missions is never locked, and Phase 3's `nextTab` reaches it.
    - `Journal.render(…, people, story: { missions: readonly MissionRow[]; overheard: readonly string[] })`. The Pages tab ends with an **Overheard** list when it has any.
    - `missionsHtml(rows): string`, pure. Open missions come first, each with its objective; done ones are struck through.
  - **The HUD:**
    - `HudState.story: StoryHud | null`.
    - The objective sits under the duty line, which is Phase 3's run line on a runner day. The meter is a thin bar labelled, for example, "Listening". Items sit beside the stamina.
  - **`GameUi.storyView`** is `{ hud: StoryHud | null; missions: readonly MissionRow[]; overheard: readonly string[] }`, set by the story system each step.

- [ ] **Step 1: Write the failing tests:**
  - "the Missions tab lists open missions with their objective before done ones".
  - "Overheard shows only once a fragment is heard".
  - "Q goes from People to Missions, and from Missions round to the first open tab", through Phase 3's `nextTab`.
  - "the HUD draws the objective, meter and items only when given".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the Missions tab, Overheard and the story HUD`.

### Task 11: The opening: trailer, arrival, Rook's tour (W2, TRACK)

**Files:**
- Create: `src/story/tour.ts`
- Modify: `src/story/beats/opening.ts`, `src/story/scenes/opening.ts`
- Test: `tests/story/opening.test.ts`

**Interfaces:**
- Consumes: T3 `completeMission`; T4 `Scene` and `checkScene`; T5 guide.
- Produces:
  - `TOUR_STOPS: readonly { place: PlaceId; slot: number; line: string }[]`, the five stops of C33.
  - `makeOpeningBeats(): Beat[]`:
    - On day 1 at cycle 0, with no `m.trailer`, it plays `trailer`.
    - At `sceneDone` for the trailer it sets `m.trailer` and plays `arrival`.
    - At `sceneDone` for arrival it opens a talk with `rook`.
    - Once `rook.rules` is set it sets `m.arrival`.
    - Once `rook.tour` is set, Rook guides you through `TOUR_STOPS`, with a `say` line within `tourReach` of each stop.
    - The tour ends at the last stop, or once you have been `tourLeave` m away for 5 s.
  - `OPENING_SCENES`:
    - **`trailer`** (≤ 10 s, letterboxed):
      - black, then chains and breathing;
      - the lamp flickers on the shaft walls as the cage rises;
      - the hatch above slides open on sky;
      - the camera looks up from the cage floor;
      - it ends at the player's eye in the cage.
    - **`arrival`** (about 25 s):
      - the hatch is open on an empty sky, with no one at the rim;
      - you climb out alone onto the grass;
      - across the base, a crowd stands watching with tools;
      - Rook puts his down and walks over.

- [ ] **Step 1: Write the failing tests:**
  - "a New Game plays the trailer, then arrival, then opens Rook's talk".
  - "skipping the trailer gives the same state as watching it".
  - "a save past cycle 0 plays no opening".
  - "the trailer is at most 10 s and its cage hatch is open at its end".
  - "no faces at the hatch: while the hatch opens every actor is 20 m or more from the cage".
  - "both scenes pass checkScene for the anchors of seeds 1..5".
  - "the tour visits its stops in order and ends when you walk off".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** Write the scenes in the pages' tone; the copy is short and anxious.
- [ ] **Step 4: Green gate, then commit** `feat: the trailer, the arrival and Rook's tour`.

### Task 12: The story system, the end of Part 4a (W3, GAME)

**Files:**
- Create: `src/game/story.ts`, `src/game/storyHost.ts`, `src/story/director.ts`
- Modify: `src/game/Game.ts`, `src/game/people.ts`, `src/game/interact.ts`, `src/game/gameUi.ts`
- Test: `tests/story/director.test.ts`, `tests/game/story.test.ts`, `tests/game/interact.test.ts`

**Interfaces:**
- Consumes:
  - T1 `runBeats`; T2 saves; T3 `actFor` and `missionRows`; T5; T9 `CutscenePlayer` and `stage`; T10 `storyView`; T11; T14 `offerTest`;
  - Phase 3: `RunnerSystem` (`onSlam`, `onTestResult`, `canOfferTest`, `rotaOn`), `runnerStatusOn`, `zoneOf`, `PeopleSim.absent`, `Game.runner`, `GameUi.board` and the mini map.
- Produces:
  - **The director (`story/director.ts`):** `class Director { step(c: StoryCtx, calls: readonly StageCall[], actors: readonly SceneFrame['actors'] | null, seen: (id: NpcId) => boolean, dt: number): readonly StagePose[] }`.
    - It handles hold, follow (trail), guide (`stepGuide`), column and hidden.
    - A released actor holds per C28.
  - **The interaction:** `Interaction` gains `{ kind: 'story'; use: StoryUseKind; prompt: string; verb: string }`, and the `useText`, `promptText` and `useLabel` cases follow from it.
  - **`storyHost.ts`:**
    - `interface StoryParts { seed; world; clock; run; player; people: PeopleSystem; runner: RunnerSave; runnerSys: RunnerSystem; night: NightFlow; doors: Doors; ui: GameUi; audio: AudioEngine; cutscene: CutscenePlayer; kit: SceneKit; touch(): boolean; writeFinal(spot: Spot): void; endRun(e: Ending): void }`. It is given whole, now, so Task 34 never touches Game.
    - `buildCtx(p: StoryParts, story: StorySave, dt: number): StoryCtx`. Its `zone` is `zoneOf(p.runnerSys.rotaOn(tp.day), 'player')`.
    - `runCue(p, cue): void`. It handles `scene`, `talk`, `say`, `toast`, `sound` and `place`; the other kinds are a no-op until T34.
  - **`StorySystem implements RunSystem`:**
    - `anchors` turn its uses into `UseAnchor`s.
    - `use(story)` queues a `use` input.
    - `onClock` queues `clock` inputs.
    - `step` builds the ctx, runs the beats, applies `people.story.act = actFor(flags, day, runnerStatusOn(runner, day) !== 'none')`, carries out the cues, stages, and sets `ui.storyView`.
    - `rules()` and `props()` are read by Game.
    - **Phase 3's hooks**, set once when it is built:
      - `runnerSys.onSlam = (inBase) =>` a `slam` input;
      - `runnerSys.onTestResult = (e) =>` a `test` input;
      - `runnerSys.canOfferTest = () => offerTest(flags)`, on the story's flags;
      - `people.sim.absent` (set by Phase 3's RunnerSystem) is wrapped: Ivo is absent while `story.rescue` holds him (from `found` until he is home or lost), and otherwise Phase 3's answer stands.
  - **`PeopleSystem`:**
    - `talkTo(id): boolean` opens a talk wherever the NPC stands.
    - `onStory: ((npc, scenes: SceneId[], signals: StorySignal[]) => void) | null`.
    - `TalkCtx` gains `name`, `rescue` and `stores`.
  - **Game:**
    - It builds the StorySystem after Phase 3's RunnerSystem. It loads `story` (or runs `migrateStory` with `Game.runner`), passes it to `dawnSave` after the runner block, and wires Alt+X.
    - `writeFinal` writes `finalSave` to the slot and holds it as `latest`, so a death in the final run reloads it.
    - `endRun` ends the run through `hooks.onEnd`, with the roll call.
    - The story's dawn work runs in `onClock` before Game's dawn save.
  - **`GameUi.filming: boolean`**, set by Game each frame. While it is true, `stepMap` hides Phase 3's mini map and closes an open board.

- [ ] **Step 1: Write the failing tests:**
  - "a hold role stands the NPC at its spot; hidden takes them off stage".
  - "a released actor holds until unseen for 0.5 s or 20 s pass".
  - "the story's use outranks a talk at the same spot by priority".
  - "story inputs from a frame, Phase 3's slams and test results among them, reach the beats on the next step, once".
  - "the act follows actFor after a mission completes, and turns 2 the day after the pass, not on it".
  - "while the rescue holds Ivo the sim leaves him out, and the director stands him where the beat says".
  - "a scene hides the mini map and closes the board".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement and wire.**
- [ ] **Step 4: In Chrome, play a New Game.**
  - The trailer and arrival play, then Rook's rules and tour.
  - The Missions tab shows arrival done and place open.
  - Reload the page and Continue: nothing replays.
  - Read `renderer.info.render.calls` at noon in the base: it is at most 250.
- [ ] **Step 5: Green gate, then commit** `feat: the story system: beats, cues, staging — Part 4a`.

---

# Part 4b: the beats, the trap, the final run and the writing

### Task 13: The talk engine for the story (W1, TALK)

**Files:**
- Modify: `src/people/talk.ts`, `src/people/state.ts`
- Test: `tests/people/talk.test.ts`, `tests/people/state.test.ts`

**Interfaces:**
- Consumes: T1 `withName`, `RescueOutcome`, `StorySignal` and `SceneId`.
- Produces:
  - **New conditions, effects and context:**
    - `Cond` gains `rescue?: RescueOutcome[]`, `stores?: Partial<Stores>` (at least these) and `allFlags?: string[]`.
    - `Effect` gains `{ scene: SceneId }` and `{ signal: StorySignal }`.
    - `TalkCtx` gains `name: string | null`, `rescue: RescueOutcome` and `stores: Stores`.
    - Lines and replies pass through `withName`.
  - **`applyEffects` returns `{ changes; breakMeeting; scenes: SceneId[]; signals: StorySignal[] }`.**
  - **`checkScript`** walks the rescue outcomes and the stores (enough and short) for scripts that use them, and counts a chain `x.1..n` as one flag.
  - **`offers(s: Script, ctx: TalkCtx, want: { flag: string } | { signal: StorySignal }): number[] | null`.** It finds the reply indices from the opener to the reply that sets `want`, or null when there is none.
  - **Trust:**
    - `TrustEvent` gains `'rescue' | 'abandon' | 'rule' | 'confront'`.
    - `rule` counts once a day with each NPC.

- [ ] **Step 1: Write the failing tests:**
  - "{name} reads newcomer before a name and the name after".
  - "a stores condition holds only with enough in store".
  - "a rescue condition reads the outcome".
  - "choosing a reply returns its scenes and signals".
  - "offers finds the path to a flag two nodes deep, and null for an unreachable one".
  - "a flag chain counts as one flag in checkScript".
  - "rule trust drops once a day with each NPC".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the talk engine learns the story: names, signals, scenes`.

### Task 14: Your name and the test's story hooks (W1, TEST)

The test itself is Phase 3's: the course, the rules, the run line, the posts and `becomeRunner` on a pass. This task keeps only Phase 4's part of beat 5: the name, which scene a pass plays, and the hooks that Task 12 hangs on Phase 3's `onSlam`, `onTestResult` and `canOfferTest`.

**Files:**
- Create: `src/story/testHooks.ts`
- Modify: `src/story/names.ts`
- Test: `tests/story/testHooks.test.ts`, `tests/story/names.test.ts`

**Interfaces:**
- Consumes: T1 `F`, `mission`, `StoryInput`, `SceneId` and `STORY.fastTest`; Phase 3's `TestEvent`.
- Produces:
  - **Names:** `NAME_SUGGESTIONS`, 24 original names (Ash, Robin, Sam, Jo, Alex, Morgan, Rae, Kai, Noor, Eli, Bo, Cal, Dev, Hal, Iris, Jem, Lark, Milo, Nell, Pip, Quinn, Remy, Sasha, Teo), and `suggestName(seed): string`.
  - **`testHooks.ts`:**
    - `offerTest(flags: Record<string, number>): boolean` is what Phase 3's `canOfferTest` answers. It is true once `mara.test` or `m.test` is set, so reruns stay open after a pass.
    - `earlyFlash(named: boolean, inputs: readonly StoryInput[]): boolean` is true for a batch holding a `slam` with `inBase`, while you have no name. A batch that also holds a `test` pass belongs to the pass, since the finish is itself a slam.
    - `passScenes(named: boolean): SceneId[]` gives `nameFlash` then `welcome` with no name (the beat cues `nameEntry` between them), and `testPass` with one.
    - `fastPass(e: TestEvent): boolean` is true for a `pass` at `STORY.fastTest` seconds or under.

- [ ] **Step 1: Write the failing tests:**
  - "no suggestion is a cast name or a name ip-names refuses".
  - "Phase 3's post offers the test once Mara has set it, and still after a pass; before that it stays bare".
  - "a slam in the base with no name brings the flash; one in the maze, or with a name, does not".
  - "a slam and a pass in one step belong to the pass: the flash plays once" (Review Focus 5).
  - "a pass with no name plays nameFlash then welcome; with a name, testPass".
  - "a pass under STORY.fastTest is fast; a slower pass or a fail is not".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: your name, and the story's hooks on the runner test`.

### Task 15: Story sites (W1, SITES)

**Files:**
- Create: `src/story/sites.ts`
- Test: `tests/story/sites.test.ts`

**Interfaces:**
- Consumes: `walls` from `wallsAt`, with Phase 3's locks shut, so every path here takes a lock's detour.
- Produces:
  - **Gates:**
    - `interface GateLine { gate: Dir; x; z; out: Pt; half: number }`.
    - `gateLines(): readonly GateLine[]`, built from `gateEdges`.
    - `crossedGate(prev: Pt, now: Pt): GateLine | null`. It reports a crossing of the trigger line 2 m inside a gate, heading out.
    - `insideGate(g, back: number): Spot`, a spot facing in.
    - `nearestGate(cell): GateLine`.
  - **The rescue:**
    - `gatesShutIn(tp): number`, the seconds until the gates begin to close.
    - `homeMetres(walls, cell): number`, the BFS path to the nearest gate cell × CELL.
    - `rescueWindow(home: number, secondsLeft: number): boolean`, per C13.
    - `interface RescueSite { ivo: number; cache: number; slab: number }`.
    - `rescueSite(world, walls, from: number, zone: number, seed: number, day: number): RescueSite | null`.
      - Ivo is in `zone` (the player's rota zone, `StoryCtx.zone`), 6–14 steps from `from`, out of sight, and not in a vault, the sealed zone or a hide cell.
      - The cache is a dead end 3–8 steps from Ivo.
      - The choice is seeded by `rngFor(seed, 'rescue', day)`.
  - **The trap and the first run:**
    - `trapCellOk(world, walls, cell): boolean`, per C20.
    - `firstRunRoute(world, walls): { gate: GateLine; cells: number[] }`, from the gate nearest zone A's slot-0 landmark.

- [ ] **Step 1: Write the failing tests:**
  - "a walk straight out of each gate crosses its line once; walking in does not".
  - "every seed 1..10 has a first-run route and trap dead ends in every zone".
  - "a rescue site keeps Ivo out of sight with a cache 3–8 steps away".
  - "a seed with no rescue site returns null (a retry), never throws".
  - "rescueWindow: the home path is too far to share and near enough to leave".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: story sites: gates, the rescue, trap dead ends, the first run`.

### Task 16: Pages, hints and held gates (W1, PAGES)

**Files:**
- Modify: `src/core/pages.ts`, `src/core/timeline.ts`, `src/core/shiftWalls.ts` (`RunWalls`), `src/core/placements.ts` (only if the burrow test fails), `src/game/interact.ts`
- Test: `tests/core/pages.test.ts`, `tests/core/timeline.test.ts`, `tests/core/placements.test.ts`, `tests/game/interact.test.ts`

**Interfaces:**
- Produces:
  - `PagePlacement` gains `held: boolean`. Pages 1–2 are `{ cell: -1, held: true }`; 3–4 are in the two vaults (`vault` 0 and 1); 5–6 are in the sealed zone, on permanent sides.
  - `hintFor` keeps the chain:
    - page 1 hints that someone keeps the other half;
    - page 2 hints at the first vault and its night;
    - page 4 hints at the sealed zone beyond the core door;
    - pages 5 and 6 are described by `compassWord` from the core door.
  - `RunWalls.gatesHeld?: boolean`. `wallsAt` and `gatePoseAt` keep the gates open while it is set. The gate blocks and held gates are Phase 4's, so this task adds the field itself:
    - it is optional, so Phase 3's required `WallOptions.locks` and every `wallsAt(world, tp, run)` call stand as they are;
    - a held gate opens only the gate, and Phase 3's locks stay shut.
  - `interact` makes no anchor for a held page.

- [ ] **Step 1: Write the failing tests:**
  - "pages 1–2 are held, 3–4 in vaults, 5–6 in the sealed zone, seeds 1..10".
  - "pages 5–6 lie in the sealed zone and are reachable once it opens, seeds 1..10".
  - "every hint but the last points to the next page".
  - "held gates stay open through dusk and night, and a lock stays shut".
  - "no burrow lies in the sealed zone: the exit is not where Husks come from".
  - "a held page has no use anchor".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the code's new split; gates the community can hold`.

### Task 17: Husks: lure, flee, removal, a second watch (W1, HUSKS)

**Files:**
- Modify: `src/core/husk.ts`, `src/game/nightFlow.ts`
- Test: `tests/core/husk.test.ts`, `tests/game/nightFlow.test.ts`

**Interfaces:**
- Produces:
  - **`core/husk.ts`:**
    - `HuskMode` gains `'flee'`.
    - `lureHusk(h, x, z): void` sends it to investigate the point.
    - `repelHusk(h, fromX, fromZ, seconds): void` sends it on a path away from the point; when the time runs out it goes to `search`.
    - `isActiveNear(h, centres: readonly Pt[]): boolean`.
  - **`NightFlow`:**
    - `lure(x, z, radius, nearest: boolean)`, `repel(x, z, yaw, reach, seconds)`, `remove(id)` (gone until dawn) and `watch(at: Pt | null)`.
    - `forceNoise: boolean`.
    - `views(): readonly HuskView[]`.

- [ ] **Step 1: Write the failing tests:**
  - "a lured Husk walks to the point".
  - "a repelled Husk ends farther away and searches after".
  - "with every gate open no Husk path enters the Yard".
  - "a chasing Husk stops at the gate line".
  - "a Husk near a watch point steps while the player is far".
  - "a removed Husk never comes back before dawn".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: Husks that can be drawn, driven back and burnt`.

### Task 18: Render: story props and the world beyond (W1, PROPS)

**Files:**
- Create: `src/render/storyProps.ts`, `src/render/beyond.ts`
- Modify: `src/render/props.ts`
- Test: `tests/render/storyProps.test.ts`, `tests/render/beyond.test.ts`, `tests/render/props.test.ts`

**Interfaces:**
- Produces:
  - `class StoryPropsView { constructor(scene: THREE.Scene); apply(props: readonly PropView[]): void; dispose(): void }`, covering these props:
    - `stone` (fallen stone over Ivo);
    - `slab` (`open` / `shut`);
    - `trap` (`set` / `lit` / `burnt`), with an orange point light while lit;
    - `core` (`loose` / `carried` / `socketed`), glowing;
    - `socket`;
    - `timber` (wedged across a gate).

    It reuses meshes by id and keeps them at 12 draws or fewer.
  - `createBeyond(exit: ExitPlacement): { group; dispose }`: a grass slope under an open dawn sky outside the exit door. It is hidden until the ending.
  - `props.ts` draws no page at cell −1.

- [ ] **Step 1: Write the failing tests:**
  - "apply twice reuses meshes".
  - "all props at once draw 12 times or fewer".
  - "the slope lies outside the maze, beyond the exit side".
  - "a held page draws nothing".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: story props and the slope beyond the door`.

### Task 19: Act 1 beats (W2, TEST)

**Files:**
- Modify: `src/story/beats/act1.ts`
- Test: `tests/story/act1.test.ts`

**Interfaces:**
- Consumes: T14 hooks, T15 gate lines, T5, T3; Phase 3's `runnerStatusOn`, `RunnerSave.passedOn` and `COURSE`.
- Produces: `makeAct1Beats(): Beat[]` with these beats:
  - **First night:** on night 1 at t ≥ `NIGHTS.riseAt`, play `firstNight`; when it is done, set `m.night1`.
  - **Place:** set `m.place` when three different `duty.<npc>` flags are set.
  - **Gates:**
    - While `runnerStatusOn(c.runner, day)` is `'none'`, `crossedGate` in day or dusk plays `GATE_SCENES[gateBlocks % 4]`.
    - It applies `rule` with both people of the pair and increments `gateBlocks`.
    - After the scene comes `place insideGate(g, GATES.placeIn)`.
  - **Test** (Phase 3 runs it; this beat only tells its story):
    - Once `mara.test` is set and the test mission is open, `testIntro` plays at `COURSE.post`.
    - The first `test` input of kind `pass` completes `test` and plays `passScenes`. Any pass sets `test.fast` when `fastPass`. A rerun's pass plays nothing.
    - `m.test` also completes once `c.runner.passedOn` is set and the mission is open (Alt+T, an old save), with no scene.
  - **Name:**
    - Before the test, `earlyFlash` plays `nameFlash` → `nameEntry`.
    - A `named` input sets `story.name` and flag `name`.
  - **First run** (C12):
    - On the `'first'` day, until `waitUntil`, Mara holds at `firstRunRoute`'s gate.
    - The `firstRun` signal plays `firstRun`, then she guides you on the route.
    - Within `reach` of the landmark she says a line and turns back.
    - Re-entering the base after that sets `m.firstrun`. Dusk ends the run.
    - From the next day, while `m.firstrun` is unset, your next return to the base from the maze sets it.
    - Pell's `board` signal gives the cue `board`.

- [ ] **Step 1: Write the failing tests:**
  - "the first night plays once, on night 1 only".
  - "three duty partners complete place; two do not".
  - "the gate scenes take turns and cost rule trust once a day each".
  - "gate blocks run through the pass day and stop on the 'first' day".
  - "a pass heard through onTestResult completes test and plays the flash if unnamed; a rerun's pass plays nothing".
  - "a pass in the runner block alone completes test with no scene".
  - "an early slam in the base gives the flash, and the test then plays testPass".
  - "the first run ends on re-entry after the landmark, not before; missed on the 'first' day, it ends on the next return from the maze".
  - "Pell's board signal opens the board".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: Act 1: the first night, gate blocks, the test, your name, the first run`.

### Task 20: The rescue beat, and Pell's forecast gated on it (W2, ESCORT)

**Files:**
- Modify: `src/story/beats/rescue.ts`, `src/people/runner.ts` (Phase 3's, for `pellForecastDue` only)
- Test: `tests/story/rescue.test.ts`; Phase 3's `tests/people/runner.test.ts`, `tests/game/runner.test.ts` and `tests/people/runnerLife.test.ts`

**Interfaces:**
- Consumes: T15 `rescueSite`, `rescueWindow`, `homeMetres` and `gatesShutIn`; T5; Phase 3's `runnerStatusOn`, `keepOut`, `killNpc`, `grantForecast` and `pellForecastDue`.
- Produces: `makeRescueBeats(): Beat[]`, per C13 and C14. `ABANDON = ['mara','cass','oren','juno','kit','rook']`. It does the following:
  - **Start:** on a `'runs'` day from `windows.rescue`, in `c.zone`, per C13.
  - **Calling:** a `cry` sound at Ivo every `cryEvery`.
  - **Found:** within `reach` it sets `F.found`, calls `keepOut(people, 'ivo', day)`, plays `rescueFound` with the site's anchors, and then opens a talk with ivo.
  - **Help:** `F.help` makes the phase `carried`. The rules give `pace` and no sprint; Ivo follows. The use `cache` plays `cacheSettle`, then the phase is `cached`.
  - **The night:**
    - `watch` the cache.
    - `lure` per `drawEvery` and `noiseNear`.
    - A breach while you are more than `guard` away makes the phase `lost`.
  - **Dawn:**
    - If the phase is `cached`, play `dawnSafe`, and the phase becomes `free`.
    - If the phase is `lost`, play `dawnLost` at the cache, then `killNpc(people, 'ivo', day)`, set flags `rescue` and `rescue.lost`, and complete `rescue`.
  - **Home:** entering the base with the phase `carried` or `free` plays `rescueHome` with the crowd present. Then flags `rescue` and `rescue.home`, `rescue` trust with everyone present, `grantForecast(c.runner, 'rescue')`, and `rescue` completes.
  - **Leave:** entering the base with the phase `pinned` sets `rescue.left`, calls `killNpc(people, 'ivo', day)`, applies `abandon` with `ABANDON`, and completes `rescue`.
  - **Not found:** if he is still not found at dusk or when you enter the base, `rescue` becomes null. He was never kept out, so he comes home as usual.
  - **Forecast:** `forecast` completes once it is open and `c.runner.forecast > 0`, from either grant.
  - **Pell's gate (C15), in Phase 3's `people/runner.ts`:** `pellForecastDue(r, people, day)` keeps its signature and also needs `rescue.left` or `rescue.lost` among `people.story.flags`. Phase 3's RunnerSystem still makes the grant and its toast.

- [ ] **Step 1: Write the failing tests:**
  - "the rescue starts only on a 'runs' day ≥ 15 in the rota's zone, late, inside the window".
  - "not reached by dusk: nothing happened, and it starts again next runner day".
  - "once found, Ivo is kept out: he neither comes home nor charts that dusk" (`keptOut`).
  - "help: half pace and no sprint until he is cached".
  - "a Husk at the cache while you are 13 m off loses him; at 5 m it does not".
  - "home: +15 with everyone present, mapStage 2 with the rescue's 3 nights, Sol's flag".
  - "leave: Ivo is not alive, −10 with the six only, no forecast yet".
  - "a dawn save taken with Ivo cached reloads into the same phase".
  - "Pell's forecast waits for the rescue: never after home, and from MAP.pellDay at level 2 after leave or lost" (`runner.test.ts`).
  - "the forecast mission completes on either grant".
  - Phase 3's Pell tests in the three test files above set `rescue.left` first, and assert 3 nights.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the rescue: help or leave, the cache, the night alone`.

### Task 21: The whisperers beat (W2, PAGES)

**Files:**
- Modify: `src/story/beats/whisper.ts`
- Test: `tests/story/whisper.test.ts`

**Interfaces:**
- Consumes: `WHISPERERS`; poses whose activity is `'meet'`; `ctx.seenBy`; `FRAGMENTS`.
- Produces: `makeWhisperBeats(): Beat[]` with these beats:
  - **Overhearing** (C16):
    - The meter is in `hud.meter` as "Listening".
    - Each fragment sets `heard.n`, toasts "You caught a few words. It's in your journal." and comes at most once a day.
    - `m.whisper` completes at `needed`.
  - **Pages:** `page.dace` gives `page 1`, and `page.wren` gives `page 2`, each with a toast, once.
  - **Code:** `m.code` completes once all six pages are held.
  - **Overheard list:** `overheard(flags): string[]` for the journal.

- [ ] **Step 1: Write the failing tests:**
  - "ten crouched, unseen seconds near the meeting give one fragment".
  - "standing, seen, too far, or hidden gives none".
  - "one fragment a day".
  - "four complete whisper".
  - "a page flag gives its page once".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the whisperers: overhearing and the pages they hid`.

### Task 22: The fire beat (W2, SITES)

**Files:**
- Modify: `src/story/beats/fire.ts`
- Test: `tests/story/fire.test.ts`

**Interfaces:**
- Consumes: T15 `trapCellOk`; `coreDoorSide` and `anchorOf` for the socket; Phase 3's `mapStage`, which follows `run.coreDoorOpen`.
- Produces: `makeFireBeats(): Beat[]`, per C19–C21. It does the following:
  - **Build:** the signal `buildTrap` spends `resin` and `logs` and gives `traps +1` and `swings +brandSwings`, setting `F.built`. The first build completes `ready`.
  - **Set and light:**
    - The uses `trapSet` (holding a trap, in an OK cell) and `trapLight` (night, beside an unlit trap) work the trap.
    - A lit trap lures every `lureEvery` and burns out at dawn.
  - **Burn:** a Husk within `burnRadius` plays `huskBurns`; then `removeHusk`, `core: { cell }`, and the trap is gone.
  - **Core:**
    - `coreTake` makes the core `'carried'`.
    - `socket` plays the `coreDoor` scene, then gives the `coreDoor` cue (`Doors.openCoreDoor()`, so Phase 3's map reaches stage 3) and `m.kill`.
  - **Swing:** `swing` (priority 3, while a Husk is within `swingReach`) costs one swing and sends a `repel`, with cooldown.
  - **Exit:** `m.exit` completes on entering the exit cell after the kill.
  - **HUD:** items read "Trap · Firebrand N".

- [ ] **Step 1: Write the failing tests:**
  - "Ewan's build spends resin 3 and logs 4 and gives a trap and 6 swings; short stores offer no build".
  - "a trap can't be set in a vault, the sealed zone, the exit or a hide cell".
  - "an unlit trap burns nothing; a lit trap at night burns a Husk at 1.5 m and drops the core".
  - "the socket opens the door only with the core in hand, and then mapStage is 3".
  - "a swing repels Husks ahead within 3.5 m and waits 2 s".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the fire trap, the Husk's core and the core door`.

### Task 23: Council, final run and ending (W2, HUSKS)

**Files:**
- Modify: `src/story/beats/final.ts`
- Create: `src/story/ending.ts`
- Test: `tests/story/final.test.ts`, `tests/story/ending.test.ts`

**Interfaces:**
- Consumes: T5 column; T15 `nearestGate`; Phase 3's `isAlive`, `killNpc` and `lost`.
- Produces:
  - **`makeFinalBeats(): Beat[]`:**
    - **Council:** `rook.council` plays `council` with everyone present, then opens a talk with Rook. A `tonight` or `tomorrow` flag sets `final = { day }`, gives swings `+brands × brandSwings`, and completes `council`.
    - **Start:** at dusk t 0 of `final.day`:
      - if you are in the base, `finalSave` (the spot is `insideGate(nearestGate(sealed door cell), FINAL.gateIn)`), then `finalStart`, and `live` becomes true;
      - otherwise a toast, and `final.day` +1.
    - **While live:**
      - the rules hold the night at `holdAt`, hold the gates, make noise, forbid sleep and keep the exit panel live;
      - the stage gives the column roles;
      - a Husk within `catch` of the last follower means `removeHusk`, the `scream` sound, `killNpc(people, id, day)` and `taken`;
      - the taken are staged `hidden` until the run ends (C24).
    - **Win:** `panel 'win'` plays `ending`, then completes `final` and `end`, then `end`.
  - **`ending.ts`:**
    - `columnFor(c: StoryCtx): NpcId[]`, per C24.
    - `endingFor(people, story): Ending`. `out` is the column; `lost` is Phase 3's `lost(people)`; `stayed` is everyone else in the cast who has arrived.

- [ ] **Step 1: Write the failing tests:**
  - "Tonight is offered by day only; Not yet asks again".
  - "the start waits a day when you are out".
  - "the column is the present, alive, at level 2, highest trust first".
  - "a Husk at the back takes one follower, who is dead and stays off stage, and leaves".
  - "the night holds at 148".
  - "endingFor puts each of the cast in exactly one list".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the council, the final run as a column, the ending`.

### Tasks 24–26: The scenes (W2; SCENE, AUDIO and PROPS lanes)

Each task writes `Scene` data in its own file, in the pages' tone, holding to §2's anti-goals and C3. Each has one test file, `tests/story/scenes<Part>.test.ts`, with these tests:
- "every scene passes checkScene for the anchors of seeds 1..5";
- "speakers are the cast or the crowd";
- the task's own assertions, listed below.

Each task commits `feat: scenes — <part>`.

| Task | File | Scenes | Own assertions |
|---|---|---|---|
| **24** | `scenes/act1.ts` | `firstNight` (the scream, everyone freezes, Mara explains Husks), `gate1–4` (each pair per `GATE_PAIRS` steps in and turns you back, every line fresh), `testIntro` and `testPass` (Mara at Phase 3's course, with `site` at `COURSE.post`), `nameFlash` (white flash, fragments of sound, no faces), `welcome` (crowd, your name said), `firstRun` (Mara at the gate, the corridor ahead) | gates ≤ 8 s with exactly their pair; nameFlash ends at fade 0 on your eye; welcome says `{name}` |
| **25** | `scenes/act2.ts` | `rescueFound` (Ivo under the stone), `cacheSettle` (into the dead end, the slab dragged across), `dawnSafe`, `dawnLost` (the open slab, nobody), `rescueHome` (the crowd at the gate) | dawnLost has no Ivo in its cast; cacheSettle ends with the slab `shut` |
| **26** | `scenes/act34.ts`, `scenes/npc.ts` | `huskBurns`, `coreDoor`, `council`, `finalStart` (timber jammed into all four gates), `ending` (the column walks out onto the slope at dawn); `storyEwan`, `storyFen`, `storySol` | huskBurns ends with core `loose`; finalStart shows `timber` at every gate; ending's actors are `site.crowd` |

### Tasks 27–31: The writing (W2; one lane per group)

Each task edits only its NPCs' `src/people/lines/<id>.ts`, in the pages' tone. For each NPC it writes:
- **the personal story:** steps 2–4 of `storyTopics`, each a node gated by trust level and the chain flag `<id>.story.N`, with effects `{ trust: 'storyStep' }` and the next chain flag;
- **act lines:** openers and everyday lines for acts 2, 3 and 4;
- **a greeting by name:** an opener `within { flag: 'name', days: STORY.greetDays }`, said once;
- **reactions** to the rescue's outcome where the person cares;
- **every `TALK_SETS` entry**, under the conditions its beat gives.

Each has one test file, `tests/story/lines<Group>.test.ts`, with these tests:
- "every script passes checkScript";
- "each TALK_SETS entry is offered under its beat's context" (using `offers`);
- "no line over TALK_LIMITS.line";
- "the story runs three or four steps".

Each task commits `feat: the writing — <group>`.

| Task | NPCs | Story beats they carry |
|---|---|---|
| **27** | Rook, Mara, Pell | Rook: `tour` after the rules; `council` once `m.code` and `m.exit` are set and day ≥ 40; the evening choice (Tonight `phase: ['day']`, Tomorrow, Not yet). Mara: `mara.test` from day 6 with `m.place`; the `firstRun` signal only on the day after `m.test` (`since` and `within` 1 day), while `m.firstrun` is unset. Pell: the board after `m.firstrun`, with the `board` signal; no forecast reply, since Phase 3 grants Pell's forecast |
| **28** | Ivo, Cass, Oren | Ivo: the help/leave node (`flag rescue.found`, `notFlag ivo.help`); on `home`, the rota secret. Cass: reading the walls. Oren: comes round with `test.fast` |
| **29** | Sol, Dace, Lio, Wren, plus `story/fragments.ts` | Sol: three steps after `rescue`; the last sets `sol.told` and plays `storySol`. Dace and Wren: the page reply at level 2 (`page.*`), the confront reply (`heard.4` and `sol.told`, or `heard.6`) with `confront` trust. The six `FRAGMENTS`, each ≤ 200 characters, pointing past A–F to the sealed zone and its socket, and to root that burns |
| **30** | Juno, Bram, Tamsin, Ewan | Ewan: `ewan.fire` after `m.whisper`; the build reply with `stores { resin: 3, logs: 4 }` and `signal buildTrap`; `storyEwan`. Juno: Ivo's wound on `home`. Bram: resin talk. Tamsin: gossip on who meets whom |
| **31** | Fen, Kit, Tove, Arlo | Kit: `kit.tip` in act 3. Fen: `storyFen`. Tove and Arlo (the arrivals): their own short stories |

### Task 32: UI part 2: name entry and the roll call (W3, UI; owns `styles.css` this wave)

**Files:**
- Create: `src/ui/nameEntry.ts`
- Modify: `src/ui/menus.ts`, `src/ui/styles.css`
- Test: `tests/ui/nameEntry.test.ts`, `tests/ui/menus.test.ts`

**Interfaces:**
- Produces:
  - `class NameEntry { constructor(root); open(suggestion: string, onDone: (name: string) => void): void; readonly isOpen: boolean; dispose() }`. It is a text field filled with the suggestion and a "That's me" button, and it says why when a name is refused.
  - `nameKey(key: string, value: string): { submit: string | null; consumed: boolean }`, pure.
  - `RunSummary.ending?: { out: string[]; stayed: string[]; lost: string[] }`.
  - `rollCall(e): string[]`, which gives the end screen's three lists. Empty lists are left out.

- [ ] **Step 1: Write the failing tests:**
  - "Enter confirms the name and is consumed".
  - "a refused name keeps the field open with the reason".
  - "the roll call lists out, stayed and lost, leaving empty ones out".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: name entry and the ending's roll call`.

### Task 33: The story playthrough suite (W3, SAVE)

**Files:**
- Create: `tests/story/harness.ts`, `tests/story/playthrough.test.ts`

**Interfaces:**
- Consumes: `createWorld`, `makeBeats`, `runBeats`, `scriptFor`, `offers`, `TalkSession`, T3; Phase 3's pure `newRunner`, `becomeRunner`, `runnerStatusOn`, `pellForecastDue`, `grantForecast`, `mapStage`, `rotaFor`, `movedLastNight`, `zoneOf`, `aliveOn` and `isAlive`.
- Produces: `class StoryRig`, which drives the real beats and scripts with no game. It holds a `RunnerSave` and stands in for Phase 3's RunnerSystem:
  - `StoryCtx.zone` is `zoneOf(rotaFor(seed, day, movedLastNight(world, day), runnerStatusOn(r, day), (id) => aliveOn(people, id, day)), 'player')`;
  - on the first step of each day it grants Pell's forecast when `pellForecastDue`, as RunnerSystem does.

  Its methods:
  - `constructor(seed)`.
  - `step(inputs?, dt = 1)`.
  - `passTest(seconds)` calls `becomeRunner` and gives a `test` pass input; `slam(inBase)` gives a `slam` input.
  - `jump(tp)`, for a sleep or a clock jump.
  - `at(x, z)` and `atCell(c)`.
  - `talk(npc, want)`, which drives the real script via `offers`, and fails when the script can't give `want`.
  - `huskAt(x, z)`.
  - `snapshot()` and `restore(s)`, to stand in for death reloads; they carry the runner block too.
  - `done(id)`.
  - `ending`.

  It answers cues itself:
  - `scene` → `sceneDone` (skipped alternates);
  - `nameEntry` → `named`;
  - `page` and `coreDoor` → the run;
  - `removeHusk` → removed.

  Pages 3–6 are taken by setting `run.pages`, as Phase 1's own pickup does.

- [ ] **Step 1: Write the playthrough tests** (seed 1 unless noted; under 5 s together):
  - "help, home: every mission is done in order, the forecast is the rescue's and Pell's never comes, and the ending is consistent".
  - "help, lost: Ivo is not alive, Sol talks, Pell gives the forecast from day 22, the run still ends".
  - "leave: Ivo is not alive, trust drops with the six, Sol stays silent, Pell's forecast from day 22, pages 1–2 by trust, the run ends".
  - "death on the rescue night reloads the morning and Ivo's choice is offered again".
  - "the confront route gives both pages without level 2".
  - "no state strands the player: at every dawn of every branch some mission is open or opens on a later day".
  - "dying in the final run reloads the dusk save and the column is whole again".
  - "a taken follower is lost in the ending".
  - "seeds 1..3 reach the council".
- [ ] **Step 2: Run them.** Any failure is a beat or script bug. Fix it in the owning file, on this lane, with a test in that file's own suite.
- [ ] **Step 3: Green gate, then commit** `test: the story playthrough: every mission, both rescue branches, no stranding`.

### Task 34: Story executors for Acts 1–4 (W4, GAME)

**Files:**
- Modify: `src/game/storyHost.ts`, `src/game/story.ts`
- Test: `tests/game/story.test.ts`

**Interfaces:**
- Consumes: T17 `NightFlow`, T18 `StoryPropsView` and `createBeyond`, T32 `NameEntry`, T12; Phase 3's `GameUi.board`, `boardLines` and `RunnerSystem.knowledge`.
- Produces:
  - `runCue` now handles:
    - `page`: `run.pages`, the overlay and the toast;
    - `coreDoor`: `doors.openCoreDoor`, which sets `run.coreDoorOpen` for Phase 3's `mapStage`;
    - `board`: `ui.board.open(boardLines(runnerSys.knowledge(tp).board, tp, world))`, Phase 3's panel and lines;
    - `removeHusk`, `repel`, `lure` and `watch`: through `night`;
    - `nameEntry`: through `NameEntry`, which returns a `named` input;
    - `finalSave`: `writeFinal`;
    - `end`: `endRun`, with the roll call by name.
  - `StorySystem` owns a `StoryPropsView` and the beyond set, applies the beats' props in `draw`, and gives the cutscene player `setProps`.
  - The swing use's anchor sits at the nearest Husk.

- [ ] **Step 1: Write the failing tests** (pure parts, with a fake host):
  - "the swing outranks hiding and talking only while a Husk is within reach".
  - "a page cue sets the page and toasts once".
  - "a board cue opens Phase 3's board with today's lines".
  - "a name entry blocks scenes until named".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the story acts on the world: pages, doors, Husks, names`.

### Task 35: The final run in the game (W4, HUSKS)

**Files:**
- Modify:
  - `src/game/Game.ts`, `src/game/interact.ts`, `src/game/runControl.ts`, `src/game/player.ts`, `src/game/runFlow.ts`;
  - `src/ui/exitPanel.ts`, `src/ui/controls.ts`.
- Test: `tests/game/runFlow.test.ts`, `tests/game/interact.test.ts`, `tests/game/player.test.ts`, `tests/ui/exitPanel.test.ts`, `tests/ui/controls.test.ts`

**Interfaces:**
- Consumes: T12 `StorySystem.rules()`.
- Produces:
  - **The clock:** `holdClock(tp, dt, holdAt: number | null): number` (runFlow) gives the dt to advance; it is 0 at the hold.
  - **The player:** `PlayerState.paceScale` and `sprintAllowed`.
  - **The run:** Game sets `run.gatesHeld`, `night.forceNoise` and `canSleep` from the rules.
  - **The exit panel:**
    - `exitPanelPauses(live: boolean): boolean`.
    - `ExitPanelModel.lockFor(s)`.
    - `exitPrompt(tp, live)`, with C22's lines.
    - interact offers the panel only while live.
  - **Removed:** Phase 1's `exitUnlocked && !coreDoorOpen` core-door anchor.
  - **Controls:** the E line names swinging the firebrand, setting and lighting the trap, and carrying the core.

- [ ] **Step 1: Write the failing tests:**
  - "holdClock stops at night 148 while held and runs otherwise".
  - "the panel does not pause the final run and locks 3 s after a wrong code".
  - "by day the dial is cold; at night before the run, not without the others".
  - "no core-door anchor without the core".
  - "half pace and no sprint while helping Ivo".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate, then commit** `feat: the final run in play: held night, open gates, a live panel`.

### Task 36: Finish: fallbacks out, names, docs, the real play (W5, FINISH)

**Files:**
- Modify: `src/people/lines/index.ts`, `src/story/scenes/index.ts`, `tests/ip-names.test.ts`, `README.md`, `src/config.ts` (tuning only)

- [ ] **Step 1:** Remove `fallbackScript` and `placeholderScene`.
  - Test "every NPC has a script and every SceneId a scene".
  - Widen `ip-names` with whichever of these Phase 2's 13b lacks:
    - names: alby, chuck, frypan, winston, zart, jeff, clint, brenda, jorge, aris, harriet, sonya, siggy, janson;
    - words and phrases: greenie, greenbean, med-jack, keepers, homestead, map room, the changing, shank, slinthead, good that.
- [ ] **Step 2:** README: the story in two plain paragraphs (no spoilers past Act 1), after Phase 3's runner section, and the new controls.
- [ ] **Step 3: In Chrome, on a debug seed, run Act 1 to the test, using Alt+X to step missions.** Pass Phase 3's course for real, to see the flash (Alt+T passes with no scene). Then do the following:
  - Play the rescue both ways from a snapshot save, and check the board's forecast after each.
  - Set and light a trap.
  - Open the core door, and see the sealed outline on the map.
  - Run the final with a column of three.

  Read `renderer.info.render.calls` and the frame time at noon in the base, and at nightfall in the maze with the column: at most 250 draws at 60 fps.

  List for the user's real-device pass: skipping on touch, name entry on a phone keyboard, the swing on Use, Low tier at 30 fps.
- [ ] **Step 4: Green gate, then commit** `feat: the story complete — Part 4b`.

---

## Self-review

- **Spec coverage:**
  - §7 beats 1–15 are covered by T11, T14 and T19 (3–6), T20 (8), T21 (9, 12), T22 (10–12) and T23 (13–15). Beat 7 is daily life, carried by Phase 3's rota, routes and charting, with T27 and T28's lines.
  - §8 is Phase 3's. Phase 4 only grants the rescue's forecast (T20), gates Pell's on the branch (T20) and opens the core door (T22).
  - §11's scene list is fully in `SCENE_IDS` and written by T11 and T24–26.
  - §12 is covered by T9 and T35 for skip and use, and T10 for J and Missions.
  - §13 is covered by T7.
  - §16 by T3 (tracker), T2 (saves) and T33 (playthrough); frame rate by T12 and T36; touch by T36's list.
  - The §2 anti-goals are pinned where testable: hatch faces (T11), cache not ivy (T25), Husks kill only by fire (T22), no burrow in the sealed zone (T16), no Husk in the base with gates open (T17).
  - The gaps ruled are C11 and C24 (the "council evening" is the chosen evening's dusk). C15 follows the controller's ruling on §8's "with less".
- **Step scan:** tasks carry signatures, values and test names, not bodies. The scene and writing tasks share one template, plus a table of what each must contain. There are no TBDs.
- **Type consistency:** names were checked across tasks:
  - `makeBeats` and `runBeats`;
  - `StoryCue` kinds, as used by T12 and T34;
  - `StorySave.final` (with `live`, `column` and `taken`), as used by T2, T23 and T33;
  - `F.helped = 'rescue'`, which Phase 2's Sol already reads;
  - mission ids, which are lowercase to fit `FLAG_NAME`;
  - `StoryCtx.runner` and `zone`, built by T12 and by T33's rig, and read by T19, T20 and T23;
  - the `slam` and `test` inputs (T1), raised by T12 and read by T14 and T19;
  - the `board` signal (T1, T27), its cue (T19) and its executor (T34);
  - Phase 3's names, used exactly as its plan gives them (**Consumes from Phase 3**), with `runner` before `story` in `dawnSave` and `finalSave`.

  Fixed on review:
  - `StoryHud` is defined in T1, so T10 and T12 agree on it.
  - The overheard list moved to T10, so `journal.ts` and `hud.ts` have one owner each.
  - `withName` and `cleanName` moved to T1, because T2 and T13 run beside T14.
  - `RunWalls` lives in `core/shiftWalls.ts`, not `rules.ts`, so T16 now names that file.
  - `Pt` had no shared home, so T1 defines it in `beat.ts`.
  - `writeFinal` and `endRun` were added to `StoryParts` in T12, so T34 never edits `Game.ts` in a wave where T35 does.
  - Reconciled with Phase 3's plan (see **Decisions**): the stubs, the duplicate runner test and the guessed names are gone.
  - Files re-checked against Phase 3's File map and hot files: no task creates a file Phase 3 made, T20 is the only task on `people/runner.ts` and Phase 3's runner tests, and every wave stays file-disjoint.
- **Review Focus:** each of the five lines names its test in its owning task.
- **Proportion:** 36 tasks, mostly signatures and assertions, at about the Phase 2 plan's size. The writing and the scenes are tabled, not transcribed. The reconciliation removed Task 14's course and run, the forecast beat, the timer and the stubs, and added only the test hooks, one gate and the board cue.
