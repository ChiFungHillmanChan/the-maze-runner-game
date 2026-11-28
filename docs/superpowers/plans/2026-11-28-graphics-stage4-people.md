# Real-world graphics, stage 4: the people (option 4) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw the eighteen people as option 4: smooth bodies in skin, weave, twill, leather and hair, heads a third smaller and fists a fifth smaller on figures grown to stand about 1.75 m, real faces (whites, an iris in their own colour, a pupil, lids, brows, nose and mouth) that blink, on every preset, for one more draw call in all.

**Architecture:** The plan runs as **parallel lanes**. Five tasks are lane-ready now and a sixth (the views) opens when stage 1b Task 9 is in; three more open when one earlier task merges; the last two put it together and tune it. Each body stays one skinned draw: one `MeshPhysicalMaterial` per person, all sharing one program, picks its look per vertex from the `part` attribute the kit already carries, and reads its cloth, leather, skin and hair from one layered texture set painted by the stage 2 worker. Smoothing and the 1.1 grow are baked into `kit.bin`; the head and fist scales are set on the bones after every mixer step. Every face is one instance of one `InstancedMesh`, placed on the Head bone each frame, so all faces together cost one draw.

**Tech Stack:** TypeScript, three.js 0.187 (WebGL2 only: `MeshPhysicalMaterial` with `onBeforeCompile`, `DataArrayTexture`, `sampler2DArray`, `textureGrad`, `InstancedMesh` with `InstancedBufferAttribute`s, `mergeVertices`), the stage 2 paint kit (`TexelSet`, `setJob`, the `TextureBank` and its worker, `Surfaces`), the stage 1a kit bake (`npm run bake:kit`), Vite, vitest (Node, no DOM).

**Spec:** `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md` (§2, §5.6, §5.9, §6.1, §7, §8 item 4, §11, §12.8). Reference: `docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-people.html` holds the technique and the numbers to port (anchor on the function names: `PART_ROLE`, `CREW`, `clothP`, `leatherP`, `skinP`, `hairP`, `peopleTextures`, `smoothGeo`, `naturalMat`, `addFace`, `updatePeople`; the line numbers drift); `people-option4-close.jpg` and `people-option4-dusk.jpg` are the target, `people-today-close.jpg` is today. Earlier stages: `docs/superpowers/plans/2026-11-27-graphics-stage1a-kit-identity.md` (the kit and its re-bake), `docs/superpowers/plans/2026-11-27-graphics-stage2-base.md` (the paint kit, `Surfaces`, the scene hooks).

## Global Constraints

- **Where:** each task has its own worktree and branch, `lane/gfx4-tN`, cut from the head of `gfx/real-world`. Never the main checkout; never another lane's worktree. The controller merges lanes **in batches** into its integration branch `lane/gfx4` (cut from the head of `gfx/real-world`) and runs the gate after each batch: batch 1 is Tasks 1–6, batch 2 is Tasks 7–9, then Task 10, then Task 11. After each batch's gate it hands `lane/gfx4`'s head to the graphics session, who merges it into `gfx/real-world`; a later lane is cut from `gfx/real-world` once that merge is in. Never push; never merge into `design/the-living-maze` or `main`.
- **Lane-ready now** means the task needs nothing from another task of this plan and edits no file another lane-ready task edits. **After Task N** means the lane is cut after Task N has merged. A lane that finds it needs a file outside its own list stops and tells the controller.
- **Ownership.** The story session, which runs this plan, owns `characters.ts` and `clips.ts` for this stage. The graphics session reviews hunks before commit in these files: `src/render/kitFile.ts` (the kit file), `scripts/bake-kit*`, the kit's size gate (2.5 % raw / 2.6 % gzip), `src/render/gfx/**`, and the finish passes. Each such step below says **hunk to the graphics session first**: send `git diff -- <paths>` to the controller for the graphics session and commit only on their OK, each in its own commit.
- **Hot files** edited by both sessions also need a hunk sent first: `main.ts`, `render/scene.ts`, `render/quality.ts`, `game/Game.ts`, `game/nightFlow.ts`, `game/runControl.ts`, `ui/menus.ts`, `ui/styles.css`. No task in this plan edits them.
- **No shader compile in play.** Faces, lids and every new material must be in the scene at `compileAll` time, or warmed, so no program builds mid-play. `shadowWarm.ts` covers skinned casters only if they're present at the compile. Here: the face layer is in the people view from its construction (count 0), so the run's first `compileAll` builds it; each person's body material is set in `setKit`, before `PeopleSystem`'s late `host.compile()`; nothing in this plan swaps a material, changes a define or turns a feature on or off in play. A face appearing, a blink, a fade and the old features hiding are attribute and uniform writes.
- **Budgets.** High stays under 250 draw calls at breakfast (the busiest view), every pass counted. Faces add meshes per person, so merge each person's face into one mesh, or instance them: here they are instanced, one draw for every face (ruling F7). Low draws people beyond the Detail distance plain, with no face meshes, per §5.6 (ruling F11). No per-frame allocation in hot paths: nothing called per frame in `PeopleView.update`, the face layer or the blink makes an object, array, string or closure.
- **The kit bake.** A change to body geometry or skeleton may change `kit.bin`. Re-bake with `npm run bake:kit`, commit the new `kit.bin`, and keep `kitBake.test.ts` and the stale-kit test green. If the size gate trips, stop and agree the remedy with the graphics session; don't loosen the gate. The story-side re-bake triggers are `BODY_IDS`, a new Motion and `CONFIG.PEOPLE.height`, and in this stage `prepareBody` itself (Task 3). Each re-bake adds about 7 MB to history: Task 3 re-bakes once, and no other task may.
- **Proportions:** Head bone ×0.68, both Fist bones ×0.8, applied every frame after the mixer, and the whole figure ×1.1, so people stand about 1.75 m. Re-measure the `SitDown` rest point and the talk camera framing after scaling, and pin both with tests.
- **Faces:** eye whites, an iris in the person's own seeded colour, a pupil, upper and lower lids, brows in the hair colour, a nose and a mouth. They are built in the model's own space, attached to the Head bone through its bind matrix, and replace the model's `Face` part.
- **Blinking:** about 120 ms, every 2–6 s, per person, seeded.
- **Determinism:** every random choice is seeded per person, as `paletteFor` is. No `Math.random`, no clock reads in the pure modules.
- **Story rule 1** (stage 2): nothing carries frame history. After a hard cut the next frame is right from the camera alone, so the face fade is a function of distance, not of time (ruling F10).
- **Original IP only.** No names, places or scenes from any existing franchise. The game's own words are "the Yard" and "Husks".
- **Public repo:** no absolute home paths, home-relative (tilde) paths, usernames, the system temp folder's paths or scratch-folder paths in any committed file or commit message. Reports name picture folders; commits do not. (This line is worded so the leak scan's own patterns do not appear in it.)
- **Commits:** stage files with `git add <paths>`, never `-A`; commit with `git commit -F <file>`, never with stdin; every commit message ends with these two lines:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp71oLSVRHJVaJLPUbTd
  ```
- **The machine:** dev servers only on port 5199 or 5201–5209, one port a lane, never 5173, 5191–5197 (the graphics session's), 5198 (the user's preview) or 5391; throwaway Chrome profiles only (`mktemp -d`, removed after); never read or write the localStorage keys `shiftwall.save.v2.slot1`, `shiftwall.save.v2.slot2` or `shiftwall.save.v1`: use slot 3.
- **Pictures:** the story session's own headless Chrome renders very slowly, so the graphics session shoots the picture checks through `scripts/shots.mjs`. A picture step below names the views and presets; the lane sends its head SHA to the controller, the graphics session shoots `--only <views> --presets high,low` into its scratch folder under `shots/s4-<task>/`, and the lane compares them with the option-4 references and says in its report what differs. Task 1 adds the views.
- No new dependencies, no binary assets but the re-baked `kit.bin`, three.js stays 0.187. Modules named *pure* import no `three` and no DOM.
- **The gate, at every commit:** `npm run typecheck`, `npx vitest run --maxWorkers=3` and `npm run build`, with no chunk over 1000 kB.

## Rulings made in this plan

| # | Ruling | Why |
|---|---|---|
| F1 | One `MeshPhysicalMaterial` per person, one draw per body. Its shader reads each vertex's role from the kit's `part` attribute through a per-body table of eight (`uRoleOfPart`), and the per-role look is constants in the shader text. Every person's material has the same `onBeforeCompile` text and `customProgramCacheKey`, so all eighteen share one program. | A material per part costs 6–7 draws a person: about 110 calls at breakfast, where High has a dozen to spare. |
| F2 | The five surfaces are one texture set, `attire`: five 512 × 512 tiles stacked in one 512 × 2560 image (skin, hair, weave, twill, leather), handed to the shader as three `DataArrayTexture`s of five layers. | Three samplers instead of fifteen; one bank key, one paint, one cache record. The bytes of a 512 × 2560 map are exactly five 512² layers back to back, so the arrays are views, not copies. |
| F3 | Cloth coordinates are made in the fragment shader from the bind-pose `position`: round the body as the mockup does, four 0.25 m tiles a turn so the back seam meets itself, and up the body in metres. The derivatives are taken modulo the seam's jump, `textureGrad` samples with them, and the normal map's tangent frame is built from them. | No UV attribute: the kit does not grow, and the pack's own UVs are an atlas for flat colours. |
| F4 | The mockup's clearcoat on leather (0.15) is dropped. | It would turn clearcoat on in every person's program for a faint coat on belts and shoes. The face has its own material, where the eyes keep theirs. |
| F5 | The weld is three's `mergeVertices(part, 1e-4)` on each part with its normal dropped, then `computeVertexNormals`, as the mockup's `smoothGeo`. It runs in `prepareBody`, so in the bake, and costs nothing at load. Parts are welded apart, so a part's edge keeps its crease. | The port is exact; the spec names `mergeVertices`; a crease where shirt meets skin is where the material changes anyway. |
| F6 | The 1.1 grow is baked: `prepareBody`'s default height becomes `CONFIG.PEOPLE.height × PROPORTIONS.grow`, and `CONFIG` does not change. The head and fist scales are set on the bones at run time, absolutely (`setScalar`), after every mixer step of that figure. | `SEAT`, the culling sphere and the bind height are still measured on the template; no other system's numbers move. A figure the mixer did not step this frame keeps last frame's scales, which nothing else writes. |
| F7 | All faces are one `InstancedMesh` of capacity `CAST.length`, added to the people view when it is made, `count` 0 until someone is near. Its instance data is written in `PeopleView.update`, never in `onBeforeRender`. | One draw for every face. three uploads instance attributes while it gathers the scene, before any `onBeforeRender`, so data written there would be a frame late. |
| F8 | A face is the mockup's shapes with fewer sphere segments: at most 6,000 triangles. | The mockup's 28 × 18 spheres make 17 blobs × 952 triangles a face, 290,000 for eighteen. |
| F9 | The face's numbers are the mockup's, in the mesh's own space, fitted to each body by its `Face` part's bind box (moved to its centre and front, scaled by its width) from the same box on `OldClassy_Male`, measured once into `FACE_REF`. | One set of numbers for sixteen bodies; the face lands where the model's own features were. |
| F10 | The face distance is `values.faces` metres (People detail, §6.1: 8, 15, 25, 40), told to the people view through `makeAware`; until a graphics hook tells it (stage 2 Task 12), the legacy tier picks Low's, Medium's or High's. A face fades in over the last metre inside it by a screen-door dither in the face shader. The fade is a pure function of distance. | Stateless: a hard cut to a close-up shows the face on its first frame, and a person standing at the edge neither flickers nor needs hysteresis. A dither needs no blending and no sort. |
| F11 | Beyond the face distance a person keeps the same material; "plain" is the model's own `Face` features shown again, with no face mesh. Mipmaps take the cloth to its mean colour with distance. | A second, plainer material would need its own compile and a material swap in play (and a new shadow warm). Far figures are a few pixels, so their shading costs little. |
| F12 | The model's `Face` part is collapsed in the vertex shader (a per-person uniform, `uFaceHidden`) only while the face is fully in (fade 1). | No gap in the face while it dithers in or out. |
| F13 | Blinks are a pure function of a per-person seed and the people view's own real seconds: blink k starts at `4 (k + phase) + j_k`, `j_k` in [−1, 1] from an integer hash, so starts are 2–6 s apart by construction. A blink is 30 ms closing, 60 ms shut, 30 ms opening. Only the upper lids move. | No state to save or reset, no allocation; time standing still in a talk does not freeze the eyes. |
| F14 | Eye colour is `rngFor(1, 'eyes', id).pick(EYES)`, `EYES` the five natural colours of the mockup's crew. | Seeded per person exactly as `paletteFor` is, on its own stream, so no palette changes. |
| F15 | The people views go into `src/dev/shots.ts` first (Task 1), so the graphics session can shoot today's people as the "before" and every later task has its views. | Pictures without the story session's slow Chrome. |

## Review Focus

1. **A person crossing the face distance, and a hard cut to a close-up.** Walking away, the face dithers out over one metre and the model's features return with no gap and no flicker; after a cut from far to near, the face is there on the first frame; on Low (8 m) and Ultra (40 m) alike. → Tasks 4 and 10.
2. **Sitting and talking after scaling.** A sitter still rests on the fire's log (`SEAT` re-measured), and a person spoken to at any distance up to `talkReach` has their eyes in the frame, just below its middle, at the player's eye height. → Tasks 3 and 7.
3. **Every body type among the eighteen.** Each of the sixteen bodies gets a face that sits on its head (not floating, not sunk), every part a role, brows in hair colour even on `Worker_Male`, who has a hat and no hair part. → Tasks 5, 6 and 10.
4. **No program built in play.** The kit arriving after the run's first compile, a second run, the first face to come near, and the first blink all build nothing: the face layer and its material exist before the kit, `setKit` keeps them, every person's body material has one program key, and the fade and the old features' hiding are uniforms and attributes. → Tasks 6, 8 and 10.
5. **Faces from behind, from below and at night.** From behind the head hides the face; from a crouch looking up the face does not show through the chin; by the fire at night faces neither glow nor go black, on High and on Low (no finishing passes): no emissive, tone-mapped, depth-tested, front faces only. → Tasks 8 and 11 (the `people-low` and `people-night` views).

## Order

```
now, in parallel:   2 attire paint set   3 smooth, grown bodies (the re-bake)
                    4 eyes, blinks, face band   5 face shape and fit   6 body material
