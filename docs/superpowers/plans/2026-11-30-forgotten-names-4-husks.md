# The Maze of Forgotten Names, stage 4: Husks bound to people Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bind the night's Husks to the people.
- There are 20 Husks, one per person: yours, then one for each of the 19 others. A Husk walks only once its person has come, so the nights have 18, then 19, then 20.
- Each Husk is recognisable: it wears a rag in a colour from its person's outside life, and stands at its person's height.
- The night is tuned for 20 instead of 90. While you are out of the base, the nearest Husk is drawn to you.
- Letting your own Husk touch you is ending 11.
- Once ending 11 is in the book, a twenty-first comes to the dusk count. Finding out who it is gives ending 19.
- **The glow (spec 7.2).** On about one night in four, for 45 s, every Husk shows in green:
  - through the walls, at its real size and place;
  - as its footprint on the map, once you carry one.
  - Meanwhile the roots pulse green, a low sound plays, and the HUD says "The roots are glowing."

The exit, the gun and the endings' movies are later stages.

**Architecture:**
- **Pure:**
  - `src/people/husks.ts`: the owners, ids, looks and home burrows, and who walks tonight;
  - `src/core/glow.ts`: the glow's nights, its level and the roots' pulse;
  - `src/story/husks.ts`: which ending a catch is, and the twenty-first's spot;
  - `src/story/beats/husks.ts`: the twenty-first at the dusk count.
- **The night, in `src/game/nightFlow.ts`:**
  - twenty Husks from their homes;
  - the hunt;
  - who made the catch;
  - the twenty-first's standing figure.
- **Render:**
  - the herd's rag and size (`src/render/husk/*`);
  - `src/render/husk/glowLayer.ts`: one instanced draw of flat green bodies with no depth test, and the roots' emissive pulse.
- **Screens:** the HUD's glow line, and `src/ui/glowMarks.ts`, the footprints on the journal map and the corner map.
- **The run:** `src/game/glowFlow.ts`, a `RunSystem` that drives the glow each drawn frame. `Game` turns your own Husk's catch into ending 11.

