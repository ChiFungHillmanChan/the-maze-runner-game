# Shiftwall Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Shiftwall, a first-person 3D browser game. You explore a 31×31 maze by day, the walls shift at night, you hide from the Husks, collect 6 pages, and escape through the exit within 7 days.

**Architecture:** A pure, deterministic core (`src/core/**`) does all the work: it generates the maze from a seed and answers "what does the maze look like at time T" as pure functions of (day, phase, t). It also runs the Husk AI and the game rules. Rendering (`src/render/**`, Three.js), input and the game loop (`src/game/**`), the DOM UI (`src/ui/**`) and audio (`src/audio/**`) consume the core and never own game truth. Vitest unit-tests the core in Node. Visuals are checked in Chrome at `http://localhost:5173/?debug=1`.

**Tech Stack:** TypeScript, Vite, Three.js, Vitest, WebAudio, DOM/CSS overlays.

**Spec:** `docs/superpowers/specs/2026-11-25-maze-runner-design.md` (read it before starting any task; section numbers below refer to it).

## Global Constraints

- **Exact pins, no `^`:**
  - `three` 0.187.0 and `@types/three` 0.187.0
  - `vite` 8.3.8, `vitest` 5.1.0, `typescript` 7.0.2
  - No other runtime dependencies.
- **Original names only.**
  - The game is "Shiftwall", the safe zone is "the Yard" and the creatures are "the Husks".
  - No Maze Runner names anywhere in `src/`: Glade, Glader, Griever, WICKED, WCKD, Thomas, Minho, Gally, Newt, Teresa, shuck, klunk. The Task 1 test enforces this.
  - No Griever-like look.
- **Purity:**
  - `src/core/**` never imports `three` and never touches `window` or `document`.
  - All generation randomness comes from `rngFor(seed, ...keys)`.
  - `Math.random` is allowed only for cosmetic effects and for picking a random new-game seed.
- **Coordinates:**
  - Cell (x, y) has x, y in 0..30, and the cell index is `y*31 + x`.
  - World meters: the centre of cell (15,15) is (0,0), the cell size is 4.
  - North is −z, east is +x, and y grows toward the south.
  - Player yaw 0 faces north, and yaw grows clockwise seen from above: forward = (sin yaw, −cos yaw).
- **Spec values (all live in `src/config.ts`, nothing hard-coded elsewhere):**
  - Grid and walls: grid 31, cell 4 m, walls 10 m tall and 0.6 m thick, Yard cells 12..18 on both axes.
  - Clock: day 240 s, dusk 60 s, night 150 s, dawn 15 s. Gates close over the last 15 s of dusk. 7 days.
  - Night waves at night t = 5, 75 and 135 s, each animating for 9 s. Vault doors animate for 3 s.
  - Shifting sectors per night (nights 1..7): [2,2,2,3,3,3,3].
  - Vault nights: vault 0 opens on nights [2,4,6] and vault 1 on [3,5,6]. The vault warning comes 15 s before it closes.
  - Husks per night (nights 1..7): [2,3,3,4,5,5,6].
  - Player: walk 4 m/s, sprint 7 m/s, 6 s of sprint stamina, 8 s regen after a 1 s delay, sprint noise radius 14 m, radius 0.35 m, eye height 1.7 m.
  - Husk:
    - movement: patrol 2.5 m/s, chase 5.5 m/s
    - sight: FOV 100°, sight 30 m with the lantern on and 8 m with it off, proximity sense 2.5 m
    - timings: catch distance 1.0 m, lose sight after 1.5 s, search 12 s, sniff 4 s with a 0.6 s grace, flush stun 1.0 s
  - Breath: 6 s, refills at 1.5/s.
  - Lantern range 15 m. Fog far: 60 m by day, 25 m at night.
  - 6 pages, 12 glyphs, braid ratio 0.35.
