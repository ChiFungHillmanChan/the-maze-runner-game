# Husk Arena, Plan 2: the arena — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A side game mode, Husk Arena, with three modes (Survive, Hunt and Endless) in a 20×20-cell night maze, built on Plan 1's shared pieces. It first merges hidden behind `?arena=1`; the last task adds the title-screen button.

**Architecture:**
- **`src/arena/`** holds everything new.
- **Pure rules** (layout, modes, cycle, spawns, pickups, gun, records and the round itself) are plain TypeScript, tested in Node.
- **`ArenaRound`** is the round's whole logic. It drives Husks through the narrow `HuskHost` interface, which Plan 1's `HuskField` satisfies.
- **`ArenaGame`** is the counterpart of the story's `Game`. It owns the scene, the `HuskField`, `RunControl`, input, sound and UI, and steps `ArenaRound` once per frame.
- **`main.ts`** runs either a `Game` or an `ArenaGame` through one `SessionRun` interface.

**Tech Stack:** TypeScript 7, three 0.187, Vite 8, Vitest 5 (node).

**Spec:** `docs/superpowers/specs/2026-11-30-husk-arena-design.md`. This plan needs Plan 1 (`2026-11-30-husk-arena-1-shared.md`) merged first.

**Not in this plan:** the story's hunt and breather cycle (spec §10). The spec ships it as its own PR after the title button, so Plan 3 is written once this one has merged. By then it can see what the redesign has changed in the story's Husk scenes.

## Global Constraints

- **Every number below is from the spec.** Keep them in `src/arena/config.ts` (`ARENA`), with no magic numbers elsewhere.
  - Survive: 480 s. One Husk at 0, 60, 120, 180 and 240 s (5 in total).
  - Hunt: waves 1, 2, 3 and 4. The next wave spawns the moment the last one dies.
  - Endless: 3 at 0 s, +1 every 45 s, at most 12 alive.
  - Prep: 120 s.
  - Walls change every 60 s after the prep. The notice comes 10 s before, and the slide takes 10 s (`CONFIG.SHIFT_DURATION`).
  - The cycle is a 40 s hunt then a 20 s breather, from t = 0. Map squares are 5×5 cells.
  - Starting burrows are at least 12 cells from you by path. Later spawns are at least 10 cells by path and out of sight.
  - Pickups: 8 live, each respawning after 20 s, weighted speed 40 / ammo 40 / wall-walk 15 / stun 5. The pocket holds up to 3 of each.
  - Speed lasts 10 s, wall-walk 5 s and stun 10 s.
  - Gun: +10 bullets a pickup, HP 8, 1 damage a hit, 25 m range, at most 2 shots a second (0.5 s between), noise radius `CONFIG.PLAYER.noiseRadius` (14 m).
  - The green glow reaches 15 m.
  - Arena: 20×20 cells at cells (10..29, 10..29). About 15% of the inner walls slide, and each change flips at least 8. About 18 hide spots, on fixed walls only.
- **The round is always night,** with the lantern on F. The fog and sky are the story's night (`skyAt` at a night `TimePoint`).
- **The arena never reads or writes the save slots.** Records go in `huskArena.records.v1` through the session's `KV`.
- **The story's behaviour doesn't change.** Shared hot files get only the small hooks named in each task: `main.ts`, `menus.ts`, `audio.ts`, `touchControls.ts`, `Game.ts` (one `notify` method) and `styles.css` (untouched; the arena has its own CSS file).
- **Lantern & Paper look** for every arena screen: warm dark panels, EB Garamond headings, Figtree UI, the gold accent and no backdrop blur.
- **Weak machines:** at most 12 Husks alive (pool 14 with 2 spare). The glow is sprites (one draw each, depth test off), with no extra render pass.
- **Merging:** until Task 14 the arena is reachable only with `?arena=1`. Every merge deploys, so PRs merge only after their gate and smoke pass, with the owner's go-ahead.
- **Commits:** the repo's `type(scope): what [files]` style, with the session's attribution lines.

## Review Focus

1. **A wall change while hidden or wall-walking.**
   - Hide spots are on fixed walls only, so a hide is never on a moving wall. Test in Task 1.
   - A slide closing on a wall-walker, or on a player standing on the edge, pushes them out to an open side and never traps them. Test in Task 12.