**Tech Stack:** TypeScript, Vite, vitest and Three.js 0.187, with no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections:
- 6.3 (the cast and each Husk);
- 7 and 7.2 (Husks, and the glow);
- 8.1 (recognisable Husks);
- 10.3 (endings 11 and 19);
- 15 (night tuning);
- 17 (verification).

Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`. It builds on stages 1–3 (`…-1-endings-spine.md`, `…-2-mission-graph.md`, `…-3-new-world.md`), and treats stage 3's interfaces as existing:
- `arrived` and `cameFlag`;
- Hollis as the 19th cast row;
- the count beat's `COUNT_AT`, `COUNT_GAP`, `duskCount` and `countLines`;
- the `ending` cue and `Game.reachEnding`.

Start once stage 3 has merged into the branch.

**Branch:** `feat/forgotten-names`, the master plan's one branch. Nothing is pushed until the master plan's end; never push to `main`.

**Hot files this stage touches** (each in one task, each hunk small):
- `src/game/Game.ts`: Task 8;
- `src/ui/journal.ts`: Task 6;
- `src/config.ts`: Task 4, and only the `HUSKS` doc comment.

It leaves `main.ts`, `menus.ts`, `styles.css`, `cast.ts` and `story/missions.ts` alone.

**Shared files stages 5 and 8 may also touch:** Task 1 extends the following:
- one-line unions:
  - `STORY_SOUNDS` and `STORY_PROPS` in `src/story/ids.ts`;
  - `StoryUseKind` in `src/story/beat.ts`;
- `StoryCtx` gains `book`;
- the ctx built in `src/game/storyHost.ts` and `tests/story/harness.ts`.

Task 7 adds one line to `src/story/beats/index.ts`. On a merge conflict in any of these, keep every side's members. If two stages add `StoryCtx.book`, keep one.

**Execution method (owner, 2026-11-30; see the roadmap):**
- **This stage is one lane of the roadmap's wave 4.** Stages 4, 5 and 8 build at the same time and merge into `feat/forgotten-names` in that order, this stage first.
- **Inside the stage, subagents work in three waves,** each lane in its own worktree branched from the stage's lane, merging back in the order given:
  1. **Tasks 1, 2 and 3** in parallel. Merge order: 1, 2, 3. They touch no hot file and no file in common.
  2. **Tasks 4, 5, 6 and 7** in parallel. Merge order: 4, 5, 6, 7. Only Task 4 edits `config.ts` (a comment), and only Task 6 edits `journal.ts`.
  3. **Task 8** last. It alone edits `Game.ts`, and it runs the stage's gate.
- **Between merges, suites outside a task's own list may fail.** For example, the bench's Husk counts wait for Task 4. Each task runs only its own tests and `npm run typecheck`. The "watch it fail" step may be skipped for speed.
- **No review while building.** The stage ends with Task 8's `npm test && npm run typecheck && npm run build`.
- **There is no manual browser step.** The browser check, and the frame rate during the glow on a phone on Low (spec 17), move to the master plan's end-to-end test.

## Global Constraints

- **Pure layers.** `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`. The glow's nights come from `rngFor(seed, 'glow', day)` alone.
- **The world is unchanged.** The 90 burrows of `CONFIG.HUSKS.perZone` stay in world generation, so seeds, story sites (`sites.ts` avoids burrows), the maze's look and saves stay as they are. The twenty Husks rise from home burrows chosen among them; the other burrows stand empty.
- **Nothing new is saved.**
  - The glow comes from the seed and the clock.
  - Who walks tonight comes from the people block's `came.*` flags.
  - The twenty-first comes from the endings book.
  - The save version stays 4, and storage keys keep `shiftwall.*`.
- **Budgets (spec 2's anti-goal, 7.2 and 17).**
  - No new light and no new shadow caster.
  - No program is first built in play: every new mesh is in the scene from the run's first compile, hidden until needed.
  - The glow's per-frame update allocates nothing after its first frame.
  - The README's phone and iPad budgets hold. Twenty Husks instead of 90 lightens the night.
- **The player reads English** (spec 12).
  - No retired words ("runner", "cage", "three rules" or "Shiftwall") in anything the player reads.
  - Nothing `tests/ip-names.test.ts` bans.
- **Every new action works by tap or click.** The twenty-first's Look is a Use target, so E and the touch Use button both reach it. There are no new keys.
- **Hot files:** before editing one, run `git log -3 --oneline -- <file>`. If it has moved since the lane branched, rebase and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits. No migrations and no destructive git (CLAUDE.md).
- **The review comes after the whole master plan,** not after each task.

## Review Focus

1. **The glow's nights belong to the seed.**
   - The same seed gives the same nights, about one in four.
   - There is never more than one glow in a night, and never one outside the night.
   - It fades in over 2 s and out over 3 s, inside the 45.
   - Test: Task 3.
2. **The glow never burns a weak machine.**
   - The glow is one instanced draw with no depth test, fog, shadow or light, and draws nothing while it is off.
   - The rag is one more herd draw that casts nothing.
   - Both are in the scene from the run's first compile.
   - Test: Task 5 (its ledger), Task 2 (the herd's ledger) and Task 8 (the compile).
3. **A Husk walks only for a person who has come.**
   - There are 18 on the first nights, 19 once Tove has come, and 20 once Arlo has.
   - Each stands on its own home burrow, wearing its person's look.
   - A debug Husk never takes an owner's id.
   - Test: Task 1 (`huskIdsOut`, `huskHomes`) and Task 4 (the spawn).
4. **Ending 11 needs your own Husk and your consent.**
   - Only your own Husk's touch while you are not sprinting is ending 11, and it counts no catch.
   - Any other catch, or a sprint away from your own Husk, is still ending 10 and counts one.
   - Test: Task 7 (`catchEnding`) and Task 8 (the game).
5. **The twenty-first and the map marks wait for what opens them.**
   - The twenty-first comes only with ending 11 in the book and ending 19 not, at a count of twenty, and its Look is ending 19 once.
   - The map marks show only once you carry a map, to scale, never under 1.5 px.
   - Test: Task 7, Task 6, and Task 8 (`onMap`).

## Decisions (where the spec leaves a choice; Claude's calls)

**The twenty Husks**
1. **A Husk's id is its owner's place.** 0 is yours, then CAST order: Sol is 13, Tove 17, Arlo 18 and Hollis 19. Debug H's Husks start at 20.
2. **A Husk walks only once its person has come** (`arrived`), so the nights match the dusk count: 18, then 19, then 20.
3. **The home burrows.** Each Husk has a seeded home burrow. Husk `i` lives in zone `i % 6`, so the zones hold 4, 4, 3, 3, 3 and 3. It rises there every night, and at dawn it sinks where it stands, as today.
4. **Night tuning: the hunt.**
   - Every 15 s, while you are out of the base and not hidden, the nearest awake patrolling Husk within 112 m (`activeRadius` × `CELL`) is drawn to your cell, by today's `NightFlow.lure`.
   - No `CONFIG` number changes.
5. **Recognisable (spec 8.1).**
   - Each Husk wears a rag round its neck, in a colour from its person's outside life. The 20 colours are all at least 40 apart in RGB.
   - Its height follows its person's build: 1.02 for men's bodies, 0.95 for women's, and 0.98 for yours. That keeps a posed figure under the herd's `FIGURE_H` room.
   - The rag is one more herd draw, and it casts nothing.

**The two endings**
6. **Ending 11 is your own Husk's touch while you are not sprinting.** Sprinting away from it and being caught is still ending 10. That is what "let it touch you" means here.
7. **The twenty-first is Sol's Husk** (spec 7).
   - It comes to the dusk count only once ending 11 is in the book and before ending 19 is.
   - It comes only to a count of twenty, so the name fits.
   - It stands 5.5 m from the fire, at the edge of the light, from `COUNT_AT` to the end of dusk.
8. **The count with the twenty-first.**
   - Rook counts "Twenty-one.", and Dace notices first (spec 6.3).
   - Looking at the figure (Use, verb "Look") is ending 19.
   - The lines live in `count.ts`, beside the count.

**The glow**
9. **When.** The chance is 1/4. The glow starts at a whole second between t 15 and t 100 of the 150 s night, so its 45 s always come after the Husks have risen (t 13) and end by t 145.
10. **Drawn.**
    - Each Husk's rest-pose body (stone and root) is drawn in flat green, in one instanced draw, with no depth test, no fog, no tone mapping and no light.
    - A Husk farther than 20 m is drawn at 20 m along the same line from the eye, shrunk by the same share. That looks the same on screen, and it stays inside the night's 35 m far plane.
11. **The roots.** The ivy curtains' emissive pulses green at 0.5 Hz. It is a uniform only, so no program is rebuilt.
12. **The sound.** A 45 s low drone, the story sound `glow`, plays in the head once per glow.
13. **The map marks.**
    - Each mark is a Husk's footprint: 0.8 × 0.5 m times its size, in green, at the map's scale, and never under 1.5 CSS px.
    - The marks show on the journal map and the corner map, only once you carry a map (after the wayfinder trial).
    - They move on the corner map. The journal holds time still.
14. **Nothing of the glow is drawn while a scene films.**
15. **The bench's `maze-night90` keeps its name,** because its history is keyed by it. It now times the night's own spawn of twenty.

---

### Task 1: The twenty Husks bound to people, and the stage's shared story ground

**Files:**
- **Create:** `src/people/husks.ts`.
- **Modify:**
  - `src/story/ids.ts`: `STORY_SOUNDS` gains `'glow'` after `'swing'`, and `STORY_PROPS` gains `'husk21'`;
  - `src/story/beat.ts`: `StoryUseKind` gains `'twentyfirst'`, and `StoryCtx` gains `book: EndingsBook`;
  - `src/game/storyHost.ts`: `buildCtx` sets `book: p.book()`;
  - `src/audio/storySounds.ts`: the `glow` voice and its length.
- **Test:**
  - create `tests/people/husks.test.ts`;
  - modify `tests/audio/storySounds.test.ts` and `tests/game/story.test.ts`;
  - modify `tests/story/harness.ts`: the rig gets `book: EndingsBook = {}`, passed into its ctx;
  - modify every `StoryCtx` literal typed without a cast (`grep -rn ": StoryCtx = {" tests src`; today `tests/story/fire.test.ts`), each gaining `book: {}`;
  - modify `tests/story/ids.test.ts` where it lists the sounds or props.

**Interfaces** (`src/people/husks.ts`):
```ts
export type HuskOwner = 'you' | NpcId;
/** 'you', then CAST in order: a Husk's id is its owner's index here. */
export const HUSK_OWNERS: readonly HuskOwner[];
export const HUSK_COUNT = 20;
export const OWN_HUSK = 0;
/** 0 .. HUSK_COUNT - 1. */
export const ALL_HUSKS: readonly number[];
export function huskOf(owner: HuskOwner): number;   // RangeError for no such owner
export function ownerOf(id: number): HuskOwner | null;
export interface HuskLook { rag: number; size: number }
export const HUSK_LOOKS: Readonly<Record<HuskOwner, HuskLook>>;
export const NO_LOOK: HuskLook;                       // { rag: 0x5e5a52, size: 1 }
export function huskLook(id: number): HuskLook;      // NO_LOOK for an id with no owner
/** Husk i's home: one of zone (i % 6)'s burrows, a seeded shuffle per zone, distinct. */
export function huskHomes(world: Pick<World, 'burrows' | 'seed'>): number[];
/** The Husks that walk on `day`'s night, in id order: yours, and each person who has `arrived`. */
export function huskIdsOut(people: PeopleSave, day: number): number[];
```
- `huskHomes`: for each zone `z`, `order[z] = rngFor(world.seed, 'husk-home', z).shuffle(world.burrows.slice(z * perZone, (z + 1) * perZone))`. Home `i` is `order[i % SECTORS.length][Math.floor(i / SECTORS.length)]`.
- **The looks.** `size` is 0.98 for `'you'`, 1.02 when the person's `body` ends in `_Male`, and 0.95 when it ends in `_Female`. The rags (the reason is for the reader only):

| owner | rag | why | owner | rag | why |
|---|---|---|---|---|---|
| you | `0xd8d2c4` | plain linen | bram | `0x4d6b2e` | woodsman's green |
| rook | `0x2f3b63` | a head teacher's navy | tamsin | `0xf2efe6` | a cook's white |
| mara | `0xe05a1a` | rescue orange | ewan | `0xf08c00` | site orange |
| ivo | `0x2c5fa8` | postal blue | fen | `0x8a6a4a` | shepherd's wool |
| cass | `0xb3221c` | fire red | kit | `0x9b3fb5` | climbing-rope purple |
| oren | `0x1b1b1e` | night-guard black | sol | `0xbfe6a8` | pale sap |
| pell | `0xc23b6e` | survey tape pink | dace | `0x1f8a80` | recorder teal |
| juno | `0x7fb7d9` | scrubs blue | lio | `0x5a2d82` | night-bus purple |
| wren | `0x6f8f3a` | garden moss | tove | `0xe8c547` | delivery yellow |
| arlo | `0x4f9a7a` | vet green | hollis | `0x7a4a2a` | old leather |

- **The `glow` voice:** brown noise through a 120 Hz low-pass, with a 38 Hz sine under it. Its gain rises over 2 s to 0.5, holds, then falls to 0 over the last 3 s. `STORY_SOUND_LENGTH.glow` is 45.

- [ ] **Step 1: Write the tests:**
  - **Owners and ids:**
    - `HUSK_OWNERS.length` is `HUSK_COUNT`, which is 20, which is `CAST.length + 1`;
    - `HUSK_OWNERS[0]` is `'you'` and `[19]` is `'hollis'`, with no owner twice;
    - `ALL_HUSKS` equals `[0, 1, …, 19]`;
    - `huskOf`: `'you'` gives 0, `'sol'` 13, `'tove'` 17, `'arlo'` 18 and `'hollis'` 19;
    - `ownerOf`: 13 gives `'sol'`, and 20, -1 and 1.5 give `null`.
  - **Looks:**
    - every owner has a look, with the table's rag and the size rule above;
    - the 20 rags are distinct, and every pair is at least 40 apart (Euclidean, on 0–255 channels);
    - every size is in [0.92, 1.04];
    - `huskLook(13)` is `HUSK_LOOKS.sol`, and `huskLook(20)` is `NO_LOOK`.
  - **Homes,** for `makeWorld` seeds 1, 2 and 3:
    - there are 20, all distinct, every one in `world.burrows`;
    - home `i` is in `world.burrows.slice((i % 6) * 15, (i % 6 + 1) * 15)`;
    - the same world gives the same homes.
  - **Who walks** (Review Focus 3):
    - `huskIdsOut(newPeople(), 1)` is `[0, 1, …, 16, 19]` (18 ids);
    - with `came.tove: 12`, day 12 adds 17, and day 11 does not;
    - with `came.tove` and `came.arlo` both set at or before the day, it is all 20.
  - **The sound:** `STORY_SOUND_LENGTH.glow` is 45. The file's every-sound tests (stops by its length, no gain above 1) pass with `glow` in them.
  - **The ctx:** `buildCtx(parts, story, 0).book` is what `parts.book()` returns.
- [ ] **Step 2: Implement.** In `husks.ts`, take `perZone` from `CONFIG.HUSKS` and the zone count from `SECTORS.length`.
- [ ] **Step 3: Run** `npx vitest run tests/people/husks.test.ts tests/audio/storySounds.test.ts tests/story tests/game/story.test.ts tests/purity.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(people): twenty Husks, one per person, each with a home burrow and a look; the story hears the endings book".