- **Storage:** every `localStorage` access sits in try/catch, and the game runs without storage.
- **Performance:** a steady 60 fps on an M5 Mac in Chrome, including a wall wave with 6 Husks.
- **Commits:** every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp75RNhgP1cpRj9UVJhX
  ```

## Review Focus

1. **Long frames.** A tab switch or a GC pause can deliver a frame dt of several seconds.
   - Expected: the clock still emits every crossed event in order, the player never tunnels through a wall, and logic steps clamp dt to 0.1 s.
   - Tests: Task 3 (`advance` with a huge dt), Task 6 (tunnelling), Task 7 (`clampDt`).
2. **A closing wall over the player.** The player stands in a gate, a vault doorway or a shift wall's path as it closes.
   - Expected: they are pushed into one of the two adjacent cells, never left inside a wall or outside the maze.
   - Tests: Task 6 (perpendicular push), Task 8 (full gate close sequence).
3. **Bad save data.** Corrupt JSON, an old save version, or storage blocked or throwing.
   - Expected: Continue is disabled and nothing crashes.
   - Test: Task 14.
4. **Odd typed seeds.** Empty text, spaces, emoji, very long text, "007" vs "7".
   - Expected: a stable 32-bit seed, and the same text always gives the same maze.
   - Test: Task 14.
5. **Focus loss mid-night.** Esc, alt-tab or a hidden tab.
   - Expected: the game pauses, and resuming needs a click (pointer-lock rules).
   - Test: Task 14 (`pauseReason`).

---

## File Structure

```
package.json  tsconfig.json  vite.config.ts  index.html  .gitignore
src/main.ts                 boot: title screen → Game
src/config.ts               every tuning constant from the spec
src/core/rng.ts             mulberry32, hashKey, rngFor, seedFromText
src/core/grid.ts            cell/edge indexing, directions, world↔cell mapping
src/core/pathfind.ts        BFS distances, A*
src/core/los.ts             segmentClear (grid line of sight)
src/core/mazeGen.ts         base maze: Yard, gates, DFS, braid
src/core/sectors.ts         sector table + assignment, ringDist, landmark placement
src/core/vaults.ts          vault placement
src/core/shiftWalls.ts      shift-wall selection, nightly wave plan, wallsForState
src/core/layout.ts          buildLayout(seed): base + landmarks + vaults + shifts
src/core/clock.ts           GameClock (phases, events)
src/core/timeline.ts        stateIndexAt, poses, wallsAt (pure functions of time)
src/core/rules.ts           RunState, caught/day rules, exit rules
src/core/placements.ts      hide spots, exit, burrows, code
src/core/pages.ts           page placement + hint text
src/core/world.ts           createWorld(seed): Layout + placements + pages
src/core/mapMemory.ts       seen/stale map state, visibleCells
src/core/husk.ts            Husk senses + state machine
src/core/hiding.ts          breath meter
src/core/save.ts            SaveData, load/save with guards
src/game/collision.ts       wall boxes, resolveCircle, box sources
src/game/player.ts          PlayerState, stepPlayer (movement, stamina, noise)
src/game/input.ts           keyboard/mouse/pointer lock → MoveInput + actions
src/game/interact.ts        findInteraction
src/game/pause.ts           pauseReason
src/game/Game.ts            loop, wiring
src/render/scene.ts         renderer, camera, fog, resize
src/render/textures.ts      canvas-generated stone/floor/vine/paper textures
src/render/maze.ts          fixed walls, boundary, shift walls, grooves, gates, vault doors
src/render/sky.ts           skyAt(tp) + apply to lights/fog/background
src/render/props.ts         pages, hide-spot vines, exit door + panel, bedroll, campfire
src/render/landmarks.ts     8 landmark builders
src/render/husk.ts          Husk figure + jerky animation
src/ui/styles.css  src/ui/glyphs.ts  src/ui/hud.ts  src/ui/journal.ts
src/ui/exitPanel.ts  src/ui/menus.ts  src/ui/debug.ts
src/audio/audio.ts          WebAudio synth engine
tests/** mirrors src/** (e.g. tests/core/grid.test.ts)
```

---

### Task 1: Scaffold, config, RNG, grid

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/main.ts`, `src/config.ts`, `src/core/rng.ts`, `src/core/grid.ts`, `src/ui/styles.css`
- Test: `tests/core/rng.test.ts`, `tests/core/grid.test.ts`, `tests/ip-names.test.ts`

**Interfaces:**
- Produces:
  - `CONFIG`: a const object holding every Global Constraints value under exactly these keys:
    - Grid and walls: `GRID, CELL, WALL_H, WALL_T, YARD_MIN, YARD_MAX, BRAID, SHIFT_WALL_FRACTION` (0.10)
    - Clock: `DAY, DUSK, NIGHT, DAWN, GATE_CLOSE` (15), `DAYS`, `WAVE_TIMES` ([5,75,135]), `SHIFT_DURATION` (9), `VAULT_DOOR_TIME` (3), `SHIFT_SECTORS`, `VAULT_NIGHTS`, `VAULT_WARN`
    - `HUSKS_PER_NIGHT`
    - `PLAYER {radius, eye, walk, sprint, sprintSeconds, regenSeconds, regenDelay, noiseRadius}`
    - `HUSK {patrol, chase, fovDeg, sightLantern, sightDark, proximity, catchDist, loseSight, searchTime, sniffTime, sniffGrace, flushStun}`
    - `BREATH {seconds, refill}`, `LANTERN_RANGE, FOG_DAY, FOG_NIGHT, PAGES, GLYPHS`
  - `interface Rng { next(): number; int(n: number): number; pick<T>(a: readonly T[]): T; shuffle<T>(a: T[]): T[] }`
  - `mulberry32(seed: number): () => number`
  - `hashKey(...parts: (string|number)[]): number`, an FNV-1a 32-bit hash of the parts joined with `|`
  - `rngFor(seed: number, ...keys: (string|number)[]): Rng`
  - Grid constants: `N = 31`, `CELL_COUNT = 961`, `V_EDGES = 930` (vertical walls between x and x+1, index `y*30 + x`), `EDGE_COUNT = 1860` (horizontal walls between y and y+1 at `930 + y*31 + x`)
  - `type Dir = 'N'|'E'|'S'|'W'`, `DIRS: Dir[]`, `type Walls = Uint8Array` (length EDGE_COUNT, 1 = wall)
  - `cellIdx(x,y)`, `cellXY(c): [number,number]`, `inBounds(x,y)`
  - `neighbor(c, d): number` (−1 off-grid)
  - `edgeBetween(a,b): number` (throws if not adjacent), `edgeCells(e): [number,number]`, `edgeOfSide(c,d): number` (−1 for the outer boundary)
  - `canPass(walls, c, d): boolean`
  - `cellCenter(c): {x,z}`, `worldToCell(x,z): number` (−1 outside)
  - `edgeIsVertical(e): boolean`, `edgeCenter(e): {x,z}`

- [ ] **Step 1: Scaffold.**
  - Write `package.json`:
    - scripts: `dev: vite`, `build: tsc --noEmit && vite build`, `test: vitest run`, `typecheck: tsc --noEmit`
    - the exact pins above, with `"type": "module"`
  - `tsconfig.json`: strict, ES2022, module ESNext, `moduleResolution: bundler`, `noEmit`, include `src` and `tests`.
  - `vite.config.ts`: use `defineConfig` from `vitest/config`, with `server.port: 5173` and `test.environment: 'node'`.
  - `index.html`: `<div id="app">` for the canvas, `<div id="ui">` for overlays, and `src/main.ts` loaded as a module.
  - `.gitignore`: `node_modules`, `dist`.
  - `src/main.ts` renders the text "Shiftwall" into `#ui` for now.
  - Run `npm install`.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/core/rng.test.ts
test('rngFor is deterministic per key', () => {
  const a = rngFor(42, 'maze'), b = rngFor(42, 'maze'), c = rngFor(42, 'other');
  const sa = [a.next(), a.next(), a.next()];
  expect([b.next(), b.next(), b.next()]).toEqual(sa);
  expect(c.next()).not.toBe(sa[0]);
});
test('int(n) covers 0..n-1 only', () => {
  const r = rngFor(1, 'x'); const seen = new Set<number>();
  for (let i = 0; i < 1000; i++) { const v = r.int(7); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(7); seen.add(v); }
  expect(seen.size).toBe(7);
});
// tests/core/grid.test.ts
test('edge count and round trip', () => {
  expect(EDGE_COUNT).toBe(1860);
  for (let e = 0; e < EDGE_COUNT; e++) { const [a, b] = edgeCells(e); expect(edgeBetween(a, b)).toBe(e); }
});
test('sides and boundary', () => {
  expect(edgeOfSide(cellIdx(0, 5), 'W')).toBe(-1);
  expect(edgeOfSide(cellIdx(3, 3), 'E')).toBe(edgeBetween(cellIdx(3, 3), cellIdx(4, 3)));
  expect(neighbor(cellIdx(3, 0), 'N')).toBe(-1);
});
test('world mapping: (15,15) is origin, north is -z', () => {
  expect(cellCenter(cellIdx(15, 15))).toEqual({ x: 0, z: 0 });
  expect(cellCenter(cellIdx(15, 14)).z).toBe(-4);
  expect(worldToCell(0, -4)).toBe(cellIdx(15, 14));
  expect(worldToCell(63, 0)).toBe(-1);
});
// tests/ip-names.test.ts: walk src/ recursively, read every file
test('no franchise names in src', () => {
  const bad = /\b(glade|gladers?|grievers?|wicked|wckd|thomas|minho|gally|newt|teresa|shuck|klunk)\b/i;
  for (const f of allFiles('src')) expect(readFileSync(f, 'utf8')).not.toMatch(bad);
});
```

- [ ] **Step 3: Run `npx vitest run`.** Expected: FAIL (the modules don't exist yet).
- [ ] **Step 4: Implement `src/config.ts`, `src/core/rng.ts` and `src/core/grid.ts`** with the signatures above. `rngFor` seeds `mulberry32(hashKey(seed, ...keys))`.
- [ ] **Step 5: Run `npx vitest run && npx tsc --noEmit`.** Expected: all PASS, no type errors.
- [ ] **Step 6: Commit** with `git add -A && git commit -m "feat: scaffold project, config, seeded rng, grid"` (plus the attribution lines).

---

### Task 2: Base maze, sectors, landmarks

**Files:**
- Create: `src/core/mazeGen.ts`, `src/core/sectors.ts`, `src/core/pathfind.ts`
- Test: `tests/core/mazeGen.test.ts`, `tests/core/sectors.test.ts`

**Interfaces:**
- Consumes: Task 1 grid and rng.
- Produces:
  - `type Rect = {x0:number;y0:number;x1:number;y1:number}` (inclusive bounds)
  - `isYard(c): boolean` (true when x and y are both in 12..18)
  - `interface BaseMaze { walls: Walls; gateEdges: Record<Dir, number>; deadEnds: number }`
    - Gate edges join (15,12)/(15,11) for N, (18,15)/(19,15) for E, (15,18)/(15,19) for S and (12,15)/(11,15) for W. They are `0` (open) in `walls`, because the timeline owns gate state.
  - `generateBaseMaze(seed: number, braid = CONFIG.BRAID): BaseMaze`
    - Iterative DFS over the non-Yard cells.
    - Yard interior edges are open. Yard boundary edges are walls except the gates.
    - Braid: each non-Yard dead end, with probability `braid`, opens one random wall to a non-Yard neighbour.
    - `deadEnds` counts non-Yard cells with exactly one open side, after braiding.
  - `bfsDistances(walls: Walls, starts: number[]): Int32Array` (−1 means unreachable)
  - `ringDist(c): number` = max(|x−15|, |y−15|)
  - `sectorOfCell(c): number`: −1 in the Yard. Otherwise `floor(((atan2(dx, -dy) + 2π + π/8) mod 2π) / (π/4))`, with dx, dy measured from (15,15). The result is 0..7 = N, NE, E, SE, S, SW, W, NW.
  - `SECTORS: readonly SectorDef[]` with `interface SectorDef { id:number; dir:string; name:string; wallColor:number; mossColor:number; landmark:{ kind:string; name:string } }`. The table:

    | id | dir | name | landmark |
    |---|---|---|---|
    | 0 | N | Ashen Reach | fallen statue |
    | 1 | NE | Mossdeep | dry fountain |
    | 2 | E | Sunscar | carved sun |
    | 3 | SE | Rustvein | collapsed arch |
    | 4 | S | Chalkfield | standing stones |
    | 5 | SW | Thornwall | dead tree |
    | 6 | W | Duskmere | broken bell |
    | 7 | NW | Coldstone | stone eye |

    Colours are the builder's choice, but each sector must be visibly distinct.
  - `placeLandmarks(seed: number): number[]`: one cell per sector index, inside its own sector, with ringDist 6..11. Landmarks are visual-only props set against a wall; they have no collision.

- [ ] **Step 1: Write the failing tests**

```ts
const m = generateBaseMaze(7);
test('deterministic', () => {
  expect(generateBaseMaze(7).walls).toEqual(m.walls);
  expect(generateBaseMaze(8).walls).not.toEqual(m.walls);
});
test('yard open inside, walled outside except gates', () => {
  const gates = new Set(Object.values(m.gateEdges));
  expect(m.gateEdges.N).toBe(edgeBetween(cellIdx(15, 12), cellIdx(15, 11)));
  for (let e = 0; e < EDGE_COUNT; e++) {
    const [a, b] = edgeCells(e); const ya = isYard(a), yb = isYard(b);
    if (ya && yb) expect(m.walls[e]).toBe(0);
    else if (ya !== yb) expect(m.walls[e]).toBe(gates.has(e) ? 0 : 1);
  }
});
test('every cell reachable from the yard (seeds 1..50)', () => {
  for (let s = 1; s <= 50; s++) expect([...bfsDistances(generateBaseMaze(s).walls, [cellIdx(15, 15)])].every(d => d >= 0)).toBe(true);
});
test('braiding removes dead ends', () => expect(m.deadEnds).toBeLessThan(generateBaseMaze(7, 0).deadEnds * 0.75));
test('sector compass', () => {
  expect(sectorOfCell(cellIdx(15, 0))).toBe(0); expect(sectorOfCell(cellIdx(30, 15))).toBe(2);
  expect(sectorOfCell(cellIdx(15, 30))).toBe(4); expect(sectorOfCell(cellIdx(0, 15))).toBe(6);
  expect(sectorOfCell(cellIdx(15, 15))).toBe(-1);
  const counts = Array(8).fill(0); for (let c = 0; c < CELL_COUNT; c++) if (!isYard(c)) counts[sectorOfCell(c)]++;
  counts.forEach(n => expect(n).toBeGreaterThanOrEqual(80));
});
test('landmarks', () => {
  const lm = placeLandmarks(7); expect(lm).toHaveLength(8);
  lm.forEach((c, i) => { expect(sectorOfCell(c)).toBe(i); expect(ringDist(c)).toBeGreaterThanOrEqual(6); expect(ringDist(c)).toBeLessThanOrEqual(11); });
});
```

- [ ] **Step 2: Run `npx vitest run tests/core`.** Expected: FAIL (the new modules are missing).
- [ ] **Step 3: Implement `mazeGen.ts`, `sectors.ts` and `pathfind.ts` (BFS only)** with the signatures above.
- [ ] **Step 4: Run `npx vitest run`.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat: base maze generation, sectors, landmarks"`.

---

### Task 3: Game clock and run rules

**Files:**
- Create: `src/core/clock.ts`, `src/core/rules.ts`
- Test: `tests/core/clock.test.ts`, `tests/core/rules.test.ts`

**Interfaces:**
- Produces:
  - `type Phase = 'day'|'dusk'|'night'|'dawn'`
  - `interface TimePoint { day: number; phase: Phase; t: number }`
    - `day` is the cycle 1..7.
    - Dawn belongs to the cycle whose night just ended. "Dawn of cycle d" is the dawn that starts day d+1.
  - `type ClockEvent` is one of:
    - `{type:'phase'; phase:Phase; day:number}` and `{type:'wave'; day:number; wave:1|2|3}`
    - `{type:'gatesClosing'}` at dusk t=45 and `{type:'gatesOpening'}` at dawn t=0, right after the dawn phase event
    - `{type:'vaultOpen'|'vaultWarn'|'vaultClosed'; vault:number}`, at night t=75, 120 and 138 (135 + 3) on that vault's nights
    - `{type:'timeUp'}`, when the dawn of cycle 7 begins
  - `class GameClock`
    - `constructor(vaultNights: number[][], start: TimePoint = {day:1, phase:'day', t:0})`
    - `readonly day / phase / t`, `timePoint(): TimePoint`
    - `advance(dt: number): ClockEvent[]`: returns every event crossed, in time order, across any number of phases. After `timeUp` it does nothing more and returns `[]`.
    - `wakeAtDawn(cycle: number): void`: sets `{day: cycle, phase: 'dawn', t: 0}`. If `cycle >= 7`, the next `advance` emits `timeUp`.
  - `interface RunState { pages: boolean[]; caught: number; nightsOutside: number; status: 'playing'|'won'|'lost' }`, `newRun(): RunState`
  - `wakeCycleAfterCaught(nightDay: number): number`, which returns `nightDay + 1` (you lose a day)
  - `caughtEndsRun(nightDay: number): boolean`, which is `nightDay + 1 >= CONFIG.DAYS`
  - `exitUnlocked(pages: boolean[]): boolean` (all 6 collected)
  - `codeMatches(code: number[], entered: number[]): boolean`

- [ ] **Step 1: Write the failing tests**

```ts
const VN = [[2, 4, 6], [3, 5, 6]];
const label = (e: ClockEvent) => e.type === 'phase' ? `phase:${e.phase}:${e.day}` : e.type === 'wave' ? `wave:${e.wave}` : 'vault' in e ? `${e.type}:${e.vault}` : e.type;
test('huge dt emits every event in order (Review Focus 1)', () => {
  const c = new GameClock(VN);
  expect(c.advance(240 + 60 + 150 + 15 + 1).map(label)).toEqual(
    ['phase:dusk:1', 'gatesClosing', 'phase:night:1', 'wave:1', 'wave:2', 'wave:3', 'phase:dawn:1', 'gatesOpening', 'phase:day:2']);
  expect(c.timePoint()).toEqual({ day: 2, phase: 'day', t: expect.closeTo(1, 5) });
});
test('vault events only on its nights', () => {
  const c = new GameClock(VN, { day: 2, phase: 'night', t: 0 });
  const ev = c.advance(150).map(label);
  expect(ev).toEqual(expect.arrayContaining(['vaultOpen:0', 'vaultWarn:0', 'vaultClosed:0']));
  expect(ev.some(l => l.endsWith(':1') && l.startsWith('vault'))).toBe(false);
});
test('timeUp at dawn of cycle 7, then frozen', () => {
  const c = new GameClock(VN, { day: 7, phase: 'night', t: 149 });
  expect(c.advance(2).map(label)).toContain('timeUp');
  expect(c.advance(10)).toEqual([]);
});
test('wakeAtDawn', () => { const c = new GameClock(VN); c.wakeAtDawn(3); expect(c.timePoint()).toEqual({ day: 3, phase: 'dawn', t: 0 }); });
// rules.test.ts
test('caught loses a day', () => { expect(wakeCycleAfterCaught(3)).toBe(4); expect(caughtEndsRun(5)).toBe(false); expect(caughtEndsRun(6)).toBe(true); });
test('exit needs all six pages', () => { expect(exitUnlocked([true, true, true, true, true, false])).toBe(false); expect(exitUnlocked(Array(6).fill(true))).toBe(true); });
test('code match is exact and ordered', () => { expect(codeMatches([1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6])).toBe(true); expect(codeMatches([1, 2, 3, 4, 5, 6], [2, 1, 3, 4, 5, 6])).toBe(false); });
```

- [ ] **Step 2: Run `npx vitest run tests/core/clock.test.ts tests/core/rules.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement both modules.** `advance` walks the scheduled event times inside the current phase, emits each one crossed, and rolls over into the next phase until `dt` is used up.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat: game clock with ordered events, run rules"`.

---

### Task 4: Vaults, shift walls, night plan, timeline

**Files:**
- Create: `src/core/vaults.ts`, `src/core/shiftWalls.ts`, `src/core/layout.ts`, `src/core/timeline.ts`
- Test: `tests/core/vaults.test.ts`, `tests/core/shiftWalls.test.ts`, `tests/core/timeline.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `interface Vault { cell: number; door: number; sector: number; nights: number[] }`
  - `placeVaults(seed, base: BaseMaze, landmarks: number[]): Vault[]`
    - 2 vaults, chosen among dead ends with ringDist ≥ 11, in distinct sectors, not on landmark cells.
    - `door` is the dead end's single open edge. `nights` = `CONFIG.VAULT_NIGHTS[i]`.
  - `interface ShiftWall { id: number; sector: number; edges: [number, number] }` (`id` equals its index in `shiftWalls` and in every state array)
    - The two edges are collinear and adjacent, sharing corner point P.
    - State s blocks `edges[s]`.
    - In the base maze, `edges[0]` is a wall and `edges[1]` is open.
    - Both edges at P perpendicular to the line are open in the base maze and belong to no shift wall, so the slide never clips another wall.
    - Neither edge is on the Yard boundary, the outer boundary or a vault cell.
    - No two shift walls share an edge or a corner point.
  - `pickShiftWalls(seed, base: BaseMaze, vaults: Vault[]): ShiftWall[]`: aim for `CONFIG.SHIFT_WALL_FRACTION` = 0.10 of the non-Yard interior walls, spread across the sectors. The sector is taken from P's nearest cell.
  - `wallsForState(layout: Layout, state: Uint8Array, opts: { gatesClosed: boolean; openVaults: number[] }): Walls`
  - `interface Layout { seed; base: BaseMaze; landmarks: number[]; vaults: Vault[]; fixed: Walls; shiftWalls: ShiftWall[]; states: Uint8Array[]; shiftedSectors: number[][]; fallbacks: number }`
    - `fixed` = the base walls minus every shift-wall edge. Vault doors are 0 in `fixed`, because door state is applied by `wallsForState`.
    - `states` has length 22: k = 0 is the base (all zeros), and k = (night−1)·3 + wave is the state after that wave.
  - `buildLayout(seed: number): Layout`
    - Order: base → landmarks → vaults → shift walls → plan.
    - Plan for each night: pick `SHIFT_SECTORS[night-1]` distinct sectors using `rngFor(seed,'night',n)`. For each wave k, try up to 50 candidates, `rngFor(seed,'wave',k,attempt)`, each re-rolling every shift-wall state in those sectors.
    - Accept a candidate when at least 30% of those walls change and every non-vault cell is reachable from (15,15). Check reachability on `wallsForState(..., {gatesClosed:false, openVaults:[]})`.
    - If no candidate passes, `states[k] = states[k-1]`, `shiftedSectors[k] = []` and `fallbacks++`.
  - Timeline, all pure, `tp: TimePoint`:
    - `stateIndexAt(tp): number`:
      - day and dusk of day d → (d−1)·3
      - night of d → (d−1)·3 + the number of WAVE_TIMES ≤ t
      - dawn of d → d·3
    - `shiftPoseAt(layout, tp): Float32Array`: per shift wall, 0..1 between `edges[0]` and `edges[1]`. Walls in `shiftedSectors[k]` ease (smoothstep) from `states[k-1]` to `states[k]` over `[WAVE_TIMES[w-1], +9 s]`.
    - `gatePoseAt(tp): number`: 0 means open. Linear 0→1 over dusk t 45..60, 1 at night, linear 1→0 over dawn t 0..15, otherwise 0.
    - `vaultDoorPoseAt(vault, tp): number`: 1 means closed. On a vault night: 1→0 over t 75..78, 0 until 135, then 0→1 over 135..138. Otherwise 1.
    - `vaultWarningAt(vault, tp): boolean`: on a vault night, t in [120, 138).
    - `wallsAt(layout, tp): Walls`: the logical walls. Shift walls use `states[stateIndexAt(tp)]`, gates are closed when gate pose ≥ 0.5, and a vault is open when its door pose < 0.5.

- [ ] **Step 1: Write the failing tests**

```ts
const L = buildLayout(7);
test('vaults', () => {
  expect(L.vaults).toHaveLength(2); expect(L.vaults[0].sector).not.toBe(L.vaults[1].sector);
  L.vaults.forEach((v, i) => {
    expect(ringDist(v.cell)).toBeGreaterThanOrEqual(11); expect(v.nights).toEqual(CONFIG.VAULT_NIGHTS[i]);
    const open = DIRS.filter(d => canPass(L.base.walls, v.cell, d)); expect(open).toHaveLength(1);
    expect(edgeOfSide(v.cell, open[0])).toBe(v.door);
  });
});
test('shift walls are well-formed', () => {
  const used = new Set<number>();
  for (const sw of L.shiftWalls) {
    expect(L.base.walls[sw.edges[0]]).toBe(1); expect(L.base.walls[sw.edges[1]]).toBe(0);
    expect(L.fixed[sw.edges[0]]).toBe(0);
    sw.edges.forEach(e => { expect(used.has(e)).toBe(false); used.add(e); });
  }
  for (let s = 0; s < 8; s++) expect(L.shiftWalls.filter(w => w.sector === s).length).toBeGreaterThanOrEqual(6);
});
test('connectivity holds after every wave, seeds 1..200', () => {
  let waves = 0, fallbacks = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const l = buildLayout(seed); fallbacks += l.fallbacks; waves += 21;
    const vaultCells = new Set(l.vaults.map(v => v.cell));
    for (const st of l.states) {
      const d = bfsDistances(wallsForState(l, st, { gatesClosed: false, openVaults: [] }), [cellIdx(15, 15)]);
      for (let c = 0; c < CELL_COUNT; c++) if (!vaultCells.has(c)) expect(d[c]).toBeGreaterThanOrEqual(0);
    }
  }
  expect(fallbacks / waves).toBeLessThan(0.05);
});
test('day is stable; waves step the index', () => {
  expect(stateIndexAt({ day: 3, phase: 'day', t: 0 })).toBe(6); expect(stateIndexAt({ day: 3, phase: 'dusk', t: 59 })).toBe(6);
  expect(stateIndexAt({ day: 3, phase: 'night', t: 4.9 })).toBe(6); expect(stateIndexAt({ day: 3, phase: 'night', t: 5 })).toBe(7);
  expect(stateIndexAt({ day: 3, phase: 'night', t: 135 })).toBe(9); expect(stateIndexAt({ day: 3, phase: 'dawn', t: 0 })).toBe(9);
});
test('poses', () => {
  expect(gatePoseAt({ day: 1, phase: 'dusk', t: 44 })).toBe(0); expect(gatePoseAt({ day: 1, phase: 'dusk', t: 52.5 })).toBeCloseTo(0.5);
  expect(gatePoseAt({ day: 1, phase: 'night', t: 10 })).toBe(1); expect(gatePoseAt({ day: 1, phase: 'dawn', t: 7.5 })).toBeCloseTo(0.5);
  const v0 = L.vaults[0];
  expect(vaultDoorPoseAt(v0, { day: 2, phase: 'night', t: 74 })).toBe(1); expect(vaultDoorPoseAt(v0, { day: 2, phase: 'night', t: 80 })).toBe(0);
  expect(vaultDoorPoseAt(v0, { day: 2, phase: 'night', t: 140 })).toBe(1); expect(vaultDoorPoseAt(v0, { day: 3, phase: 'night', t: 100 })).toBe(1);
  expect(vaultWarningAt(v0, { day: 2, phase: 'night', t: 121 })).toBe(true); expect(vaultWarningAt(v0, { day: 2, phase: 'night', t: 119 })).toBe(false);
  const k = L.shiftedSectors.findIndex(s => s.length > 0); // first wave that moved (a fallback may leave k=1 empty)
  const night = Math.floor((k - 1) / 3) + 1, t0 = CONFIG.WAVE_TIMES[(k - 1) % 3];
  const moving = L.shiftWalls.findIndex(w => L.shiftedSectors[k].includes(w.sector) && L.states[k][w.id] !== L.states[k - 1][w.id]);
  const mid = shiftPoseAt(L, { day: night, phase: 'night', t: t0 + 4.5 })[moving]; expect(mid).toBeGreaterThan(0); expect(mid).toBeLessThan(1);
  expect(shiftPoseAt(L, { day: night, phase: 'night', t: t0 + 9.5 })[moving]).toBe(L.states[k][moving]);
});
test('wallsAt applies gates and vault doors', () => {
  const g = L.base.gateEdges.N;
  expect(wallsAt(L, { day: 1, phase: 'day', t: 0 })[g]).toBe(0); expect(wallsAt(L, { day: 1, phase: 'night', t: 0 })[g]).toBe(1);
  expect(wallsAt(L, { day: 2, phase: 'night', t: 100 })[L.vaults[0].door]).toBe(0); expect(wallsAt(L, { day: 2, phase: 'day', t: 0 })[L.vaults[0].door]).toBe(1);
});
```

- [ ] **Step 2: Run `npx vitest run tests/core`.** Expected: FAIL.
- [ ] **Step 3: Implement the four modules** with the signatures above.
- [ ] **Step 4: Run `npx vitest run`.** Expected: PASS. The 200-seed test must finish in under 20 s. If it is slower, make BFS reuse typed arrays rather than shrinking the seed count.
- [ ] **Step 5: Commit** with `git commit -m "feat: vaults, shift walls, nightly wave plan, timeline"`.

---

### Task 5: Hide spots, exit, burrows, code, pages and hints, createWorld

**Files:**
- Create: `src/core/placements.ts`, `src/core/pages.ts`, `src/core/world.ts`
- Test: `tests/core/world.test.ts`

**Interfaces:**
- Consumes: `Layout`, `SECTORS`, grid, rng.
- Produces:
  - `isPermanentWall(layout, c, d): boolean`: the outer boundary, or `fixed[edge] === 1` and the edge is not a gate or vault door.
  - `interface HideSpot { id: number; cell: number; side: Dir }`
  - `placeHideSpots(layout, exitCell): HideSpot[]`
    - Only on permanent walls, at most one per cell.
    - Not in the Yard, a vault cell or the exit cell.
    - Target density: about 1 per 12 cells with ringDist < 11 and about 1 per 7 with ringDist ≥ 11.
  - `interface ExitPlacement { cell: number; side: Dir; sector: number }`
  - `placeExit(layout): ExitPlacement`: ringDist 15, `side` faces the outer boundary, sector differs from both vault sectors.
  - `placeBurrows(layout, exitCell): number[]`: 8 cells, one per sector, ringDist ≥ 13, not a vault or exit cell.
  - `makeCode(seed): number[]`: 6 distinct glyph ids from 0..11.
  - `interface PagePlacement { page: number; cell: number; side: Dir; vault: number; hint: string }` (`vault` is −1 when the page isn't in a vault)
  - `placePages(layout, exit, hideSpots): PagePlacement[]`
    - Index i holds page i+1, always on a permanent-wall side not used by a hide spot.
    - Page 1: ringDist 4..7.
    - Pages 2–4: ringDist ≥ 10, three distinct sectors.
    - Pages 5 and 6: `vaults[0].cell` and `vaults[1].cell`.
  - `compassWord(from: number, to: number): string`: one of the 8 directions ("north", "north-east", …), or "right by" when within 1 cell.
  - `hintFor(...)`, internal. Every hint is filled from the real layout. Wording is the builder's (handwritten, anxious, original), but each hint must contain its facts:

    | Page | Must contain |
    |---|---|
    | 1 | that the walls move at night (the words "walls" and "night"), plus page 2's sector name and landmark name |
    | 2 | page 3's sector name and landmark name |
    | 3 | page 4's sector name and landmark name |
    | 4 | vault 0's sector name and "nights 2, 4 and 6" (formatted from `nights`) |
    | 5 | vault 1's sector name and "nights 3, 5 and 6" |
    | 6 | the exit's sector name and "outer wall" |

  - `interface World extends Layout { hideSpots: HideSpot[]; exit: ExitPlacement; burrows: number[]; code: number[]; pages: PagePlacement[] }`
  - `createWorld(seed: number): World`

- [ ] **Step 1: Write the failing tests**

```ts
const W = createWorld(7); const vaultCells = new Set(W.vaults.map(v => v.cell));
test('hide spots', () => {
  expect(W.hideSpots.length).toBeGreaterThanOrEqual(60); expect(W.hideSpots.length).toBeLessThanOrEqual(140);
  const cells = new Set<number>();
  for (const h of W.hideSpots) {
    expect(isPermanentWall(W, h.cell, h.side)).toBe(true); expect(isYard(h.cell)).toBe(false);
    expect(vaultCells.has(h.cell)).toBe(false); expect(h.cell).not.toBe(W.exit.cell);
    expect(cells.has(h.cell)).toBe(false); cells.add(h.cell);
  }
  const density = (pred: (c: number) => boolean) => {
    const all = [...Array(CELL_COUNT).keys()].filter(c => !isYard(c) && pred(c));
    return W.hideSpots.filter(h => pred(h.cell)).length / all.length;
  };
  expect(density(c => ringDist(c) >= 11)).toBeGreaterThan(density(c => ringDist(c) < 11));
});
test('exit, burrows, code', () => {
  expect(ringDist(W.exit.cell)).toBe(15); expect(edgeOfSide(W.exit.cell, W.exit.side)).toBe(-1);
  W.vaults.forEach(v => expect(W.exit.sector).not.toBe(v.sector));
  expect(W.burrows.map(sectorOfCell).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  W.burrows.forEach(b => expect(ringDist(b)).toBeGreaterThanOrEqual(13));
  expect(new Set(W.code).size).toBe(6); W.code.forEach(g => { expect(g).toBeGreaterThanOrEqual(0); expect(g).toBeLessThan(12); });
});
test('pages and hints', () => {
  const p = W.pages; expect(p.map(x => x.page)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(ringDist(p[0].cell)).toBeGreaterThanOrEqual(4); expect(ringDist(p[0].cell)).toBeLessThanOrEqual(7);
  expect(new Set(p.slice(1, 4).map(x => sectorOfCell(x.cell))).size).toBe(3);
  p.slice(1, 4).forEach(x => expect(ringDist(x.cell)).toBeGreaterThanOrEqual(10));
  expect(p[4].cell).toBe(W.vaults[0].cell); expect(p[5].cell).toBe(W.vaults[1].cell);
  p.forEach(x => expect(isPermanentWall(W, x.cell, x.side)).toBe(true));
  const sec = (c: number) => SECTORS[sectorOfCell(c)];
  expect(p[0].hint).toMatch(/walls/i); expect(p[0].hint).toMatch(/night/i);
  for (const i of [0, 1, 2]) { expect(p[i].hint).toContain(sec(p[i + 1].cell).name); expect(p[i].hint).toContain(sec(p[i + 1].cell).landmark.name); }
  expect(p[3].hint).toContain(sec(W.vaults[0].cell).name); expect(p[3].hint).toContain('nights 2, 4 and 6');
  expect(p[4].hint).toContain(sec(W.vaults[1].cell).name); expect(p[4].hint).toContain('nights 3, 5 and 6');
  expect(p[5].hint).toContain(SECTORS[W.exit.sector].name); expect(p[5].hint).toMatch(/outer wall/i);
});
test('deterministic', () => expect(JSON.stringify(createWorld(7).pages)).toBe(JSON.stringify(W.pages)));
```

- [ ] **Step 2: Run `npx vitest run tests/core/world.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement the three modules.** `createWorld` order: `buildLayout` → exit → hide spots → burrows → code → pages.
- [ ] **Step 4: Run `npx vitest run`.** Expected: PASS for 7. Also loop the world test over seeds 1..50 as a separate `test.each` so placement never throws.
- [ ] **Step 5: Commit** with `git commit -m "feat: hide spots, exit, burrows, code, pages with live hints"`.

---

### Task 6: Collision and player movement

**Files:**
- Create: `src/game/collision.ts`, `src/game/player.ts`
- Test: `tests/game/collision.test.ts`, `tests/game/player.test.ts`

**Interfaces:**
- Consumes: grid, `CONFIG`.
- Produces:
  - `interface WallBox { minX; maxX; minZ; maxZ; line: 'x'|'z'; moving: boolean }`. `line` is the axis the wall runs along.
  - `edgeBox(e): WallBox`: centred on the edge, thickness 0.6, length 4.6 (4 + 0.6 overlap).
  - `boundaryBox(c, d): WallBox`: the same box for an outer-boundary side.
  - `resolveCircle(x, z, r, boxes: WallBox[]): {x, z}`
    - Moving boxes resolve first: push perpendicular to `line` toward the side the centre is on, with ties going to the + side.
    - Then static boxes: push along the axis of least penetration.
    - Three iterations.
  - `type BoxSource = (x: number, z: number) => WallBox[]` (the boxes that could touch a circle at x, z)
  - `staticBoxSource(walls: Walls): BoxSource`: walls set in `walls` plus boundary boxes, for the 3×3 cells around (x, z).
  - `interface PlayerState { x; z; yaw; pitch; stamina; sinceSprint; noisy: boolean }` (stamina 0..1)
  - `interface MoveInput { forward: number; strafe: number; sprint: boolean; lookDX: number; lookDY: number }` (forward and strafe are −1..1)
  - `newPlayer(c: number): PlayerState`: at the centre of cell c, yaw 0, stamina 1.
  - `stepPlayer(p, input, boxes: BoxSource, dt, sensitivity = 0.0022): void`
    - Yaw += lookDX·sens. Pitch −= lookDY·sens, clamped to ±1.4.
    - Move with forward = (sin yaw, −cos yaw) and right = (cos yaw, sin yaw), normalised.
    - Sprint (7 m/s) only while stamina > 0, draining 1/6 per second. Walk is 4 m/s.
    - Regen at 1/8 per second once `sinceSprint` ≥ 1.
    - Substep so each move is ≤ 0.25 m, resolving collisions each substep.
    - `noisy` = sprinting and moving.

- [ ] **Step 1: Write the failing tests**

```ts
const r = CONFIG.PLAYER.radius;
test('edgeBox dims', () => {
  const e = edgeBetween(cellIdx(15, 15), cellIdx(16, 15)); const b = edgeBox(e);
  expect(b.maxX - b.minX).toBeCloseTo(0.6); expect(b.maxZ - b.minZ).toBeCloseTo(4.6); expect(b.line).toBe('z');
  expect((b.minX + b.maxX) / 2).toBeCloseTo(2);
});
test('static push-out to the face', () => {
  const b = edgeBox(edgeBetween(cellIdx(15, 15), cellIdx(16, 15)));
  const p = resolveCircle(1.5, 0, r, [b]); expect(p.x).toBeCloseTo(b.minX - r); expect(p.z).toBeCloseTo(0);
});
test('moving box pushes perpendicular, never along (Review Focus 2)', () => {
  const b = { ...edgeBox(edgeBetween(cellIdx(15, 15), cellIdx(16, 15))), moving: true };
  const p = resolveCircle(2, 2.1, r, [b]); // centre inside the box, near its end
  expect(p.z).toBeCloseTo(2.1); expect(p.x).toBeCloseTo(b.maxX + r);
});
test('walk and sprint speeds, stamina', () => {
  const open: BoxSource = () => []; const p = newPlayer(cellIdx(15, 15));
  stepPlayer(p, { forward: 1, strafe: 0, sprint: false, lookDX: 0, lookDY: 0 }, open, 1); expect(p.z).toBeCloseTo(-4);
  for (let i = 0; i < 65; i++) stepPlayer(p, { forward: 1, strafe: 0, sprint: true, lookDX: 0, lookDY: 0 }, open, 0.1);
  expect(p.stamina).toBeCloseTo(0, 1); expect(p.noisy).toBe(false); // out of stamina → walking, quiet
  for (let i = 0; i < 90; i++) stepPlayer(p, { forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0 }, open, 0.1);
  expect(p.stamina).toBeCloseTo(1, 1);
});
test('no tunnelling at max dt (Review Focus 1)', () => {
  const walls = new Uint8Array(EDGE_COUNT); const e = edgeBetween(cellIdx(15, 15), cellIdx(15, 14)); walls[e] = 1;
  const p = newPlayer(cellIdx(15, 15)); p.z = -1.2;
  for (let i = 0; i < 10; i++) stepPlayer(p, { forward: 1, strafe: 0, sprint: true, lookDX: 0, lookDY: 0 }, staticBoxSource(walls), 0.1);
  expect(p.z).toBeGreaterThan(-2 + 0.3 + r - 1e-6);
});
```

- [ ] **Step 2: Run `npx vitest run tests/game`.** Expected: FAIL.
- [ ] **Step 3: Implement both modules** with the signatures above.
- [ ] **Step 4: Run `npx vitest run`.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat: grid collision and player movement with stamina"`.

---

### Task 7: First playable 3D maze (static, daylight)

**Files:**
- Create: `src/render/scene.ts`, `src/render/textures.ts`, `src/render/maze.ts`, `src/game/input.ts`, `src/game/Game.ts`
- Modify: `src/main.ts`, `src/ui/styles.css`
- Test: `tests/render/maze.test.ts`, `tests/game/loop.test.ts`

**Interfaces:**
- Consumes: `createWorld`, `wallsForState`, collision, player.
- Produces:
  - `createScene(container: HTMLElement): { renderer; scene; camera; resize(): void }`. Resize runs on window resize, and the pixel ratio is capped at 2.
  - `makeTextures(): { stone; floor; grass; groove; vine; paper }`: CanvasTexture or DataTexture, generated procedurally.
  - `interface MazeMeshes { group: THREE.Group; fixed: THREE.InstancedMesh; boundary: THREE.InstancedMesh; shift: THREE.Mesh[]; grooves: THREE.Mesh[]; gateLeaves: THREE.Mesh[]; vaultDoors: THREE.Mesh[] }`
  - `buildMazeMeshes(world: World, tex): MazeMeshes`
    - `fixed` has one instance per edge with `world.fixed[e] === 1`.
    - `boundary` has 124 instances.
    - Per-instance colour comes from the sector's `wallColor` (the Yard is neutral).
    - `shift` has length `shiftWalls.length`, and so does `grooves`. A groove is an 8.6 m dark strip along the two-edge line.
    - `gateLeaves` has length 8 (two half-leaves per gate) and `vaultDoors` has length 2.
    - The floor is one plane, with a grass texture over the Yard.
  - `clampDt(dt: number): number` = `min(dt, 0.1)`
  - `class Game`
    - `constructor(container, uiRoot, seed: number)`, `start()`, `stop()`
    - Owns world, player, scene and input.
    - Uses `requestAnimationFrame`, and steps logic with `clampDt`.
  - `class Input`: WASD, mouse delta, Shift, and edge-triggered E/F/Tab/Esc.
    - `poll(): MoveInput & { interact; lantern; journal; pause; holdBreath: boolean }`
    - `requestLock()`, `locked: boolean`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/maze.test.ts (three.js builds geometry without WebGL in Node)
test('mesh counts match the world', () => {
  const w = createWorld(7); const m = buildMazeMeshes(w, makeTextures());
  expect(m.fixed.count).toBe([...w.fixed].filter(v => v === 1).length);
  expect(m.boundary.count).toBe(124); expect(m.shift).toHaveLength(w.shiftWalls.length);
  expect(m.grooves).toHaveLength(w.shiftWalls.length); expect(m.gateLeaves).toHaveLength(8); expect(m.vaultDoors).toHaveLength(2);
});
// tests/game/loop.test.ts
test('clampDt (Review Focus 1)', () => { expect(clampDt(5)).toBe(0.1); expect(clampDt(0.016)).toBe(0.016); });
```

`makeTextures` must work in Node for this test. When `document` is undefined, it falls back to `DataTexture`.

- [ ] **Step 2: Run `npx vitest run tests/render tests/game/loop.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement the modules.**
  - Lighting: a fixed midday light, with a `HemisphereLight` and a `DirectionalLight`. The shadow map is 2048 and the shadow camera covers ±40 m around the player.
  - Fog far is 60 m.
  - The camera sits at eye height 1.7 m.
  - Collision uses `staticBoxSource(wallsForState(world, world.states[0], {gatesClosed:false, openVaults:[]}))`.
  - `main.ts` starts `new Game(app, ui, seed)` with a random seed. Clicking the canvas requests pointer lock.
- [ ] **Step 4: Run `npx vitest run && npx tsc --noEmit`.** Expected: PASS.
- [ ] **Step 5: Verify in Chrome.** Run `npm run dev` and open `http://localhost:5173`, then check:
  - The towering walls render with sector tints.
  - Clicking locks the mouse, and WASD and mouse look work.
  - The player slides along walls and can't pass through them.
  - Gates are open, and grooves are visible on the floor.
  - No console errors. Note the FPS from `renderer.info` and a frame-time average logged once a second.
- [ ] **Step 6: Commit** with `git commit -m "feat: first playable static 3D maze"`.

---

### Task 8: Day/night lighting, moving walls, debug clock

**Files:**
- Create: `src/render/sky.ts`, `src/ui/debug.ts`
- Modify: `src/render/maze.ts` (add `applyPoses`), `src/game/collision.ts` (add `liveBoxSource`), `src/game/Game.ts`
- Test: `tests/render/sky.test.ts`, `tests/game/movingWalls.test.ts`

**Interfaces:**
- Consumes: `GameClock`, timeline poses.
- Produces:
  - `interface Sky { sunDir: {x,y,z}; sunColor: number; sunIntensity: number; ambient: number; fogColor: number; fogFar: number; background: number; isMoon: boolean }`
  - `skyAt(tp): Sky`
    - Day: the sun arcs east→west, elevation > 0.
    - Dusk: low, red-orange.
    - Night: a cold blue moon, `isMoon` true, `fogFar` 25.
    - Dawn: blends.
    - Day `fogFar` is 60.
  - `applySky(sky, lights, scene)`
  - `applyPoses(m: MazeMeshes, world, tp)`:
    - Shift wall i sits at `lerp(edgeCenter(edges[0]), edgeCenter(edges[1]), pose)`.
    - Gate half-leaves slide from inside the adjacent Yard-boundary wall into the gate gap.
    - Vault doors rise from the floor: height = pose · 10 m.
  - `liveBoxSource(world, tp): BoxSource`:
    - The `fixed` walls plus boundary boxes.
    - Shift-wall boxes at their pose, gate-leaf boxes at their pose, and vault-door boxes when pose > 0.1. All of these have `moving: true`.
  - `Game` gains `clock: GameClock` and a `timeScale`.
    - Each frame it calls `clock.advance(dt·timeScale)`, then `applyPoses` and `applySky`.
    - Walls grind with a slight camera shake within 12 m of a moving wall (the builder picks the amplitude).
    - A moving wall's base gives off dust: a small `THREE.Points` puff per moving wall, recycled from one pool of 512 points.
  - `class DebugOverlay`, enabled by `?debug=1`:
    - A top-down canvas showing walls and the player.
    - Readouts: day, phase and t, state index, FPS.
    - Keys: 1/2/3 set `timeScale` to 1/10/60, N jumps the clock to the next wave time, D jumps to the next dawn.
    - Later tasks register more keys through `debug.addKey(key, label, fn)`.

- [ ] **Step 1: Write the failing tests**

```ts
test('sky phases', () => {
  expect(skyAt({ day: 1, phase: 'day', t: 120 }).sunDir.y).toBeGreaterThan(0.5);
  expect(skyAt({ day: 1, phase: 'day', t: 120 }).fogFar).toBe(60);
  const n = skyAt({ day: 1, phase: 'night', t: 60 }); expect(n.isMoon).toBe(true); expect(n.fogFar).toBe(25);
});
test('gate close sequence never leaves the player inside a wall (Review Focus 2)', () => {
  const w = createWorld(7); const g = w.base.gateEdges.N; const c = edgeCenter(g);
  let pos = { x: c.x + 0.05, z: c.z };
  for (let t = 45; t <= 60; t += 0.5) {
    const boxes = liveBoxSource(w, { day: 1, phase: 'dusk', t })(pos.x, pos.z);
    pos = resolveCircle(pos.x, pos.z, CONFIG.PLAYER.radius, boxes);
  }
  const final = liveBoxSource(w, { day: 1, phase: 'night', t: 0 })(pos.x, pos.z);
  for (const b of final) expect(pos.x > b.minX && pos.x < b.maxX && pos.z > b.minZ && pos.z < b.maxZ).toBe(false);
  expect(worldToCell(pos.x, pos.z)).not.toBe(-1);
});
test('vault door blocks only above 0.1', () => {
  const w = createWorld(7); const v = w.vaults[0]; const dc = edgeCenter(v.door);
  const has = (tp: TimePoint) => liveBoxSource(w, tp)(dc.x, dc.z).some(b => Math.abs((b.minX + b.maxX) / 2 - dc.x) < 0.01 && Math.abs((b.minZ + b.maxZ) / 2 - dc.z) < 0.01);
  expect(has({ day: 2, phase: 'night', t: 100 })).toBe(false); expect(has({ day: 2, phase: 'day', t: 0 })).toBe(true);
});
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement** the modules above.
- [ ] **Step 4: Run `npx vitest run && npx tsc --noEmit`.** Expected: PASS.
- [ ] **Step 5: Verify in Chrome** at `http://localhost:5173/?debug=1`:
  - At ×60, the sun sweeps and the shadows move through the corridors.
  - Dusk turns red-orange, the gates slide shut, and night turns blue.
  - Press N: walls in 2 sectors slide along their grooves over about 9 s.
  - Standing in a gate as it closes pushes you to one side.
  - The FPS readout stays at about 60.
- [ ] **Step 6: Commit** with `git commit -m "feat: day/night sky, moving walls, gates, vault doors, debug clock"`.

---

### Task 9: Props, pages, exit panel, sleeping

**Files:**
- Create: `src/render/props.ts`, `src/render/landmarks.ts`, `src/ui/glyphs.ts`, `src/ui/exitPanel.ts`, `src/game/interact.ts`
- Modify: `src/game/Game.ts`, `src/ui/debug.ts`
- Test: `tests/game/interact.test.ts`, `tests/ui/exitPanel.test.ts`, `tests/ui/glyphs.test.ts`

**Interfaces:**
- Consumes: `World`, `RunState`, rules, timeline.
- Produces:
  - `GLYPHS: readonly string[]`: 12 distinct, original SVG path strings in a 0..100 viewBox. Also `glyphCanvas(id, size): HTMLCanvasElement | null`, which returns null in Node.
  - `type Interaction`, one of:
    - `{kind:'page'; page:number}`
    - `{kind:'hide'; spot:number}`
    - `{kind:'exit'}`
    - `{kind:'bedroll'}`
  - `anchorOf(cell, side): {x,z}` = the cell centre moved 1.5 m toward `side` (the wall face, minus a margin)
  - `findInteraction(p: PlayerState, world: World, run: RunState, tp: TimePoint): Interaction | null`
    - Valid targets: uncollected pages, hide spots, the exit (anchored at the exit cell and side) and the bedroll (at Yard centre (0, 1.5)).
    - A target counts when its anchor is within 1.6 m and within ±60° of facing.
    - The bedroll only counts when `canSleep(tp)` is true: night, or dusk with gate pose 1.
    - The nearest target wins.
  - `canSleep(tp): boolean`
  - `class ExitPanelModel`
    - `constructor(code: number[])`, `entered: number[]`
    - `press(glyph): void` (ignored past 6), `clear()`
    - `submit(): 'win'|'wrong'|'incomplete'`, which clears the entry on 'wrong'
  - Props in `props.ts`, each returning a `THREE.Object3D`:
    - `buildPage(pp)`: a paper quad on the wall with a faint emissive glow, removed when collected
    - `buildHideSpot(h)`: a dark recess plane plus hanging vine planes
    - `buildExit(exit)`: a carved door plus a 6-dial panel, dark until `exitUnlocked`, lit afterwards
    - `buildYardProps()`: bedroll, campfire with a flickering light, crates
  - `buildLandmark(kind, cell): THREE.Object3D`: 8 builders made from primitives, placed against a wall in the cell.
  - Game wiring:
    - E on a page sets `run.pages[i]`, opens a page overlay showing the glyph and the hint, and shows a toast "Page n/6".
    - E on the exit opens the exit panel overlay when unlocked. Otherwise a prompt says "The panel is dark (n/6 pages)".
    - A 'win' result triggers the door-open animation, then `status = 'won'`, then the end screen (a stub that Task 14 finishes).
    - E on the bedroll fades to black, then `clock.wakeAtDawn(clock.day)`.
    - The prompt text shows at bottom centre.
  - New debug keys: P grants all pages, R reveals pages, exit and vaults on the debug map.

- [ ] **Step 1: Write the failing tests**

```ts
const W = createWorld(7), day: TimePoint = { day: 1, phase: 'day', t: 10 };
const facing = (cell: number, side: Dir) => { const a = anchorOf(cell, side); const c = cellCenter(cell); const p = newPlayer(cell);
  p.yaw = Math.atan2(a.x - c.x, -(a.z - c.z)); return p; };
test('page in reach and in view', () => {
  const pp = W.pages[0]; expect(findInteraction(facing(pp.cell, pp.side), W, newRun(), day)).toEqual({ kind: 'page', page: 1 });
});
test('collected page is ignored; facing away finds nothing', () => {
  const pp = W.pages[0]; const run = newRun(); run.pages[0] = true;
  expect(findInteraction(facing(pp.cell, pp.side), W, run, day)?.kind).not.toBe('page');
  const p = facing(pp.cell, pp.side); p.yaw += Math.PI; expect(findInteraction(p, W, newRun(), day)?.kind).not.toBe('page');
});
test('bedroll only when sleep allowed', () => {
  expect(canSleep({ day: 1, phase: 'day', t: 10 })).toBe(false); expect(canSleep({ day: 1, phase: 'dusk', t: 50 })).toBe(false);
  expect(canSleep({ day: 1, phase: 'dusk', t: 60 })).toBe(true); expect(canSleep({ day: 1, phase: 'night', t: 1 })).toBe(true);
});
test('exit panel', () => {
  const m = new ExitPanelModel([1, 2, 3, 4, 5, 6]);
  [1, 2, 3].forEach(g => m.press(g)); expect(m.submit()).toBe('incomplete');
  [4, 5, 7].forEach(g => m.press(g)); expect(m.submit()).toBe('wrong'); expect(m.entered).toEqual([]);
  [1, 2, 3, 4, 5, 6, 9].forEach(g => m.press(g)); expect(m.entered).toHaveLength(6); expect(m.submit()).toBe('win');
});
test('12 distinct glyphs', () => expect(new Set(GLYPHS).size).toBe(12));
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement the modules and the Game wiring** above.
- [ ] **Step 4: Run `npx vitest run && npx tsc --noEmit`.** Expected: PASS.
- [ ] **Step 5: Verify in Chrome** with `?debug=1`:
  - Walk to page 1 (R shows where it is), read it, and see the toast.
  - Each sector's landmark is distinct.
  - Press P, walk to the exit, enter the wrong code (buzz and clear), then the right one (the door opens).
  - At night in the Yard, the bedroll skips to dawn.
- [ ] **Step 6: Commit** with `git commit -m "feat: landmarks, pages, exit panel, sleeping"`.

---

### Task 10: Map memory, journal, HUD

**Files:**
- Create: `src/core/los.ts`, `src/core/mapMemory.ts`, `src/ui/hud.ts`, `src/ui/journal.ts`
- Modify: `src/game/Game.ts`
- Test: `tests/core/los.test.ts`, `tests/core/mapMemory.test.ts`

**Interfaces:**
- Produces:
  - `segmentClear(walls: Walls, ax, az, bx, bz): boolean`: a DDA over the cells, false if any crossed edge is a wall or the segment leaves the grid.
  - `visibleCells(walls, x, z, range: number): number[]`: cells whose centre is within `range` and has a clear segment.
  - `class MapMemory`
    - `seen: Int16Array` (−1 = never)
    - `constructor(saved?: number[])`
    - `markSeen(cells: number[], stateIndex: number)`
    - `isStale(world, cell, currentIndex): boolean`: true when the cell's sector appears in `shiftedSectors[k]` for some k in `(seen[cell], currentIndex]`
    - `wallsAsSeen(world, cell): Record<Dir, boolean>`: from `wallsForState(world, world.states[seen[cell]], {gatesClosed:false, openVaults:[]})`
    - `toJSON(): number[]`
  - Game calls `markSeen` 4 times per second. The range is 20 m by day, 15 m with the lantern at night and 6 m without it.
  - `class Hud`:
    - `update({ yaw, stamina, day, phase, phaseProgress, pages, prompt, toast, breath? })`
    - Compass strip (top centre, 8 labels sliding with yaw)
    - Stamina bar (bottom centre, hidden when full)
    - Day counter and sun dial (top left)
    - Pages n/6 (top right)
    - Prompt (bottom), toast (centre, fades after 2.5 s)
    - Breath meter (only when `breath` is given)
  - `class Journal`:
    - `open(tab: 'map'|'pages'|'code')`, `close()`, `isOpen`, `render(world, memory, run, player, stateIndex)`
    - The map is a canvas with pencil-style walls. Stale cells are drawn at 40% opacity with hatching. It marks the player arrow, landmarks seen, the Yard outline, and the exit and vault once seen.
    - Pages lists the collected pages in full. Code shows the 6 slots.
    - Tab toggles the journal, and it **does not pause time** (my call; Esc pauses).

- [ ] **Step 1: Write the failing tests**

```ts
test('segmentClear', () => {
  const w = new Uint8Array(EDGE_COUNT);
  expect(segmentClear(w, 0, 0, 0, -12)).toBe(true);
  w[edgeBetween(cellIdx(15, 14), cellIdx(15, 13))] = 1; expect(segmentClear(w, 0, 0, 0, -12)).toBe(false);
});
test('visibleCells respects walls and range', () => {
  const w = new Uint8Array(EDGE_COUNT); w[edgeBetween(cellIdx(15, 15), cellIdx(16, 15))] = 1;
  const v = visibleCells(w, 0, 0, 9); expect(v).toContain(cellIdx(15, 13)); expect(v).not.toContain(cellIdx(16, 15)); expect(v).not.toContain(cellIdx(15, 12));
});
test('stale after own sector shifts, fresh after re-seen', () => {
  const W = createWorld(7); const m = new MapMemory();
  const k = W.shiftedSectors.findIndex(s => s.length > 0); const s = W.shiftedSectors[k][0];
  const cell = [...Array(CELL_COUNT).keys()].find(c => sectorOfCell(c) === s)!;
  const other = [...Array(CELL_COUNT).keys()].find(c => sectorOfCell(c) >= 0 && !W.shiftedSectors.slice(1, k + 1).flat().includes(sectorOfCell(c)))!;
  m.markSeen([cell, other], 0);
  expect(m.isStale(W, cell, k)).toBe(true); expect(m.isStale(W, other, k)).toBe(false);
  m.markSeen([cell], k); expect(m.isStale(W, cell, k)).toBe(false);
  expect(new MapMemory(m.toJSON()).seen).toEqual(m.seen);
});
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement the modules and the Game wiring.**
- [ ] **Step 4: Run `npx vitest run && npx tsc --noEmit`.** Expected: PASS.
- [ ] **Step 5: Verify in Chrome:**
  - Explore. The journal map fills in only where you've looked.
  - Press N to trigger a wave. The shifted sectors' cells you saw go faded and hatched until you look again.
  - The compass matches the sun's direction, east in the morning.
  - The HUD stays readable at night.
- [ ] **Step 6: Commit** with `git commit -m "feat: map memory, journal, HUD"`.

---

### Task 11: Husk AI and breath (pure)

**Files:**
- Create: `src/core/husk.ts`, `src/core/hiding.ts`
- Modify: `src/core/pathfind.ts` (add A*)
- Test: `tests/core/husk.test.ts`, `tests/core/hiding.test.ts`, `tests/core/pathfind.test.ts`

**Interfaces:**
- Produces:
  - `astar(walls, from: number, to: number): number[] | null`: the cell path including both ends.
  - `type HuskMode = 'patrol'|'investigate'|'chase'|'search'|'sniff'|'flush'|'stunned'`
  - `interface Husk { id; x; z; heading; mode: HuskMode; path: number[]; timer: number; repath: number; lastSeen: {x:number;z:number}|null; unseen: number; checkSpots: number[]; spot: number }`
  - `newHusk(id, cell): Husk` (mode patrol)
  - `interface PlayerView { x; z; hiddenIn: number; holdingBreath: boolean; lanternOn: boolean; noisy: boolean; justHid: boolean }` (`hiddenIn` is a spot id, −1 when not hidden)
  - `interface HuskEnv { walls: Walls; hideSpots: HideSpot[]; rng: Rng }`
  - `canSee(h, p, walls): boolean`
    - False if hidden.
    - True within 2.5 m regardless of facing.
    - Otherwise needs distance ≤ (lanternOn ? 30 : 8), within ±50° of `heading`, and `segmentClear`.
  - `stepHusk(h, p, env, dt): 'none'|'caught'|'flush'`. The transitions:

    | Mode | What it does | Leaves for |
    |---|---|---|
    | patrol | Walks A* paths to random cells within 8 cells, at 2.5 m/s. | `canSee` → chase. Noise within 14 m → investigate the noise cell. |
    | investigate | Walks to the noise cell. | `canSee` → chase. On arrival → search at that spot. |
    | chase | Moves at 5.5 m/s along the A* path, repathing every 0.5 s, and steers straight at the player once in the player's cell. Updates `lastSeen` and resets `unseen` whenever `canSee`. Within 1.0 m and not hidden → returns `'caught'`. | `justHid` when `unseen === 0`, meaning it saw the player on its previous step → flush (`spot` = `hiddenIn`). `unseen` > 1.5 s → search at `lastSeen`. |
    | search | Runs for 12 s around `lastSeen`, or its own position if null. `checkSpots` = hide spots within 2 cells (Chebyshev), nearest first. It walks to each in turn and sniffs, and each spot is removed from the list once sniffed. Once the list is empty it wanders nearby cells. | `canSee` → chase. Timer done → patrol. |
    | sniff | Stands at the spot for 4 s. | Player hidden here and, after the 0.6 s grace, not holding their breath → returns `'flush'` and goes to stunned. Otherwise, after 4 s → back to search. |
    | flush | Walks to `spot` at chase speed. | On arrival → returns `'flush'` and goes to stunned. |
    | stunned | Freezes for 1.0 s. | → chase. |

  - `interface BreathState { breath: number; holding: boolean }`, `newBreath()` = `{breath: 6, holding: false}`
  - `stepBreath(s, holdKey, dt): { gasped: boolean }`:
    - Holding = holdKey && breath > 0. While holding, breath −= dt; otherwise breath += 1.5·dt, capped at 6.
    - When breath hits 0 while holding: holding becomes false and `gasped` is true.

- [ ] **Step 1: Write the failing tests.** Fixture: `open = new Uint8Array(EDGE_COUNT)`, a grid with no interior walls.

```ts
const env = (spots: HideSpot[] = []) => ({ walls: open, hideSpots: spots, rng: rngFor(1, 'h') });
const pv = (o: Partial<PlayerView>): PlayerView => ({ x: 0, z: 0, hiddenIn: -1, holdingBreath: false, lanternOn: false, noisy: false, justHid: false, ...o });
test('astar', () => { expect(astar(open, cellIdx(0, 0), cellIdx(3, 0))).toHaveLength(4); });
test('sight ranges', () => {
  const h = newHusk(0, cellIdx(15, 15)); h.heading = 0; // facing north (-z)
  expect(canSee(h, pv({ z: -25, lanternOn: true }), open)).toBe(true);
  expect(canSee(h, pv({ z: -25 }), open)).toBe(false);
  expect(canSee(h, pv({ z: -6 }), open)).toBe(true);
  expect(canSee(h, pv({ z: 6 }), open)).toBe(false);
  expect(canSee(h, pv({ z: 2 }), open)).toBe(true);
  expect(canSee(h, pv({ z: -6, hiddenIn: 3 }), open)).toBe(false);
});
test('patrol → chase → caught', () => {
  const h = newHusk(0, cellIdx(15, 15)); h.heading = 0; const p = pv({ z: -6 });
  stepHusk(h, p, env(), 0.1); expect(h.mode).toBe('chase');
  let out = 'none'; for (let i = 0; i < 40 && out === 'none'; i++) out = stepHusk(h, p, env(), 0.1);
  expect(out).toBe('caught');
});
test('hiding while seen → flush → stunned 1 s → chase', () => {
  const spot: HideSpot = { id: 0, cell: cellIdx(15, 13), side: 'W' }; const h = newHusk(0, cellIdx(15, 15)); h.heading = 0;
  stepHusk(h, pv({ z: -7 }), env([spot]), 0.1); expect(h.mode).toBe('chase');
  stepHusk(h, pv({ z: -7, hiddenIn: 0, justHid: true }), env([spot]), 0.1); expect(h.mode).toBe('flush');
  let out = 'none'; for (let i = 0; i < 80 && out === 'none'; i++) out = stepHusk(h, pv({ z: -7, hiddenIn: 0 }), env([spot]), 0.1);
  expect(out).toBe('flush'); expect(h.mode).toBe('stunned');
  for (let i = 0; i < 11; i++) stepHusk(h, pv({ z: -8 }), env([spot]), 0.1); expect(h.mode).toBe('chase');
});
test('sniff: held breath survives, no breath flushes', () => {
  const spot: HideSpot = { id: 0, cell: cellIdx(15, 15), side: 'W' };
  const mk = () => { const h = newHusk(0, cellIdx(15, 15)); h.mode = 'sniff'; h.spot = 0; h.timer = 4; return h; };
  const a = mk(); let out = 'none';
  for (let i = 0; i < 45; i++) out = out === 'none' ? stepHusk(a, pv({ hiddenIn: 0, holdingBreath: true }), env([spot]), 0.1) : out;
  expect(out).toBe('none'); expect(a.mode).toBe('search');
  const b = mk(); out = 'none';
  for (let i = 0; i < 10 && out === 'none'; i++) out = stepHusk(b, pv({ hiddenIn: 0 }), env([spot]), 0.1);
  expect(out).toBe('flush');
});
test('noise → investigate', () => { const h = newHusk(0, cellIdx(15, 15)); h.heading = Math.PI; stepHusk(h, pv({ z: -12, noisy: true }), env(), 0.1); expect(h.mode).toBe('investigate'); });
test('speeds', () => { const h = newHusk(0, cellIdx(10, 15)); h.mode = 'chase'; h.heading = Math.PI / 2;
  const x0 = h.x; stepHusk(h, pv({ x: 0, lanternOn: true }), env(), 1); expect(h.x - x0).toBeCloseTo(5.5, 0); });
test('breath', () => {
  const s = newBreath(); for (let i = 0; i < 59; i++) stepBreath(s, true, 0.1); expect(s.breath).toBeCloseTo(0.1, 1);
  expect(stepBreath(s, true, 0.2).gasped).toBe(true); expect(s.holding).toBe(false);
  stepBreath(s, false, 2); expect(s.breath).toBeCloseTo(3);
});
```

- [ ] **Step 2: Run `npx vitest run tests/core`.** Expected: FAIL.
- [ ] **Step 3: Implement `astar`, `husk.ts` and `hiding.ts`** with the signatures above. `stepHusk` mutates `h`.
- [ ] **Step 4: Run `npx vitest run`.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat: Husk senses and state machine, breath meter"`.

---

### Task 12: Husks in the world, hiding, lantern, caught and sealed

**Files:**
- Create: `src/render/husk.ts`
- Modify: `src/game/Game.ts`, `src/ui/hud.ts`, `src/ui/debug.ts`, `src/render/scene.ts` (lantern light)
- Test: `tests/game/nightFlow.test.ts`

**Interfaces:**
- Consumes: Task 11, Task 3 rules, Task 9 `findInteraction` with kind 'hide'.
- Produces:
  - `spawnHusks(world, night: number): Husk[]`: `HUSKS_PER_NIGHT[night-1]` Husks, cycling through `world.burrows` in a seeded order.
  - `sightRange(lanternOn): number` (30 or 8). Exported for the HUD and debug.
  - `buildHuskMesh(): THREE.Group` plus `animateHusk(g, h, dt)`:
    - Tall (2.6 m), thin stone-and-root body with long arms and trailing root tendrils, faceless.
    - An emissive core sphere with a small PointLight, distance 6.
    - Stop-start "jerky" motion: the mesh catches up to the logical position in bursts.
    - It sinks into the ground over 2 s when despawning.
  - `Game` night flow:
    - On the `phase: night` event: spawn Husks. On `phase: dawn`: they sink and despawn.
    - If the player is outside the Yard and wasn't caught that night: `run.nightsOutside++`.
    - Husk walls = `wallsAt(world, tp)`, recomputed on every `wave` and vault event.
    - Hiding: E on a 'hide' target locks the player at the spot (camera 0.2 m in front of the wall face, view narrowed by vine planes in front of the camera) and forces the lantern off. Space drives `stepBreath`. E again steps out to the anchor. `justHid` is true for exactly one tick.
    - A `'flush'` outcome ejects the player to the spot's anchor, facing away from the wall.
    - Lantern: F toggles a warm PointLight (range 15) on the camera, only at dusk and night.
  - `onCaught()`: also used when sealed in a vault.
    - Close any overlay, fade to black for 1.5 s, and show the text "Taken in the night."
    - `run.caught++`. If `caughtEndsRun(clock.day)` → `status='lost'`. Otherwise → `clock.wakeAtDawn(wakeCycleAfterCaught(clock.day))`.
    - The player respawns at the Yard centre and the Husks are cleared.
  - On `vaultClosed`, if the player's cell is that vault's cell → `onCaught()`. On `vaultWarn`, show the toast "The vault door is grinding shut."
  - On `timeUp` → `status='lost'`.
  - New debug keys: G toggles god mode (outcomes ignored), H spawns a Husk at the nearest burrow. The debug map draws Husks with their mode label.

- [ ] **Step 1: Write the failing tests**

```ts
test('spawn counts per night', () => {
  const W = createWorld(7);
  [1, 4, 7].forEach(n => expect(spawnHusks(W, n)).toHaveLength(CONFIG.HUSKS_PER_NIGHT[n - 1]));
  spawnHusks(W, 7).forEach(h => expect(W.burrows).toContain(worldToCell(h.x, h.z)));
});
test('sight range follows lantern', () => { expect(sightRange(true)).toBe(30); expect(sightRange(false)).toBe(8); });
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement** the modules and the Game wiring.
- [ ] **Step 4: Run `npx vitest run && npx tsc --noEmit`.** Expected: PASS.
- [ ] **Step 5: Verify in Chrome** with `?debug=1`. Use 3 (×60) to reach night, then 1 (×1).
  - The Husks emerge, glow and patrol.
  - The lantern on gets you spotted from far away, the lantern off lets you get close.
  - Hide in vines out of sight. A Husk searching nearby sniffs; holding Space survives it, releasing gets you flushed and chased.
  - Get caught: the fade plays and you wake 2 dawns later (the HUD day jumps by 2).
  - Stay in vault 0 on night 2 past the warning: you're sealed, which counts as caught.
  - Dawn makes the Husks sink away.
  - The FPS readout stays about 60 with 6 Husks (D to night 7, or H).
- [ ] **Step 6: Commit** with `git commit -m "feat: Husks at night, hiding, lantern, caught and sealed flows"`.

---

### Task 13: Sound

**Files:**
- Create: `src/audio/audio.ts`
- Modify: `src/game/Game.ts`
- Test: `tests/audio/audio.test.ts`

**Interfaces:**
- Produces:
  - `heartbeatBpm(nearestHuskDist: number): number`: 60 at ≥ 20 m, 140 at ≤ 3 m, linear in between.
  - `class AudioEngine`, all sound synthesised with WebAudio:
    - `unlock()`, which must be called from a user gesture
    - `setMaster(v)`
    - `footstep(sprint: boolean)`
    - `grindStart(id, pos)` / `grindStop(id)`: lowpassed noise with a rumble, spatial
    - `horn()`: the dusk horn
    - `heartbeat(bpm | 0)`
    - `huskClick(pos)`, `sniff(pos)`, `gasp()`
    - `wind(level 0..1)`
    - `pickup()`, `buzz()`, `doorOpen()`
    - `setListener(x, z, yaw)`
    - Spatial sounds use a `PannerNode` (HRTF).
  - Game wiring:
    - Footsteps every 0.5 s walking and 0.33 s sprinting.
    - The horn on `phase: dusk`. Grind on wave starts, gate closes and vault doors.
    - Husk clicks every 1–3 s each. The heartbeat plays at night while hidden or when a Husk is within 20 m.
    - Wind by day.
    - A sniff when a Husk enters sniff, a gasp on `gasped`.

- [ ] **Step 1: Write the failing test**

```ts
test('heartbeat curve', () => { expect(heartbeatBpm(25)).toBe(60); expect(heartbeatBpm(3)).toBe(140); expect(heartbeatBpm(11.5)).toBeCloseTo(100); });
```

- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement** `audio.ts` and the wiring. Every method is a no-op until `unlock()`.
- [ ] **Step 4: Run `npx vitest run && npx tsc --noEmit`.** Expected: PASS.
- [ ] **Step 5: Verify in Chrome.**
  - After the first click, `AudioContext.state` is `"running"` (check through the JS console).
  - No console errors through a full day/night at ×60.
  - Spatial grind and clicks pan as you turn.
- [ ] **Step 6: Commit** with `git commit -m "feat: synthesised sound"`.

---

### Task 14: Saving, title, pause, settings, end screens

**Files:**
- Create: `src/core/save.ts`, `src/game/pause.ts`, `src/ui/menus.ts`
- Modify: `src/core/rng.ts` (add `seedFromText`), `src/main.ts`, `src/game/Game.ts`
- Test: `tests/core/save.test.ts`, `tests/core/seed.test.ts`, `tests/game/pause.test.ts`

**Interfaces:**
- Produces:
  - `seedFromText(text: string): number | null`
    - Trimmed empty text → null, which means a random seed.
    - All digits → `Number(BigInt(text) % 2n**32n)`, so "007" and "7" give the same seed.
    - Anything else → `hashKey('seed', text)`.
  - `interface SaveData { v: 1; seed: number; cycle: number; pages: boolean[]; caught: number; nightsOutside: number; seen: number[] }`
  - `interface KV { getItem(k): string|null; setItem(k, v): void; removeItem(k): void }`
  - `saveGame(kv: KV | null, data: SaveData): boolean` (never throws)
  - `loadGame(kv: KV | null): SaveData | null`. It returns null on missing data, bad JSON, `v !== 1`, a wrong shape, or a throwing KV.
  - `clearSave(kv)`. The key is `'shiftwall.save.v1'` and the settings key is `'shiftwall.settings.v1'`.
  - Autosave on every `phase: dawn` event whose status is still 'playing', with `cycle = clock.day`.
  - Continue → `new GameClock(..., {day: cycle, phase: 'dawn', t: 0})` with the player at the Yard centre.
  - Win or loss → `clearSave`.
  - `pauseReason(s: { locked: boolean; tabHidden: boolean; menuOpen: boolean; status: RunState['status'] }): 'menu'|'focus'|'ended'|null`
    - The Game freezes logic whenever it isn't null.
    - `focus` shows "Click to resume". Resume calls `requestLock()` from that click.
  - Menus in `menus.ts`:
    - Title: SHIFTWALL, a seed field with placeholder "random", New Game, Continue (disabled when `loadGame` is null), Settings.
    - Pause: Resume, Settings, Quit to title, and the current seed shown.
    - Settings: mouse sensitivity slider, invert Y, master volume. Saved to the settings key.
    - End:
      - win: "Escaped on day N", or lose: "The maze kept you."
      - stats: pages found, nights survived outside, times caught
      - buttons: New Game, Title

- [ ] **Step 1: Write the failing tests**

```ts
const mem = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };
const data: SaveData = { v: 1, seed: 7, cycle: 3, pages: [true, false, false, false, false, false], caught: 1, nightsOutside: 1, seen: [-1, 0, 2] };
test('round trip', () => { const kv = mem(); expect(saveGame(kv, data)).toBe(true); expect(loadGame(kv)).toEqual(data); });
test('bad saves load as null (Review Focus 3)', () => {
  const kv = mem(); kv.setItem('shiftwall.save.v1', '{not json'); expect(loadGame(kv)).toBeNull();
  kv.setItem('shiftwall.save.v1', JSON.stringify({ ...data, v: 0 })); expect(loadGame(kv)).toBeNull();
  kv.setItem('shiftwall.save.v1', JSON.stringify({ v: 1, seed: 'x' })); expect(loadGame(kv)).toBeNull();
  const boom: KV = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
  expect(loadGame(boom)).toBeNull(); expect(saveGame(boom, data)).toBe(false); expect(loadGame(null)).toBeNull();
});
test('seedFromText (Review Focus 4)', () => {
  expect(seedFromText('')).toBeNull(); expect(seedFromText('   ')).toBeNull();
  expect(seedFromText('007')).toBe(seedFromText('7')); expect(seedFromText('7')).toBe(7);
  expect(seedFromText('🌙 maze')).toBe(seedFromText('🌙 maze'));
  const big = seedFromText('9'.repeat(400))!; expect(big).toBeGreaterThanOrEqual(0); expect(big).toBeLessThan(2 ** 32);
  expect(seedFromText('x'.repeat(10000))).toBeTypeOf('number');
});
test('pauseReason (Review Focus 5)', () => {
  const base = { locked: true, tabHidden: false, menuOpen: false, status: 'playing' as const };
  expect(pauseReason(base)).toBeNull(); expect(pauseReason({ ...base, locked: false })).toBe('focus');
  expect(pauseReason({ ...base, tabHidden: true })).toBe('focus'); expect(pauseReason({ ...base, menuOpen: true })).toBe('menu');
  expect(pauseReason({ ...base, status: 'won' })).toBe('ended');
});
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement** the modules and the wiring. `main.ts` now boots into the title screen.
- [ ] **Step 4: Run `npx vitest run && npx tsc --noEmit`.** Expected: PASS.
- [ ] **Step 5: Verify in Chrome:**
  - New Game with seed "7" gives the same maze twice.
  - Play to dawn (×60), reload, and Continue resumes at that dawn with the pages and map kept.
  - Esc, alt-tab and switching tabs all pause, and a click resumes.
  - Settings persist across a reload.
  - Win (debug P plus the code) and lose (debug D to past night 7) both show the end screen, and Continue is disabled afterwards.
- [ ] **Step 6: Commit** with `git commit -m "feat: autosave, title/pause/settings/end screens"`.

---

### Task 15: Full playtest, performance, build

**Files:**
- Modify: whatever the playtest finds. Each fix comes with a regression test where the fix is in `src/core` or `src/game`.

- [ ] **Step 1: Full-loop playtest in Chrome.** Play seed 7 without debug cheats, at ×10 time where waiting is pointless. Confirm:
  - Page 1's hint leads to page 2.
  - Hints 2 and 3 chain correctly.
  - Vault 0 opens mid-night on night 2.
  - The exit panel stays dark until 6/6.
  - Escaping shows "Escaped on day N".
  - Record any confusing moment (an unreadable hint, an unfair catch, a hide spot you can't recognise) as an issue to fix.
- [ ] **Step 2: Performance.**
  - With `?debug=1`, skip to night 7 (D), spawn up to 6 Husks and press N during a wave. The FPS readout must stay ≥ 58.
  - If it drops: merge the static geometry, restrict shadow casters to walls within 40 m, and cut the Husk PointLights to the 3 nearest.
- [ ] **Step 3: Readability pass at night.** Lantern off, walls, paths, vines and Husks must still be tellable apart (spec anti-goal). Tune the moon ambient and fog if they aren't.
- [ ] **Step 4: Run `npx vitest run && npm run build`.** Expected: all tests pass, the build writes `dist/`, and there are no type errors.
- [ ] **Step 5: Commit** with `git commit -m "chore: playtest fixes, performance pass"`.