2. **Endless at the cap.** Spawns queue and come out as kills free room. No spawn is lost, and the 13th never appears. Test in Task 3.
3. **A ping while the player is on a square's border, or mid-wall-walk outside the corridors.** The ping square is the square holding the player's cell, and the target cell is always a reachable arena cell. Test in Task 4.
4. **Firing through a closing wall, or at a Husk behind a hide-spot wall.** Shots need a clear line on the logical walls, mid-slide edges counting as closed. Test in Task 7 (a wall between) and Task 9 (a sliding wall's far edge mid-slide).
5. **Pause, settings or tab-away mid-round.** Time stands still, as in the story: no spawns, slides or cycle phases advance. On resume the notices don't fire twice. Test in Task 9's round tests (`step(0)` changes nothing) and the smoke.

---

### Task 1: Arena config and the layout generator

**Files:**
- Create: `src/arena/config.ts` (`export const ARENA = { … } as const`, every value from Global Constraints) and `src/arena/layout.ts`
- Test: `tests/arena/layout.test.ts`

**Interfaces:**
- Produces:

```ts
export interface ArenaLayout {
  seed: number;
  /** The 400 arena cells, row-major from (x0, y0). */
  cells: readonly number[];
  inArena(c: number): boolean;
  /** Base walls of the 155 grid: the carved, braided maze inside, the 80 perimeter edges walled, all else 0. */
  base: Walls;
  /** base without any shift wall's edges: what never moves, the perimeter included. */
  fixed: Walls;
  /** Only the perimeter: what a wall-walker still bumps into. */
  perimeter: Walls;
  shiftWalls: readonly ShiftWall[];   // core/shiftWalls ShiftWall; sector = zone
  hideSpots: readonly HideSpot[];     // ids 0..n-1, on fixed inner walls only
  /** The zone whose stone the round wears (0..SECTORS.length-1). */
  zone: number;
  /** The four corner cells: NW, NE, SW, SE. */
  corners: readonly [number, number, number, number];
}
export function buildArena(seed: number): ArenaLayout;
/** State k's walls (k = 0 at the start): fixed plus each shift wall on edges[state[id]]; `moving` ids close both edges. */
export function arenaWalls(layout: ArenaLayout, state: Uint8Array, moving?: ReadonlySet<number>, into?: Walls): Walls;
/** The state after `prev` for wall change k ≥ 1: flips ≥ ARENA.minFlips walls, every arena cell reachable; else prev. */
export function nextState(layout: ArenaLayout, prev: Uint8Array, k: number): Uint8Array;
export function allArenaReachable(layout: ArenaLayout, walls: Walls): boolean;
```

**Generator:**
- `carve` (Plan 1, Task 7) from a random arena cell, restricted to `inArena`.
- Then a braid: each dead end opens one more wall with probability `ARENA.braid`. **0.5 is my call** under spec §16, the builder's to tune.
- Then the perimeter edges are set to 1.
- Shift walls come from `cornerCandidates(base, cells all in arena)`, shuffled with `rngFor(seed, 'arena-shift')`, taking about `ARENA.shiftShare` of the inner walls with no shared corner edges.
- Hide spots are on faces of fixed inner walls, spread with `rngFor(seed, 'arena-hide')`, at most one per cell.
- The zone comes from `rngFor(seed, 'arena-zone')`.

- [ ] **Step 1: Write the failing tests:**

```ts
test('the arena is 400 cells walled all round, and nothing outside it is a wall but the perimeter', () => { /* … */ });
test('every arena cell is reachable at the start and after 30 changes, for seeds 1..20', () => {
  // let s = zeros; for k in 1..30: s = nextState(L, s, k); expect(allArenaReachable(L, arenaWalls(L, s))).toBe(true)
});
test('each change flips at least 8 walls', () => { /* count ids where s[k] !== s[k-1] (or the fallback kept prev) */ });
test('a moving wall closes both its edges', () => { /* arenaWalls(L, s, new Set([0])): both edges of shiftWalls[0] are 1 */ });
test('hide spots sit on fixed inner walls, one per cell at most, about 18', () => { /* 15..21, perimeter faces allowed only on their inner side */ });
test('same seed, same arena; another seed, another arena', () => { /* … */ });
test('about 15% of the inner walls slide', () => { /* within 10%..20% for seeds 1..20 */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/arena/layout.test.ts`. Expected: FAIL, because the module isn't found.
- [ ] **Step 3: Implement** `config.ts` and `layout.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/arena`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): config and a 20×20 arena generator, with sliding walls that keep every cell reachable [arena/config.ts, arena/layout.ts, tests]`

---

### Task 2: The wall schedule

**Files:**
- Create: `src/arena/walls.ts`
- Test: `tests/arena/walls.test.ts`

**Interfaces:**
- Produces:

```ts
export interface WallSchedule {
  /** Logical walls now: mid-slide walls closed on both edges. Same array object between changes (for setWalls). */
  walls(): Walls;
  /** Seconds to the next change's notice and to the change; changeIndex k of the next. */
  next(): { k: number; inSeconds: number };
  /** The edges the next change opens and closes (for the map). */
  preview(): { opening: readonly number[]; closing: readonly number[] };
  /** For the renderer: each sliding wall's from/to edge index and progress 0..1; [] when none slide. */
  slides(): readonly { id: number; from: 0 | 1; to: 0 | 1; progress: number }[];
  /** Advances to play time t (seconds after the prep, ≥ 0). Returns 'notice' on the step a notice is due,
   *  'change' on the step a slide starts, 'settled' when one ends, else 'none'. */
  advance(t: number): 'none' | 'notice' | 'change' | 'settled';
}
export function wallSchedule(layout: ArenaLayout): WallSchedule;
```

Changes happen at t = 60k (k ≥ 1). The notice comes at 60k − 10, and the slide runs from 60k to 60k + 10. While the clock is in the prep, the walls stay at state 0, and `preview()` shows change 1 (spec §4.1).

- [ ] **Step 1: Write the failing tests:**
  - At t = 49.9 `advance` gives `'none'`, at 50 `'notice'`, at 60 `'change'` and at 70 `'settled'`.
  - `walls()` from 60 to 70 has both edges of every flipping wall closed. After 70, only the new edges.
  - `preview()` equals the diff of states k − 1 and k.
  - `advance` called twice with the same t returns `'none'` the second time.
  - A jump from 55 to 75 in one call returns `'settled'`, and the walls are state 1's.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** States come from `nextState` on demand, cached by k.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): the minute wall schedule, with a 10 s notice and a 10 s slide that holds both edges closed [arena/walls.ts, tests]`