### Task 2: Each Husk wears something of its person's

**Files:**
- **Modify:**
  - `src/render/husk/shape.ts`: `HuskShape.rag` and `RAG_TRIANGLES`;
  - `src/render/husk/materials.ts`: `HUSK_KEYS.rag` and `HuskMaterials.rag`;
  - `src/render/husk/herd.ts`: the rag mesh, its instance colour, the size in each slot's matrix, `HerdFigure.size` and `rag`, and `NO_RAG`;
  - `src/render/husk.ts`: `HuskMesh.size`, `rag` and `wear`, put back by `idle`.
- **Test:**
  - `tests/render/husk/herd.test.ts` and `tests/render/husk.test.ts`;
  - `tests/game/game.test.ts`: only the line that lists the herd's materials at the compile.

**Interfaces:**
- `HerdFigure` gains two optional fields, so today's fixtures stand:
  - `readonly size?: number` (1 when absent);
  - `readonly rag?: number` (0xRRGGBB; `NO_RAG` when absent).
- `NO_RAG = 0x5e5a52`. It is the same as `people/husks`'s `NO_LOOK.rag`, which Task 4 checks.
- **The rag's shape:** `RAG_TRIANGLES = 30`. `HuskShape.rag` is a `THREE.BufferGeometry` with `position`, `normal` and `aPart`, every vertex on `PART.torso`. It is made once a session with the rest of the shape. It has two parts:
  - **the ring:** an open cylinder of radius 0.15 at the top and 0.19 at the bottom, 0.12 m high, with 12 radial segments (24 triangles), centred at (0, 2.0, −0.05);
  - **the tail:** a plane 0.07 m wide and 0.32 m long, with 1 × 3 segments (6 triangles), hanging down the back from y 1.98, centred at x 0.05, z 0.15, facing +z.
- **The rag's material:**
  - `HUSK_KEYS.rag = 'husk:rag'`;
  - `HuskMaterials.rag` is a `MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 })`;
  - its `onBeforeCompile` adds `attribute float aPart;`, `HUSK_JOINTS`, the stone's normal turn (`NORMAL_BLOCK`) and its move (`MOVE`);
  - three's own instance colour tints it.
- **The herd:**
  - a fifth mesh, `husks:rag`, sharing the instance matrix, with `frustumCulled` false and render order 0;
  - it neither casts nor receives a shadow;
  - its `instanceColor` is made at build (`DynamicDrawUsage`, `capacity × 3`) and uploaded with the other attributes;
  - `sync` writes each slot's colour from `f.rag ?? NO_RAG` through one reused `THREE.Color`, and scales each slot's matrix by `f.size ?? 1`.
