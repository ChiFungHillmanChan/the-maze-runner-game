# Real-world graphics, stage 3: the maze — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw the maze in look C at its real scale: 30 m walls of coursed stone with caps, a damp mossy foot and rain streaks, flagstones with dirt in the joints, ivy, rubble and weeds near the player, mist at dusk and dawn, and dust where walls grind — on every preset at its own cost, with the night as readable as it is today.

**Architecture:** Every new thing is a builder in a new file (`src/render/maze/` for geometry and materials, `src/render/maze/pure/` for maths Node can test, `src/render/gfx/paint/maze*.ts` for painters), seen on a dev *maze look page* before the game uses it, so the work runs as parallel lanes merged in batches that share no file. The stone is one material patch (parallax relief, weathering by height, the canyon's own light and mist) fed by a small per-run *layout map*; detail near the player is a fixed pool of instances refilled as the player crosses cells. The game takes the new maze last, through one small edit to `maze.ts` that keeps every wall, gate, lock and hook where it is.

**Tech Stack:** TypeScript, three.js 0.187 (`MeshStandardMaterial` with `onBeforeCompile`, `InstancedMesh`, `DataTexture`), the texture worker, cache and upload pacer of stage 1b, the texture sets and `Surfaces` of stage 2, Vite, vitest (Node, no DOM).

**Spec:** `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md` (§2, §5.1–5.3, **§5.5**, §5.8, §5.9, §6.1–6.2, §6.5, §7, §9, §11). Reference: `docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-maze.html` holds the techniques and the numbers to port (its functions are named in each task; anchor on the names, the line numbers drift); `maze-afternoon.jpg`, `maze-afternoon-b.jpg`, `maze-dusk.jpg`, `maze-night.jpg`, `maze-night-lantern.jpg`, `maze-close-wall-base.jpg` are the target, approved by the user. Siblings: `docs/superpowers/plans/2026-11-27-graphics-stage2-base.md` and its pre-flight rulings P1–P19 (`.superpowers/sdd/2026-11-27-graphics-stage2-base/preflight-rulings.md`), which bind here too.

## Global Constraints

- **Where:** each task has its own worktree and branch (`lane/gfx3-tN`) cut from the head of `gfx/real-world`. The controller merges lanes in the batches of *Order*, and runs the gate after each batch. Never the main checkout. Never merge into `design/the-living-maze` or `main`, never push. Only the story session (`desktop-3a`) merges into design.
- **Readiness.** *Lane-ready now*: needs nothing unmerged. *After stage 2 Task 2b*: needs `Surfaces` (`src/render/gfx/surfaces.ts`). *After stage 1b merges*: touches `src/render/scene.ts`, `src/render/gfx/skyDome.ts`, `src/render/gfx/probe.ts`, `src/dev/shots.ts`, `src/dev/bench.ts` or needs 1b's night views. A lane that finds it needs a file outside its task's list stops and tells the controller.
- **Ownership.** Never edit `src/story/**`, `src/people/**`, `src/game/**`, `src/render/props.ts`, `runnerProps.ts`, `storyProps.ts`, `locks.ts`, `landmarks.ts`, `characters.ts`, `clips.ts`, `src/config.ts`, `src/core/**`. They may be imported. The hot files `src/render/maze.ts` and `chunks.ts` are edited only in Task 14, each hunk sent to `desktop-3a` before its commit, each in its own commit. Changes wanted in a story file are written as a patch and offered, never committed (Task 10).
- **Everything stays where it is.** Cells, walls, gates, doors, locks, burrows, hide spots, pages, landmarks, the exit and every story hook keep their positions, sizes and behaviour. Walls stand `CONFIG.WALL_H` (30 m) tall on `CONFIG.CELL` (4 m) cells, `CONFIG.WALL_T` (0.6 m) thick: a corridor is 3.4 m wide. `MazeMeshes`, `Piece`, `applyPoses`, `openExitWall`, `applyVaultGlyphs`, `WallDust` keep their shapes and signatures. Nothing new is solid: the collision never hears of it.
- **What each preset draws** (§6.1; the settings are Texture quality, Detail distance, Fog, smoke & fireflies):

  | Thing | Low | Medium | High | Ultra |
  |---|---|---|---|---|
  | Wall and flagstone sets (4 m a copy) | 512 px | 1024 px | 1024 px | 1024 px |
  | Rock set, plant cards | half size | full | full | full |
  | Walls with caps and plinths, the floor, ivy curtains at any distance | all | all | all | all |
  | Parallax relief on walls and floor | `near`: none | `medium`: to 10 m, fading from 5 | `far`: to 14 m, fading from 7 | `far` |
  | Near detail: rubble, weeds, ferns | `near`: 1 cell out, 12 rocks, 8 tufts, 2 plants a cell | `medium`: 2 cells out, 26, 18, 5 | `far`: 3 cells out, 40, 28, 8 | `far` |
  | Near detail: plinth stones, ivy leaf by leaf | none | 8 stones, 120 leaves a cell | 12 stones, 200 leaves | as High |
  | Mist | `low`: the mist in the stone's own shading | `high`: + 2 drifting sheets a corridor cell near the player | `high` | `high` |
  | Grinding dust | `low`: 35 % of the puffs | all | all | all |
  | Shadows, soft corner shadows, glow | as stage 1b | | | |

- **Draw calls: under 250 on High** in the bench's `maze-nightfall` (6 Husks, the night's wall wave; 166 today) and in the game shots `corridor-afternoon` and `corridor-dusk`. A draw on High is one call, and one more if it casts a shadow. The maze's ledger: each chunk in view costs what it costs today (fixed walls 1 + 1, boundary walls 1 + 1 on edge chunks, shift walls 1 + 1, grooves 1, ivy 1); caps and plinths are part of the walls' own draw. Stage 3 **adds 8 calls** wherever the player stands, pinned in Task 11's test:

  | Part | draws | of them casting |
  |---|---|---|
  | Near detail: rocks, plinth stones, grass tufts, plants, ivy leaves | 5 | 2 (rocks, leaves) |
  | Mist sheets | 1 | 0 |

  The grinding dust is one more call, as it is today, and is already in the 166.

- **Triangles:** the frame stays under 1.5 M (§7). Caps: a wall 36; near detail 350,000 drawn and 180,000 more in the shadow pass at `far`, 15,000 at `near`.
- **No frame over 50 ms after the start settles.** Nothing is built, painted or compiled in play. Every new material is in the scene, shown, when `Game.compileAll` runs, so its program and (through the shadow warm draw) its depth program compile at load. A material's textures never change from none to some: stand-ins are real 1 × 1 textures. Every patched material sets a distinct `customProgramCacheKey` (P5); every instanced mesh that is ever tinted calls `setColorAt` for all its instances at build (P5); every instanced mesh whose instances move sets `frustumCulled = false` (P4).
- **Lowering a setting changes counts, draw ranges or uniforms only**: never `visible`, a geometry, a material, a define or a texture. The one thing written is the near detail's own instance matrices, which are refilled when Detail distance changes exactly as they are when the player crosses a cell (ruling M1).
- **The worker paints every texture.** Painters are pure `PaintJob`s reached through the `TextureBank`; one bank, one worker (P18); `step()` returns true while work is left (P1). No canvas 2D. The one exception is the layout map: `n × 2n` texels of data from the run's world, written at build in under a millisecond (ruling M7).
- **No allocation per frame.** Wind, mist drift and relief are computed in shaders. `eye()` and everything it calls write into arrays made at build and make no object, array or closure, on a cell crossing and on a jump alike.
- **Story rule 1:** nothing carries frame history. After a hard cut, a respawn or a debug jump, the frame drawn next has near detail, mist and fog right for the new camera. **Story rule 2:** no automatic exposure; nothing here reads the clock or changes exposure. `skyAt` and `applySky` keep their signatures; everything that follows the time of day is a pure function of the `Sky` value. A scene's dark (`dimLights`) dims the mist, the bounce light and the sheets by the same share.
- **Night readability (§5.9, the stage 1b rulings R8-1 and R8-1b).** On every preset a player tells walls, paths, hiding spots, people and Husks apart, by day and by night. Measured in Task 14 and Task 16 against `gfx/real-world` as it stands just before Task 14's commit, on Low and High, with stage 1b's night views: `corridor-night`, `hide-night` and `corridor-dusk` mean and p10 no more than 15 % lower and no more than 10 % higher; **the lantern ratio** (`corridor-night-lantern` mean ÷ `corridor-night` mean) within −10 %; the Husk's contrast against the wall behind it at 10 m and 20 m, lantern off and on, and the page glow's crop at 5 m and 15 m, no more than 15 % lower. A miss is not tuned past the levers its task lists: stop and report with the table. The lantern itself (`scene.ts`) and `CONFIG.LANTERN_RANGE` are not changed.
- **The game's fog distances stay** (110 m by day, 48 m at dusk, 25 m at night; `FOG_LEFT_AT_FAR` 0.05). The mockup's 90 m dusk fog is not ported (ruling M6).
- **No new lights.** The sun or moon and the lantern light the maze. Nothing here is a light.
- **Storage:** the two localStorage keys of stage 0 and the IndexedDB database `shiftwall-textures`, nothing else. Never read, write or clear save slots 1 and 2; browser runs use slot 3.
- **Browser checks:** a throwaway headless Chrome profile every time (`mktemp -d`, removed after), never the user's profile or the Chrome extension. Each lane gets a port pair in 5191–5199 from the controller; never 5391.
- **Committed text** holds no home path, no home-relative path, no username and no scratch-folder path. Reports name picture folders; commits do not.
- No new dependencies, no binary assets, three.js stays 0.187. Modules named *pure* import no `three`, no DOM, no `Math.random`, no `performance.now`; they may import `src/core`, `src/config` and other pure modules.
- **The gate, at every commit and after every batch:** `npm run typecheck && npm test && npm run build`, no chunk over 1000 kB (today: three 660 kB, index 700 kB). If the index chunk passes 900 kB, add a `manualChunks` rule that puts `src/render/maze/` in its own chunk.
- **Pictures in every task that draws.** `scripts/shots.mjs` pictures of a corridor view at afternoon, dusk, night and night with the lantern lit, on High and Low, in the session's scratch folder under `shots/s3-<task>-<name>/`. The implementer opens them beside the `maze-*.jpg` of the same time, says in the report what differs, most visible first, and names the folder for the controller to send the user.
- Every commit message ends with the two attribution lines of the implementer's own session (`Co-Authored-By:` and `Claude-Session:`).

## Rulings made in this plan

| # | Ruling | Why |
|---|---|---|
| M1 | Near detail is a fixed pool of instances in cell slots round the player, filled on the page's thread from the layout map: the cells that come into reach are rewritten on a crossing, all of them on a jump or a change of Detail distance, in the same frame. | A jump shows the right detail at once (story rule 1). The whole maze's detail would be tens of millions of instances. A full refill at `far` is 14,210 matrices. |
| M2 | A wall's cap and plinth are boxes in the wall's own geometry and material: their faces show one whole course of the wall set. | No call per chunk is added, a shift wall carries its own, and the exit wall's stand-down takes them with it. |
| M3 | Static walls and the floor map their stone in world metres; a piece that moves (shift wall, gate leaf, door, lock) maps it in its own frame, so the stone rides with it. | Courses line up from wall to wall, and nothing swims on a sliding wall. |
| M4 | The canyon's light lives in the maze's materials: the sky's share falls with depth below the wall tops, and a bounce colour stands in for the walls. `scene.environment` is 1b's, untouched. People, Husks and props keep the open sky's light until stages 4 and 5 take `stonePatch`. | The base shares the scene and must stay open. Brighter figures help the night read. |
| M5 | Mist is a term in the maze's materials and, on `high`, drifting sheets. Things that are not the maze's are covered by the sheets only. | Fog first is a global chunk that unpatched materials cannot feed a uniform to. |
| M6 | The fog's distance is the game's at every time. Only its colour in the corridors changes, at low sun, and its luma stays within R8-1's bound (Task 15). | 48 m at dusk is the run home's sight. The mockup's lesson is the colour: the shade's, not the sun's. |
| M7 | The layout map is data from the run's world, written at build on the page's thread. | It differs every run, is 96,100 texels, and no cache could hold it. |
| M8 | The legacy `vine`, `burrow` and `groove` textures are repainted in look C. | Hide spots, the hiding veil, burrows and grooves match with no edit to a story file. |
| M9 | The maze has its own look page (`/?look=maze`). | `src/dev/baselook.ts` is being edited by stage 2's lanes. |
| M10 | Hanging ivy keeps the faces, widths and slides today's seeded draws give; how far it drops (14–29 m) and climbs (3–9 m) comes from a hash of the face. | The seeded stream, and so every ivy's place, is unchanged. |
| M11 | A zone's tint is today's colour scaled so the new stone's mean matches the legacy stone's (`stoneTint`). | Zones stay as bright and as far apart in hue as today: they are how a player knows where they are. |
| M12 | Near detail keeps out of Yard cells, off bare faces, and 0.6 m clear of any side of a cell with no static wall. | The base owns the Yard; pages, hide spots, landmarks and the exit stay bare; a lock, gate or shift wall never moves through a rock. |
| M13 | The lantern is not changed by this plan. | R8-1b pins its ratio; the picture's lantern is the story session's to OK (open question). |

