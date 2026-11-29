# Living maze, Phase 1: the bigger world — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shiftwall's maze grows to 155 × 155 cells with 30 m walls, six zones A–F and a sealed corner zone that holds the exit, a 35 × 35-cell base laid out with buildings, an endless day/night clock (10-minute days, the big shift at nightfall, sleep after the scream), death that reloads the last dawn save, and three save slots with export and import. It still plays as today's solo game (six pages, vaults, Husks, hiding) so the run stays winnable; people and the story come in later phases.

**Architecture:**
- The grid stays a compile-time constant (`CONFIG.GRID`), so the scale-up is constants plus making every test grid-independent.
- The code keeps the names `SECTORS` / `sectorOfCell` / `SectorDef`; they now mean the six zones. Player-facing text says "zone".
- New pure modules: `src/core/sealed.ts` (the sealed zone), `src/core/baseLayout.ts` (the base's buildings), `src/render/chunks.ts` (chunk maths).
- Rendering goes from one instanced mesh per kind to one instanced mesh per kind **per 16 × 16-cell chunk**, so three.js frustum-culls by chunk.

**Tech Stack:** TypeScript 7, three 0.187, Vite 8, Vitest 5 (environment `node`: no DOM in tests, so put every decision in a pure helper and test that).

**Spec:** `docs/superpowers/specs/2026-11-26-living-maze-design.md` §5 (world), §9 (death), §10 (saving), §14 item 1. It is binding; read the part your task implements. Earlier specs in the same folder describe the systems being changed.

## Global Constraints

- Work on branch `design/the-living-maze`. **Never merge to main, never push.**
- `src/core/**` stays pure: no `three`, no DOM, randomness only through `rngFor`.
- No new npm dependencies in this phase. No browser `alert`, `confirm` or `prompt`.
- **Green gate before every commit:** `npx vitest run`, `npx tsc --noEmit`, `npx tsc --noEmit -p tsconfig.test.json`, `npm run build`. The full test run must stay under 40 s on this Mac; cut seed loops (e.g. 200 seeds → 30) to get there, never delete a property.
- **Every commit message ends with exactly:**
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FhFR5RyQNZaz7tUzS5mz77
  ```
- **Tests are grid-independent:** no literal cell coordinates; build positions from `MID`, `CONFIG.YARD_MIN/MAX`, `N`, or from cells found in a generated world.
- **Copy:** plain English; zones are written "zone A" … "zone F". Never use Maze Runner names (spec §2 list).
- **Numbers from the spec, used verbatim:** grid 155, base 35 × 35 cells centred (cells 60..94), walls 30 m, cell 4 m; six 60° zones clockwise from north, three landmarks each; sealed zone 20 × 20 cells at the outer edge with one door; day 600 s, dusk 60 s, night 150 s, dawn 15 s, gates close over the last 15 s of dusk; wave 1 at night t 0 (the big shift, 10 s), waves 2 and 3 small, at about t 75 and t 135; the scream once wave 1 is done (about t 12); sleep only after the scream; three save slots; death reloads the last dawn save.
- New CONFIG values go in `src/config.ts` in a block named after the feature.

## Review Focus

1. **Continue on a late day.** A save at day 40 must plan 40 nights of walls at load without a freeze the player would call a hang. Test: Task 3, `shiftWalls.test.ts` "planning 40 nights at the full grid takes under 3 s".
2. **Dying before the first dawn.** Caught on night 1, there is no dawn save yet; the run must restart at the morning of day 1 on the same seed, not crash or drop to the title. Test: Task 5, `runFlow.test.ts` "a death with only the start save reloads the morning of day 1".
3. **A bad import.** A hand-edited file, a file from another game, or a v1 save must be refused with a message and leave the slot exactly as it was. Test: Task 5, `save.test.ts` "importSave refuses wrong kind, wrong version, bad seen and oversize marks".
4. **A Husk chasing a player it can't reach** (gates shut between them, a closed vault door). It must not run a whole-maze A* every repath. Test: Task 4, `pathfind.test.ts` "astar gives up after maxNodes and returns null".
5. **The pen at every zoom.** A stroke drawn at one zoom must land on the same grid cells at every other zoom and after panning. Test: Task 8, `pen.test.ts` "canvasToGrid inverts gridToCanvas at every span and pan".

---

### Task 1: The full-size grid and six zones

**Files:**
- Modify: `src/config.ts`, `src/core/sectors.ts`, `src/core/pages.ts` (hint `spot()` text, rings), `src/core/placements.ts` (ring constants), `src/core/vaults.ts`, `src/core/layout.ts`, `src/game/collision.ts` (`propBoxes`), `src/render/landmarks.ts`, `src/ui/journal.ts` (landmark marks), every test file that fails at the new size.
- Test: `tests/core/sectors.test.ts`, `tests/core/pages.test.ts`, plus the fixes across `tests/**`.

**Interfaces:**
- Produces:
  - `CONFIG.GRID = 155`, `CONFIG.YARD_MIN = 60`, `CONFIG.YARD_MAX = 94`, `CONFIG.WALL_H = 30`.
  - `CONFIG.LANDMARK_RINGS = [[22, 34], [38, 52], [56, 70]]` (slot i of each zone in band i; replaces `LANDMARK_RING`), `CONFIG.VAULT_MIN_RING = 55`.
  - `interface SectorDef { id: number; letter: 'A'|'B'|'C'|'D'|'E'|'F'; name: string; place: string; wallColor: number; mossColor: number; landmarks: readonly { kind: string; name: string }[] }` (three landmarks; the single `landmark` and `dir` fields go).
  - `SECTORS` (6 entries), in this order, with these kinds:
    | id | letter | name | place | kinds (slot 0, 1, 2) |
    |---|---|---|---|---|
    | 0 | A | Ashen Reach | the north of the maze | statue, bell, stones |
    | 1 | B | Mossdeep | the north-east of the maze | fountain, tree, eye |
    | 2 | C | Sunscar | the south-east of the maze | sun, arch, statue |
    | 3 | D | Chalkfield | the south of the maze | stones, fountain, sun |
    | 4 | E | Thornwall | the south-west of the maze | tree, arch, bell |
    | 5 | F | Duskmere | the north-west of the maze | eye, statue, fountain |
    Colours: reuse today's Ashen Reach, Mossdeep, Sunscar, Chalkfield, Thornwall and Duskmere values. Landmark names are today's kind names ("fallen statue", "dry fountain", "carved sun", "collapsed arch", "standing stones", "dead tree", "broken bell", "stone eye").
  - `sectorOfCell(c: number): number` — -1 in the Yard, else 0..5: zone A spans compass bearings −30°..30°, then clockwise in 60° wedges.
  - `interface Landmark { zone: number; slot: number; kind: string; name: string; cell: number }`; `placeLandmarks(seed: number): Landmark[]` — 18 entries, zone-major then slot, each cell in its zone and its slot's ring band, all distinct.
  - `Layout.landmarks: Landmark[]`.
  - `nearestLandmark(layout: Pick<Layout, 'landmarks'>, cell: number): Landmark` in `src/core/sectors.ts` — the nearest (cell-centre distance) landmark of `cell`'s own zone.
  - Page placement rings in `pages.ts`: page 1 at ring 20..28; pages 2–4 at ring ≥ 45 in three distinct zones. Hide-spot `OUTER_RING = 45`. `BURROW_MIN_RING = 24` (Task 4 reworks burrows; here it only has to keep one per zone working).

- [ ] **Step 1: Set the constants and run the suite.** Change `GRID`, `YARD_MIN`, `YARD_MAX`, `WALL_H` and run `npx vitest run`. Expected: about 21 files fail (fixed cell coordinates, 8-sector assumptions).
- [ ] **Step 2: Write the failing zone tests** in `tests/core/sectors.test.ts`:
  - "six zones clockwise from north": with a test helper `cellAtBearing(deg, ring)` (bearing 0 = north = y decreasing, 90 = east), bearings 0, 60, 120, 180, 240, 300 at ring 40 give zones 0..5; bearing 29 gives 0 and 31 gives 1; every Yard cell gives -1.
  - "landmarks: 3 per zone, in band, distinct, seeded": for seeds 1..30, `placeLandmarks(seed)` has 18 entries, entry `3*z + s` has zone `z`, slot `s`, `sectorOfCell(cell) === z`, ring within `LANDMARK_RINGS[s]`, no two cells equal, and the same seed gives the same list.
  - "nearestLandmark stays in the cell's zone": for every non-Yard cell of seed 7, the result's zone equals `sectorOfCell(cell)`.
- [ ] **Step 3: Implement** the zone table, `sectorOfCell`, `placeLandmarks`, `nearestLandmark`, and move every consumer to `Landmark[]`: `propBoxes` (one box per landmark), `buildLandmarks` (18), the journal's landmark marks, page hints. A hint's `spot(c)` becomes `zone ${letter} (${name}), ${place}, ${relation(nearest.cell, c)} the ${nearest.name}`.
- [ ] **Step 4: Make every failing test grid-independent** (see Global Constraints). Where a test needs "a corridor cell next to the Yard" or "a dead end", find one in a generated world. Cut 200-seed loops to 30. Keep every property the test checked.
- [ ] **Step 5: Green gate**, then commit `feat: a 155-cell maze in six zones with three landmarks each`.

### Task 2: The sealed zone and the core door

**Files:**
- Create: `src/core/sealed.ts`, `tests/core/sealed.test.ts`
- Modify: `src/core/mazeGen.ts`, `src/core/shiftWalls.ts`, `src/core/layout.ts`, `src/core/placements.ts` (exit, hide spots, burrows), `src/core/pages.ts` (no pages inside; page 6 hint), `src/core/vaults.ts`, `src/core/sectors.ts` (`placeLandmarks` avoids it), `src/core/timeline.ts` (`wallsAt`), `src/core/rules.ts`, `src/game/interact.ts`, `src/game/Game.ts`, `src/game/collision.ts`, `src/render/maze.ts` (core door mesh), `src/ui/debug.ts` + `src/ui/controls.ts` (debug O), `src/config.ts`.

**Interfaces:**
- Consumes: Task 1's zones and landmarks.
- Produces:
  - `CONFIG.SEALED = { size: 20, doorTime: 3 }`.
  - `interface Sealed { x0: number; y0: number; x1: number; y1: number; door: number; inside: number; outside: number }` — inclusive cell bounds, the door edge, the cell inside the door and the maze cell outside it.
  - `placeSealed(seed: number): Sealed` — a 20 × 20 block in one seeded grid corner (`rngFor(seed, 'sealed')` picks NE, SE, SW or NW); the door is the middle edge of one of the block's two inner sides (seeded).
  - `inSealed(s: Sealed, c: number): boolean`.
  - `BaseMaze.sealed: Sealed`; `generateBaseMaze` carves the block with its own DFS, walls its boundary except the door (left open, 0, like gates and vault doors), starts the main DFS from the cell north of the Yard's north gate, and never braids across the block's boundary.
  - `WallOptions.coreDoorOpen: boolean`; `wallsForState` walls the door unless it is set.
  - `wallsAt(layout: Layout, tp: TimePoint, coreDoorOpen = false): Walls`.
  - `RunState.coreDoorOpen: boolean` (false in `newRun()`).
  - `Interaction` gains `{ kind: 'coreDoor' }`, offered at the door's outer face when `exitUnlocked(run.pages) && !run.coreDoorOpen`. *(Phase 1 placeholder: all six pages open it. Phase 4 replaces this with the Husk core. Say so in a comment.)*
  - `coreDoorPoseAt(openedAt: number | null, now: number): number` in `src/core/timeline.ts` — 1 closed, sinking to 0 over `SEALED.doorTime` real seconds after opening; once open it stays open.
- Rules:
  - The connectivity rule is unchanged for every cell outside the block (and outside vaults). Inside the block, every cell must be reachable from the door's inner cell. Test both.
  - No shift walls, vaults, burrows, pages or landmarks inside the block or touching it (shift candidates whose 2 × 2 block includes a sealed cell are skipped). Hide spots inside it are allowed.
  - The exit sits on the block's grid-boundary cells (seeded), facing out. `ExitPlacement.sector` stays `sectorOfCell(cell)`.
  - Page 6's hint: `The runners never got past a sealed door in ${spot(door outside cell)}. Behind it the walls stop moving, and somewhere in there is the way out: a great carved door with a dial of six glyphs. With every page in hand, the sealed door will answer you. All six glyphs, in order. Please get out.`

- [ ] **Step 1: Write the failing tests** in `tests/core/sealed.test.ts`:
  - "the block is 20 × 20 in a corner, seeded": for seeds 1..30, `x1 − x0 === 19`, `y1 − y0 === 19`, the block touches two grid edges, and the same seed gives the same block.
  - "the door joins the block's inner cell to a maze cell": `edgeCells(door)` is `{inside, outside}`, `inSealed(inside)` and `!inSealed(outside)`, and `outside` is not in the Yard.
  - "closed, the block is walled off; open, all of it is reachable": with `coreDoorOpen: false`, BFS from `YARD_CENTRE` reaches no block cell and every other non-vault cell; with it true, every block cell too.
  - "nothing placed inside": no shift wall edge, vault, burrow, page or landmark has a block cell; the exit cell is a block cell on the grid boundary.
  - `world.test.ts` "wallsAt honours coreDoorOpen": the door edge is 1 without it and 0 with it, on day 3 at noon.
- [ ] **Step 2: Run them and see them fail** (`npx vitest run tests/core/sealed.test.ts tests/core/world.test.ts`).
- [ ] **Step 3: Implement** `sealed.ts`, the maze generator changes, the exclusions, `wallsAt`'s third argument, `RunState.coreDoorOpen`, the `coreDoor` interaction (prompt `E  Open the sealed door`), Game threading `run.coreDoorOpen` into every `wallsAt` call (Husk paths, collision, map memory), the door mesh (a heavy slab in `VAULT_DOOR_COLOR` with a ring glyph like the vault plaque, sinking like a vault door), and debug **O** (opens it; listed in the debug controls).
- [ ] **Step 4: Run the tests and the green gate.**
- [ ] **Step 5: Commit** `feat: a sealed corner zone behind the core door holds the exit`.

### Task 3: The endless clock

**Files:**
- Modify: `src/config.ts`, `src/core/clock.ts`, `src/core/rules.ts`, `src/core/shiftWalls.ts`, `src/core/vaults.ts`, `src/core/timeline.ts`, `src/core/pages.ts` (vault hints), `src/game/interact.ts` (`canSleep`), `src/game/nightFlow.ts` (rise after wave 1), `src/game/Game.ts`, `src/ui/hud.ts`, `src/ui/menus.ts`/`controls.ts` (copy), `src/ui/debug.ts`
- Delete: `src/game/overtime.ts`, `tests/game/overtime.test.ts`
- Test: `tests/core/clock.test.ts`, `tests/core/shiftWalls.test.ts`, `tests/core/timeline.test.ts`, `tests/core/rules.test.ts`, `tests/game/interact.test.ts`, `tests/game/nightFlow.test.ts`, `tests/ui/hud.test.ts`

**Interfaces:**
- Produces:
  - CONFIG: `DAY: 600`, `DUSK: 60`, `NIGHT: 150`, `DAWN: 15`, `GATE_CLOSE: 15`, `WAVE_TIMES: [0, 75, 135]`, `SHIFT_DURATION: 10`. Removed: `DAYS`, `SHIFT_SECTORS`, `VAULT_NIGHTS`, `HUSKS_PER_NIGHT`.
  - `CONFIG.NIGHTS = { zonesMin: 2, zonesMax: 3, riseAt: 11, sleepAfter: 14 }` — Husks start rising at night t 11 (wave 1 is done at t 10), scream as they rise, and sleep unlocks at t 14.
  - `CONFIG.VAULT_PERIODS = [2, 3]` — vault i opens on every night that is a multiple of `VAULT_PERIODS[i]`.
  - `zonesForNight(seed: number, night: number): number[]` in `src/core/shiftWalls.ts` — sorted zone ids, `zonesMin..zonesMax` of them, from `rngFor(seed, 'zones', night)`; pure, so later phases can read it days ahead.
  - Waves: wave 1 moves every shift wall of tonight's zones; wave 2 moves only `zones[0]`'s, wave 3 only `zones[1]`'s. `shiftedSectors[k]` lists the zones wave k moved. `WAVE_MIN_CHANGE` applies per wave to its movers.
  - `Vault { cell; door; sector; period: number }` (replaces `nights`); `vaultOpensOn(vault: Pick<Vault, 'period'>, night: number): boolean`.
  - `canSleep(tp: TimePoint): boolean` — night and `t >= NIGHTS.sleepAfter` only.
  - Removed from `rules.ts`: `isOvertime`, `caughtEndsRun`. Kept until later tasks: `wakeCycleAfterCaught` (Task 5 replaces catches with reloads) and `husksOnNight` with `HUSKS_PER_NIGHT` (Task 4 replaces the Husk count); `husksOnNight` must stop reading `DAYS`.
  - `planNights(seed, parts, throughNight = 1)`; `shiftSectorCount` goes.
  - `dayLabel(day)` reads `Day N`.
  - Vault hints: page 4 `There is a sealed dead end in ${spot}. Its door opens every second night, between the second and third waves of the dark, and closes again before dawn. A page is waiting inside. I never dared.`; page 5 `A second sealed dead end lies in ${spot}. Its door opens every third night. The last page is in there. Run when the wall starts to grind.`
- Rules: the gates close every dusk and open every dawn, without end. Husks rise from `riseAt`, not at t 0. Waves 2 and 3 still happen when the player sleeps; they are applied under the fade (the clock jump already crosses them).

- [ ] **Step 1: Write the failing tests:**
  - `clock.test.ts` "a night: the big wave at t 0, settling waves at 75 and 135": entering night fires `wave 1` with the phase event; advancing to t 75 fires `wave 2`; there is no `gatesClosing` skip on day 30.
  - `shiftWalls.test.ts` "zonesForNight is 2 or 3 sorted zones, the same for a seed": seeds 1..30, nights 1..20.
  - `shiftWalls.test.ts` "wave 1 moves tonight's zones, waves 2 and 3 one zone each": `shiftedSectors` for night 4 of seed 11 equals `[zones, [zones[0]], [zones[1]]]` (allow `[]` for a fallback).
  - `shiftWalls.test.ts` "planning 40 nights at the full grid takes under 3 s" (Review Focus 1): `performance.now()` around `planThrough(layout, 40)` for seed 5.
  - `rules.test.ts` "vault rota": vault with period 2 opens on nights 2, 4, 40 and not 1, 3; period 3 opens on 3, 6, 39.
  - `interact.test.ts` "sleep only after the scream": `canSleep` false at dusk with the gates shut, false at night t 13.9, true at t 14, true on day 60.
  - `nightFlow.test.ts` "Husks rise after the big wave": `sync` at night t 5 spawns no risers' scream; at t 11 they rise and `takeRisen()` returns their spots.
  - `hud.test.ts`: `dayLabel(12) === 'Day 12'`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, remove overtime (module, toasts, red day chip, every `isOvertime` branch), update every copy that mentions the seventh night or the gates failing, and update the debug "next wave" jump for the new wave times.
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: endless 10-minute days; the big shift at nightfall; sleep after the scream`.

### Task 4: Husks across the whole maze

**Files:**
- Modify: `src/config.ts`, `src/core/placements.ts` (`placeBurrows`), `src/core/pathfind.ts` (`astar` budget), `src/core/husk.ts`, `src/game/nightFlow.ts`, `src/game/scream.ts`, `src/game/Game.ts`, `src/ui/debug.ts`
- Test: `tests/core/placements` cases in `tests/core/world.test.ts`, `tests/core/pathfind.test.ts`, `tests/game/nightFlow.test.ts`, `tests/game/scream.test.ts`

**Interfaces:**
- Produces:
  - `CONFIG.HUSKS = { perZone: 15, minRing: 24, spacing: 8, activeRadius: 28, maxNodes: 4000 }` — 15 burrows per zone (90 in all), at ring ≥ 24, at least 8 cells apart (Chebyshev) within a zone where the zone has room (relax spacing by 1 until it fits, never below 3); a Husk steps only while within `activeRadius` cells (Chebyshev) of the player; A* gives up after `maxNodes` expansions.
  - `placeBurrows(layout: Layout, exitCell: number): number[]` — 90 cells, zone-major; none in the Yard, the sealed block, a vault or the exit cell.
  - `spawnHusks(world: World, night: number): Husk[]` — one Husk per burrow every night.
  - `astar(walls, from, to, maxNodes = CONFIG.HUSKS.maxNodes): number[] | null` — null when the budget runs out.
  - `isActive(h: Pick<Husk, 'x' | 'z'>, px: number, pz: number): boolean` in `src/core/husk.ts`.
  - A Husk that leaves the active radius is frozen where it stands, its mesh hidden; when it comes back into range it resumes in `patrol` with an empty path (a chase does not resume).
  - `CONFIG.SCREAM.maxVoices = 8`: at nightfall only the 8 risers nearest the player scream.
  - `HUSK_POOL = 90 + 2`.
  - Removed: `CONFIG.HUSKS_PER_NIGHT`, `husksOnNight`.

- [ ] **Step 1: Write the failing tests:**
  - "90 burrows, 15 per zone, spaced": seeds 1..10; per zone 15 cells of that zone, pairwise Chebyshev ≥ 3, none excluded.
  - `pathfind.test.ts` "astar gives up after maxNodes and returns null" (Review Focus 4): from a cell outside the Yard to `YARD_CENTRE` with the gates closed, `astar(..., 4000)` returns null; to a reachable cell 6 cells away it returns a path.
  - `nightFlow.test.ts` "only Husks near the player step": with the player at the Yard centre, a Husk 40 cells away keeps its position over 2 s of steps; one 10 cells away moves.
  - `nightFlow.test.ts` "a Husk coming back into range patrols": a Husk set to `chase` while out of range is `patrol` with `path.length === 0` on its first step back in range.
  - `scream.test.ts` "only the nearest maxVoices scream": 20 spots give 8 cues, the 8 nearest the listener.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** The debug overlay draws every Husk; the debug H key still adds one.
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: ninety burrows across the zones; only nearby Husks hunt`.

### Task 5: Three save slots, export and import, and death that reloads

**Files:**
- Modify: `src/core/save.ts`, `src/core/rules.ts`, `src/game/runFlow.ts`, `src/game/Game.ts`, `src/main.ts`, `src/ui/menus.ts` (title slots, pause Export), `src/ui/styles.css`
- Test: `tests/core/save.test.ts`, `tests/game/runFlow.test.ts`, `tests/ui/menus.test.ts`

**Interfaces:**
- Produces:
  - `SLOTS = 3`; keys `shiftwall.save.v2.slot1..3` and `shiftwall.marks.v2.slot1..3`; settings key unchanged. The v1 keys are never written or deleted.
  - `interface SaveData { v: 2; seed: number; cycle: number; pages: boolean[]; caught: number; nightsOutside: number; seen: number[]; pos?: SavedSpot; coreDoorOpen: boolean }` — `cycle` 0 means "the morning of day 1" (the save written at New Game); `seen` is stored run-length encoded.
  - `encodeRuns(a: readonly number[]): number[]` / `decodeRuns(r: readonly number[], length: number): number[] | null` — `[value, count, value, count, …]`.
  - `saveSlot(kv: KV | null, slot: number, data: SaveData, strokes: Stroke[]): boolean`, `loadSlot(kv, slot): SaveData | null`, `loadSlotMarks(kv, slot, seed): Stroke[]`, `clearSlot(kv, slot): void`.
  - `interface SlotSummary { slot: number; day: number; seed: number }`; `slotSummaries(kv): (SlotSummary | null)[]` (length 3).
  - `hasLegacySave(kv): boolean` — true when the v1 save key holds anything.
  - `exportSlot(kv, slot): string | null` → JSON `{ kind: 'shiftwall-save', v: 2, save, marks }`; `importSave(text: string): { save: SaveData; marks: Stroke[] } | null`.
  - `continueTime(cycle)`: cycle 0 → `{ day: 1, phase: 'day', t: 0 }`, else dawn of `cycle` as today.
  - `FlowAction` gains `{ kind: 'reload' }`; `runFlow` for `caught` returns `[{ kind: 'countCaught' }, { kind: 'reload' }]` on every night; `wakeCycleAfterCaught` goes. `GameHooks.onDeath(): void`; `GameOptions.slot: number`.
  - Death: the fade reads `The maze took you.`; then the session loads the slot's save, adds one to its `caught`, writes it back, and starts the run from it.
  - Title screen: one row per slot — filled: `Slot N · Day D` with **Continue**, **New Game** and **Import**; empty: `Slot N · Empty` with **New Game** and **Import**. New Game on a filled slot needs a second tap within 3 s (`Tap again to overwrite`). With a v1 save present, a line reads `A save from an older version of Shiftwall can't be continued.`
  - Pause menu gains **Export save** (downloads `shiftwall-slot${n}-day${d}.json` through an object URL). Import uses a hidden `<input type="file" accept=".json,application/json">`; a refused file shows `That file isn't a Shiftwall save.` under the row.
  - Winning clears the slot, as today.

- [ ] **Step 1: Write the failing tests:**
  - `save.test.ts` "runs round-trip": random arrays with long −1 runs decode to themselves; `decodeRuns` of a wrong total is null.
  - `save.test.ts` "slots are independent": saving slot 2 leaves slots 1 and 3 null; `slotSummaries` reports `{slot: 2, day: cycle + 1, seed}`.
  - `save.test.ts` "importSave refuses wrong kind, wrong version, bad seen and oversize marks" (Review Focus 3): each returns null; a real export round-trips equal.
  - `save.test.ts` "a day-60 save with a fully seen map fits in 200 kB": `exportSlot` length < 200 000.
  - `save.test.ts` "legacy v1 save is noticed, not loaded or removed".
  - `runFlow.test.ts` "a catch reloads": `runFlow({kind:'caught', night: 9}, …)` equals `[{kind:'countCaught'}, {kind:'reload'}]`.
  - `runFlow.test.ts` "a death with only the start save reloads the morning of day 1" (Review Focus 2): `continueTime(0)` is `{ day: 1, phase: 'day', t: 0 }`, and a New Game writes a cycle-0 save to its slot (test the helper Game uses, `startSave(seed)`).
  - `menus.test.ts` "slot row labels": a pure `slotLabel(summary | null, slot)` gives `Slot 2 · Day 14` and `Slot 3 · Empty`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** the save module, the flow action, Game and main.ts wiring, and the title and pause UI.
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: three save slots with export and import; death reloads the last dawn`.

### Task 6: Chunked rendering for 30 m walls

**Files:**
- Create: `src/render/chunks.ts`, `tests/render/chunks.test.ts`
- Modify: `src/render/maze.ts`, `src/render/props.ts` (hide-spot vines, burrows), `src/render/scene.ts` (fog, far plane, shadow frustum, `shakeAmplitude`), `src/render/sky.ts`, `src/game/Game.ts`, `src/game/wallTick.ts`, `src/audio/soundscape.ts` (grind voices from positions), `src/config.ts`
- Test: `tests/render/maze.test.ts`, `tests/render/props.test.ts`, `tests/render/chunks.test.ts`, `tests/game/wallTick.test.ts`

**Interfaces:**
- Produces:
  - `CHUNK = 16` (cells); `chunkCount = Math.ceil(N / CHUNK) ** 2`; `chunkOfCell(c: number): number`; `chunkOfPoint(x: number, z: number): number`.
  - `MazeMeshes`: `fixed`, `boundary`, `ivy`, `grooves` become `THREE.InstancedMesh[]` (one per non-empty chunk, bounding sphere computed); `shift` becomes `{ meshes: THREE.InstancedMesh[]; at: { chunk: number; index: number }[] }` with poses written into instance matrices; `moving: { x: number; z: number }[]` (positions of the pieces that moved in the last `applyPoses`).
  - Hide-spot vines and burrows: instanced per chunk.
  - `CONFIG.FOG_DAY = 110`; the camera far plane is `FOG_DAY + 20`; night fog stays 25.
  - The sun's shadow camera covers at least 60 m around the player, its near/far fit 30 m walls.
- Budget: at noon in the base and at noon in a corridor, `renderer.info.render.calls` ≤ 250 on the High tier.

- [ ] **Step 1: Write the failing tests:**
  - `chunks.test.ts` "every cell has one chunk, chunks tile the grid": chunk ids in `0..chunkCount-1`, a chunk's cells form a 16 × 16 (or edge-clipped) square.
  - `maze.test.ts` "one instance per fixed wall across the chunks": the instance counts summed over `fixed` equal the number of fixed wall edges; each mesh has a bounding sphere.
  - `maze.test.ts` "a shift wall's pose moves its instance": after `applyPoses` mid-wave, the moved wall's instance matrix translation equals the slid centre, and `moving` holds its position.
  - Update `wallTick.test.ts` and the soundscape tests for `moving` as positions.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** Keep every existing visual rule (z-fight nudges, ivy tint by zone, groove texture).
- [ ] **Step 4: Measure** in Chrome (dev server, `?debug=1`, CDP as before) the draw calls at noon in the base and in a corridor; report them in the commit body. Lower the budget's cause if over 250.
- [ ] **Step 5: Green gate, then commit** `perf: draw the maze in 16-cell chunks; walls stand 30 m`.

### Task 7: The base

**Files:**
- Create: `src/core/baseLayout.ts`, `tests/core/baseLayout.test.ts`, `src/render/base.ts`
- Modify: `src/core/placements.ts` (remove `CAMPFIRE`, `YARD_CRATES`; `BEDROLL_ANCHOR` moves), `src/game/collision.ts` (`propBoxes` adds base boxes; bucket props by cell), `src/game/interact.ts` (sleep at the bedroll), `src/game/runFlow.ts` (`continueSpot` default), `src/render/props.ts` (`buildYardProps` replaced), `src/game/Game.ts`
- Delete or rewrite: `tests/core/yardFurniture.test.ts` → folded into `baseLayout.test.ts`

**Interfaces:**
- Produces:
  - `type BaseKind = 'cage' | 'cookhouse' | 'healer' | 'workshop' | 'chartHouse' | 'bellTower' | 'hut' | 'shelter' | 'field' | 'pen' | 'campfire'`.
  - `interface BaseProp { id: string; kind: BaseKind; x: number; z: number; w: number; d: number; turn: 0 | 1; solid: boolean }` — world metres, centred on the base centre (0, 0); `turn` 1 swaps w and d; fields are not solid (walkable), the cage hatch is a low solid rim.
  - `BASE_PROPS: readonly BaseProp[]`: the cage hatch at the centre (3 × 3 m rim); NW quadrant the **forest**; NE the **fields** (four plots) and the **pen**; SE six sleeping **huts** and the player's **shelter**; SW the **cookhouse**, **healer**'s house and **workshop**; the **chartHouse** north of the hatch; the **bellTower** beside the east gate; the **campfire** south of the hatch.
  - `TREES: readonly { x: number; z: number; r: number }[]` — about 180 trees in the forest quadrant, placed once by `rngFor(1, 'trees')` with ≥ 2.5 m between trunks; trunks are solid circles of radius `r`.
  - `BEDROLL_ANCHOR` inside the shelter; `SPAWN = { x: 0, z: 6, yaw: Math.PI }` (south of the hatch, facing it).
  - `buildBase(tex: Textures): THREE.Group` — buildings in code (stone/timber boxes, pitched roofs, the bell tower 14 m with its bell, fences, crop rows, instanced trees).
- Rules (tested): every prop and trunk lies inside the base with a 6 m margin from its walls; no two solid props overlap; nothing solid within 4 m of the two 8 m-wide cross paths (x ≈ 0 and z ≈ 0) or within 6 m of the hatch except the hatch rim; every gate and the bedroll are reachable on foot from `SPAWN` (a 1 m flood fill around the solid boxes and trunks).

- [ ] **Step 1: Write the failing tests** in `tests/core/baseLayout.test.ts` for each rule above, plus "trees are seeded once": two reads of `TREES` are equal and the count is 150..210.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** the layout, its collision (props bucketed per cell so a query checks only nearby boxes), the renderer, the bedroll in the shelter, the spawn point.
- [ ] **Step 4: Green gate**, and a look in Chrome at noon from the spawn and from the bell tower's foot: report anything clipping or floating.
- [ ] **Step 5: Commit** `feat: the base — cage hatch, fields, forest, huts and workshops`.

### Task 8: A map you can zoom and pan

**Files:**
- Modify: `src/ui/pen.ts`, `src/ui/journal.ts`, `src/ui/debug.ts` (its top-down view shows a 60-cell window around the player), `src/ui/styles.css`
- Test: `tests/ui/pen.test.ts`, `tests/ui/debug.test.ts`

**Interfaces:**
- Produces:
  - `interface MapView { cx: number; cy: number; span: number }` (grid units: centre and the width shown).
  - `MAP_SPANS = [40, 80, 155] as const`; the map opens at span 40 centred on the player.
  - `canvasToGrid(px: number, py: number, size: number, view: MapView): { x: number; y: number }` and `gridToCanvas(gx: number, gy: number, size: number, view: MapView): { x: number; y: number }`.
  - `clampView(view: MapView): MapView` — keeps the shown window inside the grid (span 155 is always centred).
  - Controls: mouse wheel or pinch zooms one step; **+** / **−** buttons in the map pane; drag pans when the pen is off; **C** re-centres on the player. With the pen on, drag draws; marks stay in grid units.
  - The map draws only the cells inside the view.

- [ ] **Step 1: Write the failing tests:**
  - `pen.test.ts` "canvasToGrid inverts gridToCanvas at every span and pan" (Review Focus 5).
  - `pen.test.ts` "clampView keeps the window on the grid": a view centred at (2, 2) span 40 clamps to centre (20, 20); span 155 → centre (77.5, 77.5).
  - `debug.test.ts`: the overlay's window helper returns a 60-cell window clamped to the grid.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, and add the new keys to the controls list (`Wheel  Zoom the map`, `C  Centre the map`).
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the journal map zooms and pans over the big maze`.

### Task 9: Copy, a playthrough check and the phase review

**Files:**
- Modify: `README.md`, `src/ui/menus.ts` / `src/ui/controls.ts` (any remaining old copy), `CREDITS.md` (create, empty list for now: "No third-party assets yet.")

- [ ] **Step 1: README** describes the bigger world, zones A–F, the sealed zone, the endless days, death reloading, save slots and export. Remove "There are no asset files" only in Phase 2; keep it for now.
- [ ] **Step 2: Headless playthrough** in Chrome over CDP with `?debug=1`: start a New Game in slot 1; walk out of the base gate; jump to dusk (gates close), night (wave 1 grinds, Husks scream after it), sleep at the bedroll after t 14; reach dawn (save written); get caught (god off) and confirm the reload to that dawn with `caught + 1`; reveal pages, open the core door, reach the exit and win. Record fps and draw calls at noon in the base, noon in a corridor, and at nightfall. Fix anything broken.
- [ ] **Step 3: Green gate**, then commit `docs: README for the bigger world`.