- **`HuskMesh`:**
  - `size = 1` and `rag = NO_RAG`;
  - `wear(look: { rag: number; size: number }): void` sets both;
  - `idle()` puts them back.

- [ ] **Step 1: Write the tests:**
  - **The ledger** (Review Focus 2), replacing today's: for n in 1, 6 and 22, on a herd of capacity 22:
    - `drawCost(h.root)` is `{ draws: 5, casting: 2, triangles: (6_920 + RAG_TRIANGLES) * n }`;
    - `castTriangles` stays `6_738 * n`.
  - **The rag mesh:**
    - it is named `husks:rag`;
    - it shares the stone's `instanceMatrix`, with `frustumCulled` false and `renderOrder` 0;
    - `castShadow` and `receiveShadow` are false, and its material is `m.rag`;
    - its `count` is `h.count` after a sync;
    - its `instanceColor` has `DynamicDrawUsage`, item size 3, and capacity entries.
  - **The rag's shape:**
    - it has 30 triangles;
    - every `aPart` is `PART.torso`;
    - its bounding box lies in y [1.6, 2.1], |x| ≤ 0.2 and |z| ≤ 0.25.
  - **A sync of two figures,** the first `{ …, rag: 0xb3221c, size: 1.04 }` and the second with neither:
    - `getColorAt(0)` equals `new THREE.Color(0xb3221c)`, and `getColorAt(1)` equals `new THREE.Color(NO_RAG)`;
    - slot 0's matrix decomposes to scale (1.04, 1.04, 1.04), and slot 1's to 1, within 1e-6.
  - **The program:**
    - `m.rag.customProgramCacheKey()` is `'husk:rag'`;
    - compiled against `THREE.ShaderLib.standard`, as the file compiles the stone, its vertex shader holds `huskJoint(` and `huskMove(`.
  - **`HuskMesh`:**
    - `wear({ rag: 0xb3221c, size: 0.95 })` gives `rag` 0xb3221c and `size` 0.95;
    - after `pool.release(m)`, they are `NO_RAG` and 1.
  - **`game.test.ts`:** the herd's materials at the first compile are `[m.stone, m.root, m.core, m.halo, m.rag]`.
- [ ] **Step 2: Implement.** The rag's vertex patch reuses the stone's strings; there is no new shader text beyond the attribute line.
- [ ] **Step 3: Run** `npx vitest run tests/render/husk tests/render/husk.test.ts tests/render/huskMotion.test.ts tests/game/game.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(render): each Husk wears a rag in its person's colour, at its person's height".

### Task 3: When the roots glow

**Files:**
- **Create:** `src/core/glow.ts`.
- **Test:** create `tests/core/glow.test.ts`.

**Interfaces:**
```ts
export const GLOW = { chance: 0.25, seconds: 45, fadeIn: 2, fadeOut: 3, earliest: 15, latest: 100, pulseHz: 0.5 } as const;
export const GLOW_GREEN = 0x7dff5a;
/** One Husk as the glow draws it and the map marks it: where, which way, how big (1 is the rest figure). */
export interface GlowFigure { x: number; z: number; heading: number; size: number }
/** The night-phase t the glow starts on `day`'s night, or null for none: rngFor(seed, 'glow', day). */
export function glowStart(seed: number, day: number): number | null;
/** 0..1: 0 outside a glow; up over fadeIn, 1, down over the last fadeOut. */
export function glowLevel(seed: number, tp: TimePoint): number;
/** The roots' pulse: level × (0.6 + 0.4 sin(2π · pulseHz · seconds)). */
export function rootPulse(level: number, seconds: number): number;
```
- **`glowStart`:**
  - `null` for a day that is not an integer of at least 1;
  - else take `r = rngFor(seed, 'glow', day)`. It is `r.next() < GLOW.chance ? GLOW.earliest + r.int(GLOW.latest - GLOW.earliest + 1) : null`.
- **`glowLevel`,** with `s = tp.t - start`:
  - 0 unless `tp.phase` is `'night'` and there is a start;
  - 0 for `s < 0` or `s >= 45`;
  - `s / 2` below 2;
  - `(45 - s) / 3` above 42;
  - else 1.

- [ ] **Step 1: Write the tests** (Review Focus 1):
  - **The window:**
    - `GLOW.earliest >= CONFIG.NIGHTS.riseAt + CONFIG.HUSK.emerge`;
    - `GLOW.latest + GLOW.seconds <= CONFIG.NIGHT`.
  - **Determinism:**
    - `glowStart(s, d)` twice gives the same value;
    - seeds 1 and 2 differ on some day in 1..40;
    - `glowStart(1, 0)`, `(1, 2.5)` and `(1, -3)` are null.
  - **How often:**
    - for seeds 1..5 and days 1..400, the share of glow nights lies in [0.2, 0.3];
    - every start is an integer in [15, 100].
  - **The level,** on the first day `d` with a glow for seed 1, starting at `S`:
    - 0 at t `S - 0.01`, 0.5 at `S + 1`, 1 at `S + 2` and `S + 20`, 0.5 at `S + 43.5`, and 0 at `S + 45`;
    - the same t in the `dusk`, `dawn` or `day` phase gives 0.
  - **Once a night:** stepping t from 0 to 150 by 0.5, the ts with a level above 0 form one run of consecutive steps, at most 45 s long.
  - **`rootPulse`:**
    - `rootPulse(0, 7)` is 0;
    - `rootPulse(1, 0)` is 0.6;
    - `rootPulse(1, 0.5)` is 1;
    - `rootPulse(1, 1.5)` is 0.2, within 1e-9.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/core/glow.test.ts tests/purity.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(core): the glow's nights: about one in four, seeded, once a night, with its fades".

### Task 4: The night with twenty

**Files:**
- **Modify:**
  - `src/game/nightFlow.ts`;
  - `src/config.ts` (hot): the `HUSKS` doc comment only, which now says the burrows stay and the night's Husks are the people's twenty, rising from their homes;
  - `src/dev/bench.ts`: `mazeNight90Phase`.
- **Test:**
  - `tests/game/nightFlow.test.ts`;
  - `tests/dev/bench.test.ts`;
  - any test the new pool size or spawn count breaks under `tests/render` or `tests/dev`, keeping each test's point.

**Interfaces:**
- `HUSK_POOL = HUSK_COUNT + 2`, which is 22: the night's twenty, plus two for debug H.
- `HUNT = { every: 15, reach: CONFIG.HUSKS.activeRadius * CONFIG.CELL } as const`, so the reach is 112 m.
- `spawnHusks(world: World, night: number, ids: readonly number[] = ALL_HUSKS): Husk[]` gives `ids.map((id) => newHusk(id, homes[id]))`, with `homes = huskHomes(world)` memoised per world.
- **The constructor** gains a last parameter: `out: (day: number) => readonly number[] = () => ALL_HUSKS`, the Husks that rise on `day`'s night. `spawnNight` passes `out(tp.day)` to `spawnHusks`.
- **The looks:** `add(h)` calls `m.wear(huskLook(h.id))`.
- **Debug H's ids** start at `HUSK_COUNT`, both at the build and at every spawn, never at the night's length.
- **`catcher: number | null`:** the id of the Husk whose catch the last `step` returned. It is null after any other step.
- **The hunt:**
  - `huntIn` starts at `HUNT.every` at each spawn, and runs down by `dt` in `step`;
  - when it reaches 0, it starts again at `HUNT.every`;
  - if the player is then not hidden and not in the Yard, `this.lure(c.x, c.z, HUNT.reach, true)` is called, where `c` is the centre of the player's cell.
- **The twenty-first's figure:** `stand(id: number, at: { x: number; z: number; yaw: number } | null): void`.
  - It shows one pool figure, wearing `huskLook(id)`, risen and standing still at `at`, facing `yaw`, animated idle.
  - It is never in `husks`, `active` or `views()`, never steps and never catches.
  - The same `at` again changes nothing. A new `at` moves it.
  - `null` sinks it, and the pool takes it back once it is sunk.
  - `clear()` and `dawn()` leave it.
- **`mazeNight90Phase`:**
  - it waits, up to `SPAWN_FRAMES`, for `game.night.husks.length > 0`;
  - its note reads `` `husks=${game.night.husks.length}/${HUSK_COUNT}` ``.

- [ ] **Step 1: Write the tests:**
  - **The pool:** `HUSK_POOL` is 22, and `NO_RAG` equals `NO_LOOK.rag`.
  - **`spawnHusks`:**
    - `spawnHusks(W, 3)` has ids 0..19, Husk `i` on `cellCenter(huskHomes(W)[i])`;
    - `spawnHusks(W, 3, [0, 13])` has ids `[0, 13]`, each on its home.
  - **Who rises** (Review Focus 3). A flow whose `out` is `(d) => huskIdsOut(p, d)`, on `newPeople()`:
    - night 3's spawn has 18 Husks with ids `[0..16, 19]`;
    - with `came.tove: 3` set, night 4's has 19;
    - each figure's `rag` and `size` are `huskLook(id)`'s.
  - **Debug H after that 18-Husk night:**
    - the first `debugSpawn` says `'Husk 20 out of the nearest burrow'`;
    - spawning on fills the pool at 22 figures, then it says `'The Husk pool is full (22)'`.
  - **The hunt,** with `vi.spyOn(flow, 'lure')` and steps of 0.5 s after a spawn:
    - with the player standing out of the Yard and not hidden, it is not called after 29 steps, and called once after the 30th, with that cell's centre, 112 and `true`;
    - with the player in the Yard, or hidden in a spot, it is never called over 60 steps.
  - **`catcher`:**
    - in the file's existing catch test, `flow.catcher` is the catching Husk's id;
    - it is `null` after the next step that returns `'none'`.
  - **`stand`:**
    - `flow.stand(13, at)` shows one more pool figure at `at`, with `rag` `HUSK_LOOKS.sol.rag`;
    - `flow.husks` and `flow.views()` are unchanged;
    - a second call with the same `at` acquires no figure;
    - `flow.clear()` leaves it shown;
    - `flow.stand(13, null)`, then `animate` for `SINK_SECONDS` plus 0.1 s, puts it back in the pool.
  - **The bench:**
    - `tests/dev/bench.test.ts`'s stand-in games move from `natural: 90, pool: 92` to `natural: 18, pool: 22`, keeping each test's point;
    - maze-night90's note reads `husks=18/20` on day 2 of a new game.
- [ ] **Step 2: Implement.** Update `HUSK_POOL`'s and `spawnHusks`'s doc comments to the twenty.
- [ ] **Step 3: Run** `npx vitest run tests/game/nightFlow.test.ts tests/dev tests/render tests/core/world.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(night): twenty Husks, one per person who has come, rise from their homes; the nearest is drawn to you while you are out".

