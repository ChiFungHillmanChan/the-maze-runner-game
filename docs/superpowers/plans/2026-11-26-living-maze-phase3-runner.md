# Living maze, Phase 3: Runner life and the map — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The newcomer earns the maze. A timed runner test along the south wall opens on day 6. Passing it makes the player a runner and gives them the runners' map of zones A–F, in the journal and as a HUD mini map. Each day a rota sends the player and the four NPC runners into zones; the NPC runners jog their routes and re-chart their zones at dusk. The seeded schedule now also locks two or three border passages a night. The Chart House board shows the coming night's moves, its locks and the vault nights. A forecast (map stage 2) reaches one night further from Pell, or three from the rescue, and the sealed zone joins the map once the core door is open (stage 3). NPCs can die for good through an API that Phase 4's scenes call.

**Architecture:**
- Pure first. Locks are planned in `src/core` after each night's three waves, so the wave states, and with them every old save's maze, stay as they are. The rota, the chart, runner state, lives, routes and the runner test are pure, in `src/people`.
- The runners' chart is never saved. It is derived from the seed, the day, the runner block and the death flags, so sleep, Continue, debug jumps and reloads all give the same map as living through the days.
- One new run system, `RunnerSystem` (`src/game/runner.ts`), owns:
  - the runner test;
  - the rota;
  - the NPC runners' maze poses, through two `PeopleSim` hooks;
  - the Chart House board;
  - what the map knows.
- `GameUi` reads what the map knows from a `knowledge(tp)` provider: the map stage, the merged map and the board.
- Save v4 is v3 plus a `runner` block. v2 and v3 saves migrate.

**Tech Stack:** TypeScript 7, three 0.187, Vite 8, Vitest 5. The test environment is `node`, with no DOM, so put every decision in a pure helper and test that.

**Spec:** `docs/superpowers/specs/2026-11-26-living-maze-design.md`:
- §8 (the map) and §14 item 3;
- §5.2, §5.4, §6.1–6.3, §9 and §10 for the rules they touch;
- §7 beats 5–8, for the seams Phase 4 uses;
- §15 and §16 bind this plan too.

The Phase 2 plan is the house style.

## Decisions

From the brief (binding):
- **P3-R1 Scope:** spec §14 item 3:
  - the runner role;
  - no map before it;
  - the three map stages;
  - the Chart House board;
  - the seeded zone schedule with its locks;
  - runner NPCs charting;
  - permanent NPC deaths.

  Phase 4 owns the cutscenes, the gate blocks, the name flash, the first-run scene, the rescue, the council, the final run, the endings and all new dialogue. `story.act` is not changed here. Phase 4 moves it on the seams below.

  Frozen for Phase 2's finishing work: `src/people/lines/**`, `src/ui/peopleTab.ts`, `README.md` and `CREDITS.md`. The one exception is Task 14's README, after Phase 2's Task 13c has merged.
- **P3-R2 Lanes:** file-disjoint tasks in dependency waves, pure `src/core` and `src/people` work ahead of wiring. A hot file is touched by one task per wave ("Parallel lanes" below).
- **P3-R3 Saves** migrate forward from v2 and v3.
- **P3-R4 Performance:** on the M5 Mac on High, at most 250 draw calls at 60 fps at noon in the base and at nightfall in the maze. The Low tier holds 30 fps on a phone, which is a manual check for the user.
- **P3-R5 Purity:** `src/core/**` and `src/people/**` have no `three` and no DOM, and draw randomness only through `rngFor` (`tests/purity.test.ts`).

Planner's calls (the cost if wrong in brackets):
- **C1 Corridor locks.** A candidate is a **border passage**: an edge that is open in the base maze between cells of two neighbouring zones. Neither cell may be in the Yard, the sealed block, a vault, or a shift wall's 2×2 block.
  - Each night locks `LOCKS.min`–`max` (2–3) passages on distinct borders, from `rngFor(seed, 'locks', night)`. They are chosen after that night's waves, which are rolled exactly as before.
  - Every non-vault cell stays reachable from the gates in all three of the night's wave states with its locks shut and the core door open (the rule `rollWave` checks).
  - Each lock forces a detour of at least `minDetour` = 24 cells in the day state that follows.
  - A lock rises out of the floor over wave 1 (`SHIFT_DURATION`, smoothstep), holds until the next nightfall, then sinks, unless it is locked again. It blocks from `DOOR_BLOCKS_ABOVE`, as the doors do, and carries a carved bar on both faces.
  - Measured on seeds 1–3: 115–136 border passages per seed, and about 60% of them force a 24-cell detour.
  - [a count, a detour, an animation]
- **C2 The rota.**
  - A player who is a runner gets a seeded zone among those that moved last night, or any zone if none moved. On their first runner day they get zone A, with Mara.
  - The living NPC runners take the remaining zones, moved zones first. The chosen zones are matched to runners by the least total ring distance from each runner's gate zone (N→A, E→C, S→D, W→F).
  - What is left goes unrun.
  - [one function]
- **C3 The chart is derived, not saved.** For each zone, the chart is the state of the latest day, up to the last dusk and within `RUNNERS.lookBack` (30) days, on which an NPC runner ran that zone and came home. Failing that, it is day 1's state (index 0): the runners always had a full map.
  - The player's map holds, per cell, the later of their own sight and the chart. The chart never covers the sealed block or a vault.
  - [a stored chart]
- **C4 NPC runners in the maze.**
  - Between cycle seconds `RUNNERS.leave` (60) and `back` (440), each NPC runner jogs a route from their gate's out spot, past their zone's landmarks nearest-first, and back.
  - The route is a breadth-first search on that day's walls, locks included, keeping out of the Yard where it can. Landmarks are dropped from the end of the route until it fits at `maxSpeed` (4.5 m/s). Any spare time becomes stops at the landmarks.
  - The runners are on stage in the maze. They never wait for the player, and nobody can talk to them there.
  - [a cheap route]
- **C5 The runner test.**
  - It is offered from day 6, by day, at a post near the west end of the south wall.
  - The course runs east along a line 3.7 m inside the south wall face. The player passes between a pair of posts at x −30, 0 and 30 (within 3.5 m of the line) and finishes with a **sprint slam** into the east wall: at the wall, a sprinting step after a free one moves less than 0.4 × what was intended.
  - The limit is 27 s. A two-burst run (sprint, walk to get your breath back, sprint the last stretch) takes about 24 s. One burst saved for the end takes about 28.6 s. Walking never slams.
  - Straying 5 m off the line, or out of the Yard, fails. Retries are free, and reruns keep the best time.
  - A pass gives the map at once and makes the player a runner from the next day.
  - [tuning]
- **C6 No map before the test.**
  - The Map tab (and, from Task 11, the Schedule tab) is locked with the line "No map yet. Only runners carry one." Q skips locked tabs.
  - There is no pen: M toasts "You have no map yet." There is no mini map.
  - Own sight is still remembered, and shows on the map from stage 1.
  - [one flag]
- **C7 Stage 2 has a depth.** `runner.forecast` holds the number of nights the forecast covers past the coming one.
  - The rescue's forecast covers 3 nights (spec §8: "tomorrow and the two nights after"). Pell's covers 1 ("with less").
  - Pell's comes on the first day from day 22 on which Pell's trust is at his special's level (2) and the player has a map, whether or not the rescue happened. Phase 4's rescue upgrades it.
  - [two numbers]
- **C8 Stage 3** follows `run.coreDoorOpen`, with a map. From then on the sealed block's outline and label are drawn, uncharted, and the player charts the zone by sight. [none]
- **C9 Deaths are story flags.**
  - `dead.<id>` holds the day of the death; the first one is kept.
  - `out.<id>.<day>` means kept out of the base that dusk, for the rescue night.
  - Both save with the people block and scripts can read them.
  - The dead leave the poses, the rota, the chart, talk and the People tab rows, which are filtered in `gameUi`, since `peopleTab.ts` is frozen.
  - [flag names]
- **C10 Save v4** is v3 plus `runner: RunnerSave`. v2 and v3 migrate with a new runner block, so an old day-40 save has no map until it passes the test, which is open to it at once. Exports are v4, imports take 2, 3 or 4, and the slot keys are unchanged. [one version]
- **C11 The Chart House board** is a use target on the Chart House's east face, readable at every stage from day 1, since it is common knowledge.
  - Its panel shows:
    - the coming night's moving zones, locks and unlocks;
    - what is locked now;
    - each vault's next two nights;
    - today's runners and the unrun zone;
    - the last dusk's charting;
    - from stage 2, one block for each forecast night.
  - The journal gains a Schedule tab after Map, with the same lines, from stage 1.
  - The board's spot stands at least 2.5 m from every place spot.
  - [a panel]
- **C12 A runner's day.**
  - The run is done once all three landmarks of the player's zone have been seen that day.
  - Being in the Yard at the dusk event with the run done gives Pell `duty` trust (once a day, as `applyTrust` counts it).
  - On a runner day the duty board says "Runners run. Your zone is on the Chart House board." and the HUD duty line gives way to the run line. The stations still offer work.
  - [one rule]
- **C13 The mini map** sits top right under the pages chip, north up, `MAP.mini.span` (24) cells across, and is redrawn at the 4 Hz map tick. On touch, a tap opens the journal map. [a corner]
- **C14 Debug keys:** Alt+T passes the runner test, Alt+Y gives the full forecast, and Alt+L loses Ivo for good. [three keys]
- **C15 Locks on the map** (stage 1 on):
  - Locks in force now are drawn as a red bar across their passage.
  - The coming night's locks are drawn as red crosses.
  - A lock the player saw in force is a wall in the map memory, and the cells beside it go stale when it moves.
  - Zone letters A–F are drawn faintly.
  - [a colour]