---

### Task 3: The modes' spawn schedules and outcomes

**Files:**
- Create: `src/arena/modes.ts`
- Test: `tests/arena/modes.test.ts`

**Interfaces:**
- Produces:

```ts
export type ArenaMode = 'survive' | 'hunt' | 'endless';
export interface SpawnBook { spawned: number; alive: number; kills: number; wave: number; queued: number; }
export const newBook: () => SpawnBook;
/** How many Husks to bring out on the step from prevT to t (t ≥ 0; the first call has prevT = -1), updating `book`
 *  (queued for Endless at the cap). Hunt reads book.alive: a new wave when it is 0 and waves remain. */
export function spawnsDue(mode: ArenaMode, prevT: number, t: number, book: SpawnBook): number;
export function outcome(mode: ArenaMode, t: number, book: SpawnBook, caught: boolean): 'playing' | 'won' | 'lost';
/** The HUD's goal line: "5:12 left", "Wave 3 · 4/10 down", "6:40 · 7 kills". */
export function goalLine(mode: ArenaMode, t: number, book: SpawnBook): string;
/** "1 Husk spawning now" / "N Husks spawning now" (spec §3, the owner's wording). */
export function spawnNotice(n: number): string;
```

- [ ] **Step 1: Write the failing tests:**

```ts
test('Survive: one at 0, 60, 120, 180 and 240 s, then none; won at 480 s alive', () => { /* walk t in 0.1 s steps */ });
test('Hunt: waves of 1, 2, 3, 4, each the moment the last dies; won on the 10th kill', () => { /* … */ });
test('Endless: 3 at 0, +1 each 45 s, never more than 12 alive; queued ones come as kills free room', () => { /* … */ });
test('a caught player loses in every mode, and Endless is never won', () => { /* … */ });
test('goalLine and spawnNotice read as the spec says', () => {
  expect(spawnNotice(1)).toBe('1 Husk spawning now'); expect(spawnNotice(2)).toBe('2 Husks spawning now');
  expect(goalLine('survive', 168, newBook())).toBe('5:12 left');
});
```

- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): the three modes' spawn schedules, outcomes and goal lines [arena/modes.ts, tests]`

---

### Task 4: The hunt and breather cycle

**Files:**
- Create: `src/arena/cycle.ts`
- Test: `tests/arena/cycle.test.ts`

**Interfaces:**
- Produces:

```ts
export type CyclePhase = 'hunt' | 'breather';
export function cycleAt(t: number): { phase: CyclePhase; left: number; index: number };  // 40 s hunt then 20 s breather from t = 0
/** The 5×5-cell square (0..15) holding cell c of the arena. */
export function squareOf(layout: ArenaLayout, c: number): number;
/** A random arena cell in square q, reachable on `walls` from `from` (falls back to the square's nearest reachable cell). */
export function pingCell(layout: ArenaLayout, walls: Walls, q: number, from: number, rng: Rng): number;
/** The breather's corner for a Husk at cell h: the nearest of the corners outside the player's quarter. */
export function retreatCorner(layout: ArenaLayout, h: number, player: number): number;
/** Applies a phase's orders to the Husks that are out (Task 9 calls it once per phase start, and each step of a
 *  breather for any out Husk not already retreating, stunned, or in a chase a hit began). */
export function orderHunt(h: Husk, target: { x: number; z: number }): void;     // lureHusk unless chase/flush/stunned
export function orderRetreat(h: Husk, corner: { x: number; z: number }, seconds: number): void; // retreatHusk unless stunned
```

- [ ] **Step 1: Write the failing tests:**
  - `cycleAt(0)`, `(39.9)`, `(40)`, `(59.9)` and `(60)` give hunt, hunt, breather, breather and hunt, with `index` 0, 0, 0, 0 and 1.
  - `squareOf` is 0 for the NW cell and 15 for the SE one.
  - A player on the boundary between squares 0 and 1 is in the square of their own cell.
  - `pingCell` returns a cell in the square that is reachable, for 200 draws.
  - `retreatCorner` never returns the corner in the player's quarter.
  - `orderHunt` leaves a chase alone and lures a patrol.
  - `orderRetreat` overrides a chase but leaves a stun.
  - **Spec check:** from each corner cell on seeds 1..10, the path length to the middle squares, times 4 m, divided by `CONFIG.HUSK.investigate`, is under 40 s. This is the owner's reason for 40 s.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): the 40 s hunt and 20 s breather: your square, not your spot, then the corners [arena/cycle.ts, tests]`

---

### Task 5: Spawns

**Files:**
- Create: `src/arena/spawns.ts`
- Test: `tests/arena/spawns.test.ts`

**Interfaces:**
- Produces:

```ts
export function pickStart(layout: ArenaLayout, rng: Rng): number;
/** `n` distinct burrow cells at least ARENA.startGap cells by path from `player`, as spread as the rng allows. */
export function startBurrows(layout: ArenaLayout, walls: Walls, player: number, n: number, rng: Rng): number[];
/** A cell at least ARENA.lateGap by path from the player and out of their sight (no clear line from their eye, or past
 *  CONFIG.HUSK.sightLantern m); the farthest reachable cell when none qualifies. Never a cell a Husk stands in. */
export function lateSpawnCell(layout: ArenaLayout, walls: Walls, player: { x: number; z: number }, taken: readonly number[], rng: Rng): number;
```

- [ ] **Step 1: Write the failing tests.**
  - For seeds 1..20, `startBurrows(…, 3, …)` gives 3 distinct cells, each with a `bfsDistances` distance of 12 or more.
  - `lateSpawnCell` is 10 or more away by path, and `segmentClear` from the player to its centre is false or the distance is over 30 m.
  - With every cell within 10 (a player in a tiny walled pocket), it returns the farthest cell.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): starting burrows 12 cells off, later spawns 10 cells off and out of sight [arena/spawns.ts, tests]`

---

### Task 6: Pickups and the pocket

**Files:**
- Create: `src/arena/pickups.ts`
- Test: `tests/arena/pickups.test.ts`

**Interfaces:**
- Produces:

```ts
export type ItemKind = 'speed' | 'ammo' | 'wallWalk' | 'stun';
export interface Pickup { id: number; kind: ItemKind; cell: number; }
export interface Pocket { speed: number; wallWalk: number; stun: number; }
export function rollKind(rng: Rng): ItemKind;   // 40/40/15/5
/** A corridor cell: exactly two open sides, opposite each other, on `walls`. */
export function isCorridor(walls: Walls, c: number): boolean;
export class PickupField {
  readonly live: Pickup[];
  constructor(layout: ArenaLayout, walls: Walls, rng: Rng);   // places ARENA.pickups.live
  /** Takes what the player walks over (within 0.8 m of a pickup's cell centre): ammo always; speed, wall-walk, stun
   *  into the pocket unless it holds 3 of that kind already (then it stays on the floor). Respawns each taken one
   *  ARENA.pickups.respawn s later in a corridor cell on the walls then, no pickup or player within 3 cells. */
  step(dt: number, player: { x: number; z: number }, walls: Walls, pocket: Pocket): ItemKind | null;
}
```

The 0.8 m reach and the 3-cell respawn gap are my calls, not the spec's.

- [ ] **Step 1: Write the failing tests:**
  - Over 100,000 rolls, the shares are 40/40/15/5 ± 1%.
  - 8 are live at the start, all on corridor cells.
  - Walking over ammo returns `'ammo'`.
  - A full pocket leaves the speed item where it lies.
  - A taken pickup comes back after 20 s, not 19.9, in a corridor cell more than 3 cells from the player.
  - No two pickups ever share a cell.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): pickups in the middle of the road, 40/40/15/5, and a pocket of 3 each [arena/pickups.ts, tests]`

---

### Task 7: The gun

**Files:**
- Create: `src/arena/gun.ts`
- Test: `tests/arena/gun.test.ts`

**Interfaces:**
- Produces:

```ts
export interface Gun { bullets: number; cooldown: number; }   // has the gun once bullets were ever given: track `owned`
export const newGun: () => Gun & { owned: boolean };
/** The nearest target the aim line from (px, pz) along `yaw` passes within ARENA.gun.hitRadius (0.5 m, my call) of,
 *  within ARENA.gun.range, with a clear line on `walls` (segmentClear); null for a miss. Pitch is ignored (2D). */
export function traceShot(px: number, pz: number, yaw: number, targets: readonly { id: number; x: number; z: number }[], walls: Walls): number | null;
/** A click: fires when owned, bullets > 0 and cooldown ≤ 0 (then bullets −1, cooldown = ARENA.gun.interval). */
export function tryFire(g: Gun & { owned: boolean }): boolean;
export function coolGun(g: Gun, dt: number): void;
```

- [ ] **Step 1: Write the failing tests:**
  - A Husk 20 m straight ahead is hit. The same at 26 m misses.
  - A wall between them misses.
  - Of two Husks on the line, the nearer is hit.
  - A Husk 0.6 m off the line misses.
  - Two clicks 0.4 s apart fire once, and 0.5 s apart fire twice.
  - With no bullets it never fires.
  - Eight hits on one id take its HP from 8 to 0. The HP is kept by the round, so this test lives in Task 9.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): the gun: a line-of-sight shot to 25 m, 2 a second [arena/gun.ts, tests]`

---

### Task 8: Records

**Files:**
- Create: `src/arena/records.ts`
- Test: `tests/arena/records.test.ts`

**Interfaces:**
- Consumes: `KV` from `src/core/save.ts`.
- Produces:

```ts
export const RECORDS_KEY = 'huskArena.records.v1';
export interface ArenaRecords {
  survive: { wins: number; mostKills: number };
  hunt: { fastest: number | null };
  endless: { longest: number; mostKills: number };
}
export interface ArenaResult { mode: ArenaMode; won: boolean; seconds: number; kills: number; }
export function loadRecords(kv: KV | null): ArenaRecords;           // a missing, unreadable or wrong-shaped value → zeros
export function recordResult(kv: KV | null, r: ArenaResult): { records: ArenaRecords; newRecord: boolean; stored: boolean };
```

- [ ] **Step 1: Write the failing tests.**
  - A round trip through a fake `KV`.
  - A Survive win adds 1 to `wins` and raises `mostKills` only when beaten. A Survive loss records nothing.
  - A faster Hunt clear replaces the time and sets `newRecord`. A Hunt loss records nothing.
  - Endless raises `longest` and `mostKills` separately.
  - Garbage JSON loads as zeros.
  - A null `KV` returns `stored: false` and doesn't throw.
  - **No other key is ever written.** The fake `KV` records the keys it sees, and save slots are never among them.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): local records per mode under their own key, never a save slot [arena/records.ts, tests]`