### Task 5: The glow drawn: green bodies through the walls, and the roots

**Files:**
- **Create:** `src/render/husk/glowLayer.ts`.
- **Test:** create `tests/render/husk/glowLayer.test.ts`.

**Interfaces:**
```ts
export const GLOW_NAME = 'huskGlow';
/** Metres: a figure farther than this is drawn this far along the same line from the eye, shrunk by the same share. */
export const GLOW_NEAR = 20;
export const GLOW_ALPHA = 0.55;
/** After the herd's halo (6). */
export const GLOW_ORDER = 20;
/** The ivy's emissive intensity at a full pulse. */
export const ROOT_GLOW = 0.9;
/** f's instance matrix: T(eye + (feet − eye)·k) · R_y(−heading) · S(size·k), k = min(1, GLOW_NEAR / |mid − eye|), mid = feet + (0, 1.3·size, 0). */
export function glowPlace(f: GlowFigure, eye: { x: number; y: number; z: number }, out: THREE.Matrix4): THREE.Matrix4;
export class HuskGlowLayer {
  readonly root: THREE.Group;          // named GLOW_NAME
  readonly mesh: THREE.InstancedMesh;
  constructor(capacity: number);
  /** level ≤ 0 hides the mesh (no draw); else it shows min(figures, capacity) at opacity GLOW_ALPHA × level. */
  set(level: number, figures: readonly GlowFigure[], eye: { x: number; y: number; z: number }): void;
}
/** Each distinct material of `ivy`: emissive GLOW_GREEN, emissiveIntensity ROOT_GLOW × rootPulse(level, seconds). */
export function rootGlow(ivy: readonly THREE.Mesh[], level: number, seconds: number): void;
```
- **The geometry:** made once a layer from the session's `huskShape()`. It is the stone and the root's positions and indices merged into one geometry, the layer's own. It has 6,738 triangles a figure.
- **The material:** `MeshBasicMaterial({ color: GLOW_GREEN, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false })`.
- **The mesh:**
  - `frustumCulled` false, no shadow either way, and `renderOrder` `GLOW_ORDER`;
  - `count` 0, and hidden at build.
- **No allocation per frame:** `set` writes into one reused `Matrix4`.