soon:               1 people views (after stage 1b Task 9 Phase B is in gfx/real-world)
then, in parallel:  7 proportions and measures (after 3)   8 face layer (after 5)
                    9 layered surfaces (after 2, and stage 2 Task 2b's Surfaces)
then:               10 the people view puts it together (after 1, 4, 6, 7, 8, 9)
then:               11 tune, measure, hand off (after 10)
```

In the tests below, a helper that no Interfaces block names (`skinnedTop`, `faceCentre`, `ndcY`, `kitBodies`, …) is local to its test file and does what its name says; a test shown as `…` is fully said by its title and comment. `kitBodies()` decodes the committed `src/render/baked/kit.bin` with `decodeKit` (fast), and is how the render tests meet the sixteen real bodies.

---

### Task 1: The people views — after stage 1b Task 9 Phase B merges into `gfx/real-world`

Nine views of people for `scripts/shots.mjs`, so the graphics session can shoot today's people as the "before" and each later task's pictures. The lane is cut once stage 1b Task 9 Phase B is in `gfx/real-world`: it brings four story views at the end of `SHOTS` and the pure `shotOrder(names)`, which shoots `ending` last whatever `SHOTS` lists (once the ending has played, the run keeps its morning light). Stage 1b Task 8 also appends a block of views; whichever merges second keeps both blocks.

**Files:**
- Modify: `src/dev/shots.ts`
- Test: `tests/dev/shots.test.ts`

**Interfaces:**
- Consumes: `Game`'s `peopleSystem` (`stage('scene', poses)`, `talkTo(id)`, `endTalk()`, `poses`, `view.figure(id)`), `game.player.crouched`, `SCENES` from `src/story/scenes`, `BASE_PROPS` and `footprint` from `src/core/baseLayout`, and in `shots.ts` itself `jump`, `stand`, `filmScene`, `FIRESIDE`, `CAMPFIRE`, `yawToward`.
- Produces:
  ```ts
  export type ShotName = /* today's */ | 'people-breakfast' | 'people-day' | 'people-talk' | 'people-low' | 'people-cast'
    | 'people-dusk' | 'people-sit' | 'people-night' | 'people-scream';
  /**
   * Staged poses for ids in rows facing `from`, motion 'idle': row r is `ahead + r * rowGap` m out along `yaw`, its people
   * `gap` m apart, centred, left to right as `from` sees them, `perRow` to a row (all in one by default).
   */
  export function lineUp(from: { x: number; z: number }, yaw: number, ids: readonly NpcId[], ahead: number, gap: number,
    perRow?: number, rowGap?: number): StagePose[];
  export const PEOPLE_AT: { readonly x: number; readonly z: number; readonly yaw: number };  // where people-day, -dusk, -night stand
  export const CAST_AT: { readonly x: number; readonly z: number; readonly yaw: number };    // where people-cast stands
  ```
  Each view is the people `stage`d on the `'scene'` layer (as `cutscene.ts` stages its actors) or found where the sim put them, and returns a cleanup that clears the stage, ends a talk or stands the player up.

  | View | Time | What |
  |---|---|---|
  | `people-breakfast` | breakfast | 2.5 m from the eater nearest the cookhouse door (from `peopleSystem.poses`), on the line back to `BREAKFAST_AT`, facing them, pitch 0 |
  | `people-day` | afternoon | Rook, Tamsin and Mara `lineUp` 2.4 m ahead of `PEOPLE_AT`, 0.9 m apart, idle; pitch 0 |
  | `people-talk` | afternoon | `talkTo('rook')`, the player 1.8 m in front of Rook's figure facing him, pitch 0 (the dialogue panel up) |
  | `people-low` | afternoon | Bram and Juno 1.5 m ahead facing away; the player crouched, pitch +0.35: the backs of heads from below |
  | `people-cast` | afternoon | all eighteen, `lineUp` from `CAST_AT`, two rows of nine, 1 m apart, rows 5 m and 7 m out |
  | `people-dusk` | dusk | as `people-day` |
  | `people-sit` | dusk | 2.5 m in front of the first pose whose activity is `'fire'`, facing them, pitch −0.15 |
  | `people-night` | night | as `people-day` |
  | `people-scream` | night | the player 3 m in front of Mara's figure, facing her; then `filmScene(game, { id: 'firstNight' }, SCENES.firstNight!.lines[1].t + 0.5)`: the cut to her |

  A view that cannot be set up (nobody at the fire, the talk refused, Mara off stage) throws, which `runShots` already reports as `SHOT-SKIPPED`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/dev/shots.test.ts
test('the people views are one block after every view before them, and the ending is still shot last', () => {
  const PEOPLE = ['people-breakfast', 'people-day', 'people-talk', 'people-low', 'people-cast', 'people-dusk', 'people-sit', 'people-night', 'people-scream'] as const;
  const i = SHOTS.indexOf('people-breakfast');
  expect(SHOTS.slice(i, i + PEOPLE.length)).toEqual(PEOPLE);
  expect(i).toBeGreaterThan(SHOTS.indexOf('exit-day'));   // stage 1b Task 9's block stays before it, unchanged
  expect(SHOTS[0]).toBe('base-breakfast'); expect(shotOrder(SHOTS).at(-1)).toBe('ending');
});
test('lineUp puts people in rows facing the eye, centred, gap apart', () => {
  const p = lineUp({ x: 0, z: 0 }, 0, ['rook', 'mara', 'kit'], 2, 1);
  expect(p.map((q) => q.id)).toEqual(['rook', 'mara', 'kit']);
  // yaw 0 faces north (-z): all three 2 m north, 1 m apart, each turned back to the eye
  expect(p.map((q) => [q.x, q.z])).toEqual([[-1, -2], [0, -2], [1, -2]].map(([x, z]) => [expect.closeTo(x, 9), expect.closeTo(z, 9)]));
  for (const q of p) expect(yawToward(q.x, q.z, 0, 0)).toBeCloseTo(q.yaw, 9);
  expect(lineUp({ x: 0, z: 0 }, 0, CAST.map((c) => c.id), 5, 1, 9, 2).filter((q) => Math.abs(q.z + 7) < 1e-9)).toHaveLength(9);
});
test('nobody is staged inside a building, a pen or the fire', () => {
  const spots = [...lineUp(PEOPLE_AT, PEOPLE_AT.yaw, ['rook', 'tamsin', 'mara'], 2.4, 0.9), ...lineUp(CAST_AT, CAST_AT.yaw, CAST.map((c) => c.id), 5, 1, 9, 2)];
  for (const s of spots) {
    for (const prop of BASE_PROPS) expect(distanceToBox(s, footprint(prop)), `${s.id} by ${prop.kind}`).toBeGreaterThan(0.6);
    expect(Math.hypot(s.x - CAMPFIRE.x, s.z - CAMPFIRE.z)).toBeGreaterThan(2);
  }
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/dev/shots.test.ts` — FAIL: no such views, no `lineUp`.
- [ ] **Step 3: Write `lineUp`, `PEOPLE_AT`, `CAST_AT` and the nine views** in `shots.ts`, appended as one block at the end of the `ShotName` union, `SHOTS` and the views map; each view reaches its own time of day (as stage 1b Task 9's `exit-day` does after the night views), and `runShots` keeps `shootEach(shotOrder(wanted), …)`. `PEOPLE_AT` is `FIRESIDE` facing `CAMPFIRE` unless Step 1's last test refuses it; `CAST_AT` is the first open spot you find for two rows of nine (the test is the judge). Each view's cleanup puts back what it changed, on every path.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Hunk to the graphics session first** (they shoot through this file): `git diff -- src/dev/shots.ts tests/dev/shots.test.ts`. On their OK, commit `feat(dev): nine people views for the shots script — close by day, dusk and night, breakfast, a talk, a sitter, from below, the whole cast, the scream`.
- [ ] **Step 6: Pictures** ("before"): all nine views on High and Low into `shots/s4-1-before/`. They are today's look; keep the folder for Task 11.

---

### Task 2: The attire paint set — lane-ready now

**Files:**
- Create: `src/render/gfx/paint/peopleSets.ts`
- Modify: `src/render/gfx/paint/pbr.ts`, `src/render/gfx/paint/sets.ts`
- Test: `tests/render/gfx/peopleSets.test.ts`; extend `tests/render/gfx/paintSets.test.ts`

**Interfaces:**
- Consumes: `noise.ts` (`mulberry32`, `hash2`, `vnoise`, `fbm`), `TexelSet`, `setJob`, `setShape`, `setKey` (stage 2 Task 2a).
- Produces (pure):
  ```ts
  // pbr.ts
  export type TexelPainter = (u: number, v: number, o: Texel, layer: number) => void;  // layer 0 for a set without layers; v is within the layer
  export interface TexelSet extends Common { /* as today */ layers?: number }
  // layers: the height holds this many square tiles, top to bottom, each painted and wrapped on its own
  // peopleSets.ts
  export const ATTIRE_LAYERS: readonly ['skin', 'hair', 'weave', 'twill', 'leather'];
  export const PEOPLE_SETS: Record<string, SetSpec>;   // { attire }
  ```
  `attire`: `kind 'texels'`, `maps 3`, `size 512`, `height 2560`, `layers 5`, `metres 0.25`, `strength 1`, `rough 0.9` (the mockup's `pbr` starts each texel at roughness 0.9), `flat` the painted mean. Its layers are the mockup's painters, ported unchanged: skin `skinP`, hair `hairP`, weave `clothP({ threads: 44 })`, twill `clothP({ threads: 56, twill: true, seed: 205 })`, leather `leatherP`. The mockup paints each at its own strength (2.4, 2.4, 2, 0.8, 3 by `peopleTextures`); here each layer's painted height is multiplied by its strength and the set's strength is 1, which gives the same normals (both scale by w / 512). Leather and skin are painted at 512 like the rest: their painters work in the tile's own (u, v), so they look the same with more texels. At Texture quality Low the set is 256 × 1280 (rule S3).

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/gfx/paintSets.test.ts
test('a layered set paints each layer as a set of its own would: its own v, its normals wrapped within it', () => {
  // layer 0 is level at 0.5; layer 1 is raised on its top half. Wrapped across the whole height instead, layer 0's last row
  // would lean toward layer 1's raised first row, and layer 1's first row would lean against layer 0's 0.5.
  const paint: TexelPainter = (_u, v, o, layer) => { o.h = layer === 0 ? 0.5 : v < 0.5 ? 1 : 0; o.r = o.g = o.b = 0.5; };
  const common = { kind: 'texels', maps: 2, size: 8, metres: 1, strength: 4, rough: 0.5, flat: [128, 128, 128] } as const;
  const both = painted({ ...common, height: 16, layers: 2, paint }, 8, 16);
  const alone = (layer: number) => painted({ ...common, paint: (u, v, o) => paint(u, v, o, layer) }, 8, 8);
  // each map of `both` is the two lone sets' same map, one above the other, byte for byte
  for (const map of [0, 1]) for (const layer of [0, 1]) expect(rowsOf(both, map, layer * 8, 8)).toEqual(rowsOf(alone(layer), map, 0, 8));
});
test('a set without layers paints the bytes it painted before', () => { /* paintJob('check@64') hashes to the FNV pinned before the edit */ });
// tests/render/gfx/peopleSets.test.ts
test('attire is five 512 tiles at High and five 256 tiles at Low', () => {
  expect(setShape(SETS.attire, 512)).toEqual({ w: 512, h: 2560, maps: 3 });
  expect(setKey('attire', 'high')).toBe('attire@512'); expect(setKey('attire', 'low')).toBe('attire@256');
  expect(setShape(SETS.attire, 256)).toEqual({ w: 256, h: 1280, maps: 3 });
  expect(ATTIRE_LAYERS).toEqual(['skin', 'hair', 'weave', 'twill', 'leather']);
});
test('each layer is its own surface, grey enough to be tinted, the same at every paint', () => {
  // painted at 64 (256 x 64 x 3 maps): per layer, the albedo's mean grey is in [0.45, 1], no texel is NaN or saturated colour
  // (|r - g| and |g - b| under 0.12: the palette tints it); the five layers' mean heights or albedos all differ; two paints are equal
});
test('the weave reads as threads and the twill as diagonals', () => { /* the weave's height correlates with itself one thread across in u and in v; the twill's along the diagonal more than across it */ });
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/gfx/paintSets.test.ts tests/render/gfx/peopleSets.test.ts` — FAIL.
- [ ] **Step 3: Give `texelJob` layers.** With `layers` L, the tile height is `lh = h / L` (throw unless whole); row y is layer `floor(y / lh)` at local row `y % lh`; the painter gets `v = (local + 0.5) / lh` and the layer; the normal's rows above and below wrap within `[layer · lh, (layer + 1) · lh)`. Without `layers`, every byte is as before, so no `PAINT_VERSION` bump.
- [ ] **Step 4: Write `peopleSets.ts`** and spread `PEOPLE_SETS` into `SETS`. If the people mockup's noise helpers differ from `noise.ts` (compare them), port the people mockup's under their own names in `peopleSets.ts`.
- [ ] **Step 5: Run the tests and the gate.** PASS. Note in the report how long one `attire@512` paint takes in Node.
- [ ] **Step 6: Hunk to the graphics session first:** `git diff -- src/render/gfx/paint tests/render/gfx`. On their OK, commit `feat(gfx): the attire set — skin, hair, weave, twill and leather as five layers of one painted set`.

---

### Task 3: Smooth, grown bodies, re-baked — lane-ready now

**Files:**
- Modify: `src/render/characters.ts` (`partGeometry`, `figureMaterial`, `prepareBody`'s default, `PROPORTIONS`, `SEAT`, and `FIGURE_BOUNDS` if its test says so), `src/config.ts` (the `PEOPLE.height` comment only), `src/render/baked/kit.bin` (re-baked)
- Test: `tests/render/characters.test.ts`, `tests/render/prepareBodyReal.test.ts`, `tests/render/characterFiles.test.ts`

**Interfaces:**
- Consumes: `mergeVertices` from `three/examples/jsm/utils/BufferGeometryUtils.js`.
- Produces:
  ```ts
  export const PROPORTIONS = { head: 0.68, fist: 0.8, grow: 1.1 } as const;
  export function prepareBody(root: THREE.Object3D, height: number = CONFIG.PEOPLE.height * PROPORTIONS.grow): BodyTemplate;
  export function figureMaterial(): THREE.MeshStandardMaterial;   // vertexColors, smooth: flatShading false
  export function weldPart(g: THREE.BufferGeometry): THREE.BufferGeometry;
  // position, skinIndex, skinWeight welded by mergeVertices(1e-4) with the normal dropped; normals recomputed; attributes back in KEPT order
  export const SEAT: { readonly height: number; readonly behind: number };   // re-measured, about 0.242 and 0.242
  ```
  `CONFIG.PEOPLE.height` stays 1.75; its comment becomes: metres a person stands once drawn, head shrunk (render/characters `PROPORTIONS`); the bind pose is `PROPORTIONS.grow` times this. The base's fire logs read `SEAT.height`, so they rise with it; tell the graphics session (their base pictures change by about 2 cm).

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/characters.test.ts
test('a part is welded: the vertices two flat triangles share become one, with the mean of their normals', () => {
  // two triangles meeting along an edge, stored flat: six vertices, two face normals, one skin index and weight
  const w = weldPart(flatPair());
  expect(w.getAttribute('position').count).toBe(4);
  expect(Object.keys(w.attributes)).toEqual(['position', 'normal', 'skinIndex', 'skinWeight']);
  // the two shared corners' normals lie between the faces' normals; the lone corners keep their face's
});
test('vertices at one place on different bones stay apart', () => { /* the same position with another skinIndex or skinWeight is not welded */ });
test('a body is smooth-shaded, and its bind pose stands 1.1 times the people height', () => {
  expect(figureMaterial().flatShading).toBe(false);
  // was: box height toBeCloseTo(CONFIG.PEOPLE.height): now CONFIG.PEOPLE.height * PROPORTIONS.grow
});
// tests/render/prepareBodyReal.test.ts
test('the weld is three\'s mergeVertices at 1e-4 on every part of every body', async () => {
  // per real part: weldPart(g).count === mergeVertices(withoutNormal(g), 1e-4).count; the whole template has fewer vertices than before
});
test('every real body\'s normals are unit length and finite', async () => { /* |n| within 1e-3 of 1 for every vertex of every template */ });
// PINNED is measured again after the weld, and its comment says so (stage 4 Task 3).
// tests/render/characterFiles.test.ts: the SEAT test is unchanged; SEAT's numbers change to what it measures.
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/characters.test.ts tests/render/prepareBodyReal.test.ts` — FAIL.
- [ ] **Step 3: Weld in `partGeometry`,** before `part` and `color` are added (they are sized to the welded count), and make `figureMaterial` smooth and `prepareBody`'s default height grown.
- [ ] **Step 4: Re-measure.** Run `tests/render/characterFiles.test.ts`. Print the SitDown seat it measures for each body; set `SEAT` to the rounded mean (both numbers, to the millimetre) so the test passes for every body. If the culling-sphere test fails, set `FIGURE_BOUNDS` to what it measures (radius to the worst pose's × 1.05) and say so in the report. Re-pin `PINNED`.
- [ ] **Step 5: Re-bake.** `npm run bake:kit`, then `npx vitest run tests/render/kitBake.test.ts`: PASS, the stale-kit test included. Measure the size line: the kit raw and gzipped before (7,462,068 / 2,453,432) and after, and the margin to the GLBs (7,650,280 / 2,519,307). **If the size gate trips, stop**: send the numbers to the graphics session and agree the remedy; do not loosen the gate. If `kitFile.ts` must change for the welded attributes, that is a hunk to the graphics session first.
- [ ] **Step 6: Run the gate.** PASS.
- [ ] **Step 7: Commit** `feat(people): smooth bodies, grown 1.1 in the bake — welded per part, normals recomputed, SEAT re-measured` with the code, the tests, the comment and `kit.bin` together (the stale-kit test fails between them). Put the size line in the commit body and send it to the graphics session.

---

### Task 4: Eyes, blinks and the face band — lane-ready now

**Files:**
- Create: `src/people/faces.ts` (pure)
- Test: `tests/people/faces.test.ts`

**Interfaces:**
- Consumes: `rngFor`, `hashKey` from `src/core/rng.ts`; `NpcId`, `CAST`, `paletteFor` from `src/people/cast.ts`.
- Produces (pure):
  ```ts
  export const EYES: readonly number[];                 // [0x2a1a10, 0x3a2414, 0x5a3a20, 0x5a6a3a, 0x4a6878]: the mockup crew's
  export function eyeColourFor(id: NpcId): number;      // rngFor(1, 'eyes', id).pick(EYES)
  export const BLINK: { readonly every: 4; readonly jitter: 1; readonly close: 0.03; readonly shut: 0.06; readonly open: 0.03 };  // seconds
  export function blinkSeed(id: NpcId): number;         // hashKey('blink', id): once per person, never per frame (it makes a string)
  export function blinkAmount(seed: number, seconds: number): number;   // 0 open .. 1 shut; integer arithmetic only, no allocation
  export const FACE_BAND = 1;                           // metres inside the face distance over which a face fades in
  export function faceFade(dist: number, metres: number): number;       // 1 within metres - FACE_BAND, 0 at metres and beyond, linear between
  ```
  `blinkAmount`: phase = `seed / 2³²`; blink k starts at `BLINK.every · (k + phase) + j_k`, `j_k = BLINK.jitter · (2 · mix(seed, k) / 2³² − 1)` with `mix` a 32-bit integer hash (`Math.imul` and shifts); it looks at blinks `k − 1`, `k`, `k + 1` around `floor(seconds / every − phase)` and returns the trapezoid of the one it is in.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/people/faces.test.ts
test('every person has a natural eye colour of their own, the same every time', () => {
  for (const { id } of CAST) { expect(EYES).toContain(eyeColourFor(id)); expect(eyeColourFor(id)).toBe(eyeColourFor(id)); }
  expect(new Set(CAST.map((c) => eyeColourFor(c.id))).size).toBeGreaterThanOrEqual(3);
});
test('blinks start 2 to 6 s apart, last 120 ms and are shut for 60 ms of it', () => {
  for (const { id } of CAST) {
    const seed = blinkSeed(id), starts: number[] = [];
    let was = 0, shut = 0;
    for (let ms = 0; ms < 600_000; ms++) { const b = blinkAmount(seed, ms / 1000); if (b > 0 && was === 0) starts.push(ms); if (b === 1) shut++; was = b; }
    const gaps = starts.slice(1).map((s, i) => s - starts[i]);
    expect(Math.min(...gaps), id).toBeGreaterThanOrEqual(2000); expect(Math.max(...gaps), id).toBeLessThanOrEqual(6000);
    expect(shut / starts.length).toBeCloseTo(60, -1);            // about 60 ms shut a blink
  }
});
test('no two people blink in step', () => { /* for most pairs, the first five starts differ by over 100 ms */ });
test('a blink is a trapezoid: 30 ms closing, 60 shut, 30 opening, and 0 between', () => { /* sampled around one start s: 0.5 at s + 15 ms, 1 at s + 60, 0.5 at s + 105, 0 at s + 125 */ });
test('blinkAmount is finite for any time', () => { for (const t of [-5, 0, 1e6, 3.6e5]) expect(Number.isFinite(blinkAmount(blinkSeed('rook'), t))).toBe(true); });
test('a face is fully in to a metre short of the face distance, out beyond it, and linear between', () => {
  expect(faceFade(0, 25)).toBe(1); expect(faceFade(24, 25)).toBe(1); expect(faceFade(24.5, 25)).toBeCloseTo(0.5, 9);
  expect(faceFade(25, 25)).toBe(0); expect(faceFade(60, 8)).toBe(0); expect(faceFade(7.25, 8)).toBeCloseTo(0.75, 9);
  expect(faceFade(NaN, 25)).toBe(0);
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/people/faces.test.ts` — FAIL.
- [ ] **Step 3: Write `faces.ts`.** `tests/purity.test.ts` already holds `src/people` pure.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Commit** `feat(people): seeded eye colours, blinks every 2 to 6 s, and the face's fade band`.

---

### Task 5: The face's shape and its fit to each body — lane-ready now

**Files:**
- Create: `src/render/figure/faceGeometry.ts`
- Test: `tests/render/figure/faceGeometry.test.ts`

**Interfaces:**
- Consumes: `BodyTemplate` from `src/render/characters.ts`; `decodeKit` and the committed kit (tests).
- Produces:
  ```ts
  export const FACE_KIND: { readonly white: 0; readonly iris: 1; readonly pupil: 2; readonly skin: 3; readonly brow: 4; readonly lip: 5 };
  /** One geometry for the session: indexed; position, normal, faceKind (Uint8, 1) and closed (Float32, 3: where each vertex is with the eyes shut). */
  export function faceGeometry(): THREE.BufferGeometry;
  /** The mockup's face's home: OldClassy_Male's Face part's bind box, measured once in its mesh's space. */
  export const FACE_REF: { readonly x: number; readonly y: number; readonly front: number; readonly width: number };
  export function faceBox(t: BodyTemplate): THREE.Box3 | null;      // the Face part's bind box in the mesh's space; null with no Face part
  export function faceFit(t: BodyTemplate): THREE.Matrix4 | null;   // FACE_REF onto faceBox(t): scaled by width about FACE_REF, then moved
  ```
  The shapes are `addFace`'s, in its numbers: per side `sd = ±1`, `ex = 0.235 sd`, `ey = 2.55`, the white, iris, pupil, upper lid, lower lid and brow; the nose's ridge, tip and nostrils; the lip tube on its Bezier (16 segments, radius 0.009, 8 round) and the lower lip. Each blob is a unit sphere of 16 × 10 segments, scaled, turned about z and moved; lids and nose are kind `skin`, the tube and lower lip `lip`. `closed` equals `position` except on the upper lids, whose closed shape is the same sphere vertex on the ellipsoid centred `(ex, ey, 0.478)` with radii `(0.092, 0.06, 0.054)`, turned `0.08 sd`: it covers the white, iris and pupil. All of it is in the mesh's own space, which Task 3's weld and grow do not move, so this lane needs nothing from Task 3.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/figure/faceGeometry.test.ts
test('a face is at most 6,000 triangles, all finite, with unit normals, the same object every time', () => {
  const g = faceGeometry(); expect(g.index!.count / 3).toBeLessThanOrEqual(6000); expect(faceGeometry()).toBe(g);
  // every position, normal and closed component finite; |normal| within 1e-4 of 1
});
test('it holds every kind, in its place', () => {
  // counts per FACE_KIND all > 0; every white, iris and pupil vertex has z > 0.41 and y within 2.55 ± 0.07
});
test('it is the same either side', () => { /* every vertex's mirror in x is a vertex, to 1e-5 */ });
test('shut, the upper lids hide the whole eye; open, only the upper lids differ from where they are shut', () => {
  // every white, iris and pupil vertex lies inside one of the two closed upper-lid ellipsoids;
  // closed equals position for every vertex but the upper lids'
});
test('the face fits every body\'s head: where its own features were, no more than a tenth bigger or smaller', () => {
  for (const [id, t] of kitBodies()) {
    const fit = faceFit(t)!, box = faceBox(t)!; expect(fit, id).not.toBeNull();
    const s = new THREE.Vector3().setFromMatrixScale(fit).x; expect(s, id).toBeGreaterThan(0.9); expect(s, id).toBeLessThan(1.1);
    // both eye whites' centres, fitted, lie inside box grown by 0.03
  }
  expect(faceFit(kitBodies().get('OldClassy_Male')!)!.equals(new THREE.Matrix4())).toBe(true);   // measured on it
});
test('a body with no Face part has no fit', () => { /* prepareBody(synthBody(['Skin', 'Shirt'])): faceBox and faceFit are null */ });
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/figure/faceGeometry.test.ts` — FAIL.
- [ ] **Step 3: Measure `FACE_REF`** from `OldClassy_Male`'s Face part in the committed kit (centre x, centre y, max z, width in x) and write it as literals with a comment saying where they came from.
- [ ] **Step 4: Write `faceGeometry.ts`.** `faceBox` reads the template's `part` attribute (the index of `'Face'` in `t.parts`) and positions once; cache it per template in a `WeakMap`.
- [ ] **Step 5: Run the tests and the gate.** PASS.
- [ ] **Step 6: Commit** `feat(people): the face's shapes — eyes, lids, brows, nose and mouth — fitted to each body's head`.

---

### Task 6: The body material — lane-ready now

**Files:**
- Create: `src/render/figure/bodyMaterial.ts`, `tests/render/figure/layeredStub.ts` (a test helper)
- Test: `tests/render/figure/bodyMaterial.test.ts`

**Interfaces:**
- Consumes: `BodyTemplate`, `PART_ROLE`, `PartRole`, `FEATURE_COLOUR` from `src/render/characters.ts`.
- Produces:
  ```ts
  export const ROLE_INDEX: Readonly<Record<PartRole, number>>;  // skin 0, hair 1, shirt 2, trousers 3, accent 4, features 5, keep 6
  // roles 0-4 read the attire layer of the same index: Task 2's ATTIRE_LAYERS order (Task 10 checks the two agree)
  export interface RoleLook { albedo: boolean; rough: number; normal: number; sheen: number; sheenRough: number;
    sheenTo: readonly [number, number, number]; sheenMix: number; spec: number }
  export const ROLE_LOOK: readonly RoleLook[];                  // by ROLE_INDEX: the mockup's naturalMat, below
  /** The three maps of a layered set, as uniform holders: whoever lands the paint changes `.value`, and every material holding them sees it. */
  export interface LayeredMaps { readonly map: THREE.IUniform<THREE.Texture>; readonly normalMap: THREE.IUniform<THREE.Texture>;
    readonly roughnessMap: THREE.IUniform<THREE.Texture>; readonly metres: number }
  export interface BodyFrame { readonly cx: number; readonly cz: number; readonly y0: number; readonly km: number }
  export function bodyFrame(t: BodyTemplate): BodyFrame;        // the bind box's middle in x and z and its floor, in the mesh's space; km: mesh units to metres
  export function roleTable(parts: readonly string[]): Float32Array;   // 8 slots: ROLE_INDEX of each part's role; throws over 8 parts
  export const BODY_PROGRAM: string;                            // every person's customProgramCacheKey
  export function bodyMaterial(t: BodyTemplate, maps: LayeredMaps): THREE.MeshPhysicalMaterial;   // one per person
  export function setFaceHidden(m: THREE.MeshPhysicalMaterial, hidden: boolean): void;            // a uniform; nothing else
  export function dressPerson(person: THREE.Object3D, t: BodyTemplate, maps: LayeredMaps): THREE.MeshPhysicalMaterial;
  // tests/render/figure/layeredStub.ts
  export function layeredStub(layers?: number): LayeredMaps;   // 1 x 1 x layers DataArrayTextures: grey, a flat normal, roughness 1
  ```
  `ROLE_LOOK`, from `naturalMat` (the sheen colour is `mix(person's colour, sheenTo, sheenMix) · sheen`; `spec` is three's specular intensity: F0 `0.04 · spec`, F90 `spec`):

  | Role | albedo map | rough (× map) | normal | sheen | sheenRough | sheenTo | sheenMix | spec |
  |---|---|---|---|---|---|---|---|---|
  | skin | no | 0.55 | 0.3 | 0.18 | 0.5 | (0.9, 0.4, 0.3) | 0.5 | 0.45 |
  | hair | yes | 1 | 1 | 0.5 | 0.35 | (1, 1, 1) | 0.3 | 0.7 |
  | shirt | yes | 1 | 1 | 0.9 | 0.7 | (1, 1, 1) | 0.45 | 0.3 |
  | trousers | yes | 1 | 1 | 0.6 | 0.75 | (1, 1, 1) | 0.35 | 0.3 |
  | accent | yes | 1 | 1 | 0 | — | — | — | 1 |
  | features | no map | 0.35 | 0 | 0 | — | — | — | 1 |
  | keep | no map | 0.6 | 0 | 0 | — | — | — | 1 |

  The material: `MeshPhysicalMaterial({ vertexColors: true, sheen: 1 })` (sheen on so its program has it; each role then sets its own), smooth, front faces, no emissive. Per person, its own uniforms: `uRoleOfPart` (the body's `roleTable`), `uFrame` (the body's frame as a vec4), `uFaceHidden` (0); shared: the three `LayeredMaps` holders themselves as `uAttireMap`, `uAttireNormal` and `uAttireRough`, and `uMetres`. The person's colour is the vertex colour `makePerson` already paints.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/figure/bodyMaterial.test.ts
test('every part of every body has the role PART_ROLE gives it, the Face part features', () => {
  for (const [id, t] of kitBodies()) t.parts.forEach((p, i) => expect(roleTable(t.parts)[i], `${id} ${p}`).toBe(ROLE_INDEX[PART_ROLE[p] ?? 'keep']));
  expect(() => roleTable(Array.from({ length: 9 }, (_, i) => `P${i}`))).toThrow();
});
test('the role looks are the mockup\'s', () => { /* ROLE_LOOK equals the table above, row for row */ });
test('eighteen people share one program', () => {
  const maps = layeredStub(), [a, b] = [bodyMaterial(kitBodies().get('Chef_Female')!, maps), bodyMaterial(kitBodies().get('Worker_Male')!, maps)];
  expect(a.customProgramCacheKey()).toBe(BODY_PROGRAM); expect(b.customProgramCacheKey()).toBe(BODY_PROGRAM);
  const [sa, sb] = [compiled(a), compiled(b)];      // onBeforeCompile run on copies of three's physical shaders
  expect(sa.vertexShader).toBe(sb.vertexShader); expect(sa.fragmentShader).toBe(sb.fragmentShader);
  expect(sa.uniforms.uRoleOfPart).not.toBe(sb.uniforms.uRoleOfPart);   // each its own table
  expect(sa.uniforms.uAttireMap).toBe(maps.map);                       // the shared holder: a paint landing reaches everyone
});
test('every chunk it replaces is in three\'s physical shader, and is gone after', () => {
  // for each of '#include <begin_vertex>', '<map_fragment>', '<roughnessmap_fragment>', '<normal_fragment_maps>', '<lights_physical_fragment>':
  // the source had it, and the compiled text differs there (the replacement found its anchor)
});
test('nothing glows and nothing is see-through', () => { /* emissive black, toneMapped, opaque, FrontSide, flatShading false, vertexColors */ });
test('hiding the face is one uniform: no new program, no needsUpdate', () => {
  const m = bodyMaterial(kitBodies().get('Suit_Male')!, layeredStub()), v = m.version; setFaceHidden(m, true);
  expect(m.version).toBe(v); expect(compiled(m).uniforms.uFaceHidden.value).toBe(1);
});
test('a body\'s frame turns its mesh units into its own metres', () => {
  // for each kit body: km x (bind box height in mesh units) equals the bind pose's height in metres measured in world space, to 1e-4
});
test('dressPerson gives the person its own material and keeps the shared geometry', () => { … });
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/figure/bodyMaterial.test.ts` — FAIL.
- [ ] **Step 3: Write `bodyMaterial.ts`.** The vertex side, at `#include <begin_vertex>`: `vRole = uRoleOfPart[int(part + 0.5)]`, `vBodyPos = position` (the bind pose: the cloth stays on the body as it moves), and a Face-part vertex collapses to the origin while `uFaceHidden` is 1 (its triangles have no area, so nothing draws). The fragment side replaces `map_fragment`, `roughnessmap_fragment` and `normal_fragment_maps` with the attire reads for roles 0–4 and the role's constants otherwise, and after `lights_physical_fragment` sets the role's sheen and specular. `ROLE_LOOK` is written into the shader text as constant arrays, its colours in linear. The coordinates and the frame, which nothing above determines:

```glsl
// round the body, four tiles a turn so the back seam meets itself; up it, in metres (uFrame: cx, cz, y0, km)
float a = atan(vBodyPos.x - uFrame.x, vBodyPos.z - uFrame.y) * (4.0 / 6.2831853);
vec2 uv = vec2(a, (vBodyPos.y - uFrame.z) * uFrame.w / uMetres);
// at the seam `a` jumps by 4 (whole tiles, so the texel is right) but its derivative jumps too: take it modulo 4
vec2 da = vec2(dFdx(a), dFdy(a)); da -= 4.0 * floor(da / 4.0 + 0.5);
vec2 gx = vec2(da.x, dFdx(uv.y)), gy = vec2(da.y, dFdy(uv.y));
vec3 at = vec3(uv, float(role));                               // layer = role for roles 0-4
// textureGrad(uAttireMap, at, gx, gy) etc.; the tangent frame is three's getTangentFrame with (gx, gy) for its uv derivatives:
vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), q1p = cross(q1, normal), q0p = cross(normal, q0);
vec3 T = q1p * gx.x + q0p * gy.x, B = q1p * gx.y + q0p * gy.y;
float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
// normal = normalize(mat3(T * s, B * s, normal) * vec3(mapN.xy * ROLE_NORMAL[role], mapN.z))
```

  After `lights_physical_fragment`: `material.sheenColor = mix(vColor, ROLE_SHEEN_TO[role], ROLE_SHEEN_MIX[role]) * ROLE_SHEEN[role]`, `material.sheenRoughness`, `material.specularColor = vec3(0.04 * spec)`, `material.specularColorBlended` from it as three's chunk makes it, `material.specularF90 = spec`.
- [ ] **Step 4: Run the tests and the gate.** PASS. The shader is first compiled by a browser in Task 10's pictures; this lane cannot see a GLSL error, so keep the text plain GLSL ES 3.0.
- [ ] **Step 5: Commit** `feat(people): one body material — skin, cloth, leather and hair by part, one program for everyone`.

---

### Task 7: Proportions and what they move — after Task 3

**Files:**
- Modify: `src/render/characters.ts` (adds `proportionBones`, `applyProportions`, `EYE_LINE`)
- Test: `tests/render/proportions.test.ts`

**Interfaces:**
- Consumes: `PROPORTIONS`, the grown kit (Task 3); `CONFIG.PLAYER.eye`, `CONFIG.PEOPLE.talkReach`, `VIEW_FOV`.
- Produces:
  ```ts
  export interface ProportionBones { readonly head: THREE.Bone; readonly fists: readonly THREE.Bone[] }
  export function proportionBones(person: THREE.Object3D): ProportionBones | null;   // the Head bone and every Fist bone; null without a Head
  export function applyProportions(b: ProportionBones): void;   // head.scale.setScalar(PROPORTIONS.head), each fist PROPORTIONS.fist: absolute, so twice is once
  /** Metres from the feet to the middle of the face (the Face part's posed box), proportions on: standing idle, and held on SitDown. Mean of the bodies. */
  export const EYE_LINE: { readonly stand: number; readonly sit: number };
  ```
  Fist bones are those named `FistL`, `FistR`, `Fist.L` or `Fist.R` (the mockup's list: three's loader drops the dot from some).

- [ ] **Step 1: Write the failing tests** (the real kit and its clips; each figure posed by its own mixer, `applyProportions` after the step, skinned positions through `getVertexPosition` and the mesh's world matrix)

```ts
// tests/render/proportions.test.ts
test('every body has a Head and two fists, and the scales hold through a mixer step', () => {
  // for each body: proportionBones not null, two fists; mixer.update(0.5) then applyProportions: head 0.68, fists 0.8; applied twice, the same
});
test('standing idle, everyone is 1.70 to 1.80 m tall', () => { for (const [id, t] of kitBodies()) expect(skinnedTop(posed(t, 'idle')), id).toBeGreaterThan(1.7) /* and < 1.8 */; });
test('the eye line, standing and sitting, is within 5 cm of every body\'s', () => {
  // faceCentre(posed(t, 'idle')).y within 0.05 of EYE_LINE.stand; on the held SitDown, of EYE_LINE.sit
});
test('talking, the eyes are just below the middle of the frame, at every distance the player can talk from', () => {
  for (const d of [0.8, 1.2, CONFIG.PEOPLE.talkReach]) {
    // camera at (0, CONFIG.PLAYER.eye, d), level, VIEW_FOV, 16:9, looking at a person at the origin facing it
    expect(ndcY(EYE_LINE.stand, d)).toBeGreaterThan(-0.3); expect(ndcY(EYE_LINE.stand, d)).toBeLessThan(0.05);
  }
});
test('the culling sphere holds every pose of every clip with the proportions on', () => { /* as characterFiles' sphere test, scales applied */ });
test('a body with no Head bone has none to scale', () => { /* the synthetic body: proportionBones null */ });
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/proportions.test.ts` — FAIL.
- [ ] **Step 3: Write `proportionBones` and `applyProportions`; measure and write `EYE_LINE`** (to the centimetre). If the talk-framing test fails, stop and report the numbers: the remedy is the story session's (where the player stands to talk, or the story cameras' `up`), not a scale.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Commit** `feat(people): heads 0.68, fists 0.8, set after the mixer; the eye line measured; the talk view pinned`. In the report, list the story cameras whose `look.up` is the default 1.7 or 0.9 for a sitter, beside `EYE_LINE` (Task 11 checks them in pictures).

---

### Task 8: The face layer — after Task 5

**Files:**
- Create: `src/render/figure/faceLayer.ts`
- Test: `tests/render/figure/faceLayer.test.ts`

**Interfaces:**
- Consumes: `faceGeometry`, `FACE_KIND`, `faceFit` (Task 5); `BodyTemplate`, `Palette`.
- Produces:
  ```ts
  export interface FaceLook { readonly skin: THREE.Color; readonly hair: THREE.Color; readonly iris: THREE.Color }   // linear; made once a person
  export function faceLook(p: Palette, iris: number): FaceLook;
  /** Face space to the Head bone's space: boneInverses[Head] × bindMatrix × faceFit(t). Null without a Head bone or a Face part. */
  export function faceAnchor(mesh: THREE.SkinnedMesh, t: BodyTemplate): THREE.Matrix4 | null;
  export const FACE_PROGRAM: string;
  export class FaceLayer {
    readonly mesh: THREE.InstancedMesh;   // name 'faces'; capacity instances, count 0; frustumCulled false; castShadow false, receiveShadow true
    constructor(capacity: number);
    begin(): void;                        // count = 0
    put(head: THREE.Matrix4, anchor: THREE.Matrix4, look: FaceLook, blink: number, fade: number): void;   // one face; past capacity, ignored
    end(): void;                          // marks what was written for upload
    dispose(): void;                      // its material and its instance attributes; the shared face geometry stays
  }
  ```
  Instance attributes, each an `InstancedBufferAttribute` with `DynamicDrawUsage`, made once: `aSkin`, `aHair`, `aIris` (vec3), `aBlinkFade` (vec2). The material is one `MeshPhysicalMaterial({ clearcoat: 1, sheen: 1 })`, its look per kind in the shader (`faceKind` → a varying):

  | Kind | colour | rough | clearcoat (rough) | sheen |
  |---|---|---|---|---|
  | white | `0xe6e0d6` | 0.25 | 1 (0.05) | 0 |
  | iris | `aIris` | 0.3 | 1 (0.03) | 0 |
  | pupil | `0x050403` | 0.2 | 1 (0.02) | 0 |
  | skin (lids, nose) | `aSkin` | 0.55 | 0 | 0.18 toward (0.9, 0.4, 0.3) by 0.5 |
  | brow | `aHair × 0.8` | 0.6 | 0 | 0.5 toward white by 0.3 |
  | lip | `mix(aSkin, 0x8a3a34, 0.45) × 0.85` | 0.4 | 0 | 0.3 of its own colour |

  Hex colours go to the shader in linear, as uniforms. The vertex shader: `transformed = mix(position, closed, aBlinkFade.x)`. The fragment shader discards by a 4 × 4 Bayer screen door where `aBlinkFade.y` is below the pattern, so a face fades with no blending. No emissive; tone-mapped; opaque; depth-tested and written; front faces.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/figure/faceLayer.test.ts
test('a layer draws nothing until a face is put, then every face in one draw that casts no shadow', () => {
  const layer = new FaceLayer(18), g = new THREE.Group().add(layer.mesh);
  expect(drawCost(g)).toEqual({ draws: 0, casting: 0, triangles: 0 });
  layer.begin(); for (let i = 0; i < 3; i++) layer.put(head, anchor, look, 0, 1); layer.end();
  expect(drawCost(g)).toEqual({ draws: 1, casting: 0, triangles: 3 * faceGeometry().index!.count / 3 });
});
test('a face is put where the head and the anchor say, with its look, blink and fade', () => { /* instance 1's matrix = head x anchor; aIris, aBlinkFade hold its values */ });
test('past capacity a face is dropped, not grown into', () => { /* capacity 2, three puts: count 2, the arrays the same length */ });
test('nothing is made per frame', () => {
  // the instance arrays and attributes are the same objects after 100 begin/put/end rounds; Matrix4.prototype.clone and Color.prototype.clone never called in them
});
test('one program for any layer; nothing glows; opaque and depth-tested, front faces only', () => {
  // two layers' materials: customProgramCacheKey FACE_PROGRAM; onBeforeCompile's anchors found; emissive black, toneMapped,
  // transparent false, depthTest and depthWrite true, FrontSide
});
test('at the bind pose, an anchored face is where the fit puts it on the body', () => {
  // for a real body's person (makePerson, no mixer): head.matrixWorld x faceAnchor(mesh, t) x p equals mesh.matrixWorld x faceFit(t) x p, to 1e-5
});
test('a body without a Head bone gets no anchor', () => { /* the synthetic body: null */ });
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/figure/faceLayer.test.ts` — FAIL.
- [ ] **Step 3: Write `faceLayer.ts`.** `put` writes into the preallocated arrays at `count` and steps it; `end` sets `needsUpdate` on `instanceMatrix` and the four attributes. One scratch `Matrix4` for `head × anchor`, made with the layer.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Commit** `feat(people): every face in one instanced draw — eyes that shut, a screen-door fade, no shadow`.

---

### Task 9: Layered sets in Surfaces — after Task 2 and stage 2 Task 2b

**Files:**
- Modify: `src/render/gfx/surfaces.ts`
- Test: `tests/render/gfx/surfaces.test.ts`

**Interfaces:**
- Consumes: `Surfaces`, `SurfaceSet`, `sessionSurfaces` (stage 2 Task 2b), `standIns`, `setKey`, the `attire` set (Task 2).
- Produces:
  ```ts
  /** Task 6's LayeredMaps plus how many layers: each a uniform holder whose `.value` is a DataArrayTexture. */
  export interface LayeredSet { readonly map: THREE.IUniform<THREE.DataArrayTexture>; readonly normalMap: THREE.IUniform<THREE.DataArrayTexture>;
    readonly roughnessMap: THREE.IUniform<THREE.DataArrayTexture>; readonly layers: number; readonly metres: number }
  // Surfaces:
  layers(name: string): LayeredSet;   // the same object every time; throws for a set with no layers
  ```
  Until painted each holder holds a 1 × 1 × `layers` stand-in in the set's flat colour (S4); once painted, a `DataArrayTexture` of `w × (h / layers) × layers` that is a view of the bank's bytes for that map (S2: map i starts at `i · w · h · 4`). The albedo is sRGB, the normal and roughness are data; repeat-wrapped, mipmapped (`LinearMipmapLinearFilter`), with the anisotropy `set()` gives its maps. It lands the paint, follows `setQuality` and frees GPU copies as `set()` does for its maps; whichever way that is, it is the holders' `.value` that changes, so the body materials holding them (Task 6) never change program. With no bank, it stays in stand-ins (S5).

- [ ] **Step 1: Write the failing tests** (with the fake bank 2b's tests use)

```ts
// tests/render/gfx/surfaces.test.ts
test('a layered set stands in as 1 x 1 x 5 in its flat colour, and is the same object every time', () => { … });
test('painted, each map is a 512 x 512 x 5 array that views the bank\'s bytes', () => {
  // map.value.image: width 512, height 512, depth 5; its data's buffer is the bank's, byteOffset 0, 512*2560*4 and twice that for the three maps
  // albedo SRGBColorSpace, the others NoColorSpace; RepeatWrapping both ways; generateMipmaps
});
test('Texture quality Low swaps every holder to 256 x 256 x 5; the holders are the same objects', () => { … });
test('layers() of a set with no layers, or of no set, throws', () => { … });
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/gfx/surfaces.test.ts` — FAIL.
- [ ] **Step 3: Add `layers()` to `Surfaces`,** beside `set()` and sharing its bank requests, pacing and disposal.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Hunk to the graphics session first:** `git diff -- src/render/gfx/surfaces.ts tests/render/gfx/surfaces.test.ts`. On their OK, commit `feat(gfx): layered sets in Surfaces — a set's tiles as array textures, through the bank`.

---

### Task 10: The people view puts it together — after Tasks 1, 4, 6, 7, 8 and 9

**Files:**
- Modify: `src/render/people.ts`, `src/render/gfx/settings.ts` (the `faces` doc comment only), `tests/render/synthBody.ts` (a rig option)
- Test: `tests/render/people.test.ts`; create `tests/render/peopleLook.test.ts` (the real kit)

**Interfaces:**
- Consumes: everything above; `makeAware` from `src/render/gfx/aware.ts`; `sessionSurfaces` (Task 9); `presetValues`; `drawCost`, `tell`, `HIGH`, `LOW` from `tests/render/drawCost.ts`.
- Produces:
  ```ts
  // src/render/people.ts: PeopleView keeps every public method and signature, and adds
  readonly faces: FaceLayer;                                    // made in the constructor, CAST.length faces, added to the view
  // it is makeAware'd in the constructor: graphics(v) sets its face distance to v.faces
  export const FACES_BY_TIER: Readonly<Record<Tier, number>>;  // { low: 8, medium: 15, high: 25 }: the face distance until told
  // tests/render/synthBody.ts
  export function synthBody(parts: string[], opts?: { rig?: boolean }): THREE.Group;
  // rig: a Head bone (with FistL and FistR) above the hips, the last part's vertices on it; give such a body a 'Face' part for a face.
  // Without the option it is today's body, byte for byte.
  ```

  In `setKit`: each person is dressed (`dressPerson` with `sessionSurfaces().layers('attire')`), and keeps its `proportionBones`, `faceAnchor`, `faceLook(paletteFor(id), eyeColourFor(id))` and `blinkSeed(id)`, all made here, once. `setKit` frees the old figures and their materials (a private `clearFigures`) but keeps the face layer and its material; `dispose()` is `clearFigures` and the face layer's `dispose`.

  In `update`: after every mixer step of a figure, `applyProportions`. Then `faces.begin()`; for each shown figure with an anchor, `fade = faceFade(dist, faceMetres)`; if above 0, `root.updateMatrixWorld(true)` and `faces.put(head.matrixWorld, anchor, look, blinkAmount(seed, seconds), fade)`; `setFaceHidden(material, fade === 1)`; then `faces.end()`. `seconds` is the view's own sum of the `dt`s it is given (real time, so eyes blink in a talk). Until told, `faceMetres` is `FACES_BY_TIER[tier]` for the legacy tier `update` is given, which a test holds equal to each preset's `faces`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/people.test.ts: kit(without, { rig: true }) is today's synthetic kit with every body synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true })
test('the face layer is there before any kit, and setKit keeps it and its material', () => {
  const v = new PeopleView(); const { mesh } = v.faces, mat = mesh.material;
  expect(mesh.parent).toBe(v); v.setKit(kit([], { rig: true })); v.setKit(kit([], { rig: true }));
  expect(v.faces.mesh).toBe(mesh); expect(mesh.material).toBe(mat);
});
test('eighteen people near cost eighteen draws and one for their faces; far, eighteen', () => {
  // all 18 staged 3 m out on 'high': drawCost(v) draws 19, casting as before (within DRAW.shadow); staged 40 m out: 18
});
test('the face distance is People detail\'s, told or by tier', () => {
  // before told: one person 7.5 m out on 'low' has fade 0.5 in aBlinkFade.y; on 'high', 1
  // tell(v, LOW) then 'high' tier: 0.5 again (told wins); tell(v, HIGH): 24.5 m gives 0.5
});
test('a hard cut from far to near shows the face on its first frame (Review Focus 1)', () => {
  // frame 1: camera 60 m away: faces count 0; frame 2: camera 2 m away: count 1, fade 1, the Face part hidden
});
test('the model\'s features hide only while the face is fully in', () => { /* fade 1: uFaceHidden 1; fade 0.5 and 0: 0 */ });
test('heads and fists are scaled after every mixer step, full, slow and coming into sight', () => { … });
test('the blink is the person\'s, on the view\'s own seconds', () => { /* after updates of dt summing to s: aBlinkFade.x = blinkAmount(blinkSeed(id), s) */ });
test('every person wears the attire set\'s shared maps, and one program', () => {
  // each figure's material: customProgramCacheKey BODY_PROGRAM; its map holder is sessionSurfaces().layers('attire').map
  // and ATTIRE_LAYERS[ROLE_INDEX[r]] names the layer for each role r of skin, hair, shirt (weave), trousers (twill), accent (leather)
});
test('dispose frees the people\'s materials and the face layer; setKit frees only the people\'s', () => { /* dispose spies */ });
test('update makes nothing per frame', () => { /* 100 updates of the same poses: Matrix4/Color/Vector3 clone never called; the face arrays the same objects */ });
// today's tests stay as they are: bodies without a Head have no face and no scales
// tests/render/peopleLook.test.ts (the real kit)
test('everyone in the cast has a face on their own head, their eye colour and brows in their hair colour', () => {
  // for each CAST id: faceAnchor not null; the face's look: iris eyeColourFor(id), hair paletteFor(id).hair (linear)
  // posed idle with proportions: the face's eye-white centres inside the Face part's posed box grown by 2 cm
});
test('the tier\'s face distances are the presets\'', () => { for (const t of ['low', 'medium', 'high'] as const) expect(FACES_BY_TIER[t]).toBe(presetValues(t, LOOK_DEVICE).faces); });
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/people.test.ts tests/render/peopleLook.test.ts` — FAIL.
- [ ] **Step 3: Make the edits in `people.ts`** as the Interfaces block says, and the `synthBody` option.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Hunk to the graphics session first** for `settings.ts`: the `faces` comment becomes `/** People detail: metres within which people have faces (§6.1); beyond, their model's own features. */`. Commit it on its own, `docs(gfx): People detail is the face distance, in metres`.
- [ ] **Step 6: Commit the rest** `feat(people): option 4 in the game — dressed, proportioned, faced and blinking, one more draw`.
- [ ] **Step 7: Pictures.** All nine people views and `base-breakfast` on High and Low into `shots/s4-10/`. The graphics session's log must hold no `Shader Error` and no `SHOTS failed`; `base-breakfast`'s SHOT line must show `calls` under 250 on High. Compare with `shots/s4-1-before/` and the option-4 pictures; report what differs.

---

### Task 11: Tune, measure, hand off — after Task 10

**Files:**
- Modify: values only, in `src/render/figure/bodyMaterial.ts` (`ROLE_LOOK`), `src/render/figure/faceLayer.ts` (the kinds' table), `src/render/gfx/paint/peopleSets.ts` (each with its test; a painter change bumps `PAINT_VERSION`, a graphics hunk), `src/story/**` camera `up`s if Step 3 says so; `docs/superpowers/plans/2026-11-27-graphics-device-checklist.md`
- Create: `docs/superpowers/plans/2026-11-28-graphics-stage4-handoff.md`

- [ ] **Step 1: Tune against the reference.** The people views on Low, Medium and High beside `people-option4-close.jpg` and `people-option4-dusk.jpg`, one value a commit, with before and after pictures: skin's sheen at dusk; the cloth's fold strength; the brows' and lips' colours; iris size against the white at 2 m; `FACE_BAND` if the fade shows at `people-cast`'s far row.
- [ ] **Step 2: Night, behind and below (Review Focus 5).** In `people-night` faces read by firelight and neither glow nor sink to black, on High and on Low; in `people-low` no face shows through a head or a chin. If they do, fix it in the face material (depth, side, colour), never with emissive.
- [ ] **Step 3: The story's cameras.** In `people-scream`, `people-sit` and `people-talk`, the eyes are in the frame. Where a scene's `look.up` frames above the eyes (Task 7's list), the story session sets it from `EYE_LINE` in its own scene file, with that file's tests.
- [ ] **Step 4: Measure.** On High: `calls` at `base-breakfast` (**under 250**), the people's triangles and the frame's (**under 1.5 M**, §7), and, from the graphics session's bench with `VSYNC=1`, no frame over 50 ms after the start settles. If calls cross 250, stop: the levers (people's shadows within 20 m instead of 25, `CONFIG.PEOPLE.draw.shadow`; faces within 15 m on High) are agreed with the graphics session first, and each taken one goes in the hand-off with its cost to the look.
- [ ] **Step 5: Leak scan** over stage 4's commits: `git log -p --format='COMMIT %h %s%n%b' <stage 4 base>..HEAD`, grepped with the controller's leak patterns (home paths, tilde paths, the system temp folder, the username, scratch-folder paths), prints nothing.
- [ ] **Step 6: Device rows** in the checklist for the Windows laptop and the iPhone or iPad: on Low, faces appear within about 8 m with no hitch when the first person comes near; the cast at breakfast does not drop the frame rate below Low's line; a first start shows the people's flat colours turning to cloth without a freeze.
- [ ] **Step 7: Write the hand-off:** what landed; rulings F1–F15, each with its cost if wrong; the kit's size line (Task 3); `SEAT`, `FIGURE_BOUNDS` and `EYE_LINE` as measured; the numbers from Step 4; what is carried into stage 5 (the Husks, the cutscene sets' close-ups; talking mouths and rounder heads stay out, §12.8). One line each for the how-to, if stage 1b's is there: a new body part needs a `PART_ROLE`; people's looks change in `ROLE_LOOK`, never by a second material; a new person needs no face work.
- [ ] **Step 8: Commit** `docs: stage 4 hand-off and device rows`.

---

## Not in this plan

- The Husks, the lantern, the shaft and the cutscene sets (stage 5). Talking mouths and rounder heads (§12.8).
- New models, new clips, hair cards, eyes that follow the player, a face that casts a shadow, a lower-detail body mesh.
- A People detail row in the Graphics menu (§6.2 has none) and keep-smooth lowering it.
- The line-up page (`src/dev/lineup.ts`): it keeps the kit's own smooth vertex-colour material; `people-cast` is the view of everyone.
- Any change to `CONFIG.PEOPLE.height`, `talkReach` or where people stand.