---

### Task 9: `ArenaRound`, the whole round's logic

**Files:**
- Create: `src/arena/round.ts`
- Test: `tests/arena/round.test.ts` (with a fake `HuskHost` over plain `Husk` objects)

**Interfaces:**
- Consumes: Tasks 1–8, and from Plan 1 `hitHusk`, `stunHusk`, `newHusk` and `PlayerState.boost`.
- Produces:

```ts
export interface HuskHost {            // HuskField satisfies this structurally
  readonly husks: readonly Husk[];
  isOut(h: Husk): boolean;
  spawn(h: Husk, scream?: boolean): boolean;
  sink(id: number): void;
}
export interface RoundView { x: number; z: number; yaw: number; hidden: boolean; }
export type Notice = string;   // "Maze changing", "They know where you are", "They're pulling back",
                               // "N Husks spawning now", "Husk down (k/10)" (Hunt) / "Husk down" (other modes)
export interface RoundStep {
  notices: Notice[];
  /** Husks whose hit began a spot hold this step: the caller plays a scream at each. */
  hitScreams: { x: number; z: number }[];
  picked: ItemKind | null;
  shot: { hit: number | null } | null;
  killed: number[];
  ping: boolean;                       // a hunt began (the soft ping tone)
  wallsChanged: boolean;               // walls() is a new state: call HuskField.setWalls
}
export class ArenaRound {
  readonly mode: ArenaMode; readonly layout: ArenaLayout;
  readonly book: SpawnBook; readonly pocket: Pocket; readonly gun: Gun & { owned: boolean };
  readonly pickups: PickupField;
  readonly start: number;              // the player's start cell
  readonly burrows: readonly number[]; // the starting Husks' cells, shown in the prep
  status: 'prep' | 'playing' | 'won' | 'lost';
  prepLeft: number; t: number;         // t: play seconds after the prep
  wallWalkLeft: number;
  constructor(mode: ArenaMode, seed: number, host: HuskHost);
  startNow(): void;                    // ends the prep
  /** One step: the prep or the clock, walls, the cycle's orders, spawns, pickups, effects, the gun's cooldown. */
  step(dt: number, v: RoundView, fire: boolean, item: 0 | 1 | 2 | 3, player: PlayerState): RoundStep;
  caught(): void;                      // the host reported 'caught': status 'lost'
  walls(): Walls; wallSchedule(): WallSchedule; cycle(): ReturnType<typeof cycleAt>;
  /** The box source's walls: perimeter only while wall-walking, else walls(). */
  moveWalls(): Walls;
  result(): ArenaResult;
}
```

**Rules inside `step`:**
- With `dt = 0` nothing changes, and no notice repeats.
- **Prep:** `prepLeft` counts down. The walls are state 0, and pickups work. At 0, or on `startNow`, `status` becomes `'playing'` with t = 0, and the initial Husks spawn at `burrows` with `scream = true`.
- **Items:**
  - Key 1 uses a Speed: `player.boost = 10`.
  - Key 2 uses a Wall-walk: `wallWalkLeft = 5`.
  - Key 3 uses a Stun: `stunHusk` on every out Husk for 10 s.
  - An empty pocket slot does nothing.
- **Fire:** `tryFire` then `traceShot` against the out Husks on `walls()`.
  - **A hit:** HP − 1, then `hitHusk(h, v.x, v.z)`. When that returns true, add the spot to `hitScreams` and the id to `provoked`.
  - **HP 0:** `host.sink(id)`, a kill.
  - **Noise:** every patrolling, investigating or searching out Husk within 14 m gets `lureHusk` to the player's spot, unless it's a breather.
- **Cycle:**
  - At each hunt's start, `ping` is true, with notice "They know where you are". The square is taken once, and each out Husk gets `orderHunt` to a `pingCell` in it.
  - At each breather's start, the notice is "They're pulling back", and each out Husk gets `orderRetreat` to its `retreatCorner` for the breather's seconds left.
  - During a breather, every out Husk not retreating, not stunned and not in a provoked chase is sent to retreat too. That covers late risers and stuns that end.
  - `provoked` drops an id when its Husk leaves `'chase'`.
- **Walls:** the notice "Maze changing", `wallsChanged` on a change and on its settle, and `wallWalkLeft` counting down.
- **Spawns:** `spawnsDue`, then `lateSpawnCell` per Husk, with notice `spawnNotice(n)`. A refused `host.spawn` leaves the spawn queued, so it isn't lost.
- **Outcome:** `outcome(...)` sets `won`. `caught()` sets `lost`.