- [ ] **Step 1: Write the tests:**
  - **Near:** a figure `{ x: 3, z: -4, heading: 0.5, size: 1.04 }` with the eye at (0, 1.7, 0) decomposes to position (3, 0, −4), scale 1.04, and rotation −0.5 about y.
  - **To scale** (spec 7.2):
    - take a figure `{ x: 100, z: 0, heading: 0, size: 1 }`, the eye at (0, 1.7, 0), and a `PerspectiveCamera(70, 16 / 9, 0.1, 35)` there, looking at (100, 1.3, 0);
    - for the local points (0, 0, 0), (0, 2.6, 0) and (0.3, 1.3, 0.3), the real figure's point (feet plus the point) and `glowPlace`'s (its matrix times the point) project to the same NDC within 1e-6;
    - every placed point is within 25 m of the eye, so inside the far plane.
  - **`set`:**
    - `set(0.5, three figures, eye)` makes the mesh visible, with `count` 3 and opacity 0.275;
    - `set(0, …)` hides it, with `count` 0;
    - 30 figures into a layer of capacity 22 gives `count` 22.
  - **The ledger** (Review Focus 2):
    - after `set(1, 20 figures, eye)`, `drawCost(layer.root)` is `{ draws: 1, casting: 0, triangles: 6_738 * 20 }`;
    - after `set(0, …)`, it is `{ draws: 0, casting: 0, triangles: 0 }`;
    - the root holds no `THREE.Light`;
    - the material has `depthTest` false, `depthWrite` false, `fog` false, `toneMapped` false and `transparent` true.
  - **`rootGlow`,** on two ivy meshes sharing one `MeshStandardMaterial`:
    - `rootGlow(ivy, 1, 0.5)` sets `emissive.getHex()` to `GLOW_GREEN` and `emissiveIntensity` to 0.9;
    - `rootGlow(ivy, 0, 3)` sets 0;
    - `material.version` never changes.
  - **The roots can glow at all:** the curtain material, built as `tests/render/maze/farIvy.test.ts` builds it and compiled against `ShaderLib.standard`, still holds `totalEmissiveRadiance` in its fragment shader.
- [ ] **Step 2: Implement.**
  - If that last test finds the curtain's patch drops the emissive, then:
    - add a `uRootGlow` vec3 uniform to the curtain's patch in `farIvy.ts`, added to `outgoingLight` before `#include <opaque_fragment>`, present from the build;
    - have `rootGlow` write that uniform instead.
  - If the Finish's AO pass would draw the layer into its buffers (read `src/render/gfx/finishPasses.ts`), keep it out the way that file keeps the herd's halo out.
- [ ] **Step 3: Run** `npx vitest run tests/render/husk/glowLayer.test.ts tests/render/maze/farIvy.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(render): the glow: every Husk's body in flat green through the walls, to scale, in one draw; the roots pulse green".

### Task 6: The HUD line and the map marks

**Files:**
- **Create:** `src/ui/glowMarks.ts`.
- **Modify:**
  - `src/ui/hud.ts`: `HudState.glow`, and a `.hud-glow hud-chip` line in the top-left stack, after the pin;
  - `src/ui/styles/02-hud.css`: `.hud-glow`, a pale green on the HUD's chip;
  - `src/ui/mapSketch.ts`: `SketchArgs.glow`;
  - `src/ui/miniMap.ts`: the marks drawn after the sketch;
  - `src/ui/journal.ts` (hot): `setGlow`, and the marks drawn after `inkMarks` in `drawMap`;
  - `src/game/gameUi.ts`: the `glow` field, passed to the HUD, the mini map's args and the journal.
- **Test:**
  - create `tests/ui/glowMarks.test.ts`;
  - modify `tests/ui/hud.test.ts`, `tests/ui/journal.test.ts` and `tests/game/gameUi.test.ts`;
  - modify `tests/ui/hudLayout.test.ts` if it lists the stack.

**Interfaces:**
```ts
export interface GlowView { level: number; marks: readonly GlowFigure[]; onMap: boolean }
export const GLOW_LINE = 'The roots are glowing.';
/** A Husk's footprint at size 1: across, and front to back, in metres. */
export const HUSK_FOOT = { w: 0.8, d: 0.5 } as const;
export const MARK_MIN_PX = 1.5;
/** CSS px: HUSK_FOOT × size × pxPerCell / CONFIG.CELL, each at least MARK_MIN_PX. */
export function markSize(size: number, pxPerCell: number): { w: number; d: number };
/** Each mark a filled green ellipse at its place, turned by its heading, at globalAlpha v.level; nothing unless level > 0 and onMap. */
export function drawGlowMarks(g: CanvasRenderingContext2D, v: GlowView, size: number, view: MapView, mini: boolean): void;
```
- **The scale:**
  - the px per cell is `size / view.span` on the corner map, and `mapScale(size, view)` on the journal's, as `sketchMap` has them;
  - the place is `size / 2 + (toGrid(x) − view.cx) × cell`, and the same for z.
- **The other new members:**
  - `HudState.glow?: boolean` shows `GLOW_LINE`;
  - `SketchArgs.glow?: GlowView | null`;
  - `Journal.setGlow(v: GlowView | null): void`;
  - `GameUi.glow: GlowView | null = null`, which Task 8's `GlowFlow` sets.
- **What `GameUi` does with it:**
  - `updateHud` passes `glow: (this.glow?.level ?? 0) > 0`;
  - `stepMap` sets the mini map's `a.glow = this.glow`, and calls `journal.setGlow(this.glow)` before the journal renders.

- [ ] **Step 1: Write the tests:**
  - **`markSize`** (Review Focus 5):
    - `(1, 15)` is `{ w: 3, d: 1.875 }`;
    - `(1.04, 15)` is `{ w: 3.12, d: 1.95 }`;
    - `(1, 3)` is `{ w: 1.5, d: 1.5 }`.
  - **`drawGlowMarks`,** on a recording stub context like `tests/ui/mapSketch.test.ts`'s `stubContext`, logging `ellipse` and the `globalAlpha` at each fill:
    - **The journal:** view `{ cx: toGrid(0), cy: toGrid(0), span: 40 }`, size 600, and one mark `{ x: 0, z: 0, heading: 0.3, size: 1 }`:
      - it draws one ellipse at `gridToCanvas(toGrid(0), toGrid(0), 600, view)`;
      - its radii are half of `markSize(1, mapScale(600, view))`, and its rotation is 0.3;
      - the alpha is 1, and 0.4 at level 0.4.
    - **The corner map,** a mark at the view's centre: one ellipse at (size / 2, size / 2), with radii from `size / view.span`.
    - **Nothing shows** at level 0, or with `onMap` false.
    - **Two marks** draw two ellipses.
  - **The HUD:**
    - `glow: true` shows `.hud-glow` reading `'The roots are glowing.'`;
    - `false`, or no `glow` given, hides it.
  - **The journal:**
    - after `setGlow({ level: 1, marks: [one], onMap: true })`, drawing the Map tab records one ellipse after the ink marks;
    - after `setGlow(null)`, a redraw records none.
  - **`GameUi`:**
    - with `ui.glow` set to `{ level: 1, marks: [], onMap: false }`, `updateHud` shows the line, and with `null` hides it;
    - on the next map tick, the mini map's args carry that same `glow` object;
    - the journal hears `setGlow(ui.glow)` before it renders.
- [ ] **Step 2: Implement.** The journal draws the marks over its cached sketch, as it draws the ink, so the sketch's cache is untouched.
- [ ] **Step 3: Run** `npx vitest run tests/ui tests/game/gameUi.test.ts && npm run typecheck`. Expected: PASS, including `stylesheet.test.ts` and `styleSplit.test.ts`.
- [ ] **Step 4: Commit** with the message "feat(ui): the HUD says the roots are glowing, and every Husk's footprint shows on the map while it lasts".

### Task 7: Your own Husk and the twenty-first

**Files:**
- **Create:** `src/story/husks.ts` and `src/story/beats/husks.ts`.
- **Modify:**
  - `src/story/beats/count.ts`: `TWENTY_FIRST_SAY` and `twentyFirstComes`, which the count reads;
  - `src/story/beats/index.ts`: `makeBeats` registers `twentyFirstBeat()` right after `countBeat()`.
- **Test:**
  - create `tests/story/husks.test.ts`;
  - modify `tests/story/count.test.ts` (appended) and `tests/story/beats.test.ts` (the order).

**Interfaces:**
```ts
// src/story/husks.ts
export const TWENTY_FIRST = huskOf('sol');            // 13
export const TWENTY_FIRST_R = 5.5;                    // m from the campfire's centre
export const TWENTY_FIRST_REACH = 2.2;
export const LOOK_PROMPT = 'Look at the one past the light';
/** 11 for your own Husk's touch while you are not sprinting; every other catch is 10. */
export function catchEnding(catcher: number | null, sprinting: boolean): 10 | 11;
/** The first of 8 bearings from due east, clockwise, TWENTY_FIRST_R from the campfire's BASE_PROPS centre, clear of every BASE_SOLIDS box by 0.5 m, facing the fire. */
export function twentyFirstSpot(): Spot;

