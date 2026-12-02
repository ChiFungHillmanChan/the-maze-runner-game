# Lift Detail Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the hatch's lift read as a working machine: a braced headframe, a turning spoked sheave, a winch with a turning drum, a thick rope to a yoke and chains, a worked iron cage with a gate and a plank floor, its load lashed inside, a dressed curb, a bell and a lamp, and guide rails down the shaft. Its place, size, timing and story role do not change.

**Architecture:**
- The static parts are built in `render/base/yard.ts`'s hatch builder, in the yard's existing slots (no new draw in `BASE_CALLS_HIGH`).
- The sheave and the drum's turning parts are one new mesh, `cageWheels`, a child of `CageView`. It wears the leaves' iron material (no new program). Its vertices are turned on the CPU from rest copies, only when the cage's pose changes.
- Every number the static and moving halves share (the sheave, the drum, the run of the rope, the turns) lives in a new pure module, `render/base/lift.ts`.
- The winch's place is one constant in `core/baseLayout.ts`. Its box joins `BASE_SOLIDS`, and the walk graph does not change.

**Tech Stack:** TypeScript, three.js 0.187, Vitest (node environment, no `document`).

**Spec:** `docs/superpowers/specs/2026-12-01-base-detail-design.md`, Part 3 "Lift", plus Constraints, Performance and Delivery.

## Global Constraints

- **Unchanged:** the lift's place, size, timing and story role: `CONFIG.CAGE`, the opening scene's cue times, and `cagePose`. Only the look and the moving details change, and only on the live game. The beta branch replaces the lift.
- **The hatch frame:** `frameOf(hatch)`, which is also `CageView`'s frame. x runs along the hatch's front, +z out of it, with the origin at its middle on the ground.
  - The hatch is `BASE_PROPS`' `cage`, 3 × 3 m at the world origin, front N.
  - So frame x = −world x and frame z = −world z.
  - **The way out** is frame −z, toward `SPAWN`. **The winch side** is frame +z.
- **Draw calls:**
  - The static parts go into the yard's existing slots, so `BASE_CALLS_HIGH` stays 28.
  - The turning sheave and drum are ONE mesh, `cageWheels`: 1 draw and 1 shadow call. It is counted in `CageView`'s own pinned cost.
  - `CageView` costs, by `tests/render/drawCost.ts`:
    - at rest: `{ draws: 3, casting: 2 }`;
    - up with crates: `{ draws: 5, casting: 4 }`.
- **Materials:**
  - `cageWheels` wears `CageView`'s iron material, the leaves' material, which is shown from the start.
  - No new material program anywhere. House materials stay unpatched. No foliage, no HUD element.
- **Every car iron part is a box:** a `BoxGeometry` through `part()`, non-indexed, 36 vertices in a row. `tests/story/opening.test.ts` reads them that way.
- **R11, the way-out gap stays open from the floor to the top band:**
  - The gap is on the car's −z face, between the bars at x = −0.72 and x = 0.48.
  - Nothing new stands in it: no gate leaf, band, grid, chain or rivet.
- **The arrival's third camera** moves in the hatch frame's x = 0 plane.
  - Below 3.9 m nothing new static comes within 0.3 m of that plane, except the curb (≤ 0.45 m).
  - The opening tests in Task 4 are the judge of the moving parts.
- **No new lights** (R12). **No new sounds:** `cageLift` stays.
- **No per-frame allocation:**
  - `LiftWheels.turn` and `CageView.pose` write in place, and do nothing unless the pose changed.
  - Preallocate every `Vector3`/`Matrix4` they use.
- **The baked people tables stay byte-identical.** Never run `npm run bake:people` in this part. `tests/bake.test.ts` must pass untouched.
- **Commands:**
  - `npx vitest run <path>` for focused runs;
  - `npm run typecheck` (exit 0);
  - `npm test` once per task before its commit, always in the foreground.
- **Commits:**
  - Style: `feat(render): … [files]`.
  - Every message ends with these two lines:
    ```
    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
    Claude-Session: https://claude.ai/code/session_01FhFR5PgihvfsnZZuEW6n3y
    ```
- **Never commit** local paths, usernames, keys or `.env` content. Never use `git stash`, `git reset --hard`, `git clean`, `git checkout -- .` or `git restore .`.
- **Browser runs:**
  - Ports 5195/5197/5198 only, never 5391.
  - Never `/usr/local/bin/timeout` around Chrome; prefix Chrome runs with `arch -arm64`.
  - A throwaway Chrome profile, save slot 3 only.

## Review Focus

1. **A reload or clock jump mid-rise.** `pose` goes straight from `null` to any lift. The sheave and drum show exactly that pose's angles, never a drift added up over frames. Pinned in Task 3 ("the same travel always gives the same vertices").
2. **People on the ring way north of the hatch.** The winch stands 0.4 m off the ring line at world z = −3, so no walk-graph edge or place spot comes within a person's radius of it. The baked graph is unchanged. Pinned in Task 1.
3. **The arrival camera passing over the car toward the spawn.** Its eye crosses the shaft about 0.3 m under the yoke. It must stay at least the near plane (0.1 m) from the yoke, every chain link and every static hatch triangle. Pinned in Task 4.
4. **The load:**
   - never shown while the car is hidden;
   - never shown at the same time as the crates in the corner (one mesh);
   - never in the car on the way down after dusk.

   Pinned in Task 5.
5. **The first instant of a rise.** The yoke and chains sit 0.7 m above the car. Nothing may pop above the dark mouth before the car would rise into view, so the rise starts `YOKE_TOP` deeper. Pinned in Task 4.

---

## File Structure

- **Create `src/render/base/lift.ts`:** the lift's shared numbers and pure maths: the sheave, the drum, the run plane, `turnedFrame`, `ropeRun`, `wheelTurns`. It imports only three and `core/baseLayout`.
- **Create `src/render/base/liftWheels.ts`:** `LiftWheels`, the one turning mesh.
- **Modify `src/core/baseLayout.ts`:** `HATCH_WINCH`, `winchBox()`, and the winch box in `BASE_SOLIDS`.
- **Modify `src/render/gfx/paint/baseMask.ts`:** the grass keeps off the winch.
- **Modify `src/render/base/yard.ts`:** the hatch's static half (`cage()` and two small helpers).
- **Modify `src/render/base.ts`:**
  - `CageView` (wheels, rope, travel, load);
  - `carIron`, `carFloor`, `leafParts`, `crateGeometry`;
  - `PULLEY_Y` imported; `ROPE_X` removed; `CAR_H` and `YOKE_TOP` exported.