- [ ] **Step 1: Write the failing tests:**

```ts
test('the prep: 120 s, walls still, no Husks; Start now begins the round with the starting Husks rising', () => { /* … */ });
test('a hunt pings the player\'s square at 0, 60, 120 s; a breather sends every out Husk to a corner outside their quarter', () => { /* … */ });
test('a breather overrides a chase; a hit during a breather makes that Husk chase, and it is not sent back while it does', () => { /* … */ });
test('eight hits kill a Husk; Hunt counts it, and the next wave spawns the moment the last dies', () => { /* … */ });
test('a shot alerts patrolling Husks within 14 m, not those past it, and none in a breather', () => { /* … */ });
test('items: 1 boosts 10 s, 2 wall-walks 5 s (moveWalls is the perimeter only), 3 stuns every out Husk 10 s', () => { /* … */ });
test('a stunned Husk hit by a shot learns where you fired, and chases you there when the stun ends', () => { /* … */ });
test('the pool full: a spawn waits and comes on a later step', () => { /* fake host refuses spawn once */ });
test('step(0) changes nothing and repeats no notice', () => { /* … */ });
test('a shot across a sliding wall\'s far edge mid-slide misses (both edges count as closed)', () => { /* … */ });
test('Survive is won at 480 s, Hunt at 10 kills; caught() loses; result() reports seconds and kills', () => { /* … */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/arena/round.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** HP is a `Map<number, number>` keyed by Husk id, set to `ARENA.gun.hp` on spawn. Husk ids count up from 0 for the round.
- [ ] **Step 4: Run** `npx vitest run tests/arena`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): ArenaRound, the round's logic: prep, walls, the cycle's orders, spawns, items, the gun, the outcome [arena/round.ts, tests]`

---

### Task 10: The arena's scene

**Files:**
- Create: `src/arena/render/arenaScene.ts`, `src/arena/render/pickupProps.ts` and `src/arena/render/glow.ts`
- Test: `tests/arena/render.test.ts` (node, real three, as `tests/render/maze.test.ts` does)

**Interfaces:**
- Consumes: Plan 1's `buildWallKit`, plus `buildHideSpots`, `buildBurrows`, `buildHideVeil` and `makeTextures`.
- Produces:

```ts
export interface ArenaView {
  root: THREE.Group; veil: THREE.Mesh; kit: WallKit;
  /** Poses the sliding walls (WallSchedule.slides()): each at lerp(edgeCenter(edges[from]), edgeCenter(edges[to]), progress). */
  poseWalls(slides: ReturnType<WallSchedule['slides']>): void;
  /** Shows the live pickups (bobbing; each kind its colour and shape), hides taken ones. */
  syncPickups(live: readonly Pickup[], seconds: number): void;
  /** One green sprite per Husk within ARENA.glow.range m of (x, z), drawn through walls, brighter nearer; ≤ 12. */
  syncGlow(husks: readonly Husk[], x: number, z: number): void;
  /** The burrow mounds of the prep; hidden once the round starts. */
  showBurrows(on: boolean): void;
  dispose(): void;
}
export function buildArenaView(layout: ArenaLayout, burrows: readonly number[], tex: Textures): ArenaView;
export function arenaWallSource(layout: ArenaLayout): WallKitSource;  // fixed (perimeter in it), boundarySides [], zone
```

- **Gun:** in `src/arena/render/gunModel.ts`, `buildGun(): { root: THREE.Group; flash(): void; update(dt: number): void }`. It's a simple low-poly pistol on the camera, shown once `owned`. The muzzle flash is a 0.06 s point light and sprite.
- **Item looks** (my calls):
  - speed: an amber chevron
  - ammo: a brass box
  - wall-walk: a pale blue ring
  - stun: a violet star
  - each a 0.35 m object at 1 m height, bobbing ±0.08 m and slowly turning
- **Glow:** a `SpriteMaterial` with `depthTest: false`, `depthWrite: false`, green `#6dff8a`, and opacity `1 − d / 15`.

- [ ] **Step 1: Write the failing tests:**
  - The view builds for seeds 1, 2 and 3 with no throw.
  - Its wall instances lie within the arena's box.
  - `poseWalls` at progress 0.5 puts a wall halfway.
  - `syncGlow` shows a sprite for each Husk within 15 m and none past it, with no more than 12.
  - `syncPickups` shows exactly the live ones.
  - `dispose` frees every geometry it made (count with `renderer.info` on the fake renderer in `tests/render/fakeRenderer.ts`).
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): the arena's scene: its walls through the wall kit, pickups, the green glow through walls, the gun [arena/render/*, tests]`

---

### Task 11: The arena's screens and HUD

**Files:**
- Create in `src/arena/ui/`:
  - `arena.css`
  - `modeScreen.ts`
  - `hud.ts`
  - `map.ts`
  - `results.ts`
  - `arenaUi.ts`, which implements Plan 1's `ControlUi`
- Modify:
  - `src/ui/menus.ts`. `PauseActions` gets an optional `restart()`. With it, the pause menu shows **Restart** in place of **Export save**.
  - `src/ui/touchControls.ts`. An `arena` option shows a **Fire** button and three pocket buttons (1, 2, 3) that feed `TouchFrame.fire` and `TouchFrame.item`. With the option off, the touch layer is unchanged.