// src/story/beats/count.ts
export const TWENTY_FIRST_SAY: readonly { who: NpcId; text: string }[] = [
  { who: 'rook', text: 'Twenty-one.' },
  { who: 'dace', text: 'Twenty-one? There are only twenty of us.' },
  { who: 'rook', text: 'Then who is that, standing past the light?' },
];
/** Ending 11 in the book, 19 not, day ≥ 2, and duskCount(people, day, cs).n === CAST.length + 1. */
export function twentyFirstComes(book: EndingsBook, people: PeopleSave, day: number, cs: number): boolean;

// src/story/beats/husks.ts
export function twentyFirstBeat(): Beat;              // id 'twentyfirst'
```
- **`countBeat`:** at a count where `twentyFirstComes(c.book, …)` holds, it says `TWENTY_FIRST_SAY` (each line by its `who`, `COUNT_GAP` apart) in place of `countLines`. Everything else about the count is unchanged.
- **`twentyFirstBeat`** stands the figure when:
  - `c.tp.phase` is `'dusk'`;
  - `c.tp.t >= COUNT_AT`;
  - and `twentyFirstComes(c.book, c.people, c.tp.day, <the cycle seconds countBeat passes to duskCount>)` holds.

  While it stands:
  - **`props`:** `[{ id: 'husk21', state: 'standing', x, z, yaw }]` at `twentyFirstSpot()`;
  - **`uses`:** with the player within `TWENTY_FIRST_REACH`, `{ use: 'twentyfirst', x, z, reach: TWENTY_FIRST_REACH, priority: CACHE_PRIORITY, prompt: LOOK_PROMPT, verb: 'Look' }`;
  - **`step`:** a `twentyfirst` use pushes `{ kind: 'ending', n: 19 }`, once a day.

- [ ] **Step 1: Write the tests:**
  - **`catchEnding`** (Review Focus 4):
    - `(OWN_HUSK, false)` is 11;
    - `(OWN_HUSK, true)`, `(13, false)` and `(null, false)` are 10.
  - **The spot:**
    - `TWENTY_FIRST` is 13;
    - `twentyFirstSpot()` is 5.5 m (±0.01) from the campfire's centre;
    - its forward `(sin yaw, −cos yaw)` points at that centre (within 1e-6);
    - it is at least 0.5 m clear of every `BASE_SOLIDS` box;
    - it is the same on every call.
  - **`twentyFirstComes`** (Review Focus 5). Use `book11 = { 11: { firstDay: 3, times: 1 } }`, and people with `came.tove: 18` and `came.arlo: 34`, on day 40 at the count's cycle seconds for dusk t 30:
    - it is true;
    - it is false with an empty book, and false with ending 19 added;
    - it is false with no `came.arlo`, because the count is 19;
    - it is false on day 1.
  - **The count,** in stage 3's rig, with the player 5 m from the fire at dusk t 30 on day 40:
    - with `book11`, the count says exactly `TWENTY_FIRST_SAY`, in order, by who and text, at least `COUNT_GAP` apart, once;
    - with an empty book, Rook says `countLines(20, [])`.
  - **The beat,** on day 40 with `book11` and both newcomers come:
    - at dusk t 30, `props` is one `husk21` at the spot;
    - at dusk t 29, at night t 0, with an empty book, or with 19 in the book, `props` is `[]`;
    - with the player 2 m from the spot, `uses` holds one `twentyfirst` with `reach` 2.2, `prompt` `LOOK_PROMPT` and `verb` `'Look'`; at 3 m, none;
    - a `{ kind: 'use', use: 'twentyfirst' }` input gives exactly one `{ kind: 'ending', n: 19 }` over two steps;
    - the same input at dusk t 29 gives none.
  - **Registration:** `makeBeats().map((b) => b.id)` holds `'twentyfirst'` right after `'count'`.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story tests/purity.test.ts tests/ip-names.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): your own Husk's touch is ending 11; once it is in the book a twenty-first comes to the dusk count, and finding out who is ending 19".

### Task 8: Wire it into the run, and the stage's gate

**Files:**
- **Create:** `src/game/glowFlow.ts`.
- **Modify:**
  - `src/game/Game.ts` (hot):
    - the night's `out`;
    - the glow layer in the scene from the build;
    - `GlowFlow` in `systems`;
    - the catch.
  - `src/game/story.ts`: `show` stands the twenty-first.
- **Test:**
  - create `tests/game/glowFlow.test.ts`;
  - modify `tests/game/game.test.ts` and `tests/game/story.test.ts`.

**Interfaces:**
```ts
export interface GlowParts {
  seed: number;
  timePoint(): TimePoint;
  husks(): readonly Pick<Husk, 'id' | 'x' | 'z' | 'heading'>[];
  layer: Pick<HuskGlowLayer, 'set'>;
  ivy: readonly THREE.Mesh[];
  eye(): { x: number; y: number; z: number };
  ui: { glow: GlowView | null };
  audio: { story(id: StorySound): void };
  hasMap(): boolean;
  seconds(): number;
  filming(): boolean;
}
export class GlowFlow implements RunSystem {
  constructor(p: GlowParts);
  draw(dt: number, realDt: number): void;
  dispose(): void;
}
```
- **`draw`:**
  1. `level = filming() ? 0 : glowLevel(seed, timePoint())`.
  2. The figures are the night's Husks, each with `size: huskLook(id).size`, written into a reused list.
  3. `layer.set(level, figures, eye())` and `rootGlow(ivy, level, seconds())`.
  4. `ui.glow` is `{ level, marks: figures, onMap: hasMap() }` while `level > 0`, else null.
  5. The first frame of each glow day with `level > 0` plays `audio.story('glow')`.
- **`dispose`:** `layer.set(0, [], eye())`, `rootGlow(ivy, 0, 0)` and `ui.glow = null`.
- **`Game`:**
  - **The night:** `new NightFlow(…, huskLights, (day) => huskIdsOut(this.people, day))`.
  - **The glow layer:** `const glowLayer = new HuskGlowLayer(HUSK_POOL)`, added to `this.view.scene` beside the night's figures, before the first compile.
  - **The system:** `this.systems.push(new GlowFlow({ seed: this.seed, timePoint: () => this.clock.timePoint(), husks: () => this.night.husks, layer: glowLayer, ivy: this.maze.ivy, eye: () => this.view.camera.position, ui: this.ui, audio: this.audio, hasMap: () => hasMap(this.runner), seconds: () => this.viewSeconds, filming: () => this.cutscene.filming() }))`.
  - **The catch:** `else if (event === 'caught' && !this.exitWon)` becomes:
    ```ts
    if (catchEnding(night.catcher, this.player.noisy) === 11) this.reachEnding(11);
    else this.act({ kind: 'catch' });
    ```
- **`StorySystem.show(props)`:** it also calls `this.p.night.stand(TWENTY_FIRST, at ? { x: at.x, z: at.z, yaw: at.yaw } : null)`, where `at` is the `husk21` prop, if any.

- [ ] **Step 1: Write the tests:**
  - **`glowFlow.test.ts`,** with fakes. Find the first day `d` with `glowStart(7, d) !== null`, starting at `S`:
    - **In the glow,** at `{ day: d, phase: 'night', t: S + 10 }`, with Husks `[{ id: 0, x: 1, z: 2, heading: 0 }, { id: 13, x: 5, z: 6, heading: 1 }]` and `hasMap` true:
      - `layer.set` gets level 1, the figures (sizes `HUSK_LOOKS.you.size` and `HUSK_LOOKS.sol.size`) and the eye;
      - `ui.glow` is `{ level: 1, marks: <those figures>, onMap: true }`;
      - the ivy's `emissiveIntensity` is `ROOT_GLOW × rootPulse(1, seconds())`.
    - **The sound:** over 100 draws in that glow, `audio.story('glow')` plays once; on the next glow night, once more.
    - **Before it,** at t `S - 1`: `layer.set` gets level 0, `ui.glow` is null, and no sound plays.
    - **Without a map:** with `hasMap` false, `onMap` is false (Review Focus 5).
    - **While a scene films:** level 0 goes to the layer, and `ui.glow` is null.
    - **`dispose`:** `layer.set` gets 0, the ivy's intensity is 0, and `ui.glow` is null.
  - **`game.test.ts`:**
    - **The layer** (Review Focus 2): the scene holds `huskGlow` from the build, hidden, and its material is among those compiled at the run's first compile.
    - **The night:** a new game's night 3 has 18 Husks.
    - **Ending 11** (Review Focus 4): stub `night.step` to set `night.catcher = OWN_HUSK` and return `'caught'`, with the player walking. Then:
      - the blackout starts with the caption `endingTitle(11)`;
      - at its finish, `onEnding(11, day)` is called once;
      - `run.caught` is unchanged.
    - **Still ending 10:** the same with `player.noisy` true, or with `catcher` 13, takes today's death path. The caption is `DEATH_CAPTION`, and `caught` goes up by 1.
  - **`story.test.ts`:**
    - a beat that shows the `husk21` prop makes the story system call `night.stand(13, { x, z, yaw })` at its draw;
    - with no such prop, it calls `night.stand(13, null)`.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run the stage's gate:** `npm test && npm run typecheck && npm run build`. Expected: all PASS, including `tests/ip-names.test.ts` and `tests/purity.test.ts`, and the build writes `dist/`.
- [ ] **Step 4: Commit** with the message "feat(game): the glow, the twenty Husks, your own Husk and the twenty-first, in the run".

## Self-review notes

**Scope** (the stage 4 row of the roadmap):
- 20 Husks, one per person, and recognisable: Tasks 1, 2 and 4.
- Night tuning for 20: Task 4. That covers the homes, the hunt, the pool, and the bench.
- Your own Husk (ending 11): Tasks 7 and 8.
- The twenty-first at the dusk count (ending 19): Tasks 4 (its figure), 7 and 8.
- The glow (7.2):
  - when: Task 3;
  - through the walls, and the roots: Task 5;
  - the HUD line and the map marks: Task 6;
  - the sound: Task 1;
  - driving it in the run: Task 8.
- Spec 17's checks:
  - the glow's nights from the seed, never twice a night: Task 3;
  - the frame rate during the glow: the master plan's end-to-end test.

The exit, the gun and the endings' movies are untouched.

**Hand-off to later stages:**
- **Stage 6** shoots a Husk by its id, and reads `ownerOf` to free its person. The exit's 20 Husks reuse `HUSK_LOOKS`, so aiming at "Cass's Husk" means the red rag.
- **Stage 7:** Mara's Husk saying her real name is `huskOf('mara')`.
- **Stage 10:**
  - ending 13 follows a Husk to `huskHomes(world)[id]`;
  - endings 11 and 19 get their movies on the cues they already fire.

**Each hot file has one owner:**
- `Game.ts`: Task 8;
- `journal.ts`: Task 6;
- `config.ts`: Task 4, a comment.
- `main.ts`, `menus.ts`, `styles.css`, `cast.ts` and `story/missions.ts` are untouched.

**Types stay whole between waves:**
- Task 1 adds every new union member (`'glow'`, `'husk21'` and `'twentyfirst'`) and `StoryCtx.book`.
- Task 3 defines `GlowFigure` and `GLOW_GREEN`, which Tasks 5, 6 and 8 share.
- Task 2's `HerdFigure` fields are optional.

So each wave 2 lane compiles on its own.