## Review Focus

1. **A hard cut, a respawn or a debug jump, into the maze or out of it.** Near detail and mist sheets stand round the new camera in the frame drawn next, with nothing left from the old place; the fog's colour is the new place's. → Tasks 8 and 15.
2. **Standing where the maze is not:** in the Yard, at the outer wall, beyond the exit, at a story set off the grid. Nothing asks for a cell that is not there; no throw, no `NaN`, no detail in the Yard. → Tasks 3 and 8.
3. **Pieces that move:** a shift wall mid-slide, a lock rising through a passage, a gate leaf, the exit wall opened. No rock, stone or leaf is left on a wall that moved, stands in a piece's path or on a bare face. → Tasks 3, 8 and 14.
4. **Detail distance or Texture quality changed in play, twice in a row, while the stone is still painting.** The last choice wins, no program changes, the near detail is refilled once, nothing throws. → Tasks 7 and 8.
5. **A scene's dark, a second run on another seed, and a restored graphics context.** `dimLights` leaves no mist or bounce glowing; the second run's layout map is its own world's and the first's is freed; after a restore the stone still reads the layout map. → Tasks 7, 12 and 14; the restore is checked in the browser in Task 16.

## Order

```
Batch A, now, in parallel:             1 maze look page   2 relief sets and stone paints   3 layout map   4 canyon light   5 shapes
Batch B, after A and stage 2's 2b:     6 plant cards (2)   7 stone materials (2, 3, 4, 2b)   8 near detail (3, 5)
Batch C:                               9 far ivy and mist (6, 7)   10 legacy repaints and offered hunks (2, 6, stage 2's Task 5)
Batch D:                               11 the corridor, composed (7, 8, 9)       <- the first whole pictures, before any wiring
Batch E, after stage 1b merges:        12 scene hooks (stage 2's Task 12)   13 Auto's test corridor (11)
Batch F, with the story session's OK:  14 the swap in maze.ts (11, 12)   15 the corridor's fog at low sun (4, 12)
Batch G:                               16 tune, measure, hand off
```

Within a batch no two tasks touch the same file. Picture steps need Task 1 on `gfx/real-world`; a lane cut before it merges `gfx/real-world` in first. Task 8's pictures wait for Tasks 6 and 7 and are taken in batch C.

In the tests below, a helper no Interfaces block names (`alphaShare`, `seamStep`, `mean`, `slotsOf`, …) is local to its test file and does what its name says; a test body shown as `…` is fully said by its title and the comment beside it. `world` is the world `tests/render/maze.test.ts` builds. `HIGH`, `LOW`, `tell`, `tellSky` and `drawCost` come from `tests/render/drawCost.ts`.

---

### Task 1: The maze look page — lane-ready now · batch A

A dev page that shows one maze exhibit at afternoon, dusk, night and night with the lantern lit, in the game's own light, speaking the shots protocol.

**Files:**
- Create: `mazelook.html`, `src/dev/mazelook.ts`, `src/dev/mazeViews.ts` (pure), `src/dev/mazeExhibits/slab.ts`
- Modify: `src/dev/look.ts` (`lookRoute` only), `src/render/gfx/aware.ts` (one field), `tests/purity.test.ts` (one test)
- Test: `tests/dev/mazeViews.test.ts`; extend `tests/dev/look.test.ts`, `tests/render/gfx/aware.test.ts`

**Interfaces:**
- Consumes: `Exhibit` (`src/dev/exhibit.ts`), `LOOK_TIMES`, `LOOK_DEVICE`, `createRenderer`, `createScene`, `applySky`, `skyAt`, `presetValues`, `lumaOf`, `shotPreset`, `startSessionBank`, `pageBankDeps`, `awareIn`, `setWindTime`, as `src/dev/baselook.ts` uses them.
- Produces:
  ```ts
  // src/dev/mazeViews.ts
  export const MAZE_TIMES = ['afternoon', 'dusk', 'night', 'nightlit'] as const;
  export function mazeViews(exhibits: readonly string[], only: string | null): string[];            // '<exhibit>-<time>'
  export function mazeViewTime(view: string): { time: 'afternoon' | 'dusk' | 'night'; lantern: boolean };
  // src/dev/look.ts
  export function lookRoute(url: string): string | null;   // look=1 -> /baselook.html, look=maze -> /mazelook.html, same query
  // src/render/gfx/aware.ts
  export interface Aware { sky?(s: Sky): void; graphics?(v: Readonly<GraphicsValues>): void; eye?(x: number, z: number): void }
  ```
  Each file in `src/dev/mazeExhibits/` exports an `Exhibit` by default. The page calls `eye(camera.x, camera.z)` on every aware thing before each draw.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/dev/mazeViews.test.ts