- Test: `tests/arena/ui.test.ts` (pure parts: the map's drawing commands on a fake 2D context, and the HUD's text)

**Interfaces:**
- Produces:

```ts
export class ArenaModeScreen { constructor(root: HTMLElement, a: { play(mode: ArenaMode): void; back(): void; records(): ArenaRecords }); show(): void; hide(): void; }
export class ArenaHud {
  constructor(root: HTMLElement);
  update(s: { goal: string; cycle: { phase: CyclePhase; left: number }; nextChange: number; bullets: number | null;
              pocket: Pocket; prepLeft: number | null; hidden: boolean }): void;
  notice(text: Notice): void;           // centre-top, 2.5 s, queued
  hitMarker(): void;
  onStartNow: () => void;               // the prep panel's button
}
/** Draws the arena map: fixed and current walls, the next change's opening (green) and closing (red) edges, the player,
 *  and in the prep the starting burrows. Never Husks or pickups. */
export function drawArenaMap(g: CanvasRenderingContext2D, size: number, layout: ArenaLayout, walls: Walls,
  preview: { opening: readonly number[]; closing: readonly number[] }, player: { x: number; z: number; yaw: number },
  burrows: readonly number[] | null): void;
export class ArenaResults { constructor(root: HTMLElement, a: { retry(): void; modes(): void; title(): void }); show(r: ArenaResult, rec: ArenaRecords, newRecord: boolean): void; hide(): void; }
export class ArenaUi implements ControlUi { /* the mini map (drawArenaMap at 160 px), the full map on M, the HUD */ }
```

**Copy** (from the spec):
- the button: "Husk Arena"
- the modes: "Survive", "Hunt", "Endless"
- the goals: "Stay alive for 8 minutes.", "Kill all 10 Husks.", "Last as long as you can."
- the prep button: "Start now"
- the results buttons: "Retry", "Modes", "Title"

- [ ] **Step 1: Write the failing tests:**
  - `drawArenaMap` strokes every fixed wall and every current shift edge, green for `opening` and red for `closing`.
  - It draws burrows only when given them.
  - It never takes a Husk or a pickup: its signature has no such parameter, so check with a type-level test.
  - The HUD shows "Hunt 0:23" style cycle text, `"—"` for bullets before the gun, and "×n" for each pocket slot.
  - The pause menu with `restart` has Restart and no Export save. Without it, it has Export save as today.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** in the Lantern & Paper style. Read `docs/superpowers/specs/2026-11-29-uiux-lantern-paper-design.md` for the tokens. Use the same CSS custom properties as `src/ui/styles.css`, read but not edited.
