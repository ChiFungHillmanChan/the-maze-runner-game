# Husk Arena, Plan 1: shared pieces and the 2 s give-up — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pull the pieces the Husk Arena needs out of the story's code, so both use one copy, and change the Husk's give-up after losing sight from 1.5 s to 2 s. Nothing else about the story changes.

**Architecture:**
- **Husk AI:** `core/husk.ts` gains three entry points the arena drives (pull back, hit and stun) and a new mode, `retreat`.
- **`HuskField`:** the clock-free half of `NightFlow` becomes `HuskField` (the Husks, their figures, hiding, air and the lantern). `NightFlow` extends it and keeps the night schedule and the story hooks, so its public API is unchanged.
- **Small shared changes:**
  - the player gets a speed boost
  - input gets fire and item keys
  - `RunControl` takes a narrow UI interface
  - the maze renderer's generic wall building becomes `buildWallKit`, which the story's `buildMazeMeshes` calls
  - the maze generator's `carve` and the shift-wall corner rule are exported
- **Not extracted:** the frame loop.
  - `Game.frame` is shaped by the story (clock, run systems, music, cutscenes).
  - The arena's own loop (Plan 2, Task 12) reuses its parts instead: `RunControl`, `clampDt`, `viewHeld` and the graphics controller.
  - Spec §12 lists the loop as a shared piece, but §16 leaves the exact cuts to the builder. This is that call.

**Tech Stack:** TypeScript 7, three 0.187, Vite 8, Vitest 5 (node environment).

**Spec:** `docs/superpowers/specs/2026-11-30-husk-arena-design.md` (§5, §12, §13). Plan 2 (`2026-11-30-husk-arena-2-arena.md`) builds the arena on this one.

## Global Constraints