Spec gaps and conflicts ruled:
- **S1 When the mini map unlocks.** Beat 6 unlocks the mini map on the first run, but §8 unlocks stage 1 with the test. Stage 1, mini map included, comes at the pass. Phase 4's first-run scene only shows it.
- **S2 Pell's forecast without a rescue.** §8 gives Pell's forecast "if you left Ivo", but Phase 3 has no rescue. Pell's comes from day 22 by trust regardless, and the rescue raises it from 1 night to 3.
- **S3 The unrun zone.** §6.2 says the unrun zone "stays faded". The rota runs the moved zones first, so the unrun zone is whatever is left, and it is faded only if it moved.
- **S4 How locks are made.** §8 speaks of "the few open edges" closed by a shift wall that "slides across". The maze generator is unchanged, so old saves keep their maze. Locks are chosen among the existing border passages by detour and reachability, and they rise out of the floor like the vault and core doors, since most passages have no pocket for a slab to slide out of.
- **S5 Gates and zones.** The runners have fixed gates (Phase 2), but zones B and E have no gate. The rota matches zones to runners by ring distance from their gate's zone.
- **S6 When the board changes.** Pell "updates every dusk" yet the board shows "tonight's" moves. The board always shows the coming nightfall (tonight, by day) and turns over at nightfall. Its dusk update is the runners' charting line.

## Global Constraints

- **Branches.** Each task runs on its own lane branch, which the controller cuts from the merge of all earlier waves. Commit there only. Never merge, rebase, push or switch branches. `node_modules` is a git-ignored symlink; never commit it.
- **The repo is public.** Commit no personal details and no local or scratchpad paths.
- **Purity.** `src/core/**` and `src/people/**` stay pure: no `three`, no DOM, randomness only through `rngFor`. `tests/purity.test.ts` enforces this, so every new pure file is covered with no edit.
- **No new npm dependencies.** No browser `alert`, `confirm` or `prompt`.
- **Green gate before every commit:** `npx vitest run`, `npx tsc --noEmit`, `npx tsc --noEmit -p tsconfig.test.json` and `npm run build`. The full suite stays under 40 s (it is 12.7 s before this phase). Cut seed and day loops to stay under; never delete a property.
- **Every commit message ends with exactly:**
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FhFR5RyQNZaz7tUzS5mz77
  ```
- **Tests are layout-independent.** Use no literal cells or base metres. Build positions from:
  - `MID`, `CONFIG`, `BASE_PROPS` and `placeSpot`;
  - `COURSE` and `CHART_BOARD` (Task 5);
  - a generated world.
- **Wall queries.** `WallOptions.locks` becomes required in Task 1, as `coreDoorOpen` already is. In wave 1 only Task 1 calls `wallsForState`. Every other lane takes walls from `wallsAt(world, tp, run)`, whose signature does not change.
- **The day.** Game logic's day is `tp.day`; at dawn it is still the cycle that is ending. The state index is k = (day − 1) × 3 + wave, and by day it is (day − 1) × 3.
- **Copy:** plain English in the pages' tone: plain, anxious, human. Never use Maze Runner names, places, slang, job titles or scenes (spec §2). Say "runner", "the Chart House", "the board", "zone A", "the passage", "the sealed zone". `tests/ip-names.test.ts` scans all of `src`.
- **Numbers from the spec, verbatim:**
  - zones A–F, each a 60° wedge;
  - two or three zones move each night;
  - five runners with the player, for six zones, so one goes unrun;
  - the runner test around day 6, and Pell's forecast around day 22;
  - stage 2 covers "tomorrow and the two nights after";
  - the sealed zone is about 20 × 20 cells;
  - 250 draw calls at 60 fps on High, and 30 fps on Low on a phone.
- **CONFIG.** Only Task 0 edits `src/config.ts`. It adds the blocks `LOCKS`, `RUNNER_TEST`, `RUNNERS` and `MAP`, whose values are starting points: tune them within what the tests pin. A lane that needs a new value keeps it as a named `const` at the top of its own file and says so in its report. The controller moves it into CONFIG after the wave.
- **Saves.** Slot keys stay `shiftwall.save.v2.slotN`. A save that reads as v2, v3 or v4 must load. A damaged runner block reads leniently, as the people block does.

## Review Focus

1. **An old save keeps its maze and its day.** Locks must not change a single wave state, and a day-40 v3 save must load as v4 at Day 40 with its map memory and people kept. Tests: Task 1 "planning locks leaves the wave states as they were" (a pinned hash) and Task 2 "a day-40 v3 save migrates to v4".
2. **Clock jumps over dusk or dawn** (sleep, Continue, N, Alt+D, reloads):
   - the chart equals the one lived through;
   - a running test is dropped, not left half-run;
   - Pell's forecast still arrives on the first day from 22.

   Tests: Task 12 "a jump over dusk gives the same chart as living through it" and "Pell's forecast comes … even when that dawn was slept through", and Task 10 "a clock jump or dusk drops a running test".
3. **A lock rising where the player stands** pushes them into one of the passage's two cells, never along it and never into a pocket they can't leave. Tests: Task 9 "a lock rising where the player stands pushes them into one of its two cells", and Task 1 "every non-vault cell stays reachable".
4. **A failed runner test says what was missing**, whether a skipped pair of posts, a winded or walking arrival at the wall, or the time, so a newcomer learns to save a sprint. Tests: Task 5 "holding Shift all the way reaches the wall winded" and Task 10 "each failure says what was missing".
5. **No spoilers.** Before stage 1 there is no map at all. Before stage 2 there is no forecast. Nothing of the sealed block is charted, at any stage. Tests: Task 4 "chartable: … never the sealed block", Task 8 "with no forecast the board shows only the coming night", and Task 12 "before the test the knowledge is stage 0 with own sight only".

Also considered, and pinned in its own task: a dead runner's zone goes unrun (Task 4), and a lock cutting off a page or the exit (Task 1's reachability, with the core door open and shut).

## File map

| Where | New files (pure unless noted) |
|---|---|
| `src/core/` | `locks.ts` (border passages, lock planning), `chartMemory.ts` (the chart merged into a map memory), `schedule.ts` (a night's moves, locks and vaults) |
| `src/people/` | `runnerTypes.ts`, `runner.ts` (runner state), `lives.ts` (deaths and absence), `rota.ts` (the rota and the chart's days), `runnerPlaces.ts` (the course, the board's spot), `runnerTest.ts`, `runnerRoute.ts`, `board.ts` (the board's view), `history.ts` |
| `src/render/` | `locks.ts` (the lock slabs), `runnerProps.ts` (the course posts and the board panel) |
| `src/game/` | `runner.ts` (RunnerSystem) |
| `src/ui/` | `mapSketch.ts` (the map drawing, shared), `miniMap.ts`, `chartBoard.ts` (the board's lines and panel) |

## Parallel lanes

| Lane | Tasks (wave) | Files it owns | Needs from other lanes |
|---|---|---|---|
| 0 Contracts | T0 (w0) | `config.ts`, `people/runnerTypes.ts`; `game/interact.ts`, `game/gameUi.ts` (w0) | — |
| A Locks | T1 (w1), T9 (w2) | `core/locks.ts`, `core/shiftWalls.ts`, `core/layout.ts`, `core/timeline.ts`, `core/mapMemory.ts` (w1, one line); `render/locks.ts`, `render/maze.ts`, `game/collision.ts` | T0; T9: T1 |
| B Runner state | T2 (w1) | `people/runner.ts`, `core/save.ts`, `game/runFlow.ts`, `game/Game.ts` (w1) | T0 |
| C Lives | T3 (w1) | `people/lives.ts`, `people/sim.ts`, `game/interact.ts` (w1) | T0 |
| D Rota and schedule | T4 (w1), T8 (w2) | `people/rota.ts`, `core/chartMemory.ts`; `core/schedule.ts`, `people/board.ts`, `core/mapMemory.ts` (w2) | T0; T8: T1, T4 |
| E Runner test | T5 (w1), T10 (w2) | `people/runnerPlaces.ts`, `people/runnerTest.ts`, `core/baseLayout.ts` (an export); `game/runner.ts` (w2), `render/runnerProps.ts`, `game/gameUi.ts` (w2), `game/Game.ts` (w2) | T0; T10: T2, T5 |
| F Routes | T6 (w1) | `people/runnerRoute.ts` | T0 |
| G Map UI | T7 (w1), T11 (w3) | `ui/mapSketch.ts`, `ui/miniMap.ts`, `ui/journal.ts`, `ui/styles.css`, `game/gameUi.ts` (w1, w3), `game/runControl.ts`; `ui/chartBoard.ts`, `ui/controls.ts` (w3) | T0; T11: T3, T7, T8 |
| H Runner days | T12 (w3) | `people/history.ts`, `game/runner.ts` (w3), `game/duties.ts` | T2, T3, T4, T6, T8, T10 |
| I Wiring and docs | T13 (w4), T14 (w5) | `game/Game.ts` (w4), `game/debugKeys.ts`, `ui/controls.ts` (w4); `README.md` | everything; T14 also Phase 2's 13c |

**Waves.** Each wave's lane branches start from the merge of every earlier wave. Inside a wave the files are disjoint, so the merges can come in any order.
- **W0:** T0.
- **W1:** T1 ∥ T2 ∥ T3 ∥ T4 ∥ T5 ∥ T6 ∥ T7.
- **W2:** T8 ∥ T9 ∥ T10.
- **W3:** T11 ∥ T12.
- **W4:** T13.
- **W5:** T14.

**Hot files, by wave.** One task per wave each:

| File | W0 | W1 | W2 | W3 | W4 | W5 |
|---|---|---|---|---|---|---|
| `config.ts` | T0 | | | | | |
| `save.ts` | | T2 | | | | |
| `Game.ts` | | T2 | T10 | | T13 | |
| `gameUi.ts` | T0 | T7 | T10 | T11 | | |
| `controls.ts` | | | | T11 | T13 | |
| `styles.css` | | T7 | | T11 | | |
| `interact.ts` | T0 | T3 | | | | |
| `mapMemory.ts` | | T1 | T8 | | | |

Shared test files follow the same rule:
- `tests/game/runner.test.ts`: T10 in W2, then T12 in W3.
- `tests/ui/controls.test.ts`: T11 in W3, then T13 in W4.

## Seams for Phase 4

Each of these is directly tested in its own task.
- **The test and the name flash** (beat 5):
  - `RunnerSystem.onSlam: (inBase: boolean) => void`, fired on every sprint into any wall;
  - `onTestResult: (e: TestEvent) => void`;
  - `canOfferTest: (tp: TimePoint) => boolean`;
  - `becomeRunner(r, day, seconds)`.
- **Gate blocks and the first run** (beats 4 and 6):
  - `runnerStatusOn(r, day)`: `'none'` means turn them back, and `'first'` is Mara's run in zone A;
  - `rotaFor`, `zoneOf`.
- **Map stage 2** (beat 8):
  - `grantForecast(r, 'rescue')`;
  - `pellForecastDue`, for gating Pell's forecast on the Leave branch if Phase 4 wants to.
- **Map stage 3:** `Doors.openCoreDoor()` sets `run.coreDoorOpen`, and `mapStage` follows it.
- **Deaths:**
  - `killNpc`, `isAlive`, `aliveOn`, `diedOn`, `lost`;
  - `keepOut` and `keptOut`;
  - `absentAt`;
  - the flags `dead.<id>` and `out.<id>.<day>`.
- **Placing hurt Ivo:**
  - `PeopleSim.absent` and `PeopleSim.mazePose`, which RunnerSystem sets and Phase 4 can wrap;
  - `runnerRoute` and `mazePoseAt`, which say where Ivo is on his run at any second.
- **Pell shows the board:** `ChartBoardPanel.open(lines)`, `boardView`, `boardLines`, `nightView`.
- **The act:** `story.act` is untouched in Phase 3. Phase 4 moves it on `onTestResult` or the first run.

---

### Task 0: Constants, runner types and use targets (W0)

**Files:**
- Create: `src/people/runnerTypes.ts`, `tests/people/runnerTypes.test.ts`
- Modify: `src/config.ts`, `src/game/interact.ts`, `src/game/gameUi.ts`, `tests/game/touch.test.ts`

**Interfaces:**
- Produces:
  - CONFIG, each block with a doc comment:
    - `LOCKS: { min: 2, max: 3, minDetour: 24, tries: 12 }`;
    - `RUNNER_TEST: { day: 6, limit: 27, fromWall: 3.7, startIn: 6.7, flags: [-30, 0, 30], halfWidth: 3.5, stray: 5, armFor: 20, reach: 2.2, slamShare: 0.4, freeShare: 0.9 }`;
    - `RUNNERS: { leave: 60, back: 440, speed: 3.2, maxSpeed: 4.5, lookBack: 30 }`;
    - `MAP: { forecast: { pell: 1, rescue: 3 }, pellDay: 22, boardReach: 2.2, mini: { span: 24, size: 132, touchSize: 104 } }`.
  - `runnerTypes.ts`:
    - `type RunnerId = 'mara' | 'ivo' | 'cass' | 'oren'`;
    - `NPC_RUNNERS: readonly RunnerId[]`, in cast order;
    - `GATE_ZONE: Readonly<Record<Dir, number>> = { N: 0, E: 2, S: 3, W: 5 }`;
    - `type PlayerRun = 'none' | 'first' | 'runs'`;
    - `type MapStage = 0 | 1 | 2 | 3`;
    - `zoneLetter(zone: number): string`, which gives `SECTORS[zone].letter`.
  - `Interaction` gains `{ kind: 'runnerTest'; again: boolean }` and `{ kind: 'chartBoard' }`.
  - `useText`:
    - `runnerTest` gives `again ? 'Run the course again' : 'Take the runner test'`, with the verb `Run`;
    - `USE.chartBoard = { prompt: 'Read the Chart House board', verb: 'Read' }`.

- [ ] **Step 1: Write the failing tests:**
  - `runnerTypes.test.ts`:
    - "the NPC runners are the cast's runners, in cast order": `NPC_RUNNERS` equals `CAST.filter((d) => d.gate !== undefined).map((d) => d.id)`.
    - "each runner's gate opens into its GATE_ZONE": for each `Dir`, `sectorOfCell` of the non-Yard cell of `buildLayout(1).base.gateEdges[d]` equals `GATE_ZONE[d]`; zones 1 and 4 are no gate's.
  - `touch.test.ts`: "the runner test and the Chart House board have their words", with the three prompt and verb pairs above, exactly.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: Phase 3's constants, runner types and use targets`.