- [ ] **Step 4: Run** `npx vitest run tests/arena tests/ui`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): the mode screen, HUD, map, results and touch buttons, in Lantern & Paper [arena/ui/*, menus.ts, touchControls.ts, tests]`

---

### Task 12: `ArenaGame`, and new sounds

**Files:**
- Create: `src/arena/ArenaGame.ts`
- Modify: `src/audio/audio.ts`. Add three one-shots in the style of `pickup()` and `huskClick()`:
  - `shot()`: a short, dry crack
  - `hit(pos: SoundPos)`: a dull thunk
  - `ping()`: a soft low tone
- Test: `tests/arena/arenaGame.test.ts`, which builds an `ArenaGame` with the fake renderer from `tests/render/fakeRenderer.ts` and steps it with a scripted input. Also `tests/audio/audio.test.ts` for the three sounds, building and freeing their nodes as the other one-shots' tests do.

**Interfaces:**
- Consumes: Tasks 1–11, Plan 1's `HuskField`, `RunControl` and `ControlUi`, `stepPlayer`, `staticBoxSource`, `Soundscape`, `heartbeatBpm`, `screamPlan` and `spotScreams`.
- Produces:

```ts
export interface SessionRun {       // also implemented by Game (Task 13)
  readonly view: SceneKit;
  start(): void; requestLock(): void; setUpright(up: boolean): void; setTouch(on: boolean): void;
  notify(text: string): void; dispose(): void;
}
export interface ArenaOptions {
  uiRoot: HTMLElement; renderer: WebGLRenderer; audio: AudioEngine; mode: ArenaMode; seed: number;
  kv: KV | null; settings: Settings; touch: boolean; graphics: GraphicsController;
  hooks: { menuOpen(): boolean; onPause(reason: PauseReason | null): void; onEnd(r: ArenaResult, rec: ArenaRecords, newRecord: boolean): void };
}
export class ArenaGame implements SessionRun { constructor(o: ArenaOptions); }
```

**A frame:**
1. `RunControl.checkPause()`, and `clampDt` from `Game.ts`.
2. Poll the input. F calls `field.switchLantern()`, M toggles the full map, and C crouches through `stepPlayer`.
3. **The player's step:** `stepPlayer` with `staticBoxSource(round.moveWalls())`. While hidden, no move, as `Game` does.
4. **The use key:** E hides at a hide spot within reach (`findInteraction`'s hide rule, or the nearest hide spot within 1.5 m facing it), or steps out.
5. `round.step(...)`.
6. On `wallsChanged`, `field.setWalls(round.walls())`.
7. **The Husks:**
   - `field.step(...)`. On `'caught'`, `round.caught()`.
   - Screams from `field.takeRisen()` and `takeSpotted()`, and from `RoundStep.hitScreams`.
8. **Sound:**
   - `Soundscape.update`, with no vaults and a fixed night `TimePoint`. The movers are the sliding walls.
   - `audio.heartbeat(heartbeatBpm(nearest))`.
   - One-shots for shot, hit, pickup and ping.
9. **The draw:**
   - `applySky(skyAt(NIGHT))`
   - `view.poseWalls`, `syncPickups`, `syncGlow` and `field.animate`
   - `setLantern`, then `placeEye` and `draw`
10. The HUD and the maps.
11. **On won or lost:** stop the sounds, free the lock, `recordResult`, then `hooks.onEnd`.

**Debug keys** (only with `?debug=1`):
- **P:** start now
- **] and [:** play time ±30 s, to test changes and spawns
- **I:** +1 of each item and +10 bullets
- **G:** god mode (`field.god`)
- **K:** kill the nearest Husk

- [ ] **Step 1: Write the failing tests:**
  - A built game steps 120 s of prep with no input and starts.
  - A scripted walk over an ammo pickup gives 10 bullets.
  - A scripted fire at a Husk placed 10 m ahead reduces its HP.
  - `dispose()` frees the scene and leaves no listener on the document. Count `addEventListener` and `removeEventListener` calls on a fake document.
  - **Review Focus 1:**
    - A wall-walk that ends with the player inside a wall leaves them in an open arena cell on the next step.
    - A slide closing on the edge the player stands on pushes them clear, never into a closed cell and never out of the arena.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** `ArenaGame` and the three sounds.
- [ ] **Step 4: Run** `npx vitest run tests/arena tests/audio` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(arena): ArenaGame runs a round: the player, the Husks, the round's rules, the scene, the sound and the HUD; shot, hit and ping sounds [ArenaGame.ts, audio.ts, tests]`

---

### Task 13: Wire it into the session behind `?arena=1`

**Files:**
- Modify:
  - `src/main.ts`:
    - `let run: SessionRun | null` alongside `game`. The shared paths (pause resume, the rotate gate, `setTouch`, `notify`, `closeRun`, `graphics.attach`) use `run`, and the story-only paths (export save, death reload) use `game`.
    - `startArena(mode)`, shaped like `startRun`.
    - The arena's pause actions include `restart`.
    - The title gets the Husk Arena button only when `new URLSearchParams(location.search).has('arena')`.
  - `src/ui/menus.ts`. `TitleActions` gets an optional `arena?: () => void`. When present, the title shows a "Husk Arena" button under the slots.
  - `src/game/Game.ts`. Add `notify(text: string): void { this.ui.notify(text); }` so `Game` satisfies `SessionRun`.
- Test: `tests/ui/menus.test.ts`. The title shows the button only with `arena`. Also `npm run typecheck`.

- [ ] **Step 1: Write the failing test** for the title button.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build`. Expected: PASS.
- [ ] **Step 5: Browser smoke.** Use a throwaway Chrome profile, never save slots 1 or 2, a free port (not 5332), and `?arena=1&debug=1`. Check:
  - **Each mode to its end:** Survive (with ] to jump), Hunt (with K, and by shooting) and Endless (to a death).
  - **The round's features:**
    - each pocket item
    - a hide while seen (torn open, a 1 s head start) and while unseen (walked past)
    - a wall change with its preview on the map
    - the ping and pull-back notices
    - the green glow through a wall
    - the heartbeat
  - **Records:** they persist across a reload, and slots 1–3 are untouched (compare `localStorage` before and after).
  - **Pause:** Esc gives Resume, Restart, Settings and Quit to title.
  - **Story regression:** a story New Game in slot 3 still plays its first night.
  - **Performance:** Endless at 12 Husks on the Low preset, with the frame time compared to the story's night on the same machine. Skip it, and say so, while the owner is gaming.
  - **Screenshots** for the owner: the title button, the mode screen, the prep map, the HUD, a pickup, the glow and the results.
- [ ] **Step 6: Commit** `feat(arena): the session runs a Game or an ArenaGame (SessionRun); the Husk Arena opens from the title with ?arena=1 [main.ts, menus.ts, Game.ts, tests]`
- [ ] **Step 7: PR** to `main`: "Husk Arena (hidden behind ?arena=1)". The body has the smoke results and screenshots, and ends with the attribution line. Wait for CI. **Merge only with the owner's go-ahead.**

---

### Task 14: The title button for everyone

**Files:**
- Modify: `src/main.ts`. Always pass `arena` to the title, and drop the `?arena=1` check.
- Test: `tests/ui/menus.test.ts` (unchanged). Smoke the title on desktop and on a touch-mode page (`?touch=1`).

- [ ] **Step 1: Make the change.** Run `npm run typecheck && npm test && npm run build`. Expected: PASS.
- [ ] **Step 2: Smoke.** The button shows on the title without `?arena`, opens the mode screen and starts a round. Back returns to the title, and the save slots are as they were.
- [ ] **Step 3: Commit and PR** `feat(arena): the Husk Arena button on the title for everyone [main.ts]`. **Merge only with the owner's go-ahead.**