- **Modify `src/game/baseLife.ts`:** `cageAt` gains `load`, which `draw` passes on.
- **Modify `src/render/shaft.ts`:** guide rails in `wallParts()`.
- **Modify `src/story/scenes/opening.ts`:** one comment (where the car's top meets the leaves).
- **Modify `src/dev/shots.ts`:** the `LIFT_VIEWS` block.
- **Tests:**
  - new: `tests/render/base/lift.test.ts`, `tests/render/base/liftWheels.test.ts`;
  - changed: `tests/core/baseLayout.test.ts`, `tests/render/gfx/baseMask.test.ts`, `tests/render/base/yard.test.ts`, `tests/render/base.test.ts`, `tests/render/lateMaterials.test.ts`, `tests/story/opening.test.ts`, `tests/game/baseLife.test.ts`, `tests/render/shaft.test.ts`, `tests/dev/shots.test.ts`.

---

### Task 1: The lift's numbers, and the winch's place

**Files:**
- Create: `src/render/base/lift.ts`, `tests/render/base/lift.test.ts`
- Modify:
  - `src/core/baseLayout.ts` (`BASE_SOLIDS`, ~line 199; the new constants go above it);
  - `src/render/gfx/paint/baseMask.ts` (`BARE`, ~line 66);
  - `src/render/base/yard.ts` (drop `const PULLEY_Y = 4.05;`, line 33; import it);
  - `src/render/base.ts` (drop `const PULLEY_Y = 4.05;`, ~line 292; import it).
- Test:
  - `tests/core/baseLayout.test.ts` (~100–175);
  - `tests/render/gfx/baseMask.test.ts` (~19);
  - `tests/render/base/yard.test.ts` (the pin test, ~323);
  - unchanged but must pass: `tests/bake.test.ts`, `tests/game/collision.test.ts`.

**Interfaces:**
- **Produces, in `core/baseLayout.ts`:**
  - `export const HATCH_WINCH = { reach: 2.29, turn: (25 * Math.PI) / 180, w: 1.1, d: 0.65 } as const;`
    - The winch's middle stands `reach` m from the shaft's axis.
    - It stands along the direction turned `turn` from the hatch frame's +z toward its +x.
    - It is `w` m along its axle (cranks included) and `d` m deep.
  - `export function winchBox(): BaseBox`, the world-axis box round the turned w × d rectangle.
- **Produces, in `render/base/lift.ts`**, with T = `HATCH_WINCH.turn`:
  - `PULLEY_Y = 4.05`, the sheave's axle height;
  - `SHEAVE_R = 0.4`, the rope's radius round the sheave;
  - `COIL_R = 0.2`, the rope's radius round the drum;
  - `DRUM_Y = 0.75`, the drum's axle height;
  - `ROPE_R = 0.035`, the rope's radius;
  - `BEAM_Y = 4.55`, the capping beam's underside;
  - `RUN = [sin T, 0, cos T]`, the run direction, away from the shaft toward the winch;
  - `AXLE = [cos T, 0, −sin T]`, the axle direction of both wheels (= ŷ × RUN);
  - `SHEAVE_AT = SHEAVE_R·RUN + (0, PULLEY_Y, 0)` ≈ (0.169, 4.05, 0.363);
  - `DRUM_AT = reach·RUN + (0, DRUM_Y, 0)` ≈ (0.968, 0.75, 2.075).
  - The three point and direction constants are typed `readonly [number, number, number]`.
  - `turnedFrame(at: readonly [number, number, number]): THREE.Matrix4`. In the hatch frame: turned by T about y, then moved to `at`. Its local x is `AXLE` and its local z is `RUN`.
  - `ropeRun(): THREE.Vector3[]`, the rope's static run in the hatch frame:
    - from its tangent point on the drum's coil;
    - straight up to its tangent point on the sheave;
    - over the sheave's top, in points no more than 0.1 m apart;
    - to the hanging point `(0, PULLEY_Y, 0)`, exactly on the shaft's axis.
  - `wheelTurns(travel: number): { sheave: number; drum: number }`:
    - the turn in radians about `AXLE` (right-handed): `{ sheave: −travel / SHEAVE_R, drum: −travel / COIL_R }`;
    - `travel` is the rope paid out past the car's top stop, in metres, ≥ 0.

- [ ] **Step 1: Write the failing tests in `tests/render/base/lift.test.ts`.**
  - **`the run and the axle are square, level unit vectors`:**
    - RUN and AXLE both have length 1 and y = 0;
    - their dot product is 0;
    - AXLE equals ŷ × RUN to within 1e-12.
  - **`the sheave hangs the rope on the shaft's axis`:**
    - `SHEAVE_AT − SHEAVE_R·RUN` equals `(0, PULLEY_Y, 0)` to within 1e-9;
    - `SHEAVE_AT` ≈ (0.169, 4.05, 0.363) and `DRUM_AT` ≈ (0.968, 0.75, 2.075), each to 3 decimals;
    - `PULLEY_Y` is 4.05.
  - **`the rope's run: drum to sheave, tangent to both, over the top to the axis`.** For `p = ropeRun()`:
    - **Ends:** `p[0]` ≈ (1.043, 0.840, 2.237) and `p[1]` ≈ (0.320, 4.230, 0.686), each to 2 decimals. `p.at(-1)` is (0, 4.05, 0) to within 1e-9.
    - **In the run plane:** every point's dot with AXLE is 0 (1e-9).
    - **On the coil:** `|p[0] − DRUM_AT| = COIL_R`.
    - **On the sheave:** every point from `p[1]` on is `SHEAVE_R` from `SHEAVE_AT` (1e-6).
    - **Tangent:** `(p[1] − p[0])` is square to `(p[1] − SHEAVE_AT)` and to `(p[0] − DRUM_AT)` (1e-6).
    - **Spacing:** consecutive points from `p[1]` on are ≤ 0.1 m apart.
    - **Over the top:** the highest point is within 0.01 of `PULLEY_Y + SHEAVE_R`.
    - **Clear of the camera's plane:** below 3.9 m every point has |x| ≥ 0.3.
  - **`wheelTurns: rope speed over radius, paying out turns both backward`:**
    - `wheelTurns(0.4)` gives sheave −1 and drum −2 (toBeCloseTo, 9);
    - `wheelTurns(0)` gives 0 and 0 (use toBeCloseTo, since −0 is not 0 to toEqual).
  - **`turnedFrame: local x is the axle, local z the run`:**
    - (1,0,0) transformed as a direction gives AXLE;
    - (0,0,1) gives RUN;
    - the origin goes to `at`.
  - **`the winch's box, and what it keeps clear of`:**
    - `winchBox()` ≈ { minX −1.604, maxX −0.332, minZ −2.602, maxZ −1.548 } (3 decimals);
    - its gap to the hatch's footprint is > 0.04;
    - its maxX ≤ −0.3: off the arrival camera's plane, world x = 0;
    - every `WALK_GRAPH` edge passes ≥ `CONFIG.PEOPLE.radius` from it, using a segment-to-box distance by ternary search, as `tests/render/base.test.ts`'s crates test does;
    - every `placeSpot` of every `PLACE_SLOTS` place is ≥ that radius away.
- [ ] **Step 2: Change the layout and mask tests.**
  - **In `tests/core/baseLayout.test.ts`:**
    - **`no two solid props overlap`:** add `winchBox()` to the list.
    - **`nothing solid … but the hatch rim`:** becomes "… but the hatch's own: its rim and its winch". Filter both out, and expect `BASE_SOLIDS.length - 2`. Add the comment: "the winch stands by the curb on the cross paths, as the hatch does (part 3)".
    - **`BASE_SOLIDS: …`:**
      - the length gains `+ 1`;
      - `keys` contains `key(winchBox())`;
      - the index of the winch's key is the hatch footprint's index + 1.
    - **`the paths: … but the hatch`:** skip the winch box too, with the same reason.
  - **In `tests/render/gfx/baseMask.test.ts`:** `none on any prop …` also checks the winch box grown by `0.25 - 0.01`.
  - **In `tests/render/base/yard.test.ts`'s pin test:**
    - keep `CURB` and `CURB_H` as they are;
    - for `PULLEY_Y`, assert that neither `base.ts` nor `yard.ts` matches `/const PULLEY_Y = /`, and that `lift.ts`'s `PULLEY_Y` is 4.05;
    - the reason, written in the test: "one constant now, in render/base/lift.ts, imported by both: nothing left to keep in step".
- [ ] **Step 3: Run to fail.**
  - Run `npx vitest run tests/render/base/lift.test.ts tests/core/baseLayout.test.ts tests/render/gfx/baseMask.test.ts tests/render/base/yard.test.ts`.
  - Expected: FAIL (no module `lift`, no `winchBox`).
- [ ] **Step 4: Implement.**
  - **`HATCH_WINCH` and `winchBox()`:**
    - They go above `BASE_SOLIDS`. `BASE_SOLIDS` is evaluated at load, so `HATCH_WINCH` must be declared before it.
    - `winchBox()` takes the hatch's four corners through `toWorld(hatch, along, out)`. The centre is (reach·sin T, reach·cos T). The half-extents are w/2 along (cos T, −sin T) and d/2 along (sin T, cos T).
  - **`BASE_SOLIDS`:** in its `flatMap`, the cage prop yields `[footprint(p), winchBox()]`. Update its doc comment.
  - **`baseMask.ts`:** `BARE` gains `winchBox()` grown by `PROP_GROW`.
  - **`ropeRun`:** the upper external tangent between the sheave circle (centre `SHEAVE_AT`, radius `SHEAVE_R`) and the coil circle (centre `DRUM_AT`, radius `COIL_R`), in the run plane. Work in 2-D (s along RUN, y up):
    ```
    d = C2 − C1, cos α = (r1 − r2) / |d|
    n = cos α·d̂ + sin α·d̂⊥   (d̂⊥ = (−d̂.y, d̂.s); take the n with n.s > 0, n.y > 0)
    T1 = C1 + r1·n, T2 = C2 + r2·n
    ```
    The arc runs over the sheave from angle atan2(n.y, n.s) up through π/2 to π, ending at s = 0, y = `PULLEY_Y`.
  - **Imports:** `yard.ts` and `base.ts` import `PULLEY_Y` from `./base/lift` or `./lift`. `lift.ts` must not import `render/base.ts` or `yard.ts`.
- [ ] **Step 5: Run to pass.**
  - Run the four files above, then `npx vitest run tests/bake.test.ts tests/game/collision.test.ts tests/render/base`.
  - Expected: PASS.
  - **If `tests/bake.test.ts` fails, stop.** The winch cut the walk graph or a spot table. Do not re-bake. Report BLOCKED with the failing path's diff; the controller moves the winch.
- [ ] **Step 6: Gate and commit.**
  - Run `npm run typecheck && npm test`.
  - Commit: "feat(render): the lift's shared numbers, and the winch's place by the hatch, solid and off the grass [lift.ts, baseLayout.ts, baseMask.ts]".

### Task 2: The hatch's static half: headframe, winch, rope run, curb, bell, lamp

**Files:**
- Modify: `src/render/base/yard.ts` (`cage()`, lines 175–186; the `YARD_KINDS` comment, line 14)
- Test: `tests/render/base/yard.test.ts` (the footprint test ~46; the hatch test ~226; the yard-wide slot test ~300)

**Interfaces:**
- **Consumes:**
  - from `./lift`: `PULLEY_Y`, `SHEAVE_R`, `COIL_R`, `DRUM_Y`, `ROPE_R`, `BEAM_Y`, `SHEAVE_AT`, `AXLE`, `turnedFrame`, `ropeRun`;
  - `HATCH_WINCH` and `winchBox` from `core/baseLayout`.
- **Produces:** nothing new exported.
- **Two local helpers:**
  - `strut(s: Solid, slot: Slot, a: THREE.Vector3, b: THREE.Vector3, t: number, o: ShapeOpts)`: a t × |ab| × t box whose long axis runs from a to b;
  - `rod(s: Solid, slot: Slot, a: THREE.Vector3, b: THREE.Vector3, r: number, sides: number, o: ShapeOpts)`: a cylinder from a to b.
  - Both get their `rot` from `Quaternion.setFromUnitVectors(ŷ, dir)` as an XYZ Euler, centred at the midpoint (`cyl`/`box` stand on y, so pass `mid.y − len/2`).
- **Sub-frames:**
  - The winch's parts are given in `s.at(frameOf(p).clone().multiply(turnedFrame([DRUM_AT[0], 0, DRUM_AT[2]])), true)`.
  - The sheave's bearings are given in `turnedFrame(SHEAVE_AT)`.
  - Go back with `s.at(frameOf(p), true)`.

What it draws, in the hatch frame, on a prop with p.w = p.d = 3:
- **Curb (stone):**
  - The same outer extents and the same top, `CURB_H` 0.45, as today.
  - Each side is cut into blocks about 0.75 m long, with 0.01 m joints, each tinted from `STONE_TINTS`.
  - An iron lip runs round the inner top edge: stone slot, `IRON`, 0.05 wide (from the inner face at ±1.15 outward), from y 0.42 to exactly 0.45. Nothing overhangs the opening.
- **Mouth:** unchanged.
- **Legs (wood, `OAK`, `PLANK_BAND`):** at x = ±1.32. Each leg is two 0.2 × 0.2 timbers in its x plane, and each timber starts on a 0.3 × 0.08 × 0.3 sole plate on the curb.
  - Front timber: from (±1.32, 0.45, −0.80) to (±1.32, `BEAM_Y`, 0.26).
  - Back timber: from (±1.32, 0.45, 1.25) to (±1.32, `BEAM_Y`, 0.46).
  - A horizontal tie (0.15 square) between them at y 2.2.
  - One diagonal brace (0.12 square) from the front timber at y 1.0 to the back timber at y 2.2.
- **Strap plates and bolts (stone, `IRON`):**
  - A plate 0.22 × 0.3 × 0.012 on each timber's outer face at its top, and at each end of the tie.
  - Two bolt heads (0.04 boxes) on each plate.
- **Capping beam (wood):** along x from −1.6 to 1.6, 0.3 × 0.3, its centre at z 0.36, from y `BEAM_Y` to `BEAM_Y` + 0.3.
- **Sheave mounting (stone, `IRON`), in `turnedFrame(SHEAVE_AT)`:**
  - An axle: a cylinder of r 0.03 along local x, from −0.17 to 0.17.
  - Two bearing blocks (0.08 × 0.12 × 0.12) centred at local x ±0.13 on the axle.
  - Two hanger straps (0.06 wide, 0.03 thick) from each block's top up to the beam's underside.
  - The sheave itself is NOT here: it is `cageWheels` (Task 3).
- **The winch, in its sub-frame** (local x along the axle, local z along the run, +z away from the shaft, y up, origin at its foot):
  - **Two side frames (wood, 0.1 square):**
    - at local x = ±0.33;
    - each two legs from feet (±0.33, 0, ±0.27) up to (±0.33, `DRUM_Y`, 0);
    - a ground sill along z, and a tie at y 0.3.
  - **Two ground sills along x (wood)** joining them at z = ±0.27.
  - **Bearing blocks (stone, `IRON`):** 0.1 × 0.12 × 0.14 on each frame's top.
  - **An axle (stone, `IRON`):** r 0.03, from x −0.42 to 0.42, at y `DRUM_Y`.
  - **The coil (plaster, `ROPE_TINT` = 0xa08a62, base.ts's `ROPE`):**
    - a cylinder of radius `COIL_R + ROPE_R` along x, from −0.22 to 0.22;
    - five 0.02-long ridges of radius `COIL_R + ROPE_R + 0.005`, spaced along it, as windings;
    - it is static, because a coil looks the same at any turn.
  - **The pawl (stone, `IRON`):** a 0.03 × 0.03 × 0.16 bar pivoted on the +x frame's top, sloping down onto the gear's back. The gear itself is `cageWheels`.
  - **Bounds:** every part stays within |local x| ≤ 0.55, |local z| ≤ 0.325 and y ≤ 1.1.
- **The rope run (plaster, `ROPE_TINT`):** a `rod` of radius `ROPE_R`, 8 sides, between each pair of consecutive `ropeRun()` points.
- **The bell:**
  - An iron bracket (stone, `IRON`) from x −1.42 to −1.72 at y 2.6, z 0.2.
  - A bell under it (stone, `BRONZE` = 0x8c6b3c), using `cyl` with `top`: r 0.12, top 0.05, h 0.18, at x −1.60, from y 2.30.
- **The oil lamp:**
  - An iron hook arm (stone, `IRON`) from x 1.42 to 1.68 at y 2.75, z 0.2.
  - Under it, at x 1.60:
    - a cap (stone, `IRON`): a cylinder of r 0.07, h 0.04, at y 2.57;
    - a glass box (glass slot), 0.1 × 0.14 × 0.1, from y 2.43;
    - a base plate (stone, `IRON`), 0.12 × 0.02 × 0.12, at y 2.41;
    - four 0.012 corner wires (stone, `IRON`) round the glass.
  - The glass slot glows at night with the windows (`glassAware`). No light is added.
- **Remove:** the old posts, the old beam and the disc pulley.

- [ ] **Step 1: Change the tests in `tests/render/base/yard.test.ts`.**
  - **`below head height every solid yard prop …`:** for the cage, a low vertex outside its footprint ± 0.12 must lie inside `winchBox()` ± 0.02 (world). Every other prop is unchanged, and each side is still reached. Reason, in the test: "the winch stands beside the curb, outside the hatch's footprint, as its own solid box (part 3)".
  - **`the hatch keeps its curb …`** becomes **`the hatch in part 3: a dressed curb with an iron lip, the dark mouth, braced legs and beam, the sheave's bearings, the winch, the rope's run, a bell and a lamp`**:
    - The slots are `['base:glass', 'base:plaster', 'base:stone', 'base:wood']`.
    - Wood's highest point is `BEAM_Y + 0.3` (6 decimals).
    - Stone's highest point is > `PULLEY_Y + SHEAVE_R` (the hangers reach the beam).
    - In the hatch frame (via `frameOf(p).invert()`), the stone vertices with |x| and |z| ≤ 1.5 and y < 1 top out at 0.45 (6 decimals).
    - The mouth's dark vertices are ≥ 24, as before.
    - Some glass vertex has |frame x| > 1.4 and y > 2.3.
    - Every `ropeRun()` point has a plaster vertex within `ROPE_R + 0.01`.
    - In the winch's frame (`turnedFrame([DRUM_AT[0], 0, DRUM_AT[2]])` from the hatch frame), every vertex outside the footprint and below `HEAD` has |x| ≤ `HATCH_WINCH.w / 2`, |z| ≤ `HATCH_WINCH.d / 2` and y ≤ 1.1, each + 1e-6.
    - Below 3.9 m, no vertex with |frame x| < 0.3 stands above 0.45 m (the arrival camera's plane, R11).
    - `thing(p).triangles` ≤ 3,000.
  - **`the yard things: no slot beyond wood, stone and plaster …`:**
    - the slots become `['base:glass', 'base:plaster', 'base:stone', 'base:wood']`;
    - reason: "the hatch's oil lamp is glass, lit at night with the windows (part 3)";
    - triangles stay < 30,000.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/render/base/yard.test.ts`. Expected: FAIL on the slots and the beam's height.
- [ ] **Step 3: Implement `cage()`** as listed above. Update the `YARD_KINDS` comment and `cage()`'s doc comment.
- [ ] **Step 4: Run to pass.**
  - Run `npx vitest run tests/render/base tests/render/base.test.ts tests/render/gfx`.
  - Expected: PASS, including `compose`'s `BASE_CALLS_HIGH` and the ground test.
  - `tests/story/opening.test.ts` still reads the legacy hatch, so it is untouched here.
- [ ] **Step 5: Gate and commit.**
  - Run `npm run typecheck && npm test`.
  - Commit: "feat(render): the hatch's headframe braced, a winch beside the curb, the rope's run, a dressed curb, a bell and a lamp [yard.ts]".

### Task 3: The turning sheave and drum: one mesh

**Files:**
- Create: `src/render/base/liftWheels.ts`, `tests/render/base/liftWheels.test.ts`
- Modify: `src/render/base.ts` (`CageView`, 552–648: the field, the constructor, `setCar`, `dispose`)
- Test:
  - `tests/render/base.test.ts` (the four-mesh test, ~365–381, and a new cost test);
  - `tests/render/lateMaterials.test.ts` (the cage test, 31–45).

**Interfaces:**
- **Consumes:** `SHEAVE_R`, `COIL_R`, `ROPE_R`, `SHEAVE_AT`, `DRUM_AT`, `AXLE`, `turnedFrame` and `wheelTurns` from `./lift`; `part` and `mergeParts` from `../props`.
- **Produces:**
  - `export class LiftWheels extends THREE.Mesh`:
    - `constructor(material: THREE.Material)`;
    - `readonly sheave: { readonly start: number; readonly count: number }` and `readonly drum: { … }`, the vertex ranges of the non-indexed position attribute;
    - `turn(travel: number): void`;
    - `dispose(): void`, which frees the geometry only.
  - `name = 'cageWheels'`; `castShadow = receiveShadow = true`.
  - It is built in the hatch frame and added to `CageView`, which stands in that frame.

What it holds, all iron, with vertex colours near `IRON` 0x3a3c3e and the flange rims lighter (0x55585a):
- **Sheave**, in `turnedFrame(SHEAVE_AT)`, turning about `AXLE` through `SHEAVE_AT`:
  - a rim `TorusGeometry(SHEAVE_R − 0.01, 0.03, 6, 24)` in the local y-z plane;
  - two groove flanges `TorusGeometry(SHEAVE_R + 0.005, 0.012, 4, 24)` at local x ±0.04;
  - six spoke boxes from the hub to the rim;
  - a hub cylinder, r 0.07, 0.12 long along x;
  - the outer radius stays ≤ `SHEAVE_R + 0.04`, under the beam at 4.55.
- **Drum's turning parts**, in `turnedFrame(DRUM_AT)`, turning about `AXLE` through `DRUM_AT`:
  - two flanges (a cylinder of r 0.28, 0.03 thick, 20 sides) at local x ±0.24, with six bolt heads each at radius 0.22;
  - a ratchet gear at x +0.29: a disc of r 0.2 and 12 tooth boxes at radius 0.22;
  - two crank arms at x ±0.42, opposite ways (one up and one down at rest), each a 0.05 × 0.28 × 0.03 box out to radius 0.28;
  - a handle cylinder of r 0.022 on each arm's end, out to |x| = 0.55.
- **Budget:** ≤ 3,000 triangles.

- [ ] **Step 1: Write the failing tests in `tests/render/base/liftWheels.test.ts`**, on `new LiftWheels(new THREE.MeshStandardMaterial())`:
  - **`one mesh: the sheave and the drum, every vertex in one of them`:**
    - the name is `cageWheels`; it casts and receives;
    - the geometry is non-indexed;
    - the two ranges are disjoint and together cover every vertex;
    - ≤ 3,000 triangles.
  - **`turn(travel) turns each part by wheelTurns about the axle through its own middle`:**
    - After `turn(0.2)`, every sheave vertex equals its `turn(0)` position turned by −0.5 rad about `AXLE` through `SHEAVE_AT`.
    - Every drum vertex equals its `turn(0)` position turned by −1.0 rad about `AXLE` through `DRUM_AT`.
    - Positions to within 1e-5; normals likewise, turned as directions.
  - **`the same travel always gives the same vertices`:** `turn(5); turn(0.2)` gives the same position array as a fresh mesh's `turn(0.2)` (1e-6). It is state-free: a reload mid-rise shows the right angles.
  - **`paying out turns them the way the rope runs`:** from `turn(1)` to `turn(1.01)`:
    - the sheave vertex nearest `(0, PULLEY_Y, 0)` moves down;
    - every drum vertex more than 0.05 m above `DRUM_Y` moves toward the shaft: its dot with `RUN` falls.
  - **`its bounding sphere holds every pose`:** after `turn(t)` for t in [0, 0.37, 3.35, 40], every vertex lies inside `geometry.boundingSphere` (+1e-6).
- [ ] **Step 2: Change the cage's tests.**
  - **In `tests/render/base.test.ts`, the four-mesh test** becomes **`the cage draws five meshes, casting as pinned, in smooth standard materials`**:
    - the names are `['cageCar', 'cageCrates', 'cageLeaves', 'cageRope', 'cageWheels']`;
    - `cageWheels` gets `[true, true]`;
    - the rest are unchanged.
    - The reason, in its comment: "part 3 (base detail) adds the turning sheave and drum as one mesh; the rule still pins every mesh the cage draws and its shadow flags".
  - **Add `the cage's own draw cost: at rest 3 draws and 2 shadow calls, up with its crates 5 and 4`:**
    - use `drawCost(v)` from `tests/render/drawCost.ts`;
    - "at rest" is `pose(null, false)`; "up" is `pose(CONFIG.CAGE.hatch + CONFIG.CAGE.liftSeconds + 1, true)`;
    - compare `draws` and `casting` only.
  - **In `tests/render/lateMaterials.test.ts`'s cage test:** `mesh(cage, 'cageWheels').material` is `iron` and `.visible` is true from construction.
- [ ] **Step 3: Run to fail.** Run `npx vitest run tests/render/base/liftWheels.test.ts tests/render/base.test.ts tests/render/lateMaterials.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - **In the constructor of `LiftWheels`:**
    - Build both parts, each with `mergeParts` then `applyMatrix4(turnedFrame(...))`, and merge the two, keeping their vertex ranges.
    - Keep `Float32Array` rest copies of position and normal.
    - Set `geometry.boundingSphere` once: the union of a sphere per part, centred on its pivot, with radius the largest rest distance from it.
  - **`turn(travel)`:**
    - return if `travel` equals the last value turned to;
    - otherwise, for each part: `makeRotationAxis(AXLE, angle)` on a preallocated `Matrix4`;
    - rewrite its range from the rest copies (position about the pivot, normal as a direction) with preallocated vectors;
    - set `needsUpdate` on both attributes and `geometry.boundingBox = null`, so a later `Box3` read is fresh. The renderer reads only the sphere.
  - **In `CageView`:**
    - `this.wheels = new LiftWheels(this.iron)`, added with the rest;
    - `setCar(y, …)` calls `this.wheels.turn(LEAF_Y - y)`;
    - `dispose()` disposes its geometry.
  - **Graphics settings:** no `makeAware`. Nothing in the wheels depends on the graphics values; its shadow follows the renderer's shadow switch, as the car's does. Say so in its doc comment.
- [ ] **Step 5: Run to pass.**
  - Run the three files, plus `tests/story/opening.test.ts` and `tests/game/baseLife.test.ts`.
  - Expected: PASS.
- [ ] **Step 6: Gate and commit.**
  - Run `npm run typecheck && npm test`.
  - Commit: "feat(render): the sheave and the winch's drum turn with the rope, one mesh in the iron [liftWheels.ts, base.ts]".

### Task 4: A worked cage on a yoke, the rope on the axis, and the opening tests on the hatch as drawn

**Files:**
- Modify:
  - `src/render/base.ts`:
    - `CAR_HALF`/`CAR_H` (~455): export `CAR_H`, and add `export const YOKE_TOP = 0.7;`;
    - `leafParts` (477), `carIron` (492–513), `carFloor` (516);
    - `ROPE_X` (~294): remove it;
    - `CageView` (the rope, `pose`'s rise, `setCar`).
  - `src/story/scenes/opening.ts`: the `HATCH_OPENS` comment, ~82–85.
- Test:
  - `tests/render/base.test.ts`: the timber/UV test ~383, and new car tests;
  - `tests/story/opening.test.ts`: `hatchAsArrival` 290–325, and the test at 470–514.

**Interfaces:**
- **Consumes:**
  - `ROPE_R`, `PULLEY_Y` from `./base/lift`;
  - `cageWheels` from Task 3;
  - the look-C hatch from Task 2, through `addYardThing(new Solid(), HATCH)`.
- **Produces:**
  - `export const CAR_H = 2.3;` and `export const YOKE_TOP = 0.7;` in `render/base.ts`;
  - `export const ROPE_LAY = 0.09;`, the rope's twist pitch in metres.

The car, in its own frame (floor underside at y = 0, h = `CAR_HALF` 1.02):
- **Kept:** the corner posts, the top band (0.08 bars at `CAR_H − 0.04`), the bars every 0.3, and both waist rails, all as today. Keep `gapFrom` (−0.72) and `gapTo` (0.48) from the loop.
- **Removed:** the beam at `ROPE_X`, because it would cross the arrival camera's plane under the top band.
- **Bottom bands (kick plates):** 0.02 thick, from y 0.08 to 0.20, on the +z and ±x sides. On the −z side they run only from each corner to the gap's bar.
- **Wire grid:**
  - horizontal wires (0.012 square) at y 0.4, 0.6 and 0.8;
  - vertical wires (0.012) midway between bars, from 0.2 to 1.0;
  - on the closed sides only, never within (gapFrom, gapTo) on −z.
- **Rivets:** 0.025 boxes on the posts' and bands' outer faces. Nothing of the car goes beyond ±1.035 in x or z.
- **Gate:**
  - It stands open 90° inward, hinged on the gap's bar at x = −0.72. It lies in that bar's line, x = −0.72, from z −0.95 to 0.15 (1.1 m), from y 0.15 to 2.05.
  - Parts: two stiles, three rails (y 0.2, 1.1, 2.0) and pickets every 0.2, all 0.03 or thinner in x; two hinge boxes, 0.04 in x (y 0.5, 1.7); and a latch box on the free stile at y 1.1.
  - Nothing of the gate passes x = −0.70.
  - All are axis-aligned boxes. It always stands open, because R11 keeps the way out open.
- **Yoke:**
  - a bar 0.8 (x) × 0.08 × 0.08, from y `CAR_H + 0.62` to `CAR_H + YOKE_TOP`;
  - a 0.1 × 0.08 × 0.1 socket block at its middle, the same height;
  - nothing of the car is higher.
- **Chains:**
  - four, from the yoke's ends (±0.4, `CAR_H + 0.62`, 0) to the top corners (±0.97, `CAR_H`, ±0.97);
  - links are 0.05 × 0.015 × 0.09 boxes every 0.08 m along the line, their long side along it, every other link rolled 90° about it.
- **Floor (group 0, wood):**
  - ten planks along x, each 2h × 0.08, 0.2 wide in z, with 0.004 gaps, covering z ±h;
  - every top at exactly 0.08, so `CAR_FLOOR` 0.38 holds;
  - tinted by index from `[OAK, 0xc9b49c, 0xe2cfb8, 0xbfa88e]`, with `band: PLANK_BAND`.
- **Budget:** ≤ 4,000 triangles for the car.
- **Leaves (`leafParts`):**
  - two iron straps, `box(len − 0.12, 0.015, 0.07)` at z ±0.7, laid on the plate's top (y 0.03 to 0.045), with a bolt head at each end;
  - the ring handle stays;
  - the plate's underside is unchanged.
- **Rope:**
  - `CylinderGeometry(ROPE_R, ROPE_R, 1, 8)`, translated up 0.5, at x = 0, z = 0 (the sheave's hanging side);
  - `map: ropeTwist()`, an 8 × 8 RGBA `DataTexture`: texel (i, j) is 255 grey when (i + j) mod 8 < 4, else 170; `RepeatWrapping` both ways; `SRGBColorSpace`.
  - `setCar` sets `map.repeat.set(3, (PULLEY_Y − bottom) / ROPE_LAY)` with `offset` 0, so the strands ride with the car.
  - Disposed with the rope.
- **Rope's bottom:** `y + CAR_H + YOKE_TOP` while the car is drawn; otherwise as today.
- **The rise in `pose`:** `const RISE = LEAF_Y + CAR_H + YOKE_TOP + 0.05;` and the car at `LEAF_Y − RISE·(1 − lift)`, so the yoke starts under the mouth. `storyPose` is unchanged.
- **`pose`'s `shown`:** its fields are written in place; no new object per change.

- [ ] **Step 1: Write and change the tests in `tests/render/base.test.ts`.**
  - **`the car: an iron cage of boxes, open at its way out, on a yoke and four chains`.** With `storyPose(1, 1)`, in `CageView`'s local frame:
    - The iron group's count % 36 is 0, the index is null, and there are ≤ 4,000 triangles.
    - Nothing is below the floor's underside, and nothing is beyond ±1.035 in x or z.
    - The highest point is `CAR_H + YOKE_TOP` above the floor's underside.
    - An iron box lies within 0.06 of each top corner (±0.97, `CAR_H`, ±0.97) and of each yoke end (±0.4, `CAR_H + 0.62`, 0).
    - **The way out:** no iron box with min.z < −0.9 and min.y < `CAR_H − 0.08` overlaps x ∈ (−0.69, 0.45).
    - **The gate:** the iron boxes lying wholly within x [−0.745, −0.695] together span z from ≤ −0.9 to ≥ 0.1, and y from ≤ 0.2 to ≥ 2.0.
  - **`the rise starts with the whole car under the mouth`:** `pose(CONFIG.CAGE.hatch + 0.01, false)` makes the car visible and its `box(car).max.y` < 0.
  - **`the rope hangs on the shaft's axis, from the sheave to the yoke, its strands riding the car`:**
    - with the car up, `box(rope)`: |centre x| and |centre z| < 1e-6, max.y = `PULLEY_Y`, min.y = `box(car).max.y` (1e-6);
    - the material's `map` is a `DataTexture`, `RepeatWrapping` both ways, `repeat.y` = (`PULLEY_Y` − min.y) / `ROPE_LAY` (1e-6), and `offset.y` 0.
  - **`each leaf has two straps over its plate`:** the leaf geometry's `boundingBox.max.y` is 0.045 (1e-6), and its min.y is unchanged at −0.03.
  - **The timber test's floor half:** "the car's floor is one plain box" becomes "planks":
    - every floor vertex's v lies in `PLANK_BAND` (±1e-6);
    - the floor's top faces (normal +y) span u ≈ 2h (±0.01);
    - the floor group's box is 0 to 0.08 in y and covers ±h.
- [ ] **Step 2: Rework `tests/story/opening.test.ts`.**
  - **`hatchAsArrival` gains:**
    - `body: THREE.Box3`: the floor together with every iron part box whose max.y ≤ floor.min.y + `CAR_H` + 1e-6. It is the cage without its yoke and chains, which is the old `box`.
    - `look: THREE.Mesh[]`: `const s = new Solid(); addYardThing(s, HATCH); s.meshes(DOUBLE)`, where `DOUBLE` maps every `SLOTS` entry to `new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })`. These are already in world coordinates.
    - `wheels: THREE.Mesh`: a twin `new THREE.Mesh(cageWheels.geometry, DOUBLE.stone)` with `matrixAutoUpdate = false` and `matrix`/`matrixWorld` copied from `cageWheels.matrixWorld`.
    - `tris: THREE.Triangle[]`: every triangle of `look` and `wheels`, in the world.
    - `parts` stays (legacy `propParts`) for `groundAt` only. Comment: "the legacy curb has the drawn curb's footprint and top (CURB and CURB_H pinned in yard.test); the walkable tops are read from it".
  - **In the test at 470:**
    - Keep `rc.intersectObject(car)`.
    - Replace the `parts` ray-box check with `expect(rc.intersectObjects([...look, wheels], false).map(...)).toEqual([])`. Comment: "the hatch as drawn in look C (part 3): curb, legs, beam, bearings, winch, rope run, bell, lamp, and the turning sheave and drum; the legacy parts are no longer drawn".
    - The side-plane check and `out` read `body`, not `box`.
    - `grown` becomes `[...iron, floor]`, each expanded by `NEAR`. Each part is read as itself, so the yoke and chains are not a box over the whole car.
    - **Add:** for each eye sample within 4 m (x-z) of `HATCH`, every triangle of `tris` is ≥ `NEAR` from the eye, using `Triangle.closestPointToPoint` with a preallocated target.
    - `others` is unchanged. The winch's box is in `BASE_SOLIDS`, and the eye must stay out of it too.
  - The trailer's car-top test (212) is unchanged. It now reads the yoke's top, which meets the leaves at lift ≈ 0.924, after the hatch is open at 0.910.
- [ ] **Step 3: Run to fail.** Run `npx vitest run tests/render/base.test.ts tests/story/opening.test.ts`. Expected: FAIL (no yoke, no gate, `ROPE_X` rope, one-box floor).
- [ ] **Step 4: Implement** the car, floor, leaves, rope, rise and in-place `shown` as listed above.
  - In `opening.ts`, the comment "The car's top meets the leaves at about lift 0.94, at 6.6 s" becomes "The yoke over the car meets the leaves at about lift 0.924, at 6.5 s".
- [ ] **Step 5: Run to pass.**
  - Run `npx vitest run tests/render tests/story`. Expected: PASS.
  - **If the eye check fails on the yoke:** raise `YOKE_TOP` in steps of 0.05, up to 0.9, and re-run. The trailer test bounds it.
  - If it still fails at 0.9, report BLOCKED with the failing t and the part. Do not move the camera.
- [ ] **Step 6: Gate and commit.**
  - Run `npm run typecheck && npm test`.
  - Commit: "feat(render): the cage worked in iron with a gate, wire, rivets and planks, on a yoke and chains; the rope twisted on the shaft's axis [base.ts, opening.ts]".

### Task 5: The load lashed in the car on its way up

**Files:**
- Modify:
  - `src/render/base.ts`: `crateGeometry` (534–545), `CageView.pose`;
  - `src/game/baseLife.ts`: `cageAt` 85–92, `draw` ~199.
- Test:
  - `tests/game/baseLife.test.ts` (174–195);
  - `tests/render/base.test.ts` (the rise test ~213, plus a new one).

**Interfaces:**
- **Produces:**
  - `cageAt(tp): { s: number; crates: boolean; load: boolean } | null`:
    - by day, `load: cs − riseAt < up`, carried while it rises;
    - after dusk, `load: false`.
  - `CageView.pose(s: number | null, crates: boolean, load = false): void`.

The crates:
- **Geometry:** built round their own origin, at today's frame positions minus `CRATE_CORNER = [−5.2, 0, 4.8]`.
- **Lashings:** each crate gets a rope lashing in the wood slot, coloured `ROPE`, with `band: PLANK_BAND`. One strap goes round its width and one over its lid along its depth, each 0.03 thick and no wider than the slats (w + 0.02). So the crates' box grows by at most 0.015 on top.
- **Where they show:**
  - `crates` true: visible at `CRATE_CORNER`. The corner wins over the load.
  - otherwise `load` and `lift > 0`: visible at `(0, carY + 0.08, 0.6)` (`LOAD_AT`), on the floor against the +z bars, moved with the car each changed pose.
  - otherwise: hidden.
- **Sacks:** none. Cloth needs the plaster slot, which would add a draw and a shadow call the spec does not budget.

- [ ] **Step 1: Write the failing tests.**
  - **In `tests/game/baseLife.test.ts`**, every `cageAt` toEqual gains `load`:
    - `riseAt + 1` → `load: true`;
    - `arriveAt`, `500` and day 18 `arriveAt + 5` → `load: false`;
    - all three dusk lines → `load: false`.
    - Add `at(7, 'day', riseAt + hatch + liftSeconds / 2)` → `{ s: hatch + liftSeconds / 2, crates: false, load: true }`.
    - In the rig part: after `r.frame(at(7, 'day', riseAt + hatch + liftSeconds - 0.3))`, `cageCrates` is visible and its world box's min.y is within 0.01 of the car's floor top (`box(cageCar).min.y + 0.08`).
  - **In `tests/render/base.test.ts`, add `the load rides in the car, inside its bars, clear of the gate and the way out; never with the car hidden`:**
    - **Corner unchanged:** before changing `crateGeometry`, print `box(cageCrates)` from a fresh `CageView` and pin it here (3 decimals). `pose(up, true, true)` gives that box: the corner wins.
    - **In the car:** `pose(hatch + 0.875 * liftSeconds, false, true)` shows the crates. In `CageView`'s local frame, minus the car's position, their box is within x and z ±0.95, has min.z ≥ 0.2, and min.y = 0.08 (1e-3).
    - **Hidden:** `pose(hatch / 2, false, true)`, where the car is hidden, and `pose(null, false, true)` both hide the crates.
  - The existing crates clearance test (~329) and the rise test (~213) must still pass unchanged.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/game/baseLife.test.ts tests/render/base.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as above, and pass `c?.load ?? false` in `BaseLife.draw`. Update both doc comments, `cageAt`'s and `pose`'s.
- [ ] **Step 4: Run to pass.** Run `npx vitest run tests/game tests/render tests/story`. Expected: PASS.
- [ ] **Step 5: Gate and commit.**
  - Run `npm run typecheck && npm test`.
  - Commit: "feat(render): the cage brings its crates up lashed inside, and sets them by the hatch once up [base.ts, baseLife.ts]".

### Task 6: Guide rails down the shaft

**Files:**
- Modify: `src/render/shaft.ts` (`wallParts()`, 32–50)
- Test: `tests/render/shaft.test.ts`

**Interfaces:**
- **Consumes:** nothing new. The shaft stands in `CageView`'s frame (`game/cutscene.ts` copies the cage's quaternion), so its ±x walls face the car's barred ±x sides.
- **Produces:** nothing new.

The rails, merged into the walls' parts (no new draw):
- on each ±x wall at z = 0, from y −`SHAFT_DEPTH` to −0.1:
  - a blade `box(0.06, …, 0.1)` at x = ±1.11, coloured `IRON`;
  - a flange `box(0.04, …, 0.2)` at x = ±1.16;
- brackets `box(0.74, 0.06, 0.08)` from x ±1.16 to ±1.9 every 2.5 m (y = −1.25 − 2.5k), coloured `RIB`.

- [ ] **Step 1: Write the failing test `two guide rails run down the ±x walls, clear of the car`.**
  - The walls' geometry has vertices with |z| ≤ 0.1 and |x| in [1.08, 1.20] on both sides, spanning y from ≤ −39.5 to ≥ −0.5.
  - Every wall vertex above the floor (y > −`SHAFT_DEPTH` + 0.01) has |x| ≥ 1.08 or |z| ≥ 1.08. The car, at ±1.035, passes.
  - The existing tests (≤ 6 draws, a 4 m square, 40 m deep) stay unchanged.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/render/shaft.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the rails and brackets in `wallParts()`, and update the header comment.
- [ ] **Step 4: Run to pass.** Run `npx vitest run tests/render/shaft.test.ts tests/render/lateMaterials.test.ts`. Expected: PASS.
- [ ] **Step 5: Gate and commit.**
  - Run `npm run typecheck && npm test`.
  - Commit: "feat(render): two guide rails down the shaft for the cage [shaft.ts]".

### Task 7: The lift's shot views

**Files:**
- Modify: `src/dev/shots.ts` (`ShotName` ~76–93; the blocks ~252–341; the views map near `'cage-rise'` ~3183; the constants near `CAGE_AT` ~1731)
- Test: `tests/dev/shots.test.ts` (the block helpers ~393–400; every `SHOTS.slice` that counts past `TP_VIEWS`, ~1526, ~1665, ~1670; the third-person test ~1805)

**Interfaces:**
- **Produces:**
  - `export const LIFT_VIEWS = ['lift-close', 'lift-load'] as const satisfies readonly ShotName[];`, appended to `SHOTS` after `TP_VIEWS`;
  - `export const LIFT_AT = { x: -4.5, z: -5.5 };`, the clear north-west quarter, off both cross paths.
  - If another base-detail block already follows `TP_VIEWS` on `origin/main` when this task starts, append after it and count past it the same way.

The views (first person; they shoot on any page):
- **`'lift-close'`:**
  - jump to `{ day: 7, phase: 'day', t: CONFIG.CAGE.riseAt + CONFIG.CAGE.hatch + CONFIG.CAGE.liftSeconds + 20 }`, with the car up and the crates by the hatch;
  - `stand(game, LIFT_AT.x, LIFT_AT.z, yawToward(LIFT_AT.x, LIFT_AT.z, 0, 0), 0.12)`;
  - this shows the winch in front, the headframe, the sheave and the car.
- **`'lift-load'`:**
  - the same stand at `t = riseAt + hatch + 0.875 * liftSeconds`, so lift ≈ 0.957;
  - this shows the car's last stretch with its load lashed inside, and the wheels turned mid-run.

- [ ] **Step 1: Write the failing tests.**
  - Add `const lift = (): number => LIFT_VIEWS.length;`.
  - Count past it everywhere the tests count from the end past `TP_VIEWS`:
    - `afterB()` adds `lift()`;
    - the guide's and TP's slices end at `-tp() - lift()` and `-lift()`;
    - `shotOrder`'s slices before `ENDING_VIEWS` count past `lift()`.
  - **"the third-person views come last …"** becomes "… come last but for the base detail's views": `SHOTS.slice(-5 - lift(), -lift())` equals the TP names.
  - **Add `the lift views: appended last, shot in first person, standing in the clear by the hatch`:**
    - `SHOTS.slice(-lift())` equals `LIFT_VIEWS`;
    - `shotsWanted('?shots=1&only=lift-load,lift-close')` equals `['lift-close', 'lift-load']`;
    - `LIFT_AT` is outside every `BASE_SOLIDS` box, has |x| > 4 and |z| > 4, and is within 9 m of the hatch.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/dev/shots.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the names, the block, the constants and the two views. Add a doc comment on the block in the style of its neighbours ("Part 3's lift close-ups (base detail) …").
- [ ] **Step 4: Run to pass.** Run `npx vitest run tests/dev`. Expected: PASS.
- [ ] **Step 5: Gate and commit.**
  - Run `npm run typecheck && npm test`.
  - Commit: "feat(dev): two lift close-up shot views, the car up and its load coming up [shots.ts]".

### Task 8: Shots, the Low check, the gate, a smoke and the PR

Done by the controller.

- [ ] **Step 1: The "before" tree.**
  - Export it: `git archive e057f764 | tar -x -C <scratch>/before`, then symlink `node_modules` into it.
  - Shoot both trees on port 5197, one at a time.
- [ ] **Step 2: Shots, before and after.**
  - Each command:
    ```
    arch -arm64 node scripts/shots.mjs --out <dir> --presets low,medium,high --port 5197 --only <views> --query env=held
    ```
  - The views:
    - in first person: `cage-rise,shaft,shaft-night,base-afternoon`, plus `lift-close,lift-load` (after only);
    - in third person, with `--query 'env=held&view=third'`: `tp-arrival,tp-trailer,tp-climb`.
  - **Check by eye:**
    - the winch stands clear of the way out;
    - the rope runs drum → sheave → yoke;
    - the sheave and drum have turned between `lift-load` and `lift-close`;
    - the lamp glows on `base-night` if shot;
    - nothing in `tp-climb` or `tp-arrival` crosses the view;
    - in `shaft`, the first-person look up the shaft passes about 4 cm beside the yoke, which shows near the frame's middle. Point this out to the owner.
- [ ] **Step 3: The Low frame time.**
  - Alternate the export and the worktree twice each (A B A B) in one session: `PORT=5197 arch -arm64 bash scripts/bench.sh low`. Low holds the sky's light by itself, and bench.sh takes no query.
  - Compare the `base-noon` and `base-dusk` mean frame times. The branch must be ≤ e057f764 × (1 + 0.01 + the shares of base-detail parts already merged).
  - Record the four means and Low's draw calls per frame in the PR. If the owner is gaming on the Mac, wait, because such runs are void.
- [ ] **Step 4: The full gate.** Run `npm run typecheck && npm test && npm run build`. Expected: exit 0.
- [ ] **Step 5: Production smoke.**
  - Serve the built `dist` on port 5198 and open it in headless Chrome (throwaway profile, `arch -arm64`).
  - Start a New Game in save slot 3 and let the trailer and the arrival play.
  - Expected:
    - the arrival is screenshotted with the car up and the winch in view;
    - no console errors;
    - the run is handed back south of the hatch.
  - Stop the server and remove the profile.
- [ ] **Step 6: The PR to `main`.**
  - Push `feat/lift-detail` and open a PR with `gh pr create --base main`.
  - Title: "Lift detail: braced headframe, turning sheave and winch, a worked cage on a yoke (base detail, part 3)".
  - Body: what changed; the rulings ledger; the shots; the Low numbers; and the attribution lines from the session's system reminder.
  - Send the owner the screenshots and ask whether to merge. **Never merge without the owner's word:** a merge deploys.
  - After the owner merges:
    - watch `main`'s run until the deploy job is green;
    - tell the beta session (`feat/forgotten-beta`) what changed in the base files: `yard.ts`'s `cage()`, `CageView`, `carIron`, `cageAt`'s `load`, `BASE_SOLIDS` and `HATCH_WINCH`, `shaft.ts`'s rails, and `lift.ts`.

---

## Self-Review

- **Spec coverage:**
  - headframe: Task 2;
  - sheave turning at rope speed ÷ radius: Tasks 1 and 3;
  - winch with frame, drum, coil, two cranks, ratchet and pawl, turning, clear of R11: Tasks 1–3;
  - rope drum → sheave → yoke, with four chains: Tasks 1, 2 and 4;
  - cage: frame, bands, grid, gate with hinges and latch, rivets, planks, boxes only: Task 4;
  - stores lashed inside: Task 5 (sacks ruled out, see the ledger);
  - curb, leaves' straps and rings: Tasks 2 and 4;
  - bell and lamp, no sounds: Task 2;
  - shaft rails and rope: Tasks 6 and 4;
  - cost (no new `BASE_CALLS_HIGH` draw; one mesh, 1 + 1, pinned): Tasks 2 and 3;
  - the pinned tests, each kept or changed with its reason: Tasks 1–4;
  - lift close-up view: Task 7;
  - Low 1%, gate, smoke, PR, owner, beta notice: Task 8.
- **Types:** these names are used the same in every task:
  - `wheelTurns`, `ropeRun`, `turnedFrame`, `SHEAVE_AT`, `DRUM_AT`, `AXLE`, `RUN`;
  - `HATCH_WINCH`, `winchBox`;
  - `LiftWheels.turn`;
  - `CAR_H`, `YOKE_TOP`, `ROPE_LAY`;
  - `pose(s, crates, load)`, `cageAt(...).load`;
  - `LIFT_VIEWS`, `LIFT_AT`.
- **Review Focus:** each of the five items has its test in the task named.
- **Rulings for the ledger** (where the spec was silent, or wrong against the code):
  1. **Where the winch stands.** "Opposite the step-out side" is the north band, but the arrival camera's plane (x = 0) runs through it. The winch and the sheave's rope plane are turned 25° off it. The winch is solid (`BASE_SOLIDS`) and stands on the cross paths beside the hatch, so the layout tests get "the hatch's own" exception. The walk graph is not re-baked.
  2. **The rope moves to the shaft's axis.** `ROPE_X` goes from 0.3 to 0, and the car's rope beam goes, because it would block the ON_RIM sight line. A yoke and chains replace them. The rise starts `YOKE_TOP` deeper.
  3. **Sheave size.** R 0.4 (was a 0.3 disc), with the beam raised to an underside of 4.55. The coil and the rope over the sheave are static (they look the same at any turn). The wheels mesh is all iron, so it stays one draw.
  4. **Sacks dropped.** Cloth would add a draw and a shadow call to the cage. The gate always stands open inside (R11).
  5. **The four-mesh rule becomes five meshes,** with the reason written in the test. The opening tests read the hatch as drawn (look C), and `groundAt` stays on the legacy curb (the same footprint and top). `PULLEY_Y` becomes one shared constant.
  6. **The lamp's glass is in the glass slot,** which glows at night with no light. The wheels need no `makeAware`. The Low check uses bench.sh with no env flag, because Low holds the env by itself.