test('maze views are every exhibit at afternoon, dusk, night and night with the lantern lit', () => {
  expect(mazeViews(['a'], null)).toEqual(['a-afternoon', 'a-dusk', 'a-night', 'a-nightlit']);
  expect(mazeViews(['a', 'b'], 'b-nightlit,a-dusk')).toEqual(['a-dusk', 'b-nightlit']);
  expect(() => mazeViews(['a'], 'a-noon')).toThrow(/a-noon/);
});
test('nightlit is the night with the lantern', () => {
  expect(mazeViewTime('a-b-nightlit')).toEqual({ time: 'night', lantern: true });
  expect(mazeViewTime('a-dusk')).toEqual({ time: 'dusk', lantern: false });
});
// tests/dev/look.test.ts (added)
test('look=maze goes to the maze look page; look=1 still goes to the base one', () => {
  expect(lookRoute('/?shots=1&preset=low&look=maze')).toBe('/mazelook.html?shots=1&preset=low&look=maze');
  expect(lookRoute('/?look=1')).toBe('/baselook.html?look=1');
  expect(lookRoute('/mazelook.html?look=maze')).toBeNull();
});
// tests/render/gfx/aware.test.ts (added)
test('an aware thing may hear where the eye is', () => {
  const seen: number[] = [], o = makeAware(new THREE.Group(), { eye: (x, z) => void seen.push(x, z) });
  awareIn(o)[0].eye!(3, -4); expect(seen).toEqual([3, -4]);
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/dev/mazeViews.test.ts tests/dev/look.test.ts tests/render/gfx/aware.test.ts` — FAIL: no `mazeViews`.
- [ ] **Step 3: Write `mazeViews.ts`, widen `lookRoute`, add `eye` to `Aware`.**
- [ ] **Step 4: Write `mazelook.html` and `src/dev/mazelook.ts`** after `baselook.html` and `src/dev/baselook.ts`, with these differences: exhibits come from `./mazeExhibits/*.ts`; there is no ground slab; the views are `mazeViews`; for each view it applies `skyAt(LOOK_TIMES[time])`, calls `view.setLantern(lantern)`, tells every aware thing the sky, the graphics values and the eye, and draws 30 frames before it logs `SHOT`. `npm run build` must not emit `mazelook.html`.
- [ ] **Step 5: Write `src/dev/mazeExhibits/slab.ts`:** two grey `MeshStandardMaterial` walls 30 m tall and 0.6 m thick on x = ±2, from z = 10 to z = −30, an end wall at z = −30 and a 4 m wide floor, all casting and receiving; eye `[0.35, 1.7, 3.2]`, target `[0.2, 2.6, -1]`.
- [ ] **Step 6: Extend `tests/purity.test.ts`** with one test: every file under `src/render/maze/pure/` (if the directory exists), `src/dev/mazeViews.ts` and any `src/render/gfx/paint/maze*.ts` has no impurities. Later tasks put pure modules there and never edit this test.
- [ ] **Step 7: Run the tests and the gate.** PASS; `dist/` holds no `mazelook.html`.
- [ ] **Step 8: Pictures.** `node scripts/shots.mjs --port <lane port> --query look=maze --only slab-afternoon,slab-dusk,slab-night,slab-nightlit --presets high,low --out <scratch>/shots/s3-1-look`. Eight pictures: the grey canyon is dark at its foot by day, and the lantern lights the near walls at night. If the script refuses the view names, stop and tell the controller: do not edit it.
- [ ] **Step 9: Commit** `feat(dev): a maze look page for stage 3's builders, shot by scripts/shots.mjs`.

---

### Task 2: Relief sets and the stone paints — lane-ready now · batch A

**Files:**
- Create: `src/render/gfx/paint/mazeSets.ts`, `src/render/gfx/paint/mazeCards.ts` (`export const MAZE_CARDS: Readonly<Record<string, SetSpec>> = {}`)
- Modify: `src/render/gfx/paint/pbr.ts` (the `relief` option), `src/render/gfx/paint/sets.ts` (two spreads in `SETS`), `src/render/gfx/painters.ts` (`PAINT_VERSION` + 1)
- Test: `tests/render/gfx/mazeSets.test.ts`; extend `tests/render/gfx/paintSets.test.ts`

**Interfaces:**
- Consumes: `TexelSet`, `setJob`, `setShape`, `standIns` (`pbr.ts`), `mulberry32`, `vnoise`, `fbm`, `smooth`, `mix`, `wrap` (`noise.ts`), `paintJob`, `paintShape`, `paintAll`, `paintWait`.
- Produces:
  ```ts
  // pbr.ts
  export interface Relief { depth: number; cavity: readonly [number, number] }   // metres the height spans; the near and wide cavity gains
  export interface TexelSet /* … */ { relief?: Relief }
  // mazeSets.ts
  export const MAZE_SETS: Readonly<Record<string, SetSpec>>;   // mazewall, mazeflags, mazerock, mazenoise
  export const WALL_COURSE: { readonly lo: number; readonly hi: number };   // metres up the wall's 4 m tile: its tallest course, joints left out
  ```
  A set with `relief` has 3 maps: the albedo keeps the painter's `a` as its alpha (0 in joints and cracks); the normal is the physical slope, `k = depth / (2 · metres / w) / (hi − lo)` over the painted heights' range, with the height, 0..1, in its alpha; the third map holds cavity shade in R (`1 − min(0.8, cavity)`), roughness in G and 0 in B. `strength` is ignored. A relief set stands in opaque, flat, at full height.

  | Set | size | metres | relief | painter (mockup) | seed |
  |---|---|---|---|---|---|
  | `mazewall` | 1024 | 4 | 0.026 m, `[1.8, 0.9]` | `wallPainter` on `courses(R, 4, 7, 0.42, 0.34, 0.7, 0.85)` | 2 |
  | `mazeflags` | 1024 | 4 | 0.05 m, `[1.4, 1.0]` | `flagPainter` on `courses(R, 4, 5, 0.6, 0.45, 0.75, 0.8)` | 9 |
  | `mazerock` | 512 | 1.5 | 0.022 m, `[1.2, 1.0]` | `rockPainter` | 5 |
  | `mazenoise` | 512, `fixed`, `data`, 1 map | 1 | none | `detail`: R streaks, G blotches, B fine, A macro | 13 |

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/gfx/paintSets.test.ts (added)
const tent: TexelSet = { kind: 'texels', maps: 3, size: 64, metres: 1, strength: 0, rough: 0.5, flat: [128, 128, 128],
  relief: { depth: 0.1, cavity: [1, 1] }, paint: (u, _v, o) => { o.h = u < 0.5 ? 2 * u : 2 - 2 * u; o.r = o.g = o.b = 0.5; o.ro = 0.25; o.a = u < 0.1 ? 0 : 1; } };
test('a relief set keeps its mask, leans by the real slope, and carries its height', () => {
  const job = setJob(tent, 64, 64); let steps = 1; while (job.step()) steps++;
  expect(steps).toBe(64 * 4);                                    // albedo, the blurs, the normal, the third map: a row a step
  const n = 64 * 64 * 4, at = (map: number, x: number) => [...job.out.subarray(map * n + (8 * 64 + x) * 4, map * n + (8 * 64 + x) * 4 + 4)];
  expect(at(0, 2)[3]).toBe(0); expect(at(0, 40)[3]).toBe(255);   // the painter's mask
  expect(Math.abs(at(1, 16)[0] - 102)).toBeLessThanOrEqual(1);   // rising 0.2 m a metre: the normal leans back
  expect(Math.abs(at(1, 48)[0] - 153)).toBeLessThanOrEqual(1);
  expect(at(1, 31)[3]).toBeGreaterThan(245); expect(at(1, 0)[3]).toBeLessThan(10);   // the height
  expect(at(2, 16)[1]).toBe(64); expect(at(2, 16)[2]).toBe(0);   // roughness 0.25 in G
  expect(at(2, 0)[0]).toBeLessThan(at(2, 31)[0]);                // the valley is shaded, the ridge is not
});
test('the bytes are the same however the job is stepped', …);
// tests/render/gfx/mazeSets.test.ts — every set painted at 128 px unless said
test('the maze\'s sets and their keys', () => {
  expect(setKeys('high')).toEqual(expect.arrayContaining(['mazewall@1024', 'mazeflags@1024', 'mazerock@512', 'mazenoise@512']));
  expect(setKeys('low')).toEqual(expect.arrayContaining(['mazewall@512', 'mazeflags@512', 'mazerock@256', 'mazenoise@512']));
  expect(paintShape('mazewall@1024')).toEqual({ w: 1024, h: 1024, maps: 3 });
  expect(paintWait('mazewall@1024')).toBe(WORKER_PAINT_MS * 12);
});
test('the wall has recessed joints and flat faces', () => {
  const b = paintAll('mazewall@256'), n = 256 * 256 * 4;
  expect(alphaShare(b, 0, 0)).toBeGreaterThan(0.02); expect(alphaShare(b, 0, 0)).toBeLessThan(0.15);   // texels in a joint
  expect(mean(heightsWhere(b, n, 'joint'))).toBeLessThan(mean(heightsWhere(b, n, 'stone')) - 100);    // of 255
});
test('each set tiles: no step across the seam bigger than inside', …);          // seamStep on every map of every set
test('each set\'s flat colour is its painted mean within 6', …);
test('the flags have fewer, wider joints than the wall, soil-dark', …);         // joint share 0.03..0.2, joint mean luma under 60
test('the noise spreads each channel over at least 180 of 255', …);
test('the tallest course is whole: no joint texel between WALL_COURSE.lo and hi', () => {
  expect(WALL_COURSE.hi - WALL_COURSE.lo).toBeGreaterThan(0.46);
  // every texel of mazewall@256 whose v lies in the course and whose distance to a vertical joint is over 2 cm has alpha 255
});
test('the seven legacy textures are untouched', () => { expect(paintShape('stone')).toEqual({ ...PAINT_SIZE.stone, maps: 1 }); });   // their pins pass unedited
```

- [ ] **Step 2: Run them.** FAIL: no `relief`, no `MAZE_SETS`.
- [ ] **Step 3: Add `relief` to `pbr.ts`.** The job is `4 · h` steps of at most one row each: the albedo rows keep each texel's height and roughness; then a row a step of the two box blurs' horizontal passes (radii `max(2, round(w / 200))` and `max(4, round(w / 40))`, wrapping, as the mockup's `blur`); then the normal rows; then the third map's rows, which finish the blurs down the columns with running sums and write `cavity = (max(0, b1 − h) · c0 + max(0, b2 − h) · c1) / (hi − lo)` as the mockup's `paint` does. `setShape`, `standIns` and the cache key are unchanged.
- [ ] **Step 4: Write `mazeSets.ts`**, porting `courses`, `wallPainter`, `flagPainter`, `rockPainter` and `detail` line for line onto `TexelPainter` (`o.m` becomes `o.a`). `WALL_COURSE` is read off the wall's `courses` at build: the tallest row's bounds, less the joint's 1 cm either side. Add `...MAZE_SETS, ...MAZE_CARDS` to `SETS`; bump `PAINT_VERSION`. Stage 2's Task 5 edits `painters.ts` too: if both lanes bump the version, the merge keeps one more than the higher.
- [ ] **Step 5: Run the tests and the gate.** PASS.
- [ ] **Step 6: Commit** `feat(gfx): relief sets, and the maze's wall, flagstone and rock painted in the worker`.

---

### Task 3: The layout map — lane-ready now · batch A

What the stone's shaders and the near detail know of a run's maze: which sides of each cell hold a wall that never moves, which faces stay bare, the zone, and where the ivy hangs.

**Files:**
- Create: `src/render/maze/pure/layout.ts`
- Test: `tests/render/maze/layout.test.ts`

**Interfaces:**
- Consumes: `World`, `isPermanentWall`, `DIRS`, `cellXY`, `cellIdx`, `edgeCells`, `sectorOfCell`, `isYard`, `N`, `MID` (`src/core`).
- Produces (pure):
  ```ts
  export const WALL_BITS = { N: 1, E: 2, S: 4, W: 8 } as const;     // bare faces are the same bits << 4
  export interface IvyFace { readonly cell: number; readonly side: Dir; readonly hanging: boolean; readonly slide: number; readonly scale: number }
  export interface MazeLayout {
    readonly n: number;             // cells a side
    readonly seed: number;
    readonly cells: Uint8Array;     // n·n·4 — R: wall and bare bits; G: 0 in the Yard, else the zone + 1; B: the cell's own byte, hashed from the seed; A: 255
    readonly ivy: Uint8Array;       // n·n·4, a byte a side in N, E, S, W order — 0: none; else 128 | (hanging ? 64 : 0) | the slide in 0..63 over ±IVY_REACH
  }
  export const IVY_REACH = 1.7;     // (CELL − WALL_T) / 2, as maze.ts's
  export function mazeLayout(world: World, ivy: readonly IvyFace[]): MazeLayout;
  export function wallOn(l: MazeLayout, cx: number, cz: number, side: Dir): boolean;   // off the grid: false
  export function bareOn(l: MazeLayout, cx: number, cz: number, side: Dir): boolean;   // off the grid: true
  export function zoneOf(l: MazeLayout, cx: number, cz: number): number;               // 0 the Yard and off the grid, else zone + 1
  export function ivyOn(l: MazeLayout, cx: number, cz: number, side: Dir): { hanging: boolean; slide: number } | null;
  export function wallDistance(l: MazeLayout, x: number, z: number): number;           // metres to the nearest static wall face, at most 2
  export const LAYOUT_GLSL: string;  // vec4 mazeCell(vec2 xz), float wallDist(vec2 xz); needs `uniform sampler2D tLayout; uniform float uLayoutN;`
  export function fixtureLayout(): { layout: MazeLayout; walls: { x: number; z: number; alongX: boolean }[]; ivy: IvyFace[] };
  ```
  A static wall is `isPermanentWall`. A face is bare when it holds a page, a hide spot or the exit, or its cell holds a landmark (all four sides). Gates, vault doors, the core door, lock passages and both rests of every shift wall are not static walls. `fixtureLayout` is the mockup's corridor in the game's grid, in zone 1 with no Yard: cells centred on x = 0 from z = 8 to z = −28, open to the west at z = −12 into a dead end two cells deep, open to the east at z = −28 into a branch three cells long; 32 walls; ivy hanging on the east face at z = −4, the west face at z = −20 and the end face at z = −28, and climbing on the west face at z = 4 and the east face at z = −16.

- [ ] **Step 1: Write the failing tests**

```ts
const none: IvyFace[] = [], l = mazeLayout(world, none);
test('every wall that never moves is on both cells it stands between', () => {
  let bits = 0; for (let i = 0; i < l.cells.length; i += 4) for (const b of [1, 2, 4, 8]) if (l.cells[i] & b) bits++;
  const fixed = world.fixed.reduce((s, v) => s + v, 0), rim = 4 * N;
  expect(bits).toBe(2 * fixed + rim);
});
test('nothing that moves is a wall: shift walls at either rest, gates, vault doors, the core door, lock passages', …);
test('pages, hide spots, the exit and every landmark\'s cell are bare (Review Focus 3)', () => {
  for (const f of [...world.pages, ...world.hideSpots, world.exit]) { const [x, y] = cellXY(f.cell); expect(bareOn(l, x, y, f.side)).toBe(true); }
  for (const m of world.landmarks) { const [x, y] = cellXY(m.cell); for (const d of DIRS) expect(bareOn(l, x, y, d)).toBe(true); }
});
test('the Yard is zone 0; every other cell its zone + 1', …);
test('off the grid there is no wall, every face is bare, and the zone is 0 (Review Focus 2)', () => {
  for (const [x, y] of [[-1, 0], [0, -1], [N, 3], [3, N], [1e9, -1e9]]) {
    expect(wallOn(l, x, y, 'N')).toBe(false); expect(bareOn(l, x, y, 'E')).toBe(true); expect(zoneOf(l, x, y)).toBe(0); expect(ivyOn(l, x, y, 'S')).toBeNull();
  }
  expect(Number.isFinite(wallDistance(l, 1e9, NaN))).toBe(true);
});
test('ivy is written a byte a side, its slide within a 64th of the reach', () => {
  const [x, y] = [10, 12], cell = cellIdx(x, y), il = mazeLayout(world, [{ cell, side: 'E', hanging: true, slide: 0.7, scale: 1 }]);
  expect(ivyOn(il, x, y, 'E')!.hanging).toBe(true); expect(ivyOn(il, x, y, 'E')!.slide).toBeCloseTo(0.7, 1); expect(ivyOn(il, x, y, 'N')).toBeNull();
});
test('the fixture is the mockup\'s corridor', () => {
  const f = fixtureLayout(); expect(f.walls).toHaveLength(32); expect(f.ivy).toHaveLength(5);
  expect(wallDistance(f.layout, 0, 0)).toBeCloseTo(1.7, 5); expect(wallDistance(f.layout, 1.7, 0)).toBeCloseTo(0, 5);
  expect(wallDistance(f.layout, -4, -12)).toBeCloseTo(1.7, 5);     // in the side opening, its own walls
  expect(wallDistance(f.layout, 0, -12)).toBeCloseTo(1.7, 5);      // the east wall; the west is open
});
test('the same world gives the same bytes; another seed gives others', …);
```

- [ ] **Step 2: Run them.** FAIL: the module does not exist.
- [ ] **Step 3: Write `layout.ts`.** `LAYOUT_GLSL` runs `wallDistance`'s sum on the same numbers: the cell under a point is `floor(xz / CELL + 0.5) + MID`, read with a nearest lookup at the texel's centre; the distance is the least over the cell's walled sides of the distance to that face, and over its four corner squares where a neighbour's wall ends.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Commit** `feat(maze): the layout map — what never moves, what stays bare, the zone and the ivy, cell by cell`.

---

### Task 4: The canyon's light, from the Sky — lane-ready now · batch A

**Files:**
- Create: `src/render/maze/pure/shade.ts`
- Test: `tests/render/maze/shade.test.ts`

**Interfaces:**
- Consumes: `Sky`, `skyAt` (`src/render/sky.ts`, type and tests only), `CONFIG`.
- Produces (pure; every `out` is written and returned, nothing is allocated):
  ```ts
  export type Rgb = [number, number, number];                    // linear light
  export interface Shade { visMin: number; bounce: Rgb; wet: number; mist: number; mistHeight: number; mistColor: Rgb; sheets: number; sheetColor: Rgb }
  export const SHADE_DAY: Readonly<Shade>, SHADE_LOW: Readonly<Shade>, SHADE_NIGHT: Readonly<Shade>;
  export function lowSun(sky: Sky): number;                      // 1 with the sun 8° up or lower, 0 at 30° or higher; 0 under the moon
  export function shadeOf(sky: Sky, out: Shade): Shade;          // mix(mix(DAY, LOW, lowSun), NIGHT, sky.night), field by field
  export function mistShare(density: number, height: number, eyeY: number, y: number, dist: number): number;   // the stone shader's mist, 0..1
  export function stoneTint(zoneColor: number, legacyFlat: readonly number[], wallFlat: readonly number[], out: Rgb): Rgb;
  export const DUSK_FOG_LUMA = 0.55, SHADE_HUE = 0x3c3e58, PLACE_BLEND = 12;
  export function corridorFog(sky: Sky, out: Rgb): Rgb;          // the Sky's fog, turned by lowSun · (1 − night) to SHADE_HUE at DUSK_FOG_LUMA of the Sky fog's luma
  export function placeShare(x: number, z: number): number;      // 0 in the Yard and beyond the outer wall, 1 in the maze
  ```
  The anchors are the mockup's `PH`:

  | | `visMin` | `bounce` | `wet` | `mist`, `mistHeight` | `mistColor` | `sheets` | `sheetColor` |
  |---|---|---|---|---|---|---|---|
  | `SHADE_DAY` (afternoon) | 0.30 | `0x5c5a56` | 0 | 0, 3 | `0xb4c2cc` | 0 | `0xb4c2cc` |
  | `SHADE_LOW` (dusk) | 0.22 | `0x1c1c2a` | 0.35 | 0.22, 0.8 | `0x4a5068` | 0.4 | `0x4a5068` |
  | `SHADE_NIGHT` | 0.35 | `0x06080e` | 0.6 | 0.025, 1.8 | `0x121c2e` | 0.18 | `0x1c2638` |

- [ ] **Step 1: Write the failing tests**

```ts
const sky = (deg: number, night = 0, isMoon = false): Sky => ({ ...skyAt({ day: 1, phase: 'day', t: 300 }), sunDir: { x: Math.cos(deg * D), y: Math.sin(deg * D), z: 0 }, night, isMoon });
test('the anchors, at a high sun, a low sun and the night', () => {
  const o = shadeOf(sky(60), blank()); expect(o.visMin).toBeCloseTo(0.3); expect(o.mist).toBe(0); expect(o.wet).toBe(0);
  const d = shadeOf(sky(5), blank()); expect(d.visMin).toBeCloseTo(0.22); expect(d.mist).toBeCloseTo(0.22); expect(d.mistHeight).toBeCloseTo(0.8); expect(d.sheets).toBeCloseTo(0.4);
  const n = shadeOf(sky(46, 1, true), blank()); expect(n.visMin).toBeCloseTo(0.35); expect(n.mist).toBeCloseTo(0.025); expect(n.wet).toBeCloseTo(0.6);
});
test('it is written into the object given and allocates nothing', () => { const o = blank(), b = o.bounce; expect(shadeOf(sky(20), o)).toBe(o); expect(o.bounce).toBe(b); });
test('mist rises as the sun falls from 30° to 8°, and never jumps', …);     // lowSun monotone; |shadeOf(a).mist − shadeOf(a + 0.5°).mist| < 0.01
test('a Sky with no light direction gives finite numbers', …);
test('the mist a stone 20 m off at the floor takes at dusk, from an eye 1.7 m up', () => {
  expect(mistShare(0.22, 0.8, 1.7, 0, 20)).toBeCloseTo(0.8385, 3);
  expect(mistShare(0.22, 0.8, 1.7, 1.7, 20)).toBeCloseTo(1 - Math.exp(-0.22 * 20 * Math.exp(-1.7 / 0.8)), 6);   // level with the eye
  expect(mistShare(0, 3, 1.7, 0, 20)).toBe(0);
});
test('a zone on the new stone is as bright as it is on the legacy stone, hue kept (M11)', () => {
  const legacy = [206, 200, 189], wall = [150, 142, 130];
  for (const z of SECTORS) { const t = stoneTint(z.wallColor, legacy, wall, [0, 0, 0]);
    for (let c = 0; c < 3; c++) expect(t[c] * lin(wall[c])).toBeCloseTo(lin(hex(z.wallColor)[c]) * lin(legacy[c]), 4); }
});
test('the corridor\'s fog is the Sky\'s by day and by night, and the shade\'s hue at the Sky\'s fog × 0.55 at a low sun', () => {
  const day = sky(60), low = sky(5);
  expect(corridorFog(day, [0, 0, 0])).toEqual(linOf(day.fogColor));
  const c = corridorFog(low, [0, 0, 0]); expect(c[2]).toBeGreaterThan(c[0]); expect(luma(c)).toBeCloseTo(0.55 * luma(linOf(low.fogColor)), 4);
});
test('the place: 0 in the Yard, 1 from 12 m into the maze, 0 again beyond the outer wall', () => {
  expect(placeShare(0, 0)).toBe(0); expect(placeShare(70, 0)).toBe(0); expect(placeShare(76, 0)).toBeCloseTo(0.5); expect(placeShare(82, 30)).toBe(1);
  expect(placeShare(310, 0)).toBe(1); expect(placeShare(316, 0)).toBeCloseTo(0.5); expect(placeShare(322, 0)).toBe(0); expect(placeShare(NaN, 0)).toBe(0);
});
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write `shade.ts`.** `mistShare` is the mist sum of the mockup's `fog_fragment`: with `hf = max(height, 0.05)`, `ec = exp(−eyeY / hf)`, `ep = exp(−y / hf)` and `dy = y − eyeY`, the mean density is `(ec − ep) · hf / dy` (or `ec` where `|dy| < 0.02`), and the share is `1 − exp(−density · dist · mean)`. The Yard's edge is at `(CONFIG.YARD_MAX − CONFIG.YARD_MIN + 1) · CELL / 2` (70 m) and the outer wall at `GRID · CELL / 2` (310 m), by the larger of |x| and |z|.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Commit** `feat(maze): the canyon's light, mist and tint as pure functions of the Sky`.

---

### Task 5: Shapes — lane-ready now · batch A

**Files:**
- Create: `src/render/maze/shapes.ts`, `src/dev/mazeExhibits/shapes.ts`
- Test: `tests/render/maze/shapes.test.ts`

**Interfaces:**
- Consumes: `noise3`, `mulberry32` (`paint/noise.ts`), `RoundedBoxGeometry`, `mergeGeometries`, `mergeVertices` (three's examples).
- Produces:
  ```ts
  export const SUNK = 1, CAP_H = 0.38, CAP_W = 0.94, PLINTH_H = 0.44, PLINTH_OUT = 0.07, TILE = 4;
  export function wallGeo(len: number, thick: number, height: number, dressed: boolean, trim = 0): THREE.BufferGeometry;
  export function pieceGeo<G extends THREE.BufferGeometry>(g: G): G;   // any wall-like geometry: the same UVs and aPart 0, in place
  export function rockGeo(seed: number): THREE.BufferGeometry;         // the mockup's rockGeo(seed, 0.85, 0.22, 1, 6): 80 triangles
  export function chunkyBox(seed: number): THREE.BufferGeometry;       // the mockup's chunkyBox on RoundedBoxGeometry(1, 1, 1, 1, 0.035)
  export function tuftGeo(): THREE.BufferGeometry;                     // six of the mockup's bladeGeo fanned from one root, attributes aT and color
  export function plantGeo(): THREE.BufferGeometry;                    // six cards arched as the mockup's frondGeo, 4 segments each, uv 0..1 a card
  export function cardGeo(top = false): THREE.BufferGeometry;          // a unit quad, its origin at the bottom centre, or (top) the top centre hanging down
  ```
  `wallGeo` is a box along x from y = −`SUNK` to `height`; UVs in tiles of `TILE` m, each face flat on its plane (sides: along and up; tops: x and z), as `maze.ts`'s `stoneFinish` maps them; an attribute `aPart` (0 wall, 1 cap, 2 plinth). `dressed` adds the cap, `CAP_W` wide over the top `CAP_H` (the top stays at `height`), and the plinth, `thick + 2 · PLINTH_OUT` wide from the floor to `PLINTH_H`; `trim` makes both that much narrower and lower, for a piece that moves.

- [ ] **Step 1: Write the failing tests**

```ts
test('a wall stands from 1 m under the floor to its height, cap included, in 36 triangles', () => {
  const g = wallGeo(4.57, 0.6, 30, true); g.computeBoundingBox();
  expect(g.boundingBox!.min.y).toBe(-1); expect(g.boundingBox!.max.y).toBeCloseTo(30, 5);
  expect(g.boundingBox!.max.z).toBeCloseTo(0.47, 5);             // the cap overhangs: 0.94 / 2
  expect(triangles(g)).toBe(36); expect(new Set(g.getAttribute('aPart').array)).toEqual(new Set([0, 1, 2]));
});
test('a plain wall is 12 triangles, all part 0', …);
test('trim keeps a moving wall\'s cap and plinth inside a static one\'s', () => {
  const a = box(wallGeo(4.57, 0.58, 30, true, 0.005)), b = box(wallGeo(4.57, 0.6, 30, true));
  expect(a.max.z).toBeLessThan(b.max.z); expect(a.max.y).toBeLessThan(b.max.y);
});
test('side UVs are metres along and up, over 4', () => { /* a vertex at x = 2, y = 8 on a z face has uv (0.5, 2) */ });
test('pieceGeo maps the lock slab without moving a vertex', () => { const g = lockGeometry(), p = [...g.getAttribute('position').array]; pieceGeo(g); expect([...g.getAttribute('position').array]).toEqual(p); expect(g.getAttribute('aPart').count).toBe(g.getAttribute('position').count); });
test('every shape is finite, and costs what it should', () => {
  expect(triangles(rockGeo(5))).toBe(80); expect(triangles(chunkyBox(3))).toBeLessThanOrEqual(108);
  expect(triangles(tuftGeo())).toBe(42); expect(triangles(plantGeo())).toBe(48); expect(triangles(cardGeo())).toBe(2);
  for (const g of [rockGeo(5), chunkyBox(3), tuftGeo(), plantGeo(), cardGeo(true), wallGeo(4.57, 0.6, 30, true)]) expect(allFinite(g)).toBe(true);
});
test('a rock lies on a flat bed and fits a unit sphere; two seeds differ', …);
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write `shapes.ts`.**
- [ ] **Step 4: Run the tests and the gate.** PASS. Commit `feat(maze): shapes — the sunk wall with its cap and plinth, rocks, stones, tufts and cards`.
- [ ] **Step 5 (once Task 1 is on `gfx/real-world`): show them.** `src/dev/mazeExhibits/shapes.ts`: a dressed wall, three rocks, two chunky boxes, a tuft and a plant in grey, eye `[1.5, 1.2, 3]`. Shoot `shapes-*` on High and Low into `shots/s3-5-shapes`. Commit `feat(dev): the maze's shapes on the look page`.

---

### Task 6: Plant cards — lane-ready after Task 2 · batch B

The mockup paints its leaves with canvas 2D. Here each is a `CardSet` of stamps, painted by the worker.

**Files:**
- Modify: `src/render/gfx/paint/mazeCards.ts`
- Test: `tests/render/gfx/mazeCards.test.ts`

**Interfaces:**
- Consumes: `CardSet`, `paintAll`, `setKey`.
- Produces: `MAZE_CARDS` with

  | Card | size | after the mockup's | what a stamp is |
  |---|---|---|---|
  | `mazeivyleaf` | 256 | `ivyLeafTex` | the one five-lobed leaf, filled by rows, then its veins and stalk |
  | `mazeivymass` | 512 | `ivyClusterTex` | one of 70 leaves round the centre, with 7 stems first |
  | `mazeivycurtain` | 256 × 768 | `ivyCurtainTex` | one of 520 leaves, denser down the middle, wrapped top to bottom; 9 stems first |
  | `mazefern` | 128 × 512 | `fernTex` | a pair of pinnae; the rachis last |
  | `mazeweed` | 64 × 256 | `weedLeafTex` | the toothed leaf by rows; the midrib last |
  | `mazepuff` | 64, `fixed` | `puffTexture` in `maze.ts` | a soft round dot: rings of falling coverage |

- [ ] **Step 1: Write the failing tests** (each card painted at its High size)

```ts
test('each card covers its share and is green', () => {
  const share: Record<string, [number, number]> = { mazeivyleaf: [0.3, 0.6], mazeivymass: [0.45, 0.8], mazeivycurtain: [0.4, 0.75], mazefern: [0.2, 0.45], mazeweed: [0.25, 0.5] };
  for (const [name, [lo, hi]] of Object.entries(share)) {
    const b = paintAll(setKey(name, 'high')), s = alphaShare(b, 255); expect(s, name).toBeGreaterThan(lo); expect(s, name).toBeLessThan(hi);
    const [r, g, bl] = meanOpaque(b); expect(g, name).toBeGreaterThan(r); expect(g, name).toBeGreaterThan(bl);
  }
});
test('the curtain wraps top to bottom and is densest down its middle', …);    // row 0 against row 767 within 15 %; the middle third over the outer thirds
test('the ivy leaf\'s stalk meets the bottom centre; the fern and the weed stand on theirs', …);
test('the puff is round and soft: opaque at the centre, clear at the corners', …);
test('every clear texel carries the leaves\' mean colour, so mipmaps never fringe', …);
test('each paints the same twice', …);
```

- [ ] **Step 2: Run them.** FAIL: `MAZE_CARDS` is empty.
- [ ] **Step 3: Write the six cards**, taking shapes, counts, palettes and seeds from the mockup functions named above (seeds 8, 21 and 4 for the mass, the curtain and the fern). A stamp reaches the card through `put` alone.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Commit** `feat(gfx): the maze's ivy, fern, weed and dust cards, stamped in the worker`.

---

### Task 7: Stone materials — after stage 2 Task 2b, and Tasks 2, 3 and 4 · batch B

**Files:**
- Create: `src/render/maze/stone.ts`, `src/dev/mazeExhibits/swatches.ts`
- Test: `tests/render/maze/stone.test.ts`

**Interfaces:**
- Consumes: `Surfaces`, `SurfaceSet`, `sessionSurfaces` (stage 2 Task 2b); `MazeLayout`, `LAYOUT_GLSL` (Task 3); `shadeOf`, `Shade`, `stoneTint` (Task 4); `WALL_COURSE` (Task 2); `makeAware`, `WIND`, `WIND_GLSL`; `SECTORS`.
- Produces:
  ```ts
  export interface StoneOpts { tile?: number; ride?: true; weather?: 'wall' | 'floor' | 'rubble' | 'none'; relief?: number;
    wind?: number; keep?: true; curtain?: number; rough?: readonly [number, number] }
  export function stonePatch<M extends THREE.MeshStandardMaterial>(mat: M, layout: LayoutTexture, o?: StoneOpts): M;
  export const CANYON: {                                   // one object for the session; materials hold its uniforms by reference
    readonly uWallH: { value: number }; readonly uVisMin: { value: number }; readonly uBounce: { value: THREE.Color }; readonly uWet: { value: number };
    readonly uMist: { value: THREE.Vector4 }; readonly uMistColor: { value: THREE.Color }; readonly uSheets: { value: number }; readonly uSheetColor: { value: THREE.Color };
    readonly uDim: { value: number }; readonly uRelief: { value: number }; readonly uReliefFade: { value: THREE.Vector2 }; readonly uMossZone: { value: THREE.Color[] };
  };
  export function setCanyonDim(k: number): void;
  export interface LayoutTexture { readonly tLayout: { value: THREE.DataTexture }; readonly uLayoutN: { value: number }; dispose(): void }
  export function layoutTexture(l: MazeLayout): LayoutTexture;       // n × 2n RGBA, nearest: the cells over the ivy
  export function canyonAware<T extends THREE.Object3D>(o: T): T;    // sky -> shadeOf -> CANYON; graphics -> uRelief and uReliefFade
  export interface MazeMaterials {
    readonly wall: THREE.MeshStandardMaterial;      // static walls: world-mapped, tinted per instance
    readonly riding: THREE.MeshStandardMaterial;    // shift walls: the stone rides, tinted per instance
    piece(color: number, metalness?: number, roughness?: number): THREE.MeshStandardMaterial;   // gates, doors, locks, the doorway: rides
    readonly floor: THREE.MeshStandardMaterial; readonly rock: THREE.MeshStandardMaterial; readonly stones: THREE.MeshStandardMaterial;
    readonly tuft: THREE.MeshStandardMaterial; readonly plant: THREE.MeshStandardMaterial; readonly leaf: THREE.MeshStandardMaterial;
    tint(zoneColor: number, out: THREE.Color): THREE.Color;   // stoneTint, as a colour for setColorAt
  }
  export function mazeMaterials(s: Surfaces, layout: LayoutTexture): MazeMaterials;
  ```
  `stonePatch` is the mockup's `patch` with these changes. It **throws** when an include it replaces is missing from the shader. Its key is `'mz:' + JSON.stringify(o)`. The fog chunk is not replaced: the mist term is added before `#include <tonemapping_fragment>` (fog first mixes there), in linear light, toward `uMistColor · uDim`. `ride` takes the geometry's UVs and the piece's own height; otherwise the mockup's `WORLD_UV`. A face of part 1 or 2 (`aPart`) reads the wall set at `WALL_COURSE` (M2). Moss is `uMossZone[zone]` and the canyon is open (`skyVis` 1, no mist) where the cell in front of the face is zone 0, both read from the layout map. The indirect light gains `uBounce · (1 − skyVis) · uDim`.

- [ ] **Step 1: Write the failing tests**

```ts
const std = () => ({ uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader });
const lt = layoutTexture(fixtureLayout().layout), M = mazeMaterials(new Surfaces('high', null), lt);
test('the patch finds every include it replaces in three 0.187, and says which it did not', () => {
  for (const m of [M.wall, M.riding, M.floor, M.rock, M.leaf, M.tuft, M.piece(0x5a5550, 0.3, 0.6)]) expect(() => m.onBeforeCompile(std() as never, null as never)).not.toThrow();
  const broken = std(); broken.fragmentShader = broken.fragmentShader.replace('#include <lights_fragment_begin>', '');
  expect(() => M.wall.onBeforeCompile(broken as never, null as never)).toThrow(/lights_fragment_begin/);
});
test('each kind of stone has its own program key, the same every time', () => {
  const keys = [M.wall, M.riding, M.floor, M.rock, M.stones, M.tuft, M.plant, M.leaf].map((m) => m.customProgramCacheKey());
  expect(new Set(keys).size).toBeGreaterThanOrEqual(6); expect(M.piece(1).customProgramCacheKey()).toBe(M.piece(2).customProgramCacheKey());
  for (const k of keys) expect(k.startsWith('mz:')).toBe(true);
});
test('a bumped face turned from a light takes none of it; a leaf keeps both its sides', () => {
  const s = std(); M.wall.onBeforeCompile(s as never, null as never); expect(s.fragmentShader).toContain('smoothstep( -0.03, 0.1, dot( nonPerturbedNormal, directLight.direction ) )');
  const l = std(); M.leaf.onBeforeCompile(l as never, null as never); expect(l.fragmentShader).not.toContain('nonPerturbedNormal, directLight.direction');
});
test('the mist is mixed before the tone mapping, and dims with a scene\'s dark', () => {
  const s = std(); M.floor.onBeforeCompile(s as never, null as never);
  expect(s.fragmentShader.indexOf('uMistColor')).toBeLessThan(s.fragmentShader.indexOf('#include <tonemapping_fragment>')); expect(s.fragmentShader).toContain('uDim');
});
test('the canyon follows the Sky and a scene\'s dark (Review Focus 5)', () => {
  const g = canyonAware(new THREE.Group());
  tellSky(g, skyAt({ day: 1, phase: 'night', t: 60 })); expect(CANYON.uVisMin.value).toBeCloseTo(0.35); expect(CANYON.uMist.value.x).toBeCloseTo(0.025);
  setCanyonDim(0.2); expect(CANYON.uDim.value).toBe(0.2); setCanyonDim(1);
});
test('Detail distance sets the relief by uniform alone (Review Focus 4)', () => {
  const g = canyonAware(new THREE.Group()), key = M.floor.customProgramCacheKey(), map = M.floor.map;
  tell(g, LOW); expect(CANYON.uRelief.value).toBe(0);
  tell(g, { ...HIGH, detail: 'medium' }); expect(CANYON.uReliefFade.value.toArray()).toEqual([5, 10]);
  tell(g, HIGH); tell(g, LOW); tell(g, HIGH); expect(CANYON.uRelief.value).toBe(1); expect(CANYON.uReliefFade.value.toArray()).toEqual([7, 14]);
  expect(M.floor.customProgramCacheKey()).toBe(key); expect(M.floor.map).toBe(map);
});
test('seven moss colours: the Yard\'s, then each zone\'s', () => { expect(CANYON.uMossZone.value).toHaveLength(7); expect(CANYON.uMossZone.value[2].getHex()).toBe(SECTORS[1].mossColor); });
test('the layout map is n by 2n, nearest, and frees itself (Review Focus 5)', () => {
  const t = lt.tLayout.value; expect(t.image.width).toBe(N); expect(t.image.height).toBe(2 * N); expect(t.magFilter).toBe(THREE.NearestFilter);
  let freed = 0; t.addEventListener('dispose', () => freed++); lt.dispose(); expect(freed).toBe(1);
});
test('every stone material wears the session\'s sets: stand-ins with no bank, the same textures for two looks', …);
test('Texture quality changed twice while the wall set paints: the last wins, and each material\'s maps are the objects they were (Review Focus 4)', …);
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write `stone.ts`.** Port from the mockup: `WORLD_UV`; `POM_FN`, `POM_MAP`, `POM_ROUGH`, `POM_NORMAL`, `POM_AO` (the relief: up to 40 steps and 6 halvings, gradients doubled, multiplied by `uRelief` and faded between `uReliefFade`); `WEATHER.wall`, `.floor`, `.rubble`, `.none`; `NORMAL_BEGIN_NO_FLIP`; `LIGHTS_BEGIN_TERMINATOR`; the wet and moss roughness; the sky share at `lights_fragment_end`. The floor's `dW` is `LAYOUT_GLSL`'s `wallDist`. The noise is `s.set('mazenoise').map`. Materials: `wall` and `riding` on `mazewall` at relief `0.026 / 4`, the third map as both `roughnessMap` and `aoMap`; `floor` on `mazeflags` at `0.05 / 4`, `normalScale` 1.2, `rough: [0.12, 0.95]`; `rock` and `stones` on `mazerock` (`rubble` and `wall` weather); `leaf`, `plant` on their cards with `alphaTest` 0.45, `alphaToCoverage`, both sides, `keep`; `tuft` with vertex colours and `wind: 0.09` from `WIND`.
- [ ] **Step 4: Run the tests and the gate.** PASS. Commit `feat(maze): the stone — relief, weathering by height, the canyon's light and mist in one patch`.
- [ ] **Step 5: Show it.** `src/dev/mazeExhibits/swatches.ts`: the fixture's layout; a dressed `wallGeo` 8 m long in `wall`, another in `riding` beside it, a 6 × 6 m floor, five `rockGeo` and a `chunkyBox`; `canyonAware` on the group; eye `[0.75, 1.15, 2]` looking at the wall's foot. The page awaits `sessionSurfaces().settled()` while it keeps drawing (P6). Shoot `swatches-*` on High and Low into `shots/s3-7-stone`, beside `maze-close-wall-base.jpg` and `maze-night-lantern.jpg`. Check and report: no shader error on the console; the joints are recessed on High and flat on Low; the foot is darker, wetter and mossy; a face turned from the sun is dark under its bumps; the flags do not shimmer at a grazing angle (if they do with the sets' anisotropy of 4, tell the controller: the fix is one line in stage 2's `surfaces.ts`). Record the worker's time for `mazewall@1024` and `@512` from the bank's summary line. Commit `feat(dev): the maze's stone on the look page`.

---

### Task 8: Near detail — lane-ready after Tasks 3 and 5 · batch B

Rubble, plinth stones, grass tufts, plants, ivy leaves and mist sheets in the cells round the player (M1).

**Files:**
- Create: `src/render/maze/pure/kit.ts`, `src/render/maze/nearDetail.ts`, `src/dev/mazeExhibits/near.ts`
- Test: `tests/render/maze/kit.test.ts`, `tests/render/maze/nearDetail.test.ts`

**Interfaces:**
- Consumes: `MazeLayout`, `wallOn`, `bareOn`, `zoneOf`, `ivyOn`, `fixtureLayout` (Task 3); `rockGeo`, `chunkyBox`, `tuftGeo`, `plantGeo`, `cardGeo`, `PLINTH_OUT`, `PLINTH_H` (Task 5); `makeAware`.
- Produces:
  ```ts
  // pure/kit.ts (pure)
  export type KitKind = 'rocks' | 'stones' | 'tufts' | 'plants' | 'leaves' | 'mist';
  export const KIT_KINDS: readonly KitKind[];
  export interface KitLevel { readonly reach: number; readonly per: Readonly<Record<KitKind, number>> }   // cells out; instances a cell
  export const KIT: Readonly<Record<'near' | 'medium' | 'far', KitLevel>>;
  //   near:   reach 1, rocks 12, stones 0,  tufts 8,  plants 2, leaves 0,   mist 2
  //   medium: reach 2, rocks 26, stones 8,  tufts 18, plants 5, leaves 120, mist 2
  //   far:    reach 3, rocks 40, stones 12, tufts 28, plants 8, leaves 200, mist 2
  export const RUBBLE_REACH = 0.8, RUBBLE_MAX = 0.5, OPEN_CLEAR = 0.6, LEAF_TOP = 9;
  export function slotOf(cx: number, cz: number, reach: number): number;       // toroidal: 0 .. (2·reach + 1)² − 1
  export function fillCell(kind: KitKind, l: MazeLayout, cx: number, cz: number, per: number,
    matrices: Float32Array, at: number, tints: Float32Array | null): void;      // writes `per` matrices from index `at`; an unused one is all zero
  // nearDetail.ts
  export interface NearMaterials { rocks: THREE.Material; stones: THREE.Material; tufts: THREE.Material; plants: THREE.Material; leaves: THREE.Material; mist: THREE.Material }
  export class NearDetail extends THREE.Group {       // 'nearDetail': meshes nearRocks, nearStones, nearTufts, nearPlants, nearLeaves, mazeMist
    constructor(layout: MazeLayout, materials: NearMaterials, owned?: { dispose(): void });
    eye(x: number, z: number): void;                  // fills what came into reach; everything after a jump or a change of level
    readonly written: number;                         // instances written by the last eye(), for tests
    dispose(): void;                                  // frees `owned` (the layout texture): scene.ts's disposeObjects calls it
  }
  ```
  `fillCell` places from a hash of `l.seed`, the cell and the side, never from a sequence, after the mockup's `pile` (rocks), the plinth course of `buildMaze` (stones), `tuft`, `rosette` and `fern` (tufts and plants), `hang` and `climb` (leaves, inside the face's ivy and under `LEAF_TOP`) and `buildWisps` (mist, in the cell's middle). `NearDetail` is aware: `graphics` picks the level from `detail` and sets the mist's count from `fx`; `eye` is called by the scene. Rocks and leaves cast; every mesh has `frustumCulled = false`, dynamic instance buffers, and every instance's colour set at build.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/maze/kit.test.ts
const { layout } = fixtureLayout(), F = KIT.far, cellAt = (x: number, z: number) => [Math.round(x / 4) + MID, Math.round(z / 4) + MID] as const;
const fill = (kind: KitKind, x: number, z: number, per = F.per[kind]) => { const m = new Float32Array(per * 16); fillCell(kind, layout, ...cellAt(x, z), per, m, 0, null); return m; };
test('the levels are the table\'s', () => { expect(KIT.far).toEqual({ reach: 3, per: { rocks: 40, stones: 12, tufts: 28, plants: 8, leaves: 200, mist: 2 } }); expect(KIT.near.per.leaves).toBe(0); expect(KIT.near.reach).toBe(1); });
test('a cell keeps its slot while it is in reach; cells in reach never share one', () => {
  const seen = new Set<number>(); for (let x = 10; x < 17; x++) for (let z = 20; z < 27; z++) seen.add(slotOf(x, z, 3));
  expect(seen.size).toBe(49); expect(slotOf(10, 20, 3)).toBe(slotOf(17, 27, 3)); expect(slotOf(-3, -8, 3)).toBeGreaterThanOrEqual(0);
});
test('a cell fills the same whenever it is filled', () => { expect(fill('rocks', 0, -8)).toEqual(fill('rocks', 0, -8)); expect(fill('rocks', 0, -8)).not.toEqual(fill('rocks', 0, -16)); });
test('rubble lies at a wall\'s foot: within 0.8 m of a face, under 0.5 m, never in the wall, never out of its cell', () => {
  for (const p of placed(fill('rocks', 0, -8))) { expect(Math.abs(p.x)).toBeGreaterThan(1.7 - 0.8 - 0.01); expect(Math.abs(p.x)).toBeLessThan(1.7 + 0.01);
    expect(p.top).toBeLessThanOrEqual(0.5); expect(Math.abs(p.z + 8)).toBeLessThanOrEqual(2); }
});
test('nothing stands within 0.6 m of a side with no wall (Review Focus 3)', () => {
  for (const k of ['rocks', 'stones', 'tufts', 'plants'] as const) for (const p of placed(fill(k, 0, -12))) expect(p.x, k).toBeGreaterThan(-2 + 0.6);   // the west is open there
});
test('a bare face, a Yard cell and a cell off the grid get nothing (Review Focus 2 and 3)', () => {
  const bare = mazeLayout(world, []), [px, py] = cellXY(world.pages[0].cell);
  for (const k of KIT_KINDS) { const m = new Float32Array(F.per[k] * 16).fill(7); fillCell(k, bare, -5, 1e6, F.per[k], m, 0, null); expect(m.every((v) => v === 0), k).toBe(true); }
  expect(onFace(bare, px, py, world.pages[0].side, 'rocks')).toHaveLength(0);
  expect(countIn(bare, MID, MID, 'rocks')).toBe(0);                // the Yard's middle
});
test('plinth stones sit on the plinth line; leaves stay on their ivy and under 9 m; mist hangs in the cell\'s middle under 1.2 m', …);
test('every matrix is finite, and an unused one is all zero', …);
// tests/render/maze/nearDetail.test.ts
const mats = plainMaterials(), near = () => { const n = new NearDetail(layout, mats); tell(n, HIGH); return n; };
test('at far it draws 49 cells of each kind, in five draws and a sheet, two of them casting', () => {
  const n = near(); n.eye(0, 0);
  expect(countOf(n, 'nearRocks')).toBe(49 * 40); expect(countOf(n, 'nearLeaves')).toBe(49 * 200);
  expect(drawCost(n)).toMatchObject({ draws: 6, casting: 2 }); expect(drawCost(n).triangles).toBeLessThan(350_000);
});
test('Low draws three kinds, close in', () => { const n = near(); tell(n, LOW); n.eye(0, 0); expect(countOf(n, 'nearRocks')).toBe(9 * 12); expect(drawCost(n).draws).toBe(3); expect(drawCost(n).triangles).toBeLessThan(15_000); });
test('a step into the next cell rewrites seven cells; standing still writes nothing', () => {
  const n = near(); n.eye(0, 0); const full = n.written; n.eye(0.5, 0.5); expect(n.written).toBe(0);
  n.eye(0, -4); expect(n.written).toBe(Math.round(full / 7));
});
test('a jump shows the new place whole, and what a walk there shows (Review Focus 1)', () => {
  const a = near(), b = near(); a.eye(0, 8); a.eye(0, -28);
  b.eye(0, 8); for (let z = 4; z >= -28; z -= 4) b.eye(0, z);
  for (const name of ['nearRocks', 'nearTufts', 'nearLeaves']) expect(sortedMatrices(a, name)).toEqual(sortedMatrices(b, name));
});
test('far from the maze nothing is placed and nothing throws (Review Focus 2)', () => { const n = near(); for (const [x, z] of [[0, 400], [-9999, 9999], [NaN, 0]]) { n.eye(x, z); expect(allZero(n), `${x}`).toBe(true); } });   // every instance of every kind is sixteen zeros
test('the level changed twice before a frame: the last wins, one refill (Review Focus 4)', () => {
  const n = near(); n.eye(0, 0); const buf = mesh(n, 'nearRocks').instanceMatrix.array;
  tell(n, LOW); tell(n, HIGH); tell(n, { ...HIGH, detail: 'medium' }); n.eye(0, 0);
  expect(countOf(n, 'nearRocks')).toBe(25 * 26); expect(mesh(n, 'nearRocks').instanceMatrix.array).toBe(buf); expect(mesh(n, 'nearRocks').visible).toBe(true);
});
test('fx low draws no sheet; the buffers and the meshes are the same objects after 1,000 eyes', …);
test('dispose frees what it was given, once', …);
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write `pure/kit.ts`.** Matrices are composed in plain arithmetic into the array given; the randoms are `hash2` of the seed, the cell, the side and the instance's index. An instance past what a face holds, on a bare or open face, in zone 0 or off the grid is sixteen zeros.
- [ ] **Step 4: Write `nearDetail.ts`.** Each kind is one `InstancedMesh` of `49 × KIT.far.per[kind]` instances; `count` is `(2 · reach + 1)² × per` of the level in force; a slot's block is `slotOf × per`. `eye` works out the eye's cell; if it is the cell of the last call and the level is unchanged it returns; otherwise it fills each cell in reach whose slot holds another cell (all of them after a level change) and marks only those blocks for upload with `addUpdateRange`.
- [ ] **Step 5: Run the tests and the gate.** PASS. Commit `feat(maze): near detail — rubble, stones, tufts, plants and ivy leaves in cell slots round the player`.
- [ ] **Step 6 (batch C, once Tasks 6 and 7 are on `gfx/real-world`): show it.** `src/dev/mazeExhibits/near.ts`: the slab exhibit's walls on the fixture's layout with a `NearDetail` in `mazeMaterials`' materials and, for the mist, a clear `MeshBasicMaterial` (Task 9 brings the sheets); eye `[0.75, 1.15, -14.6]` looking down at the wall's foot. Shoot `near-*` on High, Medium and Low into `shots/s3-8-near`, beside `maze-close-wall-base.jpg`. Report `calls` and `triangles` for each. Commit `feat(dev): near detail on the look page`.

---

### Task 9: Far ivy and mist — after Tasks 6 and 7 · batch C

**Files:**
- Create: `src/render/maze/farIvy.ts`, `src/render/maze/mist.ts`, `src/dev/mazeExhibits/ivy.ts`
- Test: `tests/render/maze/farIvy.test.ts`, `tests/render/maze/mist.test.ts`

**Interfaces:**
- Consumes: `stonePatch`, `CANYON`, `LayoutTexture` (Task 7); `cardGeo` (Task 5); `Surfaces`; `hash2`.
- Produces:
  ```ts
  // farIvy.ts
  export const IVY_DROP = [14, 29] as const, IVY_CLIMB = [3, 9] as const, CURTAIN_REPEAT = 1.6;
  export function ivyReach(face: number, hanging: boolean): number;    // metres it drops or climbs: a hash of the face's index (M10)
  export function ivyGeo(): THREE.BufferGeometry;                      // cardGeo(true): 1 m wide, hanging 1 m from its top edge
  export function ivyMaterial(s: Surfaces, layout: LayoutTexture): THREE.MeshStandardMaterial;   // mazeivycurtain, the mockup's M.ivyCurtain
  // mist.ts
  export function mistMaterial(noise: THREE.Texture): THREE.ShaderMaterial;   // the mockup's buildWisps shader, on instanced quads
  ```
  An ivy instance is scaled `(width, reach, 1)`; a climbing one is the same card turned over, as `maze.ts` turns it today. The curtain repeats every `CURTAIN_REPEAT` m down its length and is ragged over its last metre or so (the mockup's `curtain` option). The mist's colour is `CANYON.uSheetColor · uDim`, its opacity `CANYON.uSheets`; it writes no depth, takes no fog, and ends with `#include <tonemapping_fragment>` and `#include <colorspace_fragment>` so both draw routes show it alike.

- [ ] **Step 1: Write the failing tests**

```ts
test('ivy drops 14 to 29 m and climbs 3 to 9 m, the same for a face every time, without the seeded stream', () => {
  for (let f = 0; f < 500; f++) { const d = ivyReach(f, true), c = ivyReach(f, false);
    expect(d).toBeGreaterThanOrEqual(14); expect(d).toBeLessThanOrEqual(29); expect(c).toBeGreaterThanOrEqual(3); expect(c).toBeLessThanOrEqual(9); expect(ivyReach(f, true)).toBe(d); }
  expect(new Set(Array.from({ length: 50 }, (_, f) => Math.round(ivyReach(f, true)))).size).toBeGreaterThan(8);
});
test('the ivy card hangs from its top edge: y from −1 to 0', …);
test('the curtain is cut out, two-sided, casts nothing of its own key twice, and keeps both sides lit', () => {
  const m = ivyMaterial(new Surfaces('high', null), lt); expect(m.alphaTest).toBe(0.5); expect(m.side).toBe(THREE.DoubleSide); expect(m.customProgramCacheKey()).toContain('curtain');
});
test('the mist follows the canyon by reference, writes no depth and takes no fog', () => {
  const m = mistMaterial(new THREE.Texture()); expect(m.uniforms.uSheets).toBe(CANYON.uSheets); expect(m.uniforms.uDim).toBe(CANYON.uDim);
  expect(m.depthWrite).toBe(false); expect(m.transparent).toBe(true); expect(m.fog).toBe(false);
  expect(m.fragmentShader).toContain('#include <tonemapping_fragment>'); expect(m.fragmentShader.indexOf('tonemapping_fragment')).toBeLessThan(m.fragmentShader.indexOf('colorspace_fragment'));
});
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write `farIvy.ts` and `mist.ts`.** The sheet's corners come from the quad's own position and the instance's translation, its seed from a hash of that translation; it faces the camera in yaw, fades within 1.5–5.5 m of the eye and at its edges, as `buildWisps` does.
- [ ] **Step 4: Run the tests and the gate.** PASS. Commit `feat(maze): ivy curtains for any distance, and mist sheets`.
- [ ] **Step 5: Show it.** `src/dev/mazeExhibits/ivy.ts`: the slab's walls on the fixture, its five ivy faces as curtains, a `NearDetail` with `mistMaterial`; eye `[0.35, 1.7, 3.2]` looking down the corridor and up a little. Shoot `ivy-*` on High and Low into `shots/s3-9-ivy`, beside `maze-afternoon.jpg` and `maze-dusk.jpg`: the curtain reads as a mass from 30 m, the leaves take over within reach with no gap at 9 m, and the sheets drift at dusk on High and are absent on Low. Commit `feat(dev): ivy and mist on the look page`.

---

### Task 10: Legacy repaints and the hunks offered — after Tasks 2 and 6, and stage 2 Task 5 on `gfx/real-world` · batch C

**Files:**
- Modify: `src/render/gfx/painters.ts` (the `vine`, `burrow` and `groove` painters, their `PAINT_FLAT` entries, `PAINT_VERSION` + 1), `tests/render/texturePins.ts` (those three pins only)
- Test: `tests/render/gfx/painters.test.ts`

**Interfaces:**
- Produces: the legacy `vine` (256 × 512, cut out), `burrow` (256, cut out) and `groove` (128) painted in look C, at the same sizes and keys, so `props.ts`'s hide spots, hiding veil and burrows and `maze.ts`'s grooves change with no edit (M8). Two patches, written to the scratch folder and offered, never committed.

- [ ] **Step 1: Write the failing tests:** `vine` covers 40–75 % and is denser down its middle, in the curtain card's palette (its opaque mean within 25 of `mazeivycurtain`'s); `burrow` stays clear outside a 0.45 radius and its opaque mean luma is under 70; `groove` is darker than the flags' joints and tiles along u; each `PAINT_FLAT` is its painted mean within 6; `PAINT_SIZE` is unchanged for all seven.
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Repaint the three,** `vine` with the stamps of `mazeivycurtain` at its own size. Update the three pins by the pins file's own procedure. Bump `PAINT_VERSION`.
- [ ] **Step 4: Run the tests and the gate.** PASS: every other pin passes unedited.
- [ ] **Step 5: Commit** `feat(gfx): the legacy vine, burrow and groove repainted in look C`.
- [ ] **Step 6: Offer two patches to `desktop-3a`** through the controller, with a picture of each from the look page: (1) `src/render/landmarks.ts`: `partsMaterial()` becomes a `stonePatch`ed `MeshStandardMaterial` on `mazerock` with vertex colours (world-mapped, `weather: 'wall'`), so landmarks are the walls' stone; (2) `src/render/runnerProps.ts` and the exit door in `props.ts`: nothing beyond stage 2's offered `partsMaterial` hunk; say so. The locks need none: their stone is `maze.ts`'s (Task 14).

---

### Task 11: The corridor, composed — after Tasks 7, 8 and 9 · batch D

The first pictures of the whole maze in look C. Nothing in the game changes yet.

**Files:**
- Create: `src/render/maze/compose.ts`, `src/dev/mazeExhibits/corridor.ts`, `wallbase.ts`, `walltops.ts`, `wave.ts`, `figures.ts`
- Test: `tests/render/maze/compose.test.ts`

**Interfaces:**
- Consumes: `mazeMaterials`, `layoutTexture`, `canyonAware`, `MazeMaterials` (Task 7); `NearDetail` (Task 8); `ivyGeo`, `ivyMaterial`, `ivyReach`, `mistMaterial` (Task 9); `wallGeo`, `pieceGeo` (Task 5); `MazeLayout`, `IvyFace`, `fixtureLayout` (Task 3); `chunkedInstances` (`src/render/chunks.ts`, read only); `sessionSurfaces`; `buildHuskMesh`, `buildHideSpots`, `buildPage`, `makeTextures` (read only, for the figures exhibit).
- Produces:
  ```ts
  export const MAZE_ADDED_CALLS_HIGH = 8;          // the ledger in Global Constraints: near detail 5 + 2 casting, the sheets 1
  export interface MazeLook {
    readonly layout: MazeLayout;
    readonly materials: MazeMaterials;
    readonly ivy: { readonly geo: THREE.BufferGeometry; readonly material: THREE.MeshStandardMaterial };
    readonly near: NearDetail;                       // aware of the sky, the graphics values and the eye; add it to the maze's group
  }
  export function mazeLook(layout: MazeLayout, s?: Surfaces): MazeLook;     // what maze.ts takes: one per run
  export function composeCorridor(s?: Surfaces): THREE.Group & { readonly look: MazeLook };   // 'mazeCorridor': the fixture, built as maze.ts will build the maze
  ```

- [ ] **Step 1: Write the failing test**

```ts
const g = composeCorridor(new Surfaces('high', null));
test('the maze adds what the ledger says on High', () => {
  tell(g, HIGH); g.look.near.eye(0, 0);
  const near = drawCost(g.look.near); expect(near.draws + near.casting).toBe(MAZE_ADDED_CALLS_HIGH);
  const all = drawCost(g), chunks = g.children.filter((c) => /^walls\d+$/.test(c.name)).length;
  expect(all.draws - near.draws).toBeLessThanOrEqual(2 * chunks + 1);     // walls and ivy a chunk, and the floor: caps and plinths add none
  expect(all.triangles).toBeLessThan(32 * 36 + 2 + 350_000 + 5 * 2);
});
test('Low draws less: no relief, three kinds of detail close in, no sheets, the same walls', () => {
  tell(g, LOW); g.look.near.eye(0, 0);
  expect(drawCost(g.look.near).draws).toBe(3); expect(CANYON.uRelief.value).toBe(0); expect(countOf(g, 'walls')).toBe(32);
});
test('32 walls, 5 curtains, one floor, each wall tinted as its zone', …);
test('nothing in it is a light; every geometry is finite; every tinted mesh has a colour for every instance', …);
test('a second look is its own: its own layout map and near detail, the session\'s textures (Review Focus 5)', () => {
  const s = new Surfaces('high', null), a = mazeLook(fixtureLayout().layout, s), b = mazeLook(fixtureLayout().layout, s);
  expect(a.near).not.toBe(b.near); expect(a.materials.wall).not.toBe(b.materials.wall); expect(a.materials.wall.map).toBe(b.materials.wall.map);
});
```

- [ ] **Step 2: Run it.** FAIL.
- [ ] **Step 3: Write `compose.ts`.** `mazeLook` makes the layout texture, the materials, the ivy's pair and a `NearDetail` that owns the texture, made `canyonAware`. `composeCorridor` stands the fixture's walls with `chunkedInstances(wallGeo(CELL + WALL_T − 0.03, WALL_T, WALL_H, true), look.materials.wall, …)` tinted `look.materials.tint(SECTORS[0].wallColor)`, its ivy with `chunkedInstances(look.ivy.geo, look.ivy.material, …)`, and a floor plane in `look.materials.floor`. The chunked meshes are named `walls<chunk>` and `ivy<chunk>`, the floor `floor`.
- [ ] **Step 4: Write the exhibits,** each `composeCorridor()` from the mockup's `VIEWS`: `corridor` (eye `[0.35, 1.7, 3.2]`, yaw 0.035, pitch 0.22), `wallbase` (eye `[0.75, 1.15, -14.6]`, yaw 0.74, pitch −0.3), `walltops` (eye `[1.2, 1.7, 8.8]`, yaw 0.12, pitch 0.5). `wave`: the corridor with a `riding` wall half-way across the side opening. `figures`: the corridor with a 1.75 m grey-brown capsule (a plain `MeshStandardMaterial`) at 8 m and at 18 m, `buildHuskMesh()` at 12 m, one hide spot and one page on the fixture's walls from `buildHideSpots` and `buildPage`.
- [ ] **Step 5: Run the tests and the gate.** PASS.
- [ ] **Step 6: Pictures** of all five exhibits at the four times on High, Medium and Low into `shots/s3-11-maze`; `calls` and `triangles` for each in the report. Set `corridor-*` beside `maze-afternoon.jpg`, `maze-dusk.jpg`, `maze-night.jpg` and `maze-night-lantern.jpg`, `wallbase-afternoon` beside `maze-close-wall-base.jpg`, and list what differs, most visible first; name what the pictures cannot show yet (the fog's colour at dusk, Task 15; the game's own corridors). In `figures-night` and `figures-nightlit`, on High and on Low, say whether the walls, the floor's path, the hide spot, the person and the Husk each tell apart, and at dusk whether the figures' feet read wrongly against the mist (M5). These go to the user.
- [ ] **Step 7: Commit** `feat(maze): the corridor composed in look C, on the look page`.

---

### Task 12: Scene hooks — after stage 1b merges and stage 2 Task 12 · batch E

**Files:**
- Modify: `src/render/scene.ts` (three thin hunks), `src/dev/mazelook.ts`
- Test: `tests/render/scene.test.ts`

**Interfaces:**
- Consumes: the scene's list of aware things (stage 2 Task 12); `Aware.eye` (Task 1); `setCanyonDim` (Task 7).
- Produces: a scene that tells every aware thing where the eye is before each draw, and the canyon each scene's dark.

- [ ] **Step 1: Write the failing test** in `tests/render/scene.test.ts`, with its fake renderer:

```ts
test('an aware thing hears the eye before each draw, from the camera as it stands then (Review Focus 1)', () => {
  const kit = createScene(renderer, presetValues('high', DESKTOP)), eyes: number[][] = [];
  kit.scene.add(makeAware(new THREE.Group(), { eye: (x, z) => void eyes.push([x, z]) }));
  kit.camera.position.set(3, 1.7, -9); kit.draw(); kit.placeCamera({ x: 40, y: 2, z: 80, lookX: 0, lookY: 0, lookZ: 0, fov: 50 }); kit.draw();
  expect(eyes).toEqual([[3, -9], [40, 80]]);
});
test('a scene\'s dark dims the canyon, and the next sky puts it back (Review Focus 5)', () => {
  const kit = createScene(renderer, presetValues('high', DESKTOP)), sky = skyAt({ day: 1, phase: 'night', t: 60 });
  applySky(sky, kit.lights, kit.scene); kit.dimLights(0); expect(CANYON.uDim.value).toBeLessThan(0.3);
  applySky(sky, kit.lights, kit.scene); expect(CANYON.uDim.value).toBe(1);
});
test('a thing taken out of the scene hears no more eyes; 1,000 draws make 1,000 calls', …);
```

- [ ] **Step 2: Run it.** FAIL.
- [ ] **Step 3: Edit `scene.ts`:** in `draw`, before the frame is drawn, walk the aware list by index and call `eye(camera.position.x, camera.position.z)`; in the sky hook's body, `setCanyonDim(1)`; in `dimLights`, `setCanyonDim(k)` beside `sky.dim(k)`. Send the `dimLights` hunk to `desktop-3a` before the commit: it sits in their lines.
- [ ] **Step 4: Remove from `src/dev/mazelook.ts`** its own telling of the eye, the sky and the graphics values where the scene now does it.
- [ ] **Step 5: Run the tests, the gate and the look page's `corridor-*` on High and Low** into `shots/s3-12-hooks`: they match Task 11's.
- [ ] **Step 6: Commit** `feat(gfx): the scene tells what it draws where the eye is, and the canyon a scene's dark [scene.ts]` and send the SHA to `desktop-3a`.

---

### Task 13: Auto's test corridor — after stage 1b merges, and Task 11 · batch E

**Files:**
- Modify: `src/render/gfx/probe.ts` (`buildProbeScene`)
- Test: `tests/render/gfx/probe.test.ts`

**Interfaces:**
- Consumes: `composeCorridor`, `tell` as the probe's own loop tells values.
- Produces: a test scene whose corridor is the new maze at each preset's values, so Auto measures stage 3's cost (§6.4).

- [ ] **Step 1: Write the failing test:** `buildProbeScene` holds an object named `mazeCorridor`; told Low's values its near detail draws 3 kinds and `CANYON.uRelief` is 0, told High's it draws 6 and relief is 1; the probe's camera stands in the fixture's corridor looking down it; the scene's dispose frees the corridor's layout map.
- [ ] **Step 2: Run it.** FAIL.
- [ ] **Step 3: Add the corridor** beside the probe's slabs, with stand-in textures (`new Surfaces(quality, null)`): the test must not wait on painting. Keep the 2,000 slabs if the verdict's thresholds were tuned on them; say in the report what each preset's time was before and after on this machine.
- [ ] **Step 4: Run the tests and the gate.** PASS. Commit `feat(gfx): Auto's test draws the new maze's corridor`.

---

### Task 14: The swap in `maze.ts` — after Tasks 11 and 12; with the story session's OK · batch F

**Files:**
- Modify: `src/render/maze.ts` (inside `buildMazeMeshes`, `buildFloor`, `buildIvy`, `buildExitDoorway`, `stoneMaterial`'s callers and `WallDust`'s constructor; `MazeMeshes` gains one field), `tests/render/maze.test.ts`, `tests/game/movingWalls.test.ts` (the dust's material only), `src/render/gfx/settings.ts` (`AVAILABLE`, if stage 2 has not added `detail`, `textures` and `fx`)
- `src/render/chunks.ts`: no edit is expected (`chunkedInstances` serves as it is). If one proves needed it is its own hunk and commit, sent first.

**Interfaces:**
- Consumes: `mazeLook`, `MazeLook`, `MAZE_ADDED_CALLS_HIGH` (Task 11); `mazeLayout`, `IvyFace` (Task 3); `wallGeo`, `pieceGeo` (Task 5); `ivyReach` (Task 9); `sessionSurfaces`; `makeAware`.
- Produces: `buildMazeMeshes(world, tex): MazeMeshes` as before, drawing look C, with `near: NearDetail` added to `MazeMeshes` and to the group. Every other field, every name, every position, `applyPoses`, `openExitWall`, `applyVaultGlyphs`, `vaultGlyphGlow`, `wallShade`, `Piece` and `WallDust`'s methods are untouched.

- [ ] **Step 1: Record today's numbers** (before any edit) on High, Medium and Low: game shots `corridor-afternoon`, `corridor-dusk`, `corridor-night`, `corridor-night-lantern`, `hide-night` and stage 1b's page and Husk views into `shots/s3-14-before`; `scripts/bench.sh high medium low`, noting `calls` at `maze-nightfall`. This is the baseline of the night-readability constraint.
- [ ] **Step 2: Change the tests first** in `tests/render/maze.test.ts`. Keep every test of where things are, their counts, chunks, spheres, poses, locks, glyphs and the doorway. Replace the ones that pin the old look:

```ts
test('walls tower WALL_H from a metre under the floor, capped and on a plinth', () => {
  const g = m.fixed[0].geometry; g.computeBoundingBox(); expect(g.boundingBox!.max.y).toBeCloseTo(CONFIG.WALL_H, 5); expect(g.boundingBox!.min.y).toBe(-1);
  expect(new Set(g.getAttribute('aPart').array)).toEqual(new Set([0, 1, 2]));
});
test('fixed walls stand on their edges, tinted by zone as bright as today, the Yard neutral', …);   // instance colour = look tint of the same sector colour as before
test('the maze is drawn in look C\'s stone: walls, shift walls, gates, doors, locks, the doorway and the floor', () => {
  for (const mesh of [m.fixed[0], m.boundary[0], m.shift.meshes[0], m.gateLeaves[0], m.vaultDoors[0], m.coreDoor, m.locks.mesh, m.exitDoorway])
    expect((mesh.material as THREE.Material).customProgramCacheKey(), mesh.name).toMatch(/^mz:/);
  expect(((m.group.getObjectByName('floor') as THREE.Mesh).material as THREE.Material).customProgramCacheKey()).toMatch(/^mz:/);
  expect(m.near.parent).toBe(m.group);
});
test('a shift wall\'s cap and plinth stand inside a static wall\'s, so no face is shared', …);
test('ivy hangs where it hung: the same faces, slides and widths as the seeded draws give (M10)', () => { /* positions x, z and scale.x of every m.ivy instance equal the list recorded from 9c503cd's buildIvy for this world */ });
test('no rock, stone or leaf is left on the exit wall, a page, a hide spot or a landmark, or in a lock\'s, a gate\'s or a shift wall\'s way (Review Focus 3)', () => {
  // walk m.near.eye over every page, hide spot, landmark, passage, gate and shift wall of `world`; assert, per piece, no instance within OPEN_CLEAR of its line or on its face
});
test('the maze adds 8 calls where the player stands', () => { tell(m.group, HIGH); m.near.eye(0, 300); const c = drawCost(m.near); expect(c.draws + c.casting).toBeLessThanOrEqual(MAZE_ADDED_CALLS_HIGH); });
test('two runs, one after the other: each has its own layout map; disposing the first frees it and leaves the second (Review Focus 5)', …);
```

- [ ] **Step 3: Run them.** FAIL: the maze still draws its old meshes.
- [ ] **Step 4: Edit `maze.ts`,** as little as passes:
  - `buildIvy` first works out its `IvyFace` list with the same seeded draws in the same order, and returns it with its meshes; its geometry and material become `look.ivy`'s, each instance scaled `(IVY_W · s, ivyReach(i, hanging), 1)` at the wall's top or foot.
  - `const look = mazeLook(mazeLayout(world, ivyFaces))`, after the ivy's faces and before any wall.
  - Static walls: `wallGeo(VISUAL_LEN, T, H, true)` in `look.materials.wall`, each tinted `look.materials.tint(wallColor(sector))`. Shift walls: `wallGeo(VISUAL_LEN, SHIFT_T, H, true, NUDGE)` in `look.materials.riding`. Gate leaves, vault doors, the core door, the plaques and the doorway: their geometries through `pieceGeo`, in `look.materials.piece(color, metalness, roughness)` with today's colours. Locks: `new LockSlabs(pieceGeo(lockGeometry()), look.materials.piece(LOCK_COLOR))`.
  - The floor's material is `look.materials.floor`. The grooves and the Yard's grass keep their legacy textures.
  - `group.add(look.near)`; `near: look.near` in the returned object.
  - `WallDust`: its material's `map` is `sessionSurfaces().set('mazepuff').map`; its points are made aware, `graphics` setting a share (0.35 at `fx: 'low'`, else 1) that `update` multiplies its rate by. `update`'s signature and its fog-colour mix stay.
  - Leave `stoneMaterial`, `wallGeometry`, `stoneFinish` and `puffTexture` in the file in this commit.
- [ ] **Step 5: Run the tests and the gate.** PASS, `tests/game/**` included.
- [ ] **Step 6: Send the hunk to the story session before committing:** `git diff -- src/render/maze.ts` to the controller for `desktop-3a`, with Task 11's pictures. Commit only on their OK: `feat(maze): the maze is drawn in look C [maze.ts]` — `maze.ts` and its tests, nothing else.
- [ ] **Step 7: Show the settings** if they are not shown yet: test first that `AVAILABLE` has `detail`, `textures` and `fx`; add them; shoot the Graphics screen in a throwaway profile. Commit `feat(gfx): Detail distance, Texture quality and Fog, smoke & fireflies are live in the maze`.
- [ ] **Step 8: Pictures and counts.** The same shots and bench as Step 1 into `shots/s3-14-after`, and the night-readability table, before against after, on Low and High. `calls` on High at `maze-nightfall`, `corridor-afternoon` and `corridor-dusk` must be under 250, and the bench's worst frame after the start settles under 50 ms with `VSYNC=1`, a debug jump across the maze included. If a readability bound is missed, take these levers in order, re-measuring after each, and stop and report if they do not reach: (1) `SHADE_NIGHT.visMin` between 0.25 and 0.5; (2) `SHADE_NIGHT.bounce`'s value; (3) `SHADE_NIGHT.wet` between 0.3 and 0.6; (4) a gain on `stoneTint` between 0.85 and 1.15. If the calls are over, stop: Task 16 holds the levers.
- [ ] **Step 9: A second commit removes from `maze.ts` what nothing calls now** (`stoneMaterial`, `wallGeometry`, `stoneFinish`'s colours, `puffTexture`; keep `wallShade` and everything exported). Send its diff to `desktop-3a` first. `refactor(maze): the old wall builders go [maze.ts]`.

---

### Task 15: The corridor's fog at low sun — after Task 12 and stage 1b; with the story session's OK · batch F

At dusk the game's fog is the sun's warm colour, 48 m out. In a corridor that is the flat wash the mockup's first round was sent back for: the lesson is that the fog there takes the shade's colour. The distance stays (M6).

**Files:**
- Create: `src/render/gfx/placedFog.ts`
- Modify: `src/render/scene.ts` (the sky hook and `dimLights`: where the fog's colour is written), `src/render/gfx/skyDome.ts` (a second haze colour low down)
- Test: `tests/render/gfx/placedFog.test.ts`; extend `tests/render/scene.test.ts`, `tests/render/gfx/skyDome.test.ts`

**Interfaces:**
- Consumes: `corridorFog`, `placeShare`, `lowSun` (Task 4).
- Produces:
  ```ts
  // placedFog.ts
  export const HAZE_LOW_FROM = Math.sin(24 * Math.PI / 180), HAZE_LOW_TO = Math.sin(34 * Math.PI / 180);
  export function placedFog(sky: Sky, x: number, z: number, out: THREE.Color): THREE.Color;   // mix(sky.fogColor, corridorFog(sky), placeShare(x, z))
  // skyDome.ts
  class SkyDome { set(sky: Sky, low?: THREE.Color): void }   // below HAZE_LOW_FROM the haze is `low`; above HAZE_LOW_TO the Sky's fog colour, as today
  ```
  The scene's fog colour, and the dome's haze up to about 30° (as high as a wall's top can stand at the far plane), are the placed colour; the haze above keeps the Sky's own, so the slot of sky over a corridor stays warm at dusk. `dimLights` writes the fog from the placed colour.

- [ ] **Step 1: Write the failing tests**

```ts
test('in the Yard the fog is the Sky\'s at every time; in the maze by day and by night too', () => {
  for (const tp of [AFTERNOON, DUSK, NIGHT]) expect(placedFog(skyAt(tp), 0, 0, c).getHex()).toBe(skyAt(tp).fogColor);
  for (const tp of [NOON, NIGHT]) expect(placedFog(skyAt(tp), 0, 200, c).getHex()).toBe(skyAt(tp).fogColor);
});
test('in the maze at dusk it is cooler than the Sky\'s and no darker than 0.55 of it', () => {
  const s = skyAt(DUSK), f = placedFog(s, 0, 200, c); expect(f.b).toBeGreaterThan(f.r); expect(luma(f)).toBeGreaterThanOrEqual(0.55 * luma(lin(s.fogColor)) - 1e-6);
});
test('it turns smoothly through the gate: no step over 12 m bigger than a twelfth of the whole', …);
// tests/render/scene.test.ts (added)
test('a hard cut from the Yard into the maze at dusk: the next frame\'s fog is the maze\'s (Review Focus 1)', () => {
  const kit = createScene(renderer, presetValues('high', DESKTOP)), s = skyAt(DUSK);
  kit.camera.position.set(0, 1.7, 0); applySky(s, kit.lights, kit.scene); const yard = kit.scene.fog!.color.getHex();
  kit.camera.position.set(0, 1.7, 200); applySky(s, kit.lights, kit.scene); expect(kit.scene.fog!.color.getHex()).not.toBe(yard);
  kit.camera.position.set(0, 1.7, 0); applySky(s, kit.lights, kit.scene); expect(kit.scene.fog!.color.getHex()).toBe(yard);
});
test('dimLights writes the placed fog times k, and two calls never compound', …);
test('the fog\'s density is fogDensity(sky.fogFar), as before', …);
// tests/render/gfx/skyDome.test.ts (added)
test('with no low colour the dome is as it was; with one, the haze is it at the horizon and the Sky\'s by 34°', …);
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write `placedFog.ts`; edit `skyDome.ts`** (one uniform, one `mix` by `smoothstep(HAZE_LOW_FROM, HAZE_LOW_TO, direction.y)` where the haze colour is read; the moon and stars as they are).
- [ ] **Step 4: Edit `scene.ts`:** the sky hook keeps a `THREE.Color` made once, sets it with `placedFog(s, camera.position.x, camera.position.z, …)`, copies it to `fog.color` and hands it to `sky.set`; `dimLights` copies it and multiplies by `k`.
- [ ] **Step 5: Run the tests and the gate.** PASS.
- [ ] **Step 6: Send both `scene.ts` hunks to `desktop-3a` before committing,** with game shots of `corridor-dusk`, `base-dusk` and a view through a gate at dusk, before and after, on High and Low, and `corridor-dusk`'s mean and p10 against Task 14's (the −15 % bound). `base-*` must not change by more than 0.002. Commit only on their OK: `feat(gfx): in the corridors the fog takes the shade's colour at low sun [scene.ts]`. **If they decline,** drop the task: the corridor keeps the Sky's fog at dusk, and Task 16's report says how `corridor-dusk` differs from `maze-dusk.jpg` for it.

---

### Task 16: Tune, measure, hand off — after Tasks 14 and 15 · batch G

**Files:**
- Modify: values only, each with its test: `src/render/maze/pure/shade.ts`, `src/render/maze/pure/kit.ts`, `src/render/maze/stone.ts`, `src/render/gfx/paint/mazeSets.ts`, `mazeCards.ts` (a painter change bumps `PAINT_VERSION`); `docs/superpowers/plans/2026-11-27-graphics-device-checklist.md`; `docs/superpowers/plans/2026-11-27-graphics-new-look-howto.md` if stage 2 has written it
- Create: `docs/superpowers/plans/2026-11-28-graphics-stage3-handoff.md`

- [ ] **Step 1: Tune against the reference.** Game shots of `corridor-afternoon`, `corridor-dusk`, `corridor-night`, `corridor-night-lantern` and `hide-night` on Low, Medium and High, beside the `maze-*.jpg` of the same time. One value a commit, with before and after pictures: the day's `visMin` and `bounce` (the shade is the whole look in a 30 m canyon); the dusk's mist density and height, and `DUSK_FOG_LUMA` (within the −15 % bound); the wet stone at night against the lantern; the tint's gain per zone, with a picture of all six zones side by side that still tell apart.
- [ ] **Step 2: The low sun's leak.** At `corridor-dusk` and the look page's `corridor-dusk`, on High and on Low's 1024 px shadows: no lit speck below the lit band on a face in shade. If there is, take in order: (1) the terminator from `[−0.03, 0.1]` to `[0, 0.16]`; (2) the shift walls' and doors' caps cast no shadow; (3) offer `desktop-3a` a `sun.shadow.normalBias` of 0.06 while `lowSun` is over 0.5 (a `scene.ts` hunk, with base pictures). Report what was taken.
- [ ] **Step 3: Measure.** `scripts/bench.sh high medium low`, then with `VSYNC=1`. Record against Task 14's Step 1: the average and 95th-percentile frame; the worst frame after the start settles (**none over 50 ms**, from the `VSYNC=1` run, with a debug jump and a cell crossing at a sprint in it); the start's time and the worker's time for `mazewall` on a first start; `calls` on High at `maze-nightfall`, `corridor-afternoon` and `corridor-dusk` (**under 250**); triangles on High (**under 1.5 M**); the heap over 60 s of walking a corridor (no saw-tooth).
- [ ] **Step 4: If a line is crossed, take levers in this order,** re-measuring after each: (1) ivy leaves cast no shadow (−1 call); (2) rocks cast no shadow (−1); (3) plinth stones go, the walls' own plinth serving (−1); (4) `far` reaches 2 cells; (5) relief's steps from 40 to 24; (6) Medium's stone at 512 px, if the first start's paint is over 20 s on the Windows laptop. Each lever taken is a ruling in the hand-off with its cost to the look.
- [ ] **Step 5: Check Low on the floor.** With `?preset=low`: the pictures show flat-jointed 512 px stone, caps and plinths, ivy curtains, rubble and tufts within a cell, no sheets; the bench's Low rows are no slower than Task 14's "before" by more than 1 ms a frame. If they are, Low's near detail goes to 0 and the hand-off says so. With Chrome's software renderer, the maze still starts and draws. With the dev drill that loses and restores the graphics context, the walls keep their moss line, their zone's moss and their near detail after the restore (Review Focus 5).
- [ ] **Step 6: The night-readability table,** final, on Low and High, before (Task 14 Step 1) against after: every bound in Global Constraints, with crops of the page glow and the Husk. Send it to `desktop-3a` through the controller.
- [ ] **Step 7: Leak scan.** The controller's leak scan over stage 3's commits (`git log -p --format='COMMIT %h %s%n%b' <stage 3 base>..HEAD`, grepped for home paths, home-relative paths, the system's temp folder, the username and scratch-folder paths) prints nothing.
- [ ] **Step 8: Write the device rows** for the Windows laptop and the iPhone or iPad: on Low a corridor shows stone, caps, ivy and rubble with no hitch walking gate to gate and through a wall wave; the stone's shader compiles within the load on the laptop's Direct3D (time it; if over 3 s, lever 5); a first start shows flat walls turning to stone without a freeze; Detail distance changes at once with no hitch; at night the lantern shows the walls and a Husk at 10 m.
- [ ] **Step 9: Add to the how-to** (one line each, with the line of code): a maze thing in stone is `stonePatch` on a `MeshStandardMaterial`, world-mapped if it stands still and `ride` if it moves; a figure that should sit in the canyon's light and mist takes `stonePatch(mat, layout, { weather: 'none' })`; detail near the player is a kind in `pure/kit.ts`, never a mesh of its own; what follows the time of day in the maze is a field of `Shade`; what follows the player hears `eye`.
- [ ] **Step 10: Write the hand-off:** what landed; rulings M1–M13 and every lever taken, each with its cost if wrong; the numbers of Step 3; the readability table; what is carried on: people and Husks in the canyon's light and mist (stages 4 and 5, M4 and M5), the lantern (M13), landmarks if the offered patch was not taken, the shaft (stage 5), device results still owed.
- [ ] **Step 11: Commit** `docs: stage 3 hand-off, device rows, and the how-to's new lines`.

---

## Not in this plan

- People, faces, Husks and the lantern's own light (stages 4 and 5). Only their place in the canyon's light is prepared (`stonePatch`).
- The shaft, the cutscene sets and the ending's slope (stage 5).
- Any change to where a wall, gate, lock, burrow, hide spot, page, landmark or the exit is, to collision, to `src/core`, `src/config.ts` or the clock.
- The fog's distance at any time of day, `FOG_LEFT_AT_FAR`, the sky dome's sky, the environment map (stage 1b's).
- Geometry changes to landmarks, pages, hide spots, the exit door, the lock slab, the runners' course and the story's props; only their stone and their legacy textures change, by repaint or by an offered patch.
- Rain, puddles that ripple, wet footprints, falling stones, light shafts.