### Task 1: Corridor locks, planned and posed (W1, lane A)

**Files:**
- Create: `src/core/locks.ts`, `tests/core/locks.test.ts`
- Modify:
  - `src/core/shiftWalls.ts`, `src/core/layout.ts`, `src/core/timeline.ts`;
  - `src/core/mapMemory.ts`: only `mapWallsAt` passes `locks: []` (Task 8 gives the map its locks);
  - `tests/core/shiftWalls.test.ts`, `tests/core/sealed.test.ts`, `tests/core/timeline.test.ts`.

**Interfaces:**
- Consumes:
  - Task 0 `CONFIG.LOCKS`;
  - `wallsForState`, `rollWave`'s reachability check, `SECTOR_OF_CELL`, `isYard`, `edgeCells`, `canPass`, `rngFor`, `SHIFT_DURATION`, `DOOR_BLOCKS_ABOVE`.
- Produces:
  - `shiftWalls.ts`:
    - `WallOptions` gains `locks: readonly number[]` (required); every lock edge is shut.
    - `allReachable(parts: WallParts, walls: Walls): boolean`, which is rollWave's check, now exported.
    - `type PlanParts = WallParts & Pick<Layout, 'passages'>`; `planNights` and `extendNights` take `PlanParts`.
    - `NightPlan` gains `locks: number[][]` (index n holds night n's lock edges, and `locks[0]` is `[]`) and `lockFallbacks: number`.
    - `rollWave` passes `locks: []`.
  - `locks.ts`:
    - `interface Passage { edge: number; zones: readonly [number, number] }`, lower zone first;
    - `borderPassages(parts: Pick<Layout, 'base' | 'shiftWalls' | 'vaults'>): Passage[]`, the candidates of C1, in edge order;
    - `planLocks(seed: number, night: number, parts: PlanParts, states: readonly Uint8Array[]): { edges: number[]; fallback: boolean }`.
  - `layout.ts`: `Layout` gains `passages: readonly Passage[]`, computed in `buildLayout` before planning, plus `locks` and `lockFallbacks` through the plan.
  - `timeline.ts`:
    - `locksOfNight(layout: Layout, night: number): readonly number[]` plans through `night`, and gives `[]` for night < 1.
    - `lockPoseAt(layout, edge, tp): number` is 0..1. By day and at dusk of day d, the edges of `locksOfNight(d − 1)` are at 1. At dawn the edges of `locksOfNight(d)` are at 1. In night d, with u = smoothstep(clamp01(t / SHIFT_DURATION)):
      - an edge locked tonight and last night stays at 1;
      - one locked tonight only rises with u;
      - one locked last night only sinks with 1 − u.
    - `locksAt(layout, tp): { edge: number; pose: number }[]` gives every edge with a pose above 0, in edge order.
    - `wallsAt` shuts each edge of `locksAt` whose pose is above `DOOR_BLOCKS_ABOVE`.

```
planLocks(seed, night, parts, states):            // states = the night's three wave states
  rng = rngFor(seed, 'locks', night); want = LOCKS.min + rng.int(LOCKS.max - LOCKS.min + 1)
  for n = want down to 1:
    repeat LOCKS.tries times:
      pick n distinct borders (the first n of rng.shuffle of the six), one rng.pick passage on each
      keep it if allReachable(parts, wallsForState(parts, s, { gatesClosed: false, openVaults: [], coreDoorOpen: true, locks }))
        for each s in states, and in states[2] each lock's two cells are LOCKS.minDetour or more steps apart
        (a BFS cut off at minDetour)
    return { edges (ascending), fallback: n < want } once one is kept
  return { edges: [], fallback: true }
```

- [ ] **Step 1: Pin the old states first.** On the unmodified tree, compute an FNV-1a hash over every `states[k]` byte of seeds 1, 7 and 11 planned through night 10, and paste it into the test as a literal.
- [ ] **Step 2: Write the failing tests:**
  - `locks.test.ts`:
    - "border passages join two neighbouring zones through an open base edge, never the Yard, the sealed block, a vault or a shift wall's block": seeds 1–3, every passage checked, and 60 or more per seed.
    - "a night locks LOCKS.min to LOCKS.max passages on distinct borders, the same for a seed": seeds 1–5, nights 1–6; two builds are deep-equal.
    - "every non-vault cell stays reachable from the gates in all three wave states of a night with its locks shut, the core door open or shut": seeds 1–5, nights 1–6; with the door shut, every cell outside the sealed block.
    - "each lock forces a detour of at least LOCKS.minDetour cells in the state after the night".
    - "planning locks leaves the wave states as they were": the Step 1 hash.
    - "fallbacks are rare: two or more locks on 95% of nights": seeds 1–10 × nights 1–6.
  - `timeline.test.ts`:
    - "a lock rises over wave 1, holds through the next day, and sinks at the next nightfall unless locked again". At night t 0 the pose is 0; at t 5 it is in (0, 1); at t 10 and the next day's t 300 it is 1. The next night at t 5 a sinking lock is in (0, 1), and one locked both nights is at 1.
    - "wallsAt shuts a lock edge only while its pose is above DOOR_BLOCKS_ABOVE".
    - "day 1 has no locks": `locksAt` is empty by day 1, and `wallsAt` equals `wallsForState` with `locks: []`.
  - `shiftWalls.test.ts`:
    - "wallsForState shuts every edge in opts.locks and nothing else";
    - the existing calls gain `locks: []`, and "planning 40 nights in under 3 s" still passes.
  - `sealed.test.ts`: the existing calls gain `locks: []`.
- [ ] **Step 3: Run them and see them fail.**
- [ ] **Step 4: Implement.** Compute `passages` once per layout in `buildLayout`. `extendNights` plans each night's waves, then its locks.
- [ ] **Step 5: Green gate.**
- [ ] **Step 6: Commit** `feat: corridor locks: two or three border passages a night, planned after the waves`.

### Task 2: Runner state and save v4 (W1, lane B)

**Files:**
- Create: `src/people/runner.ts`, `tests/people/runner.test.ts`
- Modify: `src/core/save.ts`, `src/game/runFlow.ts`, `src/game/Game.ts`, `tests/core/save.test.ts`, `tests/game/runFlow.test.ts`

**Interfaces:**
- Consumes: Task 0 `PlayerRun`, `MapStage`, `CONFIG.MAP`; `PeopleSave`, `trustLevel`, `SPECIALS`, `LAST_DAY`.
- Produces:
  - `runner.ts`:
    - `interface RunnerSave { passedOn: number | null; best: number | null; forecast: number }`. `passedOn` is the day of the pass. `best` is the best test time in seconds. `forecast` is the number of nights past the coming one: 0, `MAP.forecast.pell` or `MAP.forecast.rescue`.
    - `newRunner()` gives `{ passedOn: null, best: null, forecast: 0 }`.
    - `readRunner(raw: unknown): RunnerSave` is lenient: `passedOn` is a whole day 1..LAST_DAY or null, `best` is finite in (0, 600] or null, and `forecast` is a whole number in 0..`MAP.forecast.rescue`, else 0.
    - `copyRunner(r)`.
    - `becomeRunner(r, day, seconds): void` keeps an earlier `passedOn` and takes the lower `best`.
    - `runnerStatusOn(r, day): PlayerRun` is `'none'` through the pass day, `'first'` the day after, and `'runs'` from then on.
    - `hasMap(r)`.
    - `grantForecast(r, from: 'pell' | 'rescue')` sets `forecast` to the larger of the two.
    - `pellForecastDue(r, people: PeopleSave, day): boolean` is true when the player has a map, `forecast < MAP.forecast.pell`, `day ≥ MAP.pellDay`, and `trustLevel(people.trust.pell) ≥ SPECIALS.pell.level`.
    - `mapStage(r, coreDoorOpen): MapStage` is 0 without a map, 3 with the core door open, 2 with a forecast, and 1 otherwise.
  - `save.ts`:
    - `SaveData.v` is `4`, and it gains `runner: RunnerSave`.
    - `readSave` takes v 2, 3 or 4. A v2 save gets default people, as today. v2 and v3 get `newRunner()`. A v4 runner block goes through `readRunner`.
    - `exportText` writes v 4, and `importSave` takes `f.v` 2, 3 or 4, with `save.v === f.v`.
  - `runFlow.ts`: `startSave(seed)` adds `runner: newRunner()`, and `dawnSave(seed, cycle, run, player, seen, people, runner: RunnerSave)` copies it.
  - `Game.ts`: `readonly runner: RunnerSave`, a copy of the save's (`newRunner()` on a New Game), passed to `dawnSave`.

- [ ] **Step 1: Write the failing tests:**
  - `runner.test.ts`:
    - "a new runner has no map, no best time and no forecast": `mapStage` is 0, and `runnerStatusOn(r, 6)` is `'none'`.
    - "passing on day 6: the map at once, 'none' on day 6, 'first' on day 7, 'runs' from day 8".
    - "a rerun keeps the first pass day and the best time": passes at (6, 25.1), (9, 24.2) and (10, 26) give `passedOn` 6 and `best` 24.2.
    - "Pell's forecast is due from day 22 at Pell's level 2 with a map, once": false on day 21, false at trust 49, false with no map, true on day 22 at trust 50, false after `grantForecast(r, 'pell')`.
    - "the rescue's forecast reaches 3 nights and Pell's never lowers it": a rescue grant then a Pell grant leave 3.
    - "map stages: 0, then 1 at the pass, 2 with a forecast, 3 once the core door is open".
    - "a damaged runner block reads as safe values": `{ passedOn: -4, best: 'x', forecast: 99 }` reads as a new runner, and so does `null`.
  - `save.test.ts`:
    - "a v4 save round-trips its runner block".
    - "a day-40 v3 save migrates to v4: its seed, day, map memory and people kept, a new runner block, the slot reads Day 40" (Review Focus 1).
    - "a v2 save migrates through v3 to v4".
    - "export writes v4; import takes v2, v3 and v4 exports".
    - The existing `v: 3` literals move to 4.
  - `runFlow.test.ts`:
    - "startSave writes v4 with a new runner";
    - "dawnSave copies the runner block": changing the source afterwards leaves the save alone.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: runner state and save v4`.

### Task 3: Lives, absence and the sim's hooks (W1, lane C)

**Files:**
- Create: `src/people/lives.ts`, `tests/people/lives.test.ts`
- Modify: `src/people/sim.ts`, `src/game/interact.ts`, `tests/people/sim.test.ts`, `tests/game/interact.test.ts`

**Interfaces:**
- Consumes: Task 0 `CONFIG.RUNNERS`; `setFlag`, `hasFlag`, `CAST`, `npcDef`, `PeopleSave`.
- Produces:
  - `lives.ts` keeps everything in the story flags, so it saves and scripts can read it:
    - `killNpc(s: PeopleSave, id: NpcId, day: number): void` sets `dead.<id>` to the day; the first death is kept.
    - `diedOn(s, id): number | null`.
    - `isAlive(s, id): boolean`.
    - `aliveOn(s, id, day): boolean` is true on the day of the death (they started it alive) and false after it.
    - `keepOut(s, id, day)` sets `out.<id>.<day>`, and `keptOut(s, id, day)` reads it.
    - `homeAtDusk(s, id, day): boolean` is true when they are alive after `day` and not kept out on it.
    - `lost(s): NpcId[]` lists the dead in cast order.
    - `absentAt(s, id, day, cs): boolean` is true on every day after a death. On the day of a death or a keep-out, a runner is absent from `RUNNERS.back` and anyone else only from the next day.
  - `sim.ts`:
    - `interface MazePose { x: number; z: number; yaw: number; moving: boolean }`.
    - The property hooks `absent: (id: NpcId, day: number, cs: number) => boolean = () => false` and `mazePose: (id: NpcId, day: number, cs: number) => MazePose | null = () => null`.
    - In `step`, an absent person is left out of `poses`, as one not present is. A pose that is `away` and `still` (out past the gate) takes `mazePose`'s place when the hook gives one. It is on stage, with gait `jog` while moving and `still` otherwise, keeps the activity `away`, and never waits for the player.
    - `watch` applies `spied` only to the whisperers in `poses`.
  - `interact.ts`: `talkAnchors` skips poses whose activity is `'away'`.

- [ ] **Step 1: Write the failing tests:**
  - `lives.test.ts`:
    - "a death keeps its first day, and the dead are lost in cast order".
    - "on the day they die they were alive at dawn; from the next day they are not".
    - "kept out on a day: not home at that dusk, home the next".
    - "a runner lost on day d is gone from RUNNERS.back that day and all of every later day; anyone else from day d + 1".
    - "the flags are story flags": `dead.ivo` and `out.ivo.15` survive `snapshotPeople` and `readPeople`.
  - `sim.test.ts`:
    - "an absent person drops out of the poses".
    - "a runner out past their gate stands where mazePose says, on stage, jogging while it moves": a fake hook; x and z equal, gait `jog`.
    - "with no mazePose a runner out past the gate stays off stage as before".
    - "a runner in the maze never waits for the player": with the player on the maze pose, the next step's pose still equals the hook's.
    - "today's hurt person, absent, is not lying at the healer's": no pose is `hurt`, so the duties (which read `poses`) offer no bandage.
  - `interact.test.ts`: "nobody out on a run can be talked to".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: lives and absence, and the hooks that put runners in the maze`.

### Task 4: The rota and the derived chart (W1, lane D)

**Files:**
- Create: `src/people/rota.ts`, `src/core/chartMemory.ts`, `tests/people/rota.test.ts`, `tests/core/chartMemory.test.ts`

**Interfaces:**
- Consumes: Task 0 `RunnerId`, `NPC_RUNNERS`, `GATE_ZONE`, `PlayerRun`, `RUNNERS.lookBack`; `Layout.shiftedSectors`, `planThrough`, `SECTOR_OF_CELL`, `MapMemory`, `rngFor`, `npcDef`.
- Produces:
  - `rota.ts`:
    - `interface RotaEntry { who: RunnerId | 'player'; zone: number }`.
    - `interface Rota { day: number; entries: readonly RotaEntry[]; unrun: readonly number[] }`. The player comes first, then `NPC_RUNNERS` order. `unrun` is ascending.
    - `movedLastNight(world: Layout, day: number): number[]`: the ascending union of `shiftedSectors` over night day − 1's three states, and `[]` on day 1.
    - `rotaFor(seed: number, day: number, moved: readonly number[], player: PlayerRun, alive: (id: RunnerId) => boolean): Rota`, memoised on (seed, day, player, moved, which runners are alive).
    - `zoneOf(rota, who): number | null`.
    - `interface RunnerHistory { player(day: number): PlayerRun; aliveOn(id: RunnerId, day: number): boolean; homeAtDusk(id: RunnerId, day: number): boolean }`.
    - `lastDusk(tp: TimePoint): number` is `tp.day − 1` by day, and `tp.day` at dusk, night and dawn.
    - `chartIndexes(world: Layout, tp: TimePoint, h: RunnerHistory): Int32Array` holds, for each zone 0..5, the state index of its chart (C3). Each day d from `lastDusk(tp)` back through `lookBack` days, while any zone is still unset, takes that day's rota. Every NPC entry whose runner was `homeAtDusk` sets its zone, if unset, to (d − 1) × 3. Zones still unset are 0.
  - `chartMemory.ts`:
    - `chartable(world: Layout, cell: number): boolean`: a zone A–F cell outside the sealed block and the vault cells.
    - `chartedMemory(world: Layout, own: MapMemory, zoneIndex: ArrayLike<number>, into?: MapMemory): MapMemory`: per cell, the later of `own` and the zone's index where the cell is chartable. It writes into `into` when given one, and never touches `own`.

```
rotaFor(seed, day, moved, player, alive):
  rng = rngFor(seed, 'rota', day)
  'first': the player takes zone 0, and Mara (when alive) runs zone 0 with them
  'runs':  the player takes rng.pick(moved), or rng.pick(0..5) when moved is empty
  open = the zones nobody has yet: the moved ones first, then the rest, each part in rng order
  crew = the living NPC runners not yet placed; chosen = open.slice(0, crew.length)
  give chosen to crew by the permutation with the least Σ ringDist(GATE_ZONE[gate], zone),
    ties to the first in permutation order   // ringDist(a, b) = min(|a − b|, 6 − |a − b|)
  unrun = the zones nobody runs
```

- [ ] **Step 1: Write the failing tests:**
  - `rota.test.ts`:
    - "with no player, the four NPC runners run four distinct zones and two go unrun".
    - "with the player, five zones are run and one goes unrun; the player's moved last night when any did": seeds 1–3, days 2–30.
    - "the first runner day puts the player and Mara on zone A".
    - "a dead runner's zone goes to nobody": with Ivo not alive, the player and three NPC runners run four zones and two go unrun.
    - "moved zones are run before unmoved ones": every moved zone is run whenever there are as many runners as moved zones.
    - "the runners take the zones nearest their gates": a brute force over every assignment of the chosen zones finds none with a smaller total.
    - "the same seed and day give the same rota".
    - "by day the chart stands at yesterday's dusk; from dusk on it holds today's run": `chartIndexes` at day d t 300 against dusk t 1.
    - "a zone's chart is the state of the last day an NPC runner came home from it".
    - "a runner kept out or lost doesn't chart: their zone keeps its older chart".
    - "chartIndexes for day 200 costs under 5 ms once warm".
  - `chartMemory.test.ts`:
    - "chartable: every zone cell but the sealed block and the vaults, never the Yard".
    - "chartedMemory takes the later of own sight and the chart per cell, and leaves own untouched".
    - "a charted zone that moved since reads stale; one charted after its move reads fresh", via `isStale`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the runners' rota and the chart they keep`.

### Task 5: The runner test's course and rules (W1, lane E)

**Files:**
- Create: `src/people/runnerPlaces.ts`, `src/people/runnerTest.ts`, `tests/people/runnerPlaces.test.ts`, `tests/people/runnerTest.test.ts`
- Modify: `src/core/baseLayout.ts` (export `WALL_FACE`)

**Interfaces:**
- Consumes: Task 0 `CONFIG.RUNNER_TEST`; `CONFIG.PLAYER` (`sprint` 7, `radius` 0.35), `BASE_PROPS`, `toWorld`, `isYard`, `Spot`.
- Produces:
  - `runnerPlaces.ts`:
    - `COURSE: { line: number; startX: number; flags: readonly number[]; wallX: number; post: Spot }`, where:
      - `line` = `WALL_FACE − fromWall` (z, along the south wall);
      - `startX` = `−WALL_FACE + startIn`;
      - `flags` = `RUNNER_TEST.flags`;
      - `wallX` = `WALL_FACE − PLAYER.radius`;
      - `post` stands 2 m west of the start and 3 m north of the line, facing east.
    - `CHART_BOARD: Spot` = `toWorld(chartHouse, w / 2 + 0.6, 0)`: 0.6 m out from the middle of the Chart House's east face, facing it (yaw −π/2).
  - `runnerTest.ts`:
    - `testOpen(day: number, phase: Phase): boolean` is `day ≥ RUNNER_TEST.day` by day.
    - `class SlamWatch { step(x: number, z: number, sprinting: boolean, dt: number): boolean; reset(): void }`. A slam is a sprinting step that moves under `slamShare × PLAYER.sprint × dt`, right after a sprinting step that moved at least `freeShare` of that. Steps with dt 0 are skipped.
    - `type FailReason = 'slow' | 'flag' | 'strayed' | 'dropped'`.
    - `type TestEvent = { kind: 'go' } | { kind: 'flag'; n: number } | { kind: 'wallWalking' } | { kind: 'pass'; seconds: number } | { kind: 'fail'; reason: FailReason; seconds: number; flag?: number }`.
    - `class TestRun { readonly seconds: number; readonly flags: number; readonly started: boolean; readonly over: boolean; step(x: number, z: number, slam: boolean, dt: number): TestEvent | null; drop(): TestEvent }`. It behaves as follows:
      - It is armed until x ≥ `startX`, which gives `go`, and the clock counts dt from then. If it has not started within `armFor` s, it fails `dropped`.
      - Pair n (1..3) is passed when x crosses its x with |z − line| ≤ `halfWidth`. Otherwise the run fails `flag`, with n.
      - After the start, |z − line| > `stray`, or x < startX − stray, or a step out of the Yard fails `strayed`.
      - `seconds > limit` fails `slow`.
      - At x ≥ wallX − 0.05, a slam with all three pairs passed gives `pass`. Touching the wall without a slam gives `wallWalking`, once.

- [ ] **Step 1: Write the failing tests:**
  - `runnerPlaces.test.ts`:
    - "the course runs clear": no `BASE_SOLID` or tree lies within `halfWidth + PLAYER.radius` of the line, from `startX` to the east wall.
    - "the post and the board's spot stand clear of the solids, inside the Yard".
    - "the Chart House board's spot stands 2.5 m or more from every place spot": `placeSpot` over every place and slot.
  - `runnerTest.test.ts` runs the player with `stepPlayer` at dt 1/60 on `liveBoxSource(createWorld(1), noon of day 6, 1)`, starting at (startX − 1, line) and facing east:
    - "a two-burst run passes under the limit: sprint, walk to get your breath back, sprint into the east wall": `pass`, with 21 < seconds < 26.
    - "holding Shift all the way reaches the wall winded: wallWalking, then a fail on time", in that order (Review Focus 4).
    - "walking the whole course never slams and fails on time at RUNNER_TEST.limit".
    - "one burst saved for the end is too slow": fails `slow`.
    - "a pair of posts passed outside halfWidth fails at once, naming it": running at line − 4 past the middle pair fails `flag` with n 2.
    - "straying from the line or out of the Yard fails".
    - "the clock starts when the start line is crossed, not when the test is armed".
    - "SlamWatch: a free sprint into a wall is a slam; walking into one, sliding along one at 45°, a sprint's first step and a frame with dt 0 are not".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the runner test's course and rules`.

### Task 6: The runners' routes through their zones (W1, lane F)

**Files:**
- Create: `src/people/runnerRoute.ts`, `tests/people/runnerRoute.test.ts`

**Interfaces:**
- Consumes: Task 0 `RunnerId`, `CONFIG.RUNNERS`; `npcDef` (`gate`, `workSlot`), `placeSpot`, `Layout.landmarks`, `isYard`, `canPass`. Walls come from `wallsAt(world, { day, phase: 'day', t: 300 }, { coreDoorOpen: false })`.
- Produces:
  - `interface MazeRoute { readonly length: number; readonly speed: number; readonly landmarks: number }`, plus its own path and stops, as the implementer chooses.
  - `runnerRoute(walls: Walls, world: Pick<Layout, 'landmarks'>, id: RunnerId, zone: number): MazeRoute`, following C4:
    - It starts and ends at ``placeSpot(`out${gate}`, workSlot)``.
    - It visits the zone's landmarks nearest-first, by BFS distance, each up to the open cell beside it.
    - The BFS runs over cells outside the Yard, and lets the Yard in only when there is no other way.
    - Landmarks are dropped from the end while `length > maxSpeed × (back − leave)`.
    - `speed` = max(`RUNNERS.speed`, length / (back − leave)), never above `maxSpeed`.
    - Any spare time is split evenly into stops at the landmarks reached.
  - `mazePoseAt(route: MazeRoute, cs: number): { x: number; z: number; yaw: number; moving: boolean }`, structurally Task 3's `MazePose`. Before `leave` and after `back` the runner stands at the out spot.

- [ ] **Step 1: Write the failing tests:**
  - "a route starts and ends on the runner's out spot, and stands there before RUNNERS.leave and after RUNNERS.back".
  - "every step of a route crosses an open edge of that day's walls".
  - "it keeps out of the Yard when the zone can be reached without it".
  - "it stops by each landmark it reaches, nearest first, and its speed stays within RUNNERS.speed..maxSpeed": seeds 1–3, every runner and zone, days 2–4.
  - "a zone too far for one run drops landmarks until the route fits": at least 1 landmark, and length ≤ maxSpeed × 380.
  - "mazePoseAt is still at the stops and the ends, moving between, and the same on every call".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the runners' routes through their zones`.

### Task 7: The shared map sketch, no map before the test, and the mini map (W1, lane G)

**Files:**
- Create: `src/ui/mapSketch.ts`, `src/ui/miniMap.ts`, `tests/ui/mapSketch.test.ts`
- Modify: `src/ui/journal.ts`, `src/ui/styles.css`, `src/game/gameUi.ts`, `src/game/runControl.ts`

**Interfaces:**
- Consumes: Task 0 `MapStage`, `CONFIG.MAP.mini`; journal's own `sketchMap`, `RenderArgs` and `MapView`.
- Produces:
  - `mapSketch.ts`:
    - `sketchMap` moves here from `journal.ts`, drawing the journal's map exactly as before, with `RenderArgs` renamed `SketchArgs`.
    - Its signature becomes `sketchMap(g: CanvasRenderingContext2D, a: SketchArgs, view: MapView, style: SketchStyle): void`, with `interface SketchStyle { mini: boolean; sealedShown: boolean }`:
      - `mini` draws thinner lines with no labels;
      - the journal also draws the zone letters faintly at `zoneLabelPoint`;
      - `sealedShown` draws the sealed block's outline and the word "Sealed".
    - `zoneLabelPoint(zone: number): { x: number; y: number }` (in cells, ring 45 along the wedge's middle bearing).
    - `miniView(px: number, pz: number, span = MAP.mini.span): MapView` is centred on the player and clamped to the grid.
    - `penRefusal(stage: MapStage): string | null` gives `'You have no map yet.'` at stage 0 and null otherwise.
  - `journal.ts`:
    - `setStage(stage: MapStage)`. At stage 0 the Map tab is locked: its pane reads "No map yet. Only runners carry one." and the Draw tool hides. At stage 3, `sealedShown` is set.
    - `nextTab(tab: JournalTab, locked: ReadonlySet<JournalTab>): JournalTab`, exported and pure: Q skips locked tabs.
    - Opening on a locked tab opens Pages instead.
    - `openPen(): boolean` is false while the map is locked.
  - `miniMap.ts`: `class MiniMap { constructor(parent: HTMLElement, onTap: () => void); show(on: boolean): void; setTouch(on: boolean): void; render(a: SketchArgs): void }`. It is a canvas `MAP.mini.size` px square (`touchSize` in touch mode), north up.
  - `gameUi.ts`:
    - `interface MapKnowledge { stage: MapStage; memory: MapMemory }`.
    - `UiRun.knowledge?: (tp: TimePoint) => MapKnowledge`. Without it, `{ stage: 1, memory: r.memory }`, which is today's map.
    - `stepMap` still marks own sight into `r.memory` at every stage, then reads the knowledge, calls `journal.setStage`, renders the journal from `knowledge.memory`, and shows and renders the mini map from stage 1.
    - A tap on the mini map opens the journal on the map.
    - `openPen(): boolean` toasts `penRefusal` and returns false when there is no map.
  - `runControl.ts`: `openPen()` frees the pointer only when `ui.openPen()` returns true.
  - `styles.css`: `.mini-map` top right under the pages chip, `.touch-mode .mini-map`, and a locked tab.

- [ ] **Step 1: Write the failing tests (`mapSketch.test.ts`):**
  - "each zone's letter stands inside its own zone".
  - "the mini map is centred on the player and spans MAP.mini.span cells, clamped at the grid's edge".
  - "no map, no pen: penRefusal at stage 0 only".
  - "Q skips locked tabs, and a locked tab opens on Pages": through `nextTab`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** The journal's map must look as it did, which Task 13 checks in Chrome.
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: no map before the runner test; the mini map`.

### Task 8: Locks on the map, the schedule and the board's view (W2, lane D)

**Files:**
- Create: `src/core/schedule.ts`, `src/people/board.ts`, `tests/core/schedule.test.ts`, `tests/people/board.test.ts`
- Modify: `src/core/mapMemory.ts`, `tests/core/mapMemory.test.ts`

**Interfaces:**
- Consumes: Task 1 `locksOfNight`, `Passage`, `Layout.passages`; Task 4 `Rota`; `nearestLandmark`, `vaultOpensOn`, `SECTORS`.
- Produces:
  - `mapMemory.ts`:
    - `mapWallsAt(k)` shuts `locksOfNight(L, nightOfState(k))`.
    - `staleMasks`, at each night's wave-1 index, marks both cells of every edge whose lock changed: locked that night or the night before, but not both.
    - `MapMemory.version: number` is public. `markSeen` raises it whenever it changes a cell, and so must anything else that writes `seen`.
    - `knownWalls` keeps its last two results, keyed by the version, the index, `coreDoorOpen` and the area, so the journal's view and the mini map's do not evict each other. Measured: a fully charted grid costs 11–21 ms warm, and the mini map's area 1–2 ms.
  - `schedule.ts`:
    - `interface NightView { night: number; zones: number[]; locks: number[]; unlocks: number[]; vaults: number[] }`:
      - `zones` is the ascending union of its three waves' `shiftedSectors`;
      - `unlocks` is last night's locks that are not locked again;
      - `vaults` holds the indexes of the vaults that open that night.
    - `nightView(world: Layout, night: number): NightView`.
    - `nextNight(tp): number` is `tp.day` by day and at dusk, and `tp.day + 1` at night and dawn.
    - `lockLabel(world, edge): string` reads like `the B–C passage by the dead tree`: the zone letters ascending with an en dash, then the landmark nearest the passage.
    - `vaultNights(world, from: number, count: number): { vault: number; zone: number; nights: number[] }[]`.
  - `board.ts`:
    - `interface BoardView { next: NightView; lockedNow: number[]; forecast: NightView[]; vaults: { vault: number; zone: number; nights: number[] }[]; rota: Rota; charted: { day: number; zones: readonly number[] } | null }`.
    - `boardView(world: Layout, tp: TimePoint, rota: Rota, forecastNights: number, charted: BoardView['charted']): BoardView`:
      - `next` is `nightView(nextNight(tp))`;
      - `lockedNow` is `locksOfNight(nextNight − 1)`;
      - `forecast` is the `forecastNights` nights after `next`;
      - `vaults` is `vaultNights(world, next.night, 2)`.

- [ ] **Step 1: Write the failing tests:**
  - `mapMemory.test.ts`:
    - "a lock seen in force is a wall on the map; seen before it rose, it is not";
    - "the cells beside a lock read stale after the nightfall it rises or sinks at";
    - "knownWalls returns its cached list while nothing changed, and a fresh one after markSeen changes a cell; a markSeen that changes nothing keeps the version".
  - `schedule.test.ts`:
    - "a night's view lists its moving zones, its locks and what unlocks", checked against `shiftedSectors` and `locksOfNight`.
    - "the coming night is tonight by day and at dusk, and the next one from nightfall".
    - "lockLabel names both zones and the nearest landmark": it matches `/^the [A-F]–[A-F] passage by the [a-z ]+$/`, and its letters are the passage's zones.
    - "vaultNights gives each vault's next open nights from a night on", agreeing with `vaultOpensOn`.
    - "the schedule is known a day ahead and the same for a seed": `nightView(n)` built on day n − 1 equals the one built on day n, and two builds agree.
  - `board.test.ts`:
    - "with no forecast the board shows only the coming night and what's locked now" (Review Focus 5).
    - "a forecast of 3 adds the three nights after the coming one, in order".
    - "the board's runners are the day's rota, with its unrun zones".
    - "day 1's board has nothing locked now".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: locks on the map, the nightly schedule and the Chart House board's view`.

### Task 9: The lock slabs and their collision (W2, lane A)

**Files:**
- Create: `src/render/locks.ts`, `tests/render/locks.test.ts`
- Modify: `src/render/maze.ts`, `src/game/collision.ts`, `tests/render/maze.test.ts`, `tests/game/collision.test.ts`

**Interfaces:**
- Consumes: Task 1 `locksAt`, `Layout.passages`, `DOOR_BLOCKS_ABOVE`; `edgeBox`, `lineOf`, `WALL_LENGTH`, `CONFIG.WALL_H`, `CONFIG.WALL_T`.
- Produces:
  - `render/locks.ts`:
    - `lockGeometry(): THREE.BufferGeometry` is a slab `WALL_LENGTH` long, `WALL_T` thick and `WALL_H` tall, based at y 0, with a carved horizontal bar band set into both faces, merged into one geometry. It is neutral stone, the tint of no zone.
    - `class LockSlabs { readonly mesh: THREE.InstancedMesh; place(locks: readonly { edge: number; pose: number }[]): void }`:
      - there are `2 × LOCKS.max` instances;
      - each lock spans its edge along `lineOf(edge)`, with its top pose × `WALL_H` above the floor;
      - unused instances are scaled to nothing;
      - `frustumCulled` is false, and shadows are cast as the vault doors cast them.
  - `maze.ts`:
    - `MazeMeshes.locks: LockSlabs`, built with the maze and added to its group;
    - `applyPoses` places the slabs from `locksAt(world, tp)` and adds each lock with a pose strictly between 0 and 1 to `m.moving`, so it grinds and shakes like a shift wall.
  - `collision.ts`:
    - `PosesAt.lockPose(edge): number` (`locksAt` once per `PosesAt`);
    - `buildMovers` adds a mover for each edge in `world.passages`: `{ ...edgeBox(edge), moving: true }` while its pose is above `DOOR_BLOCKS_ABOVE`.

- [ ] **Step 1: Write the failing tests:**
  - `locks.test.ts`:
    - "a slab spans its edge like a wall: WALL_LENGTH long, WALL_T thick, along the edge's line";
    - "its top stands pose × WALL_H above the floor";
    - "the bar band is cut into both faces";
    - "unused slabs are scaled to nothing";
    - "the slabs are one draw": one `InstancedMesh` with a count of `2 × LOCKS.max`.
  - `maze.test.ts`: "a rising or sinking lock is in m.moving; a lock at rest is not".
  - `collision.test.ts`:
    - "a lock above DOOR_BLOCKS_ABOVE blocks its passage; below it the player walks through".
    - "a lock rising where the player stands pushes them into one of its two cells, never along it" (Review Focus 3). The player stands at the edge's centre. After one `stepPlayer` with no input, on the first frame with a pose above 1/30, their offset along the edge is unchanged and their centre is at least `WALL_T / 2 + radius` off the edge's line.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the lock slabs, with their bars, and their collision`.

### Task 10: The runner test in play (W2, lane E)

**Files:**
- Create: `src/game/runner.ts`, `src/render/runnerProps.ts`, `tests/game/runner.test.ts`, `tests/render/runnerProps.test.ts`
- Modify: `src/game/gameUi.ts`, `src/game/Game.ts`

**Interfaces:**
- Consumes: Task 0's use targets and CONFIG; Task 2 `RunnerSave`, `becomeRunner`, `hasMap`, `Game.runner`; Task 5 `COURSE`, `CHART_BOARD`, `TestRun`, `SlamWatch`, `testOpen`, `TestEvent`; `RunSystem`, `StepFrame`, `isYard`.
- Produces:
  - `runner.ts`:
    - `interface RunnerHost { seed: number; world: World; memory: MapMemory; run: Readonly<Pick<RunState, 'coreDoorOpen'>>; scene: THREE.Object3D; runner: RunnerSave; people: PeopleState; player: PlayerState; crowd: { readonly sim: PeopleSim }; notify(text: string): void; setRunLine(text: string | null): void; timeScale(): number; journalOpen(): boolean; audio: Pick<AudioEngine, 'pickup'> }`. This holds everything Task 12 needs too, so Task 12 never touches `Game.ts`.
    - `class RunnerSystem implements RunSystem`. Its seams for Phase 4 are `onSlam: (inBase: boolean) => void = () => {}`, `onTestResult: (e: TestEvent) => void = () => {}` and `canOfferTest: (tp: TimePoint) => boolean = () => true`. It works as follows:
      - `anchors` gives the post (`RUNNER_TEST.reach`, priority 0, `{ kind: 'runnerTest', again: r.passedOn !== null }`) while `testOpen`, while `canOfferTest`, and while no test runs.
      - `use(runnerTest)` arms a `TestRun` with the rules toast.
      - `step` feeds a `SlamWatch` with the player every step and calls `onSlam(isYard(cell))` on a slam. It turns the test's events into toasts and `onTestResult`, and keeps the run line set to `Runner test 12.4 s · posts 2/3` while a test runs.
      - A pass calls `becomeRunner(runner, day, seconds)`.
      - A clock jump (time moving more than 1 s off dt × timeScale) or the end of the day phase calls `drop()`.
    - The copy is exact:
      - the rules: `Mara's course: along the south wall, between each pair of posts, then into the east wall at a sprint. Under 27 seconds. The clock starts at the line.`;
      - the start: `Go!`;
      - a first pass: `${s} s. You're a runner from tomorrow. The runners' map is yours.`;
      - a rerun: `${s} s.`, plus ` Your best yet.` when it is;
      - slow: `Too slow: ${s} s. Save a sprint for the end; let go of Shift to get your breath back.`;
      - flag: `You missed the ${first|second|third} pair of posts.`;
      - strayed: `You left the course.`;
      - wallWalking: `Into the wall at a sprint: that's the finish.`;
      - dropped: `The course will keep.`
  - `runnerProps.ts`: `runnerProps(): THREE.Mesh`, one merged mesh and one draw, holding:
    - the start post;
    - a pair of posts `halfWidth` either side of the line at each flag x;
    - a pale band on the east wall's face across the line;
    - the board panel on the Chart House's east face behind `CHART_BOARD`.

    None of it is solid.
  - `gameUi.ts`: `runLine: string | null = null`, and `updateHud` passes `duty: this.runLine ?? this.duty`.
  - `Game.ts` builds the RunnerSystem after base life with its host wired (`setRunLine: (t) => (this.ui.runLine = t)`) and adds its mesh to the scene.

- [ ] **Step 1: Write the failing tests:**
  - `runner.test.ts`, with fakes in the style of `duties.test.ts`:
    - "the post offers the test from day 6 by day, not before it, not at dusk, and not while canOfferTest says no".
    - "a press arms the test; crossing the line starts the clock; the run line counts seconds and posts".
    - "a pass makes the player a runner: a map at once, 'first' tomorrow, the best time kept, and onTestResult hears it".
    - "a rerun after a pass keeps the pass day and says when it's the best yet".
    - "a clock jump or dusk drops a running test with a line, and the post offers it again" (Review Focus 2).
    - "a sprint into any wall calls onSlam: inBase true in the Yard, false in the maze".
    - "each failure says what was missing: the pair of posts by number, the sprint at the wall, the time" (Review Focus 4).
  - `runnerProps.test.ts`:
    - "the course and the board are one mesh: one draw";
    - "each pair of posts stands halfWidth either side of the line at its x".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the runner test in play`.

### Task 11: The Schedule tab, the board panel and locks on the map (W3, lane G)

**Files:**
- Create: `src/ui/chartBoard.ts`, `tests/ui/chartBoard.test.ts`
- Modify: `src/ui/journal.ts`, `src/ui/mapSketch.ts`, `src/ui/styles.css`, `src/ui/controls.ts`, `src/game/gameUi.ts`, `tests/ui/controls.test.ts`

**Interfaces:**
- Consumes: Task 3 `isAlive`; Task 5 `CHART_BOARD`; Task 7 `sketchMap`, `MapKnowledge`, `setStage`; Task 8 `BoardView`, `NightView`, `lockLabel`.
- Produces:
  - `chartBoard.ts`:
    - `boardLines(v: BoardView, tp: TimePoint, world: Layout): string[]`, with the copy below.
    - `class ChartBoardPanel { constructor(parent: HTMLElement); open(lines: readonly string[]): void; close(): void; readonly isOpen: boolean }`. The panel does not hold time.
  - `journal.ts`:
    - `JournalTab` gains `'schedule'` after `'map'`, locked with the map at stage 0.
    - `setBoard(v: BoardView | null)`: the Schedule pane shows `boardLines`.
    - From stage 1, the journal map and the mini map draw each edge in `lockedNow` as a red bar and each of `next.locks` as a red cross.
  - `mapSketch.ts`: `SketchArgs.locks?: { now: readonly number[]; coming: readonly number[] }`.
  - `controls.ts`: the Q row reads `Next journal tab: Map, then Schedule, then Pages, then Code, then People`.
  - `gameUi.ts`:
    - `readonly board: ChartBoardPanel`;
    - `MapKnowledge.board?: BoardView`, passed to `journal.setBoard` and to the sketches' locks;
    - `overlayKeys` closes an open board on E, Esc or a tap, and `stepMap` closes it once the player is more than `MAP.boardReach + 1` m from `CHART_BOARD`;
    - `livingRows(rows: readonly PeopleRow[], people: PeopleSave): PeopleRow[]`, exported, leaves the dead out of the People tab.
  - The copy of `boardLines`, in this order:
    - `Night 7 (tonight): zones B, D and F move.` The "(tonight)" appears only when `v.next.night === tp.day` by day or at dusk.
    - `Locks at nightfall: the B–C passage by the dead tree; the E–F passage by the stone eye.`, or `No new locks.`
    - `Unlocks at nightfall: …`, left out when there are none.
    - `Locked now: …`, or `Nothing is locked now.`
    - `Vaults: zone C's opens on nights 8 and 10; zone E's on nights 9 and 12.`
    - `Runners today: you in zone B, Mara in A, Ivo in C, Cass in D, Oren in F. Zone E goes unrun.` With two unrun zones it reads `Zones C and E go unrun.`
    - `Charted at dusk on day 6: zones A, C, D and F.`
    - For each forecast night, one line: `Night 8: zones A and C move. Locks: … Unlocks: …`

- [ ] **Step 1: Write the failing tests:**
  - `chartBoard.test.ts`:
    - "the board's lines read as pinned": an exact array for a `BoardView` built by hand.
    - "at stage 1 the board names the coming night only".
    - "a forecast adds one line per night after the coming one".
    - "two unrun zones read 'Zones C and E go unrun.'".
    - "the People tab leaves out the dead", through `livingRows`.
  - `controls.test.ts`: the Q row's new text.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the Schedule tab, the Chart House board and locks on the map`.

### Task 12: Runner days (W3, lane H)

**Files:**
- Create: `src/people/history.ts`, `tests/people/history.test.ts`
- Modify: `src/game/runner.ts`, `src/game/duties.ts`, `tests/game/runner.test.ts`, `tests/game/duties.test.ts`

**Interfaces:**
- Consumes:
  - Task 2's runner functions;
  - Task 3 `absentAt`, `aliveOn`, `homeAtDusk`, `PeopleSim.absent` and `mazePose`;
  - Task 4 `rotaFor`, `movedLastNight`, `zoneOf`, `lastDusk`, `chartIndexes`, `chartedMemory`;
  - Task 6 `runnerRoute`, `mazePoseAt`;
  - Task 8 `boardView`, `BoardView`;
  - Task 10 `RunnerSystem`, `RunnerHost`;
  - `applyTrust`, `cycleSeconds`.
- Produces:
  - `history.ts`: `historyOf(r: RunnerSave, people: PeopleSave): RunnerHistory`. The player's day is `runnerStatusOn`, and `aliveOn` and `homeAtDusk` come from lives.
  - `runner.ts` gains:
    - `rotaOn(day: number): Rota`, memoised by day.
    - The constructor sets `crowd.sim.absent` to `absentAt` on the people, and `crowd.sim.mazePose` to the runner's route for their zone that day. The routes are memoised per (day, runner) on `wallsAt(world, { day, phase: 'day', t: 300 }, run)`, and the hook gives null for a runner with no zone.
    - `knowledge(tp): { stage: MapStage; memory: MapMemory; board: BoardView }`:
      - `stage` is `mapStage(runner, run.coreDoorOpen)`;
      - from stage 1, `memory` is `chartedMemory(world, host.memory, chartIndexes(world, tp, history), kept)`, rebuilt only when `host.memory.version` or the chart's indexes changed, each rebuild raising `kept.version`, so `knownWalls`'s cache holds between changes; before stage 1 it is `host.memory`;
      - `board` is `boardView(world, tp, rotaOn(tp.day), runner.forecast, charted)`, where `charted` is `{ day: lastDusk(tp), zones }`, the zones of that day's NPC entries whose runner came home, or null while `lastDusk(tp)` is 0.
    - `onBoard: (v: BoardView) => void = () => {}`, plus a board anchor at `CHART_BOARD` (`MAP.boardReach`, priority 0) at every phase and stage. `use(chartBoard)` calls `onBoard(knowledge(tp).board)`.
    - The run line. On a `'first'` or `'runs'` day it reads `Run: zone C · landmarks 1/3`, or `Run: zone A with Mara · landmarks 0/3` on `'first'`, and then `Run done` once each of the zone's three landmark cells has `memory.seen ≥ (day − 1) × 3`. A running test's line wins, and on a `'none'` day the line is null.
    - At the dusk phase event, with the run done and the player in the Yard: `applyTrust(people, 'pell', 'duty', day)` and the toast `Pell marks your run on the board.`
    - On the first step of each day, including after a load or a jump: when `pellForecastDue`, `grantForecast(runner, 'pell')` and the toast `Pell hands you a copy of the rota: the moves for tomorrow night, written down.`
  - `duties.ts`: the property `runsToday: (day: number) => boolean = () => false`. On such a day the duty board reads `Runners run. Your zone is on the Chart House board.`, the HUD duty line is null, and the stations still offer work.

- [ ] **Step 1: Write the failing tests:**
  - `history.test.ts`: "the history reads the runner block and the flags: the player's status by day, alive by day, home at dusk".
  - `runner.test.ts`:
    - "on a runner day the line names the player's zone and counts its landmarks, then says Run done".
    - "a run done and home at dusk gives Pell duty trust once; not done, or out in the maze, gives none".
    - "the NPC runners stand in the maze on their routes by day and are home by RUNNERS.back", with a `PeopleSim` stepped with the hooks set.
    - "a lost runner is not in the poses, the rota or the chart from the next day".
    - "a jump over dusk gives the same chart as living through it" (Review Focus 2): the knowledge's `seen` after stepping through dusk equals the one after jumping from day t 500 to night t 30.
    - "Pell's forecast comes on the first day from 22 at level 2, even when that dawn was slept through": the first step on day 23 grants it.
    - "before the test the knowledge is stage 0 with own sight only; after it, stage 1 with the runners' chart" (Review Focus 5): no charted cell before the pass, and no sealed-block cell at any stage.
    - "the board is readable from day 1, and its view carries a forecast only from stage 2".
    - "a map tick's knowledge on day 40 costs under 2 ms once warm, and gives the same memory while nothing changed".
  - `duties.test.ts`: "on a runner day the duty board sends the player to the Chart House board, and the stations still offer work".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: runner days: the rota, the runners in the maze, the chart and the board`.

### Task 13: Wiring, debug keys and the frame check (W4, lane I)

**Files:**
- Modify: `src/game/Game.ts`, `src/game/debugKeys.ts`, `src/ui/controls.ts`, `tests/ui/controls.test.ts`

**Interfaces:**
- Consumes: Task 11 `boardLines`, `GameUi.board`; Task 12 `RunnerSystem.knowledge`, `onBoard`, `DutySystem.runsToday`; Task 2 `becomeRunner`, `grantForecast`, `runnerStatusOn`; Task 3 `killNpc`.
- Produces:
  - `Game.ts`:
    - `UiRun.knowledge = (tp) => runnerSys.knowledge(tp)`;
    - `runnerSys.onBoard = (v) => ui.board.open(boardLines(v, clock.timePoint(), world))`;
    - `duties.runsToday = (d) => runnerStatusOn(runner, d) !== 'none'`;
    - the debug host gains `runnerDebug: { passTest(): void; fullForecast(): void; loseIvo(): void }`.
  - `debugKeys.ts`:
    - Alt+T calls `becomeRunner(runner, day, RUNNER_TEST.limit)`;
    - Alt+Y calls `grantForecast(runner, 'rescue')`;
    - Alt+L calls `killNpc(people, 'ivo', day)`.

    Each toasts what it did.
  - `controls.ts`: `DEBUG_CONTROLS` gains `'Alt+T': 'pass the runner test'`, `'Alt+Y': 'the full forecast'` and `'Alt+L': 'lose Ivo for good'`.

- [ ] **Step 1: Tests.** `controls.test.ts`'s "every debug key the game registers is in the list the settings show, and nothing else is" covers the three keys. "No plain debug key takes a letter the game uses" still passes.
- [ ] **Step 2: Implement and green gate.**
- [ ] **Step 3: Chrome check over CDP** with `?debug=1`, in a free slot:
  1. New Game. The Map and Schedule tabs are locked, M is refused, and there is no mini map.
  2. Read the Chart House board on day 1.
  3. Alt+D to day 6. A walked test fails with its line; a two-burst run passes. The map, the Schedule tab and the mini map appear.
  4. The next day the line reads `Run: zone A with Mara`. Watch the NPC runners jogging in their zones.
  5. At nightfall, watch a lock rise with its bars, and try to walk through it. The next day it is on the map in red.
  6. Alt+Y gives three forecast nights. Alt+L takes Ivo out of the poses, the board's runners and the People tab. Open the core door with its debug key, and the sealed outline appears.
  7. Measure on High, at noon in the base and at nightfall in the maze with a lock in view: at most 250 draw calls (`renderer.info.render.calls`) at 60 fps.
  8. Check that the mini map overlaps nothing on desktop or in touch mode, and that a tap opens the journal map.

  Fix whatever is broken, then clear the slot's keys.
- [ ] **Step 4: Green gate, then commit** `feat: Phase 3 wired in: the map's knowledge, the board and the debug keys`.

### Task 14: A runner's life end to end, the README and the user's checks (W5, lane I)

**Files:**
- Create: `tests/people/runnerLife.test.ts`
- Modify: `README.md` (only once Phase 2's Task 13c has merged)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the playthrough test.** `runnerLife.test.ts`, "a runner's life, day by day", is pure, on `buildLayout(3)`, `newPeople()` and `newRunner()`:
  - Days 1–5 are stage 0.
  - The player passes on day 6 in 24 s. Day 7 is `'first'`, with the player and Mara on zone A.
  - On days 8–30, one zone goes unrun each day, and the player's zone moved last night whenever any did.
  - With Pell's trust at 50, the forecast is 1 from day 22.
  - `killNpc(ivo, 15)`: from day 16 two zones go unrun, and Ivo charts nothing from day 15.
  - With the core door open, the stage is 3.
  - Each dawn's v4 save, read back, gives the same knowledge.
- [ ] **Step 2: Green gate.**
- [ ] **Step 3: README.** Cover:
  - runner life and the test;
  - the map stages;
  - the schedule and its locks;
  - the Chart House board;
  - the mini map, with its touch tap;
  - the new debug keys.

  Then record the manual checks for the user: on the Low tier on a recent phone (`npm run dev:lan`, `?debug=1`), a steady 30 fps at nightfall in the maze with a lock in view; and a real-device touch pass of the test, the board panel and the mini map tap.
- [ ] **Step 4: Green gate, then commit** `docs: Phase 3 in the README, and a runner's life end to end`.

---

## Self-review

- **Spec coverage.** Every requirement has a task:
  - §8's stage table: C6 (Task 7), C7 (Tasks 2 and 12), C8 (Tasks 2, 7 and 12).
  - Charting by sight and by NPC runners at dusk, and "a runner who dies doesn't chart": Tasks 4 and 12.
  - The board's common knowledge, and the vault nights: Tasks 8, 10 and 12.
  - The seeded schedule with locks, connectivity, the bar mark and the detour: Tasks 1, 8 and 9.
  - The pen carrying over from stage 1: Task 7.
  - §6.1–6.3, runners leaving and coming home, routes in the zone, and other duties becoming optional: Tasks 6 and 12.
  - §6.2's five runners and one zone unrun: Task 4.
  - §7 beat 5's test around day 6, the sprint along the wall and the slam: Tasks 5 and 11, with the name and the act as seams.
  - Beat 7's zone each morning, re-charting what moved: Task 4.
  - §9's deaths only through the API: Task 3.
  - §10's who is alive and the map stage, saved: Tasks 2 and 3, with the chart derived.
  - §12's mini map in a corner, tappable on touch: Tasks 7 and 13.
  - §16's schedule known a day ahead and the same for a seed (Task 8), connectivity before and after the core door opens (Task 1), and the frame rate at noon in the base and nightfall in the maze (Task 13).
  - Nothing of Phase 4 is built: only its seams are.
- **Step scan.** Every test step names its tests and pins their values. The only algorithm blocks are `planLocks` and `rotaFor`, whose order and tie-breaks the signatures leave open. The copy is given wherever a test pins it.
  - Fixed: the board's spot moved to the Chart House's east face, since the front's free points stood within 2.5 m of its slots (Task 5 tests the 2.5 m).
  - Fixed: the debug rows moved from Task 0 to Task 13, since `controls.test.ts` requires every listed key to be registered.
  - Fixed: the act change left Phase 3, since the act is Phase 4's.
- **Type consistency:**
  - `RunnerSave`, `PlayerRun`, `MapStage`, `RunnerId`, `Rota` and `RotaEntry` are each defined once and used under the same names.
  - `BoardView.next` is the coming night throughout Tasks 8, 10 and 12.
  - `MazePose` (Task 3) and `mazePoseAt`'s return (Task 6) are structurally equal, so the two wave-1 lanes need nothing from each other.
  - `MapKnowledge` (Task 7) gains `board?` in Task 11. Task 12's `knowledge()` returns a structurally compatible object, so Task 12 and Task 11 can run in the same wave.
  - `WallOptions.locks` becomes required in Task 1, and every caller in wave 1 is Task 1's.
- **Review Focus.** Each of the five lines names a test in the task that owns the code. The one input class not otherwise tested, the dead runner's zone, has its own test in Task 4.
- **Proportion.** About 76 KB, against Phase 2's 95 KB for a larger phase and the spec's 32 KB for all four phases. Most of the length is interfaces and test names, with two short algorithm blocks and no bodies.