- **The story must play the same after every task.** The only behaviour change is `CONFIG.HUSK.loseSight` going from 1.5 to 2.0 (spec §5.1).
- **The scream stays `CONFIG.HUSK.spotHold` = 1.2 s.** A Husk that loses sight during its scream still runs to where it last saw you (spec §5.1, the owner's choice).
- **Existing tests pass unchanged,** except those that pin `loseSight`'s value or count its 1.5 s (Task 1 updates them).
- **This lands as its own PR to `main`,** from branch `feat/husk-arena`. Every merge deploys to players, so it merges only after the gate and the story smoke in Task 8 pass, with the owner's go-ahead.
- **Never commit local paths, usernames or secrets.**
- **Commit messages** follow the repo's style: `type(scope): what changed [files]`. End each with the attribution lines from the session.
- **Code comments** follow the repo's voice: plain sentences saying what is true, not what changed.

## Review Focus

1. **A wall that closes on a retreating Husk.** `leaveClosedWall` must still apply, and the Husk keeps walking toward its corner from its cell centre. Test it in Task 1.
2. **Hitting a Husk in its spot hold or in a flush** must not restart the scream or drop the flush's target spot. Test it in Task 1.
3. **`NightFlow`'s night behaviour after the split:**
   - spawn at `riseAt`
   - dawn sink
   - the gates-held catch rule
   - the debug G god mode

   `tests/game/nightFlow.test.ts` must pass untouched. Task 2 adds a gates-held test if none pins it.
4. **A boosted player who crouches or is winded** still moves at sprint speed, and the boost runs out on time even when standing still. Test it in Task 3.
5. **Story walls after the renderer split:** instance counts, chunk positions and ivy draws must match today's. `tests/render/maze.test.ts` and `tests/render/maze/*` must pass untouched. Task 6 adds a draw-for-draw equality test on a fixed seed.

---

### Task 1: The Husk's new entry points and the 2 s give-up

**Files:**
- Modify: `src/config.ts:105` (`loseSight: 2.0`). Add `retreat` to the `HUSK` block's doc where the speeds are listed.
- Modify: `src/core/husk.ts`. Add `'retreat'` to `HuskMode`. Add `retreatHusk`, `hitHusk` and `stunHusk`, a `retreat` case in `stepHusk`, and a `retreat` mode function.
- Modify: `src/ui/debug.ts:80-81` (`MODE_COLOR.retreat`).
- Modify: `src/render/husk/pure/motionFor.ts:68-76` (`STATE_FOR.retreat = 'investigate'`, a walking gait).
- Test: `tests/core/husk.test.ts`. Update the 1.5 s tests at about line 336 to read `CONFIG.HUSK.loseSight`, and rename the test title to "… for loseSight (2 s) …".
- Test: `tests/render/huskMotionFor.test.ts`, if it enumerates every mode.

**Interfaces:**
- Produces, for Plan 2's round and Task 2:
  - `retreatHusk(h: Husk, x: number, z: number, seconds: number): void`
  - `hitHusk(h: Husk, fromX: number, fromZ: number): boolean`. It returns true when the hit started a new spot hold, meaning the caller plays a scream.
  - `stunHusk(h: Husk, seconds: number): void`
  - `HuskMode` now includes `'retreat'`.

**What the three entry points do:**
- `retreatHusk` sets `mode = 'retreat'`, `timer = seconds` and the goal point (store it in `h.lure`).
  - It walks there at `CONFIG.HUSK.investigate`, blind to the player: it calls no `canSee`, and it ignores noise and `justHid`.
  - It overrides any mode, a chase included.
  - At the goal it stands. When the timer runs out, it calls `startPatrol`.
  - It still returns `'caught'` when the player is within `catchDist` and not hidden.
- `hitHusk`:
  - **`stunned`:** it only moves `lastSeen` to the shot's origin and returns false.
  - **`chase`,** in its hold or not: it moves `lastSeen` to the origin, sets `unseen = 0` and returns false. A hold keeps its remaining time.
  - **`flush`:** it returns false and changes nothing, since a flush already knows where the player is.
  - **Any other mode,** `retreat` included: it calls `setLastSeen(origin)` and `startChase(h, H.spotHold)`, and returns true.
- `stunHusk` sets `mode = 'stunned'`, `timer = seconds` and `path.length = 0`. Today's `stunned` step chases when the timer ends.

- [ ] **Step 1: Write the failing tests** in `tests/core/husk.test.ts`:

```ts
test('a Husk gives up a chase after 2 s out of sight', () => {
  expect(CONFIG.HUSK.loseSight).toBe(2);
});
test('retreat walks to its point blind, overriding a chase, then patrols', () => {
  const h = newHusk(0, at(0, 0)); h.heading = 0;
  stepHusk(h, pv({ z: -6 }), env(), 0.1); expect(h.mode).toBe('chase');
  retreatHusk(h, 0, 40, 20);
  expect(h.mode).toBe('retreat');
  for (let i = 0; i < 10; i++) stepHusk(h, pv({ z: -6 }), env(), 0.1); // in plain sight, 6 m off
  expect(h.mode).toBe('retreat');
  expect(h.z).toBeGreaterThan(0); // walked away from the player toward (0, 40)
  const speed = h.z / 1.0; expect(speed).toBeCloseTo(CONFIG.HUSK.investigate, 1);
  for (let i = 0; i < 200; i++) stepHusk(h, pv({ z: -60 }), env(), 0.1);
  expect(h.mode).toBe('patrol');
});
test('a retreating Husk still catches a player who walks into it', () => {
  const h = newHusk(0, at(0, 0)); retreatHusk(h, 0, 40, 20);
  expect(stepHusk(h, pv({ x: 0, z: 0.5 }), env(), 0.1)).toBe('caught');
});
test('a wall closing on a retreating Husk sends it to its cell centre, then on to its point', () => { /* close the edge it straddles; assert one step of no movement, then progress toward the goal */ });
test('hitHusk: a patrol screams and chases toward the shot; a chase only learns where; a flush and a stun keep their course', () => {
  const p = newHusk(0, at(0, 0)); expect(hitHusk(p, 10, 0)).toBe(true);
  expect(p.mode).toBe('chase'); expect(p.hold).toBeCloseTo(CONFIG.HUSK.spotHold); expect(p.lastSeen).toEqual({ x: 10, z: 0 });
  const c = newHusk(1, at(0, 0)); c.heading = 0; stepHusk(c, pv({ z: -6 }), env(), 0.1); const hold = c.hold;
  expect(hitHusk(c, 3, 3)).toBe(false); expect(c.hold).toBe(hold); expect(c.lastSeen).toEqual({ x: 3, z: 3 });
  const s = newHusk(2, at(0, 0)); stunHusk(s, 10); expect(hitHusk(s, 5, 5)).toBe(false);
  expect(s.mode).toBe('stunned'); expect(s.lastSeen).toEqual({ x: 5, z: 5 });
  const r = newHusk(3, at(0, 0)); retreatHusk(r, 0, 40, 20); expect(hitHusk(r, 1, 1)).toBe(true); expect(r.mode).toBe('chase');
  // a flush keeps its spot and its course: drive one into 'flush' (seen hiding), hit it, and it is still flushing that spot
});
test('stunHusk holds a Husk still for its seconds, then it chases', () => {
  const h = newHusk(0, at(0, 0)); stunHusk(h, 10);
  for (let i = 0; i < 99; i++) stepHusk(h, pv({ z: -6 }), env(), 0.1);
  expect(h.mode).toBe('stunned'); expect([h.x, h.z]).toEqual([0, 0]);
  stepHusk(h, pv({ z: -6 }), env(), 0.2); expect(h.mode).toBe('chase');
});
```

The wall-closing test's body is the implementer's. Use the file's `envOn` helper and a walls copy with the straddled edge set to 1.

- [ ] **Step 2: Run** `npx vitest run tests/core/husk.test.ts`. Expected: FAIL, because `retreatHusk`, `hitHusk` and `stunHusk` aren't exported and `loseSight` is 1.5.
- [ ] **Step 3: Implement** the config change, the mode, the three exports and `retreat(h, p, env, dt, move)`. Use `goTo(h, plan(env), H.investigate * move, x, z)` for the walk. Add `MODE_COLOR.retreat: '#a0a0ff'` and `STATE_FOR.retreat: 'investigate'`.
- [ ] **Step 4: Run** `npx vitest run tests/core tests/render/huskMotionFor.test.ts tests/game/nightFlow.test.ts`. Expected: PASS. Fix the existing 1.5 s counts by reading `CONFIG.HUSK.loseSight`, not by hard-coding 2.
- [ ] **Step 5: Commit** `feat(husk): a Husk gives up 2 s after losing sight (was 1.5); retreat, hit and stun entry points for the arena [config.ts, husk.ts, debug.ts, motionFor.ts, tests]`

---

### Task 2: `HuskField`, the clock-free half of `NightFlow`

**Files:**
- Create: `src/game/huskField.ts`
- Modify: `src/game/nightFlow.ts`, which becomes `class NightFlow extends HuskField`
- Test: `tests/game/huskField.test.ts` (new). `tests/game/nightFlow.test.ts` must pass untouched.

**Interfaces:**
- Produces `class HuskField`. Plan 2's `ArenaGame` builds one directly. Its public members are exactly today's `NightFlow` members that aren't story-only:
  - **Fields:** `husks`, `active`, `hiddenIn`, `air`, `breathingAt`, `airEvent`, `lanternOn`, `god`, `forceNoise`, `view`, and `get sight`.
  - **Methods:** `hideMeter()`, `takeRisen()`, `takeSpotted()`, `setWalls(walls)`, `lure(x, z, radius, nearest)`, `repel(x, z, yaw, reach, seconds)`, `remove(id)`, `views()`, `reset()`, `dispose()`, `clear()`, `hide(id, p)`, `stepOut(p, boxes)`, `holdView(p)`, `step(dt, moving, p, boxes)`, `animate(dt, realDt)`, `warmUp(compile)`.
  - `constructor(parent: Object3D, veil: Object3D, hideSpots: readonly HideSpot[], walls: Walls, rng: Rng, poolSize: number, huskLights: number)`
  - New, for the arena:
    - `spawn(h: Husk, scream?: boolean): boolean`. This is today's private `add`. With `scream`, which defaults to true, it pushes the Husk's spot to `risen`. It returns false when the pool is full.
    - `sink(id: number): void`. The figure plays its sink, then is released, as at dawn. The Husk leaves `husks` and `active` at once.
    - `isOut(h: Husk): boolean`. The Husk has risen and isn't frozen.
    - `switchLantern(): void`. It toggles when the player isn't hidden.
  - Protected, for `NightFlow`:
    - `env`, `pool`, `meshes`, `rising`, `frozen`, `sinking`, `centres`, `risen`, `spotted`
    - `protected spareCatch(p: PlayerState): boolean`, false in the base. `NightFlow` overrides it with today's `gatesHeld && isYard` rule.
- `NightFlow` keeps:
  - its constructor `(world, parent, veil, run, huskLights)`
  - `sync`, `dawn`, `caughtTonight`, `noteCaught`, `debugSpawn`, `hideHusk`, `burnHusk`, `watch`
  - `toggleLantern(phase)`, which calls `switchLantern` when `lanternAllowed(phase)`
  - `setWalls`, overridden to also shut the gates for `env.plan`
  - `HUSK_POOL`, `spawnHusks` and `sightRange`, exported from `nightFlow.ts` as today

`Game.ts` and the story don't change.

- [ ] **Step 1: Write the failing tests** in `tests/game/huskField.test.ts`. Build the field in node with `new THREE.Group()` as the parent and the veil, as `nightFlow.test.ts` does.

```ts
test('spawn adds a rising Husk that screams once and steps after CONFIG.HUSK.emerge s', () => {
  // field.spawn(newHusk(0, cell)) → true; takeRisen() has its spot once, then []; within emerge s it does not move; after, it patrols
});
test('spawn refuses past the pool size', () => { /* poolSize 2: third spawn → false, husks.length 2 */ });
test('sink removes the Husk at once and frees its figure after the sink plays', () => {
  // spawn, sink(id): husks/active no longer hold it; animate(SINK_SECONDS + 0.1) then a spawn into a pool of 1 succeeds
});
test('isOut is false while rising, true once risen', () => { /* … */ });
test('a seen hide is torn open (flush), an unseen one is walked past, as in NightFlow', () => {
  // hide in spot 0 in sight of a chasing Husk → step returns 'flush' on arrival; hide unseen → no flush within 15 s
});
test('switchLantern does nothing while hidden', () => { /* … */ });
```

Each test fills in its body from the comment. They exercise the base class alone, with no world or clock.

- [ ] **Step 2: Run** `npx vitest run tests/game/huskField.test.ts`. Expected: FAIL, because the module isn't found.
- [ ] **Step 3: Implement.** Move the members listed above from `NightFlow` into `HuskField` as they are. Rename `add` to `spawn(h, scream = true)`, with `spawnNight` passing `true` for each burrow Husk and `debugSpawn` passing `false`, as today. Add `sink`, `isOut` and `switchLantern`. Change `spot(id)` to read the constructor's `hideSpots`. In `step`, replace the `gatesHeld` line with `if (e === 'caught' && this.spareCatch(p)) continue;`.
- [ ] **Step 4: Run** `npx vitest run tests/game tests/story`, then `npm run typecheck`. Expected: PASS, with `nightFlow.test.ts` unchanged. If no existing test pins the gates-held rule (a catch on the Yard side of a held gate is ignored), add one to `nightFlow.test.ts`.
- [ ] **Step 5: Commit** `refactor(night): HuskField holds the Husks, hiding and the lantern without the clock; NightFlow extends it with the night's schedule [huskField.ts, nightFlow.ts, huskField.test.ts]`

---

### Task 3: The player's speed boost

**Files:**
- Modify: `src/game/player.ts`. Add `PlayerState.boost: number` (seconds left, 0 when none), set to `0` in `newPlayer`, and handle it in `stepPlayer`.
- Test: `tests/game/player.test.ts`

**Interfaces:**
- Produces `PlayerState.boost`. Plan 2 sets it to `10` when the Speed item is used.

**Behaviour:** while `boost > 0`:
- Any move is at `CONFIG.PLAYER.sprint × paceScale`, even without Shift. Moving stands a crouched player up.
- Stamina neither drains nor regenerates.
- `noisy` is true whenever the player moved this step.
- `boost` falls by `dt` every step, moving or not, and stops at 0.

- [ ] **Step 1: Write the failing tests:**

```ts
test('a boost moves at sprint speed without Shift, using no stamina, and is noisy', () => {
  const p = newPlayer(cell); p.boost = 10; p.stamina = 0.5;
  stepPlayer(p, { forward: 1, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false }, NO_BOXES, 0.1);
  expect(distanceMoved).toBeCloseTo(CONFIG.PLAYER.sprint * 0.1);
  expect(p.stamina).toBe(0.5); expect(p.noisy).toBe(true); expect(p.boost).toBeCloseTo(9.9);
});
test('a boost runs out on time standing still, and a crouched or winded player still moves at sprint speed', () => { /* … */ });
test('without a boost nothing changes', () => { /* today's walk/sprint/crouch speeds, as the file's existing tests pin them */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/game/player.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the field and the branch in `stepPlayer`.
- [ ] **Step 4: Run** `npx vitest run tests/game` and `npm run typecheck`. Expected: PASS. Fix every `PlayerState` literal the typecheck finds, such as test fixtures and `continueSpot`, with `boost: 0`.
- [ ] **Step 5: Commit** `feat(player): a speed boost (seconds of sprint speed with no stamina) for the arena's item [player.ts, player.test.ts]`

---

### Task 4: Input for firing and the three item keys

**Files:**
- Modify: `src/game/input.ts`
  - `InputFrame.fire: boolean`: a left mouse button press while the pointer is locked, once per press.
  - `InputFrame.item: 0 | 1 | 2 | 3`: Digit1, Digit2 or Digit3, once per press, 0 for none. When two are pressed in the same frame, the lowest wins.
  - Add the three keys to `EDGE_KEYS`, and merge both fields in `withTouch`.
- Modify: `src/game/touch.ts`. `TouchFrame` gets `fire: boolean` and `item: 0 | 1 | 2 | 3`. The existing touch controls always send `false` and `0`. Plan 2 adds the buttons.
- Test: `tests/game/input.test.ts`, `tests/game/touch.test.ts`

**Interfaces:**
- Produces `InputFrame.fire` and `InputFrame.item`. The story ignores both.

**Details:**
- A left click that only asks for the pointer lock isn't a fire: the lock isn't held yet.
- Firing doesn't stop the canvas click from re-locking. That rule (`canvasClickLocks`) stays as it is.

- [ ] **Step 1: Write the failing tests.**
  - `fire` is true for one poll after a mousedown with button 0 while locked, and false when unlocked or for other buttons.
  - `item` is 2 for one poll after Digit2, and 1 when Digit1 and Digit3 come in one frame.
  - `withTouch` ORs `fire` and takes the keys' `item`, or else the touch's.
- [ ] **Step 2: Run** `npx vitest run tests/game/input.test.ts tests/game/touch.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run tests/game` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(input): fire (a left click while locked) and the item keys 1, 2 and 3, read by the arena and ignored by the story [input.ts, touch.ts, tests]`

---

### Task 5: `RunControl` takes a narrow UI

**Files:**
- Modify: `src/game/runControl.ts`. Define `export interface ControlUi`, holding only what `RunControl` reads today:
  - `journal: { readonly drawing: boolean; onPenDone: … }` (keep the existing type of `onPenDone`)
  - `miniMapTaps`
  - `setTouch(on: boolean): void`
  - `touchSource`
  - `openPen(): boolean`
  - `exitPanel: { readonly isOpen: boolean; readonly winning: boolean }`

  Change `ControlHost.ui` from `GameUi` to `ControlUi`. `GameUi` already satisfies it structurally.
- Test: `npm run typecheck`, plus `tests/game/pause.test.ts` and the existing control tests. This is a type-only change, so the proof is that `Game.ts` compiles unchanged and that a stub `ControlUi` literal with `drawing: false` and `openPen: () => false` compiles in `tests/game/runControlUi.test.ts`. Use a `satisfies ControlUi` check there.

**Interfaces:**
- Produces `ControlUi`. Plan 2's arena UI implements it: it has no pen, and the exit panel is never open.

- [ ] **Step 1: Write** `tests/game/runControlUi.test.ts`. It holds a stub that `satisfies ControlUi`, and one test that `GameUi` is assignable to it (a type-level assertion inside `test`).
- [ ] **Step 2: Run** `npm run typecheck`. Expected: FAIL, because `ControlUi` isn't exported.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run tests/game`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(control): RunControl reads a narrow ControlUi, so a run without the journal can use it [runControl.ts, runControlUi.test.ts]`

---

### Task 6: The renderer's wall kit

**Files:**
- Create: `src/render/maze/wallKit.ts`
- Modify:
  - `src/render/maze.ts`. `buildMazeMeshes` builds its walls through `buildWallKit`, then adds the story's pieces (exit doorway, Yard grass, gates, vault doors and glyphs, core door and glyph, locks).
  - `src/render/maze/pure/layout.ts`. `mazeLayout` takes a `LookSource`.
- Test: `tests/render/maze/wallKit.test.ts` (new). `tests/render/maze.test.ts` and `tests/render/maze/*` must pass untouched.

**Interfaces:**
- Produces:

```ts
export interface WallKitSource {
  seed: number;
  /** Walls that never move (as World.fixed). */
  fixed: Walls;
  /** The outer faces to wall: the grid's boundary for the story, the region's perimeter for the arena. */
  boundarySides: readonly { cell: number; side: Dir }[];
  shiftWalls: readonly ShiftWall[];
  /** The zone whose stone and tint each edge or cell wears (the story: its sector; the arena: one zone for all). */
  zoneOfEdge(e: number): number;
  zoneOfCell(c: number): number;
  /** Faces kept bare of ivy and plinth rubble (hide spots, pages, the exit). */
  bare: readonly { cell: number; side: Dir }[];
  burrows: readonly number[];
}
export interface WallKit {
  group: THREE.Group;       // floor, fixed, boundary, shift walls, grooves, ivy, look.near
  fixed: Chunked['meshes']; boundary: Chunked['meshes']; shift: Chunked; grooves: THREE.Mesh[];
  ivy: THREE.InstancedMesh[]; near: THREE.Object3D; look: MazeLook;
  /** Places shift wall `id` at `at` (its slide), as setShiftAt does today. */
  setShift(id: number, at: { x: number; z: number }): void;
}
export function buildWallKit(src: WallKitSource, tex: Textures): WallKit;
export function storyWallSource(world: World): WallKitSource; // today's inputs, unchanged
```

- `LookSource` is the subset of `World` that `mazeLayout` reads. Make `pages`, `landmarks`, `passages` and `vaults` optional arrays defaulting to `[]`. Make `exit` and `base.sealed.door` optional. Add an optional `zoneOfCell` override, which defaults to today's `zoneOfCell`. The story passes its `World` unchanged.
- **Ivy:** the faces' seeded draws must keep today's order for the story. `storyWallSource` passes today's `fixedEdges`, then `boundarySides`, in that order.

- [ ] **Step 1: Write the failing tests** in `tests/render/maze/wallKit.test.ts`:

```ts
test('the story builds the same walls through the kit as before', () => {
  // createWorld(7): buildMazeMeshes' fixed/boundary/shift instance counts, each chunk's instance matrices (sampled),
  // and the ivy instance count equal a snapshot taken from today's code (write the snapshot in Step 2 from origin/main)
});
test('a 20×20 region builds only its own walls', () => {
  // a WallKitSource over cells (10..29, 10..29): fixed = a carved 20×20 maze plus its 80 perimeter edges (they are
  // ordinary interior edges of the 155 grid, so they are fixed walls, not boundary sides), boundarySides = []:
  // boundary instances === 0; fixed instances === count of fixed edges; every instance inside the region's box
  // (± one cell); shift instances === shiftWalls.length
});
test('setShift moves one wall and leaves the rest', () => { /* … */ });
```

- [ ] **Step 2: Snapshot today's output.** Run the story-equality test against the unchanged code first, so its snapshot is today's. Commit nothing yet. Then run `npx vitest run tests/render/maze/wallKit.test.ts`. Expected: FAIL on the region test, because the module isn't found.
- [ ] **Step 3: Implement.** Move the generic builders (`wallInstances`, `tintAll`, `buildFloor`, `ivyFacesOf`, `buildIvy`, the shift-wall and groove block, and `setShiftAt`) into `wallKit.ts`, then have `buildMazeMeshes` call `buildWallKit(storyWallSource(world), tex)`. `MazeMeshes` keeps every field it has today.
- [ ] **Step 4: Run** `npx vitest run tests/render tests/game/movingWalls.test.ts` and `npm run typecheck`. Expected: PASS, the snapshot included.
- [ ] **Step 5: Commit** `refactor(maze): the generic wall building is buildWallKit, which the story's buildMazeMeshes calls; a region's walls can be built alone [wallKit.ts, maze.ts, layout.ts, wallKit.test.ts]`

---

### Task 7: The maze generator's shared helpers

**Files:**
- Modify:
  - `src/core/mazeGen.ts`. Export `carve` as it is.
  - `src/core/shiftWalls.ts`. Export `cornerCandidates(walls: Walls, accept: (cells: [number, number, number, number]) => boolean): { edges: [number, number]; atCorner: number[] }[]`, with today's corner rule (exactly one of the four edges at a corner is a wall). The private `shiftCandidates` calls it with today's Yard, vault and sealed filter.
- Test: `tests/core/shiftWalls.test.ts`, `tests/core/mazeGen.test.ts`

**Interfaces:**
- Produces `carve(walls, rng, start, inRegion)` and `cornerCandidates(walls, accept)`. Plan 2's arena generator uses both.

- [ ] **Step 1: Write the failing tests.**
  - `cornerCandidates` on a hand-built 3×3 walls patch returns exactly the corners with one wall, each with `edges[0]` the walled edge.
  - `pickShiftWalls(seed, base, vaults)` returns the same list as before for seeds 1, 7 and 42. Snapshot it from the unchanged code first.
- [ ] **Step 2: Run** `npx vitest run tests/core/shiftWalls.test.ts tests/core/mazeGen.test.ts`. Expected: FAIL on the missing exports.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run tests/core`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(maze): carve and the shift-wall corner rule are exported for the arena's generator; the story's walls are unchanged [mazeGen.ts, shiftWalls.ts, tests]`

---

### Task 8: Gate, story smoke and the PR

- [ ] **Step 1: Run** `npm run typecheck && npm test && npm run build`. Expected: all pass.
- [ ] **Step 2: Story smoke in the browser.** Use a throwaway Chrome profile, never save slots 1 or 2, and new game in slot 3. Use the dev server on a free port, not 5332. Debug-jump to the first night with `?debug=1`, then confirm:
  - Husks rise and scream.
  - One spots you, screams for about 1.2 s and chases.
  - Breaking sight, it runs on to where it last saw you and searches about 2 s later.
  - A hide in its sight is torn open. An unseen hide is walked past.
  - The lantern works, and dawn sinks the Husks.
  - Save at dawn, then Continue.
- [ ] **Step 3: Push the branch** and open a PR to `main` titled "Shared pieces for the Husk Arena; a Husk gives up 2 s after losing sight". The body lists the one behaviour change and the smoke results, and ends with the attribution line. Wait for CI to pass. **Merge only with the owner's go-ahead in that conversation.**
