# Stage 5 Part B: The Final Night Readability and Performance Pass, Implementation Plan

> Paths written `sdd/<plan>/…` are in the plan workspace: a git-ignored folder at the repo root that holds each plan's ledger, briefs, reports and review packages.

**Revision 2 (2026-11-28):** the controller's rulings on revision 1 and the story session's binding answers (stage 5 ledger, after line 195), folded in.
- **Status:** Task 9 complete at 735b6aa. E7 is no longer a blocker. `PRE` = 6a79c1b. E12 is new: the controller's `manualChunks` mini-lane.
- **The rulings:** PB-A1 to PB-A6 are approved. PB-A3's order is decay, then range, then `CORE_LIGHT` downward only, with the count fixed.
- **B2:** gains the story session's floor (the 10 m wash passes the green rule) and its "not a lever: escalate" stops.
- **B8:**
  - It runs unconditionally, on every preset, and now runs before W1, so W1 measures with the cull in.
  - It gets the story session's five binding requirements, each with its own test written first.
  - The holder carries the drawing camera's own half-width.
- **The windows:** W1 holds the other stages' unrun benches (PB2).
- **The readings:** Ultra is report only. The shut gate is information only. The AO-off reading uses a stored Custom setting, with no `main.ts` hunk (replaced in revision 3 by `stepView`).
- **B5:** reuses F-14's `PHASES` and `timedOnly`.
- **Part C** is a pointer only.
- **The questions:** answered, and new ones listed.

**Revision 3 (2026-11-28):** the controller's rulings on N1–N7, its additions, and the story session's binding answer on N3 (stage 5 ledger).
- **The floor (N3, binding):** it has two parts, read on `PRE` (6a79c1b), `A14` and `AFTER`, on Low and High, with the lantern off.
  - **Hue:** the Husk-minus-no-Husk difference in the 10 m `wall` crop reaches G ≥ 1.10 R and G ≥ 1.20 B.
  - **Strength:** the difference's mean luma stays ≥ 50 % of `PRE`'s, and is visible in the crop pair.
  - The no-Husk twin is new in B3, test first, and is shot in the same page load as `husk-night-10`. The raw crop is an information column.
  - B2 stops at the strength limit, and never rules past it.
- **B1** runs after the batch merge: T9, T14, jank-yard and 7cfcb9b.
- **B5 is split (N1, N7):**
  - **B5a** is the stepping `maze-husks` scene. It goes ahead of Part A's Task 10 step 1, but only if `requestLock` engages on the bench page. Otherwise it waits on the held `runControl.ts` hunk's OK like any other lane.
  - **B5b** has the triangles, `maze-night90` and the on-page lines.
- **`maze-run`'s jump frame:** the 120 m jump's frame is a near-detail full refill by design (M1). Every `maze-run` table (B5a, B5b, W1, W2) gives it its own line, beside the worst frame without it, and it is never read as a regression.
- **The AO-off reading (N2):** a `shots.ts`-only `stepView` (`?stepAt=`) replaces the stored-Custom route.
- **B8 (N4, N5):**
  - The holder is `{ x, z, halfTan }`, which closes C48 for the cone.
  - If the story session declines `halfTan` with the hunk, the cone falls back to a fixed 90° at 16:9, and C48 stays deferred.
  - B8 lands before W1.
  - The ground forward's sign is `+sin(yaw)`, from scene.ts:320's rotation order.
- **B9 (N6):** it runs on its own lane after r69card, makes a second `PROBE_LOOK` bump, and is calibrated in W2. WP is declined.
- **C49 is new:** stage 3 Task 16's carry from the story session's ruling on check 148. It is not Part B's work.
- **The questions:** all answered.

**Revision 3.1 (2026-11-28):** `maze-run`'s first baseline numbers come only after stage 3 Task 14's fix round 2 (the `alongPath` allocation fix), and never from a smoke run (E2, B5a, B6). The rest of the controller's four messages was already in revision 3, and is checked.

**Revision 4 (2026-11-28):** the pre-flight scan's findings (`part-b-preflight.md`: 3 blocking, 16 important, 25 minor), read at c0f86ba, with the controller's rulings. The entry table and baselines are updated to c0f86ba.
- **B-1, B5a:** its first step logs, dev only, whether each scene's run steps, and why not (`filming`, `talking`, `t`). The fix follows the cause. The likely cause is a story scene filming, because the bench never marks `trailer` and `night1` seen as the shots page's `prepare` does; that fix is a `bench.ts` hunk (PB-A6). A `runControl.ts` hunk comes only if the log names the run's control. N1 and N7 are re-worded.
- **B-2, B1:** on `PRE` and `A14`, the twin is applied by hand, uncommitted, in the scratch worktree. The patch is saved beside the report and diffed against the committed twin there. The cherry-pick is gone.
- **B-3, B8:** the pool's lights are unchanged, and choose among all shown figures, culled or not. A culled Husk's light on the wall in view is the corner warning. The light test and step 6's light clause are gone, and B8 touches no `husk.ts`.
- **The importants:**
  - **B3:** the twin is the same view with the herd hidden and no jump, so no re-bake (I-1). The twin merges on its own, and B2 gets its own lane cut after it (I-2). Each of B3's four commits has its own cycle (I-3). The risen wait reads `HuskMesh.bodyY` from the scene graph (I-4).
  - **B5a:** its tests check what the scenes change, never a frame loop (I-5). `maze-husks` is §7's and §11's wall wave: set at 72 s, the window opens at 74 s, and wave 2 falls at 75 s. The six spawn in the window, and their rise is timed (I-6). A debug jump among the Husks falls 5 s in, and counts (I-7). One formatter, `benchLines`, feeds `bench.sh` and the page (I-9).
  - **B5b:** `tallyFrame` is tested, rather than `callsOf` again (I-8).
  - **B8:** BR5's `scene.test.ts` test has its body (I-10).
  - **The second lever's trigger:** it reads Task 9 step 2's before (C44; I-11).
  - **Measuring:** B7's seed check is byte for byte on the noise, and by means on the pictures (I-12). `maze-programs` is shot alone, with before = after (I-13). `TODAY` comes from R8-1's recorded numbers (I-14). B6 step 4 and B10 step 4 take W1's load and ARM64 record and its void rule (I-15).
  - **The laptop row:** it is asked for once B5b and B8 merge. It triggers nothing inside Part B, and becomes a hand-off note naming B8's second lever. PB8 is updated to match (I-16).
- **The minors:** applied, except where the reply to the controller says otherwise (m2 is moot under B-1).
- **One note on I-1:** the herd is hidden with `game.night.clear()`, not a render-only toggle. A hidden root would leave the pool lights on, so the twin would still hold the wash, and the difference would read about 0.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove, on the M5 Mac in desktop Chrome on Low, Medium and High (Ultra in pictures), that the whole game reads at night and stays smooth with every stage's new look in: Husks, maze, base and people together. Tune only with the levers the hand-offs name, and hand off the whole graphics upgrade.

**Architecture:** Part B is mostly a measuring pass:
- **Pictures** run in parallel lanes, and need no quiet chip.
- **Timing** runs in two quiet-chip windows: W1 (the baseline, with the view cull in) and W2 (the final, with the herd-in-the-probe calibration). The probe's own window (WP) is declined (N6). One timing lane runs at a time.
- **Code is small** and lives where the tools are (`src/dev/shots.ts`, `src/dev/bench.ts`, `scripts/bench.sh`), plus the herd's view cull (`herd.ts`, `aware.ts` and a held `scene.ts` hunk). A few game values change, each with its test.
- **Held hunks:** any change to a file the story session owns is held for its OK, and lands in its own commit.
- **Devices:** the iPad, the phone and the Windows laptop are written down as owed. They never gate.

**Tech Stack:** three.js 0.187, TypeScript, Vite, Vitest. Headless Chrome is driven by `scripts/shots.mjs` (pictures and crops) and `scripts/bench.sh` (frame times).

**Spec:** `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md`: §2, §3, §5.7–§5.9, §6.4–§6.6, §7, §8 (stage 5) and §11.
**Parent plan:** `docs/superpowers/plans/2026-11-28-graphics-stage5-husks.md`. This plan is the detail of its Task 11 outline (lines 1168–1185), written from that outline and from Task 10's carried list (lines 1123–1164).

## What Part B is, and is not

**Part B is:**
- **The Husk against the new wall.** The re-read of Husk/wall contrast on `gfx/real-world` once stage 5 Task 9 and stage 3 Task 14 are both in. It gates the design merge that carries stage 3 Task 14 (B1).
- **The wall-reach fix, only if that read misses.** Part B owns the fix to the core light's reach on the wall (B2), within the story session's floor: the 10 m wash's own contribution keeps its green hue and at least half of `PRE`'s strength.
- **One night readability table for the whole game,** on Low, Medium, High and Ultra, against `TODAY` and each stage's own before. It includes:
  - the stage 1b checks (R8-1, R8-1b, R8-7, the ending guard and dawn 3 s);
  - stage 3's masked corridor p10 and its shut gate;
  - the story core's exhibits;
  - the wind moving in a scene (B3, B4).
- **The quiet-chip timing windows:**
  - W1: every preset, uncapped and `VSYNC=1`, at the bench's size and the Dell's, the Husks rising and the night's max count included (B5a, B5b, B6);
  - W2: the same as W1 again, after the tuning, plus R6-9 with the herd in the probe (B9, B10).
- **Tuning,** one value a commit, from the hand-offs' levers only: readability first, then cost (B7).
- **A view cull for the herd** (B8), unconditional, on every preset (the controller's ruling on PB3; the story session agreed).
  - It is test-first, with a held `scene.ts` hunk: the aware `eye()` also hands over the drawing camera's forward on the ground, in a holder made once.
  - It runs before W1, so W1 measures with it in.
  - The roots' shadow lever follows only if W1 or the laptop reading triggers it (PB8).
- **The first-start test drawing the herd** (B9), also accepted. It runs on its own lane after r69card (gate 3), with a second `PROBE_LOOK` bump, and is calibrated in W2 (N6).
- **A weak-GPU reading at the night's max count** from the user's Windows laptop (B11). It is owed and never gates. It is asked for once B5b and B8 merge, and it becomes a hand-off note naming B8's second lever (I-16).
- **The device rows,** written as owed and never gating, plus no-cost Chrome emulation pictures (B11).
- **The whole-upgrade hand-off,** the how-to fixes and the leak scan (B12).

**Part B is not:**
- **New looks or new geometry.** That includes H8's no-LOD (no LOD) and H10's no-debris.
- **The restyle §5.8 gives stage 5:** the shaft, the cutscene sets and their close-ups, the ending's slope, and the lantern. That is **Part C**, its own plan, which the controller writes after Part A's Task 10 hand-off.
- **Device gating.** The user's ruling: "is ok for the ipad and mobile test. do it but dont let it delay any plan. focus on computer testing."
- **Any change to when, where or how a Husk rises, moves, catches or sinks,** or to the story's scenes, framing or clock.
- **Any tune past its listed levers.** A miss with no lever left stops with the table.

## Entry conditions

Each task names its own entry. Nothing in Part B starts until the first line holds.

The table is as read at **c0f86ba**, the batch merge (revision 4). For `src/`, the `gfx/real-world` head 6be3c36 is the same: the chunk split changes only `vite.config.ts` and `tests/build/chunks.test.ts`.

| # | On `gfx/real-world` | Where it is on 2026-11-28 | Needed by |
|---|---|---|---|
| E1 | Stage 5 Task 9 (the herd, cull, core fade, cull delta, the cracks fading with the core by 34 m) | **in:** merged at e512700 (`lane/gfx5-t9` at 735b6aa), in the batch that ends at c0f86ba with T14, jank-yard and the story session's 7cfcb9b (the "Entering the maze…" cover) | every task |
| E2 | Stage 3 Task 14 (the maze in look C), with its fix rounds (F-14's `maze-run` bench scene, its hunk OK'd by the story session) | **in:** merged at 99ff72c (`lane/gfx3-t14` at 5305cc3, after two fix rounds; fix round 2 is the `alongPath` allocation fix) | every task; B1 runs only after the batch merge; `maze-run`'s first baseline numbers come from W1 (B6) |
| E3 | Stage 5 Task 10 (Part A's measure and hand-off, `docs/superpowers/plans/2026-11-28-graphics-stage5-handoff.md`) | not started | B5b onwards (its carried list decides B8 and B9); B5a goes ahead of its step 1 (N7) |
| E4 | Stage 3 Task 15 (the placed fog, R8-7 Part A re-judged), or its recorded decline | in progress on its own lane. It adds views to `shots.ts` too, so whichever of it and B3 merges second takes the other's `SHOTS` tail | B4 |
| E5 | Stage 3 Task 16 (tune, measure, hand-off) | not started | B6 and B7 (recommended, not required: if it is not in, its carried items become B7's levers, see C32) |
| E6 | Stage 2 Task 15 (measure, Low floor, hand-off) | not started | B6 |
| E7 | `lane/gfx2-jankyard` (gate 2: the run's first frame under 50 ms) | **in:** merged at ad154cf (`lane/gfx2-jankyard` at 95d923d; review approved; the story session OK'd its `Game.ts` hunk) | B6 reads its first frame |
| E8 | r69card (gate 3: R6-9 in band, Medium 1.0–1.3×) | mid-calibration on its own lane (N6), after jank-yard | B9 (cut after r69card merges, N6), B10 |
| E9 | Stage 3 Task 13 (Auto's test corridor, `probe.ts`) | not done | B9 (same file, same `PROBE_LOOK`: folded into B9's lane only if it touches `probe.ts` at the same time, N6) |
| E10 | Stage 4's people in the game, or their hand-off says which parts are not | in (`docs/superpowers/plans/2026-11-28-graphics-stage4-handoff.md`) | B4 |
| E11 | 758a182, the wind and fire moving in a scene and a talk | in (merged at 6a79c1b) | B4 |
| E12 | The index chunk under 900 kB on the batch's merged gate | **in:** 6be3c36, the controller's split along `src/people` (index 911 → 642 kB). The rule landed along `src/people`, not the Global line's `src/render/husk/`, and meets the line (m23). 1000 kB stays the hard line, and no Part B lane adds a rule | every code lane (B2, B3, B5a, B5b, B7, B8, B9) |

B1 needs only the batch merge, which is in at c0f86ba. It runs first, because it gates the design merge that carries T14.

## Baselines named in this plan

- **`TODAY` = 73c14cd,** "today's renderer" (stage 1b's R8-1).
  - **Read from R8-1's recorded numbers** (`sdd/2026-11-27-graphics-stage1b-light-sky/task-8-report.md`), not shot again (I-14). The head's shots tooling, copied into 73c14cd, imports `src/render/gfx/surfaces` and `src/dev/lookMask`, which do not exist there, so the page fails to load.
  - For the stage 1b numbers, R8-1b's A is 9bdac8b.
  - Every cumulative row of B4 is read against it where R8-1 has the view. A view R8-1 did not shoot is read against its own stage's before only, and the report says so.
- **`PRE` = 6a79c1b:** the `gfx/real-world` head before the batch that merges T9 and T14. It has today's Husk on today's wall. The batch's jank-yard and 7cfcb9b change no picture.
  - B1's bound is read against it (the controller's ruling on Q2: "today's" is the game before the upgrade's Husk and wall).
  - T9's before (8eac866 + 5ab3759) and T14's before (19237a2) are also today's Husk on today's wall. They are shot beside `PRE`, as a check that the three agree.
- **`A9` = 735b6aa,** the head of `lane/gfx5-t9` as merged (new Husk, old wall), and **`A14` = 5305cc3,** the head of `lane/gfx3-t14` as merged (old Husk, new wall). Both are information columns.
- **`AFTER` = c0f86ba,** the batch merge. For the floor, `AFTER` is the `gfx/real-world` head once B3's twin commit has merged, which differs from c0f86ba by dev code only.
- **`B0`:** the `gfx/real-world` head when Part B's first code lane is cut. Part B's own before for B7.
- **`PRE_CULL`:** the `gfx/real-world` commit just before B8's first merge. W1 shoots it beside the head, for the cull's own before and for any Task 10 rows that have not run (B6).

## Global Constraints

### From the stage 5 plan, verbatim (the sections that bind Part B)

Left out: Readiness (*lane-ready now*, *after Task N*, *after stage 1b Task 8 merges*, *after stage 3 Task 11 merges*). It schedules Part A's lanes, and all of it is in by Part B's entry. Part B's own amendments follow this copy and win where they say so.

**Where and when**
- **Where:** each task has its own worktree and branch, `lane/gfx5-tN`, cut from the head of `gfx/real-world`.
  - The controller merges lanes in the batches of *Order*, and runs the gate after each batch.
  - Never the main checkout; never another lane's worktree.
  - Never merge into `design/the-living-maze` or `main`, and never push. Only the story session (`desktop-3a`) merges into design.
- A lane that finds it needs a file outside its task's list stops and tells the controller.

**Who owns what**
- Never edit `src/story/**`, `src/people/**`, `src/game/**`, `src/core/**`, `src/config.ts`, `characters.ts`, `clips.ts`, `props.ts`, `storyProps.ts`, `maze.ts`, `chunks.ts`, `scene.ts` or `main.ts`. They may be imported.
- `src/render/husk.ts` and `tests/render/husk.test.ts` are edited only in Task 9. Each hunk goes to `desktop-3a` before its commit, and each lands in its own commit.
- A change wanted in `storyProps.ts` is written as a patch and offered, never committed (Task 8).

**What stays as it is**
- `HuskMesh`, `HuskPool`, `buildHuskMesh`, `animateHusk`, `lagLimit` and `nearestLit` keep their names and signatures. The figures' logic and timings stay; their drawing moves to the herd (H1). So after Task 9 a standalone `buildHuskMesh` keeps its name and signature but draws nothing.
- `CORE_LIGHT`, `CORE_RANGE`, `SINK_SECONDS`, `MAX_LAG`, `CLOSE_RANGE` and `CATCH_LAG` keep their behaviour. `CORE_LIGHT`'s value may rise to 3.0 (Task 9, lever 1).
- **The figure's frame:**
  - it stands 2.6 m tall, feet at y 0, built facing −z, turned by `rotation.y = −heading`;
  - the core sits at `CORE_AT (0, 1.68, −0.15)`, and the pool's light at `LIGHT_AT (0, 2.5, −0.7)`;
  - the shoulders are at `SH_X 0.26`, `SH_Y 1.97`, and it buries `BURY 2.7` m.
- **Its states and timings:**
  - hidden when idle;
  - rising over `CONFIG.HUSK.emerge` (2 s) and sinking over `SINK_SECONDS` (2 s);
  - lunging and holding (`HOLD_MIN 0.12`, `HOLD_SPREAD 0.22`, `BURST_MIN 0.07`, `BURST_SPREAD 0.09`, `BURST_SPEED 13`);
  - arm easing `ARM_RATE 21`, a jump `SNAP 4`, turning `TURN_RATE 18`;
  - its pulse `0.82 + 0.12 sin(2.3φ) + 0.06 sin(7.1φ)`;
  - frozen and hidden figures (`body.visible`), the burn scene's hidden figure (`hideHusk`).
- **The pool:** its `CONFIG.HUSKS.lights` (6) point lights, placed and pulsing as today, and its size `HUSK_POOL` (92).

**Story-side constraints that bind C**
The stage 5 notes, verbatim:
- the core stays green 0xbfff9a on Low and High: centre pixel G ≥ 1.1 R and ≥ 1.2 B at night (storyProps' core, same colour at emissive 1.3, must still read as a Husk's core in Act 3); the burn may flare white;
- the cracks' light is the core's green, no new hue, reaching no further than the core's;
- cores visible to ~32 m at night, fading out by 35 m;
- CORE_LIGHT up to 3.0 for the green wall wash at 10 m;
- the scream and burrow beats keep their framing (the burn scene's Husk shot is on desktop-3a's device list);
- any husk.ts or storyProps.ts hunk goes to desktop-3a first.

**The green rule, as the story session ruled it (C4, binding):**
- **It is judged on the core disc's average, not its centre pixel:** G ≥ 1.1 R and G ≥ 1.2 B, at night, on Low and High, from 10 m out. H16 says which distances the tests pin.
- **Closer than 10 m** the centre may go pale green-white, as long as the disc average stays green-dominant (G > R and G > B).
- **The burn's flare is exempt.**
- **The same disc rule judges storyProps' core** (H13).
- **The cracks and halo may carry readability** (stage 1b's R8-4), inside H4.
- **The priority order:**
  1. Husk-against-wall readability at 10 m and 20 m, within −15 % of today, judged on the whole figure (core, cracks and halo);
  2. the disc rule from 10 m;
  3. the centre pixel up close.

  If 1 and 2 conflict, the lane stops with crops and numbers. It never trades 1 away.

**What each preset draws**
§6.1. The settings involved are Texture quality, Detail distance, Glow and Shadows.

| Thing | Low | Medium | High | Ultra |
|---|---|---|---|---|
| The figure (stone 4,168 + root 3,338 tris, core 180, halo 2) | the same figure on every preset (H8) | | | |
| Sets `huskstone`, `huskroot` (Texture quality) | 256 px | 512 px | 512 px | 512 px |
| Normal-map relief (Detail distance) | `near`: off (`normalScale` 0) | on | on | on |
| Crack glow (Detail distance) | `near`: the crack term only | crack, and the core's wrap on the stone round it | as Medium | as Medium |
| Halo (Glow); a hole over the core's disc on every preset (H6) | glow off: `HALO.i × HALO.noGlow`, on the direct route | glow on: `HALO.i`, bloom does the rest, on the composed route | as Medium | as Medium |
| Shadows | stone and root cast (none where Shadows is Off: phones) | cast | cast | cast |
| Rise, sink, lunges, idle sway, root creep, pulse | all | all | all | all |

**What the Husks add**
These numbers are the budget, pinned in Task 6's tests.

| | 1 Husk | 6 Husks (the bench) | today, 6 Husks |
|---|---|---|---|
| Colour-pass draws | 4 | 4 | 24 |
| Shadow-pass draws (0 where Shadows is Off) | 2 | 2 | 18 |
| Triangles, colour pass | 7,688 | 46,128 | Task 6 records it |
| Triangles, shadow pass (0 where Shadows is Off) | 7,506 | 45,036 | Task 6 records it |
| Texture memory, both sets, 3 maps, mips | Low 2 MiB; Medium, High and Ultra 8 MiB | the same: the sets are shared | none (vertex colours) |
| Instance data | 92 slots × 25 floats (9.2 KB); the shown slots are uploaded a frame | | |

- No Husk shown costs 0 calls: an `InstancedMesh` of count 0 draws nothing.
- **Caps:** stone ≤ 4,500 triangles, root ≤ 3,600, one Husk ≤ 8,500, the herd ≤ 4 + 2 calls.
- **The frame:** on High at `maze-nightfall`, stage 3's lines hold: under 250 calls, under 1.5 M triangles. The herd takes the bench's 166 calls to about 130.

**Performance rules**
- **No frame over 50 ms after the start settles,** and no compile at first sight:
  - The herd is in the scene from the pool's construction. Its five programs compile at `Game.compileAll`, through `night.warmUp` → `pool.revealAll(true)`, and through `ShadowWarm` for the depth program.
  - Every patched material sets a distinct `customProgramCacheKey` (P5).
  - Every herd mesh sets `frustumCulled = false` (P4, ruling H12).
  - A material's textures never go from none to some: until painted, `Surfaces` hands out real 1 × 1 stand-ins.
- **Lowering a setting changes uniforms only:** never `visible`, a geometry, a material, a define, a texture or `castShadow`.
- **The worker paints every texture.** Painters are pure `TexelPainter`s reached through the `TextureBank`, with one bank and one worker (P18). A painter change bumps `PAINT_VERSION`.
- **No allocation per frame.** `HuskHerd.sync` (which the render-time sync of H15 runs) and `idleLayer` write into arrays made at build, and make no object, array, closure or string. Sway, root creep and the halo's turn toward the eye are computed in shaders.

**Story rules**
- **Story rule 1:** nothing carries frame history. After a hard cut, a respawn or a debug jump, the frame drawn next shows every Husk where its figure stands.
- **Zero-frame lag (the story session's pre-flight condition):** the herd shows the figures' state **on the render of the same frame** in which that state was set — a `hideHusk`, a shroud, a freeze, a release, a respawn or a debug jump made anywhere in a frame's update is already in the herd when that frame renders, shadow pass included. So the herd syncs itself at render time, from its root's `updateMatrixWorld`, before three uploads its instance data (H15), never only at the end of `nightFlow`'s step. The pool's six lights are placed in the same sync (Task 9), so a hidden figure's light is off on that render too.
- **Story rule 2:** no automatic exposure. Nothing here reads the clock or the frame's brightness.

**Night readability**
§5.9, and stage 1b's R8-1 and R8-1b. On Low and High a player tells Husk, person, wall, path and hide spot apart, by pictures and by numbers.
- **On the look page (Task 8):** the regions of `figureshusk` against `figurestoday`, and of `threehusk` against `threetoday` (three Husks in one view, for the core lights' green wash), in the same frame.
- **In the game (Task 9),** before against after the swap, with stage 1b's crops and period means:
  - the Husk's contrast against the wall beside it (`|husk − wall|`) at 10 m and 20 m, lantern off and on: **no more than 15 % lower**;
  - `corridor-night`, `corridor-night-lantern` and `hide-night` mean and p10: **no more than 15 % lower and no more than 10 % higher**;
  - **the lantern ratio** within −10 %;
  - the 10 m `wall` crop (the green wash) within about 10 %.
- A miss is not tuned past the levers its task lists: stop and report with the table.
- `scene.ts`'s lantern and `CONFIG.LANTERN_RANGE` are not changed.

**Lights, storage and the browser**
- **No new lights.** The look page's exhibits stand in, for each figure, the one light `HuskPool` would give it.
- **The first-start test:** any change to what `probe.ts` draws bumps `PROBE_LOOK` in the same commit, so Auto re-measures once. A change that draws nothing new there leaves it alone.
- **Storage:** the two localStorage keys of stage 0 and the IndexedDB database `shiftwall-textures`, nothing else. Never read, write or clear `shiftwall.save.v2.slot1`, `shiftwall.save.v2.slot2` or `shiftwall.save.v1`; browser runs use slot 3.
- **Browser checks:**
  - Use a throwaway headless Chrome profile every time (`mktemp -d`, removed after), never the user's profile or the Chrome extension.
  - Each lane gets its port pair from the controller, who checks `lsof` first. Never 5173, 5198 (the user's preview), 5391, or a port another session's lane holds.
  - Never `/usr/local/bin/timeout`.

**Repository rules**
- **Committed text** holds no home path, no home-relative path, no username, no system temp folder path and no scratch-folder path. Reports name picture folders; commits do not.
- No new dependencies and no binary assets; three.js stays 0.187.
- Modules named *pure* import no `three`, no DOM, no `Math.random` and no `performance.now`. They may import `src/config`, `src/core` and other pure modules, such as `src/render/gfx/tone.ts`.
- **The gate, at every commit and after every batch:** `npm run typecheck`, `npx vitest run --maxWorkers=3` and `npm run build`, with no chunk over 1000 kB. Today (6be3c36) the controller's split along `src/people` holds the index at 642 kB (E12). No Part B lane adds a `manualChunks` rule; a commit that takes the index past 900 kB again stops and reports it to the controller (m23).
- **Pictures in every task that draws:**
  - Shoot with `scripts/shots.mjs`, into the session's scratch folder under `shots/s5-<task>-<name>/`.
  - For the look page, pass `--query 'look=maze'` and `--only <views>`.
  - The implementer opens them beside the Husk mockup (option C)'s pictures of the same view, and says in the report what differs, most visible first.
  - It names the folder for the controller to send the user.
- **Commits:**
  - Stage with `git add <paths>`, never `-A`.
  - Commit with `git commit -F <file>`.
  - Every message ends with the two attribution lines of the implementer's own session (`Co-Authored-By:` and `Claude-Session:`).
  - Never run `git reset --hard`, `git clean`, `git checkout -- .`, `git restore .` or any `push --force`. One that a task seems to need is written down for review and the task is reported blocked.

The stage 5 rulings H1–H16 bind as written in the parent plan (lines 179–198). So do the controller's notes after Task 8 on H4, H6 and H13.

### From the design, verbatim

- §1: They do not want to "burn our rendering process for users with a bad computer", want the settings "in the beginning", and asked what can be done so "it doesn't lag on Chrome".
- §2: It stays smooth: High holds 60 fps on the user's M5 Mac in Chrome, and Low holds 30 fps or more on the floor devices (§3).
- §2: It never freezes: a lost graphics context, an out-of-memory error or a crash on start falls back to a lower preset (§6.6).
- §2 anti-goal: **Stutter.** Anything below a steady 60 fps on the M5 Mac in Chrome on High (from the original spec), and any hitch over 50 ms during play on any preset (a shader compiling, a texture uploading, garbage collection).
- §3: **Floor devices** *(my call)*: a 2017-era Windows laptop with Intel UHD 620 graphics, in Chrome; and an iPhone 11. Low must hold 30 fps or more on both.
- §5.7: Each kind must stay easy to tell apart from a person and from the walls at night by silhouette and core glow.
- §5.9: Whatever the preset, a player can tell walls, paths, hiding spots, people and Husks apart, by day and by night. The base is safe and warm at night (lit windows, the fire); the maze is cold and dim. That contrast stays.
- §6.4: A **software renderer** (`SwiftShader`, `llvmpipe`, `Microsoft Basic Render Driver`) means Low, plus the Chrome notice in §7.
- §6.5, 2: **Then effects, one step at a time,** when the scale is already at its floor and the game is still below about 45 fps (25 on a 30 fps limit) for two windows. The order is Soft corner shadows → Shadows one step → Grass one step → Detail distance one step → Glow & colour → Fog, smoke & fireflies.
- §6.6: **Lost graphics context** (driver reset, GPU out of memory, or Chrome killing the GPU process): listen for `webglcontextlost`, call `preventDefault`, pause the game with a "Graphics restarting…" overlay, and on `webglcontextrestored` rebuild GPU resources at **one preset lower**, with a message saying so. If the context hasn't come back within about 5 s, offer a **Reload** button.
- §7, 7: Budget *(my call)*: under about 400 draw calls and 1.5 M triangles on High in the busiest views (the base at noon, a corridor at a wall wave). The builder confirms these by measurement.
- §8, 5: Then a full readability and performance pass on all presets and devices.
- §11: on the M5 Mac in Chrome, full screen on both the Dell monitor and the built-in screen, High holds 60 fps at noon in the base, at nightfall in the maze, and during a wall wave with 6 Husks, with dynamic resolution staying at 0.85 or above. On the floor devices, Low holds 30 fps or more in the same places. No frame over 50 ms on the benchmark path after loading.
- §11 drills: force a context loss with `WEBGL_lose_context` and check the recovery; simulate a crash on start and check the next start is a preset lower; run with Chrome's graphics acceleration off and check the notice and Low.

**The timing targets, as stage 1b's plan wrote them** (`docs/superpowers/plans/2026-11-27-graphics-stage1b-light-sky.md`, Task 10, step 2), used for every W1 and W2 row:
- High: every scene's average is 16.7 ms or less, and its 95th percentile under 20 ms.
- No frame over 50 ms in any scene on any preset, after the start has settled.

### The rulings of 2026-11-28 that bind Part B

- **The user, binding:** "is ok for the ipad and mobile test. do it but dont let it delay any plan. focus on computer testing."
  - iPad and phone rows are owed, and never gate a merge or a stage.
  - Computer first: the M5 Mac and desktop Chrome, on Low, Medium and High.
  - Device checks run alongside only at no cost, for example Chrome device emulation.
- **The user's standing goals:**
  - never burn a weak machine (Low holds its floor);
  - Steam-like presets;
  - a first-start graphics choice;
  - no lag in Chrome.
- **Husk/wall contrast** at 10 m and 20 m, lit and unlit, is no more than 15 % below today's.
  - After stage 3 T14 with today's Husk it reads −27 % at 10 m and −17 % at 20 m. The cause is the Husk's own core light on the lighter look C wall.
  - It is re-read on `gfx/real-world` once stage 5 T9 and stage 3 T14 are both in, and it gates the design merge that carries T14 (stage 3 ledger line 187).
  - If it misses, stage 5 owns a fix to the core light's wall reach. Readability is never traded (C4).
- **corridor-night p10** is read with the maze's pieces masked (the `masked` reading, `withoutPieces()` in `src/dev/shots.ts`, a dev-only view).
  - F-7 is kept: gates stay darker than walls (stage 3 ledger line 188).
- **The shut gate at 5 m,** at night, lantern on, reads lit. Leaf/wall went from 0.72 to 0.93.
  - The story session has since passed it as it stands (stage 3 ledger line 194). Part B re-reads it.
- **hide-night's mean at +22.5 %** is accepted; the dusk corridor at +41 % is information only.
- **The wind (`WIND.uTime`) froze in scenes and talks,** fixed upstream by 758a182. Part B checks that the maze's tufts and mist and the base's fire move in a scene.
- **Timing:**
  - every bench or timing run waits for the controller's "quiet chip" message;
  - one timing lane runs at a time;
  - the open timing gates are jank-yard (the run's first frame under 50 ms) and R6-9 (Auto's probe calibrated).
- **The story session owns** `Game.ts`, `runControl.ts`, `interact.ts`, `player.ts`, `runFlow.ts`, `scene.ts`, `render/props.ts`, `render/storyProps.ts`, `people/**`, `config.ts` and `styles.css`.
  - A Part B change to any of them is a held hunk for its OK, in its own commit after the OK.

### Part B's amendments (all approved by the controller; PB-A2, PB-A3 and PB-A4 also by the story session)

| # | Amends | To | Why | Cost if wrong |
|---|---|---|---|---|
| PB-A1 | Lanes `lane/gfx5-tN` | Part B's lanes are `lane/gfx5-bN`, N the task number | one name space for this part | none |
| PB-A2 | "`husk.ts` and `husk.test.ts` are edited only in Task 9" | also in B2, and in B7 only for B2's own levers on a Husk miss (m19), as held hunks: every hunk to `desktop-3a` first, each in its own commit after the OK. B8 does not touch `husk.ts` (B-3) | B2's fix lives there | a story-visible light change lands without the story session |
| PB-A3 | "`CORE_RANGE` keeps its behaviour"; "Not in this plan: the core's light count, range or decay" | B2 may change, in this order: the pool lights' decay, then `CORE_RANGE`, then `CORE_LIGHT` **downward only** (it is capped at 3.0 and already there). The count stays fixed, and each change is a held `husk.ts` hunk. **Floor (the story session's, binding):** the 10 m wall wash's own contribution is the `wall` crop of `husk-night-10` minus the same crop of its no-Husk twin. The twin is shot in the same page load (B3). It is read on `PRE`, `A14` and `AFTER`, on Low and High, with the lantern off. **Hue:** the difference reaches G ≥ 1.10 R and G ≥ 1.20 B. **Strength:** the difference's mean luma stays ≥ 50 % of `PRE`'s, and is visible in the crop pair. The raw crop is an information column. If 50 % becomes the binding limit, B2 stops with the numbers and pictures, and never rules past it. | The ruled fix is to the light's *reach*. Decay and range set reach without dimming the figure's own lit front. The wash is how a player sees a Husk coming round a corner. | The wash loses its green, and a Husk round a corner is seen late. |
| PB-A4 | "Never edit … `scene.ts` or `main.ts`", and "Never edit `src/game/**`" | B8 may offer a `scene.ts` hunk, and B6 a `main.ts` hunk (Task 10 step 3's `warmWhenIdle`). Two `src/game/` hunks may be offered too (m21): `runControl.ts` in B5a, only if its step 1 log names the run's control; and `Game.ts` in B10, only for C27's M8. Each is held for the story session's OK, and each is its own commit after the OK. No other `main.ts` hunk (the controller's ruling on Q12) | the eye's facing and the idle warm come from there | none: held |
| PB-A5 | "the 10 m `wall` crop (the green wash) within about 10 %" | the bound is read against `A14` (the T14 wall with today's Husk), not `PRE` | T14's lighter wall already moved this crop (rgb .049/.095/.142 against .030/.068/.132), so the bound against `PRE` would fail with no Husk change at all | a real wash loss hides inside the wall's own change |
| PB-A6 | (new) | Every `src/dev/bench.ts` hunk is sent to `desktop-3a` before its commit, as F-14's `maze-run` phase was | the bench is the 50 ms rule's tool for both sessions | none |

## Rulings made in this plan

| # | Ruling | Why | Cost if wrong |
|---|---|---|---|
| PB1 | **Computer first.** Every bound in this plan is read on the M5 in desktop Chrome. The laptop, iPad and phone rows are written as owed (B11) and gate nothing. | The user's ruling. | A weak-machine miss shows only when the user runs the sheet; B11 names the lever that answers each row. |
| PB2 | **Quiet-chip windows:**<br>- W1, after B5a, B5b and B8: the baseline, with the view cull in.<br>- W2, after B7 and B9: the final, with B9's calibration (N6; WP is declined).<br>Each window holds every timing row of its moment. **W1 holds the benches of stage 2 Task 15, stage 3 Task 16 and stage 5 Task 10 if they have not run. Any that ran stand, and are not re-run** (the controller's ruling on Q4). | Each window costs the shared chip a quiet hour. Pictures need no window. | One window per task would block every other session several times over. |
| PB3 | **Where §7's 1.5 M triangles binds:** the busiest views are the ones §7 names: the base at noon (`base-noon`) and a corridor at a wall wave (`maze-husks`, new in B5a: nightfall with the bench's 6 Husks risen and chasing).<br>- `maze-nightfall` keeps stage 3's line: under 250 calls, under 1.5 M triangles.<br>- The night's max count (`maze-night90`, 90 Husks woken near the player) is a stress row. The 50 ms rule binds there, and its triangles and calls are reported.<br>- **The view cull (B8) runs unconditionally, on every preset** (the controller's ruling on Q10). The further levers, the roots no longer casting first, run only if W1 or the laptop reading triggers them.<br>- night-90 stays a stress row for §7's wording. | night-90 is a state every run meets. Low there is 1.69 M triangles, over §7's 1.5 M, on the preset Auto gives weak machines: the user's first rule. (Task 9 measured Medium at 1.91 M and High at 1.98 M, with frame times within the M5's noise.) | One cull lane that the M5's numbers did not demand. |
| PB8 | **The laptop's weak-GPU reading never triggers anything inside Part B** (the controller's ruling on I-16).<br>- It is owed and never gating, so no Part B step waits for it. The view cull lands before W1 whatever it says, and B8's second lever is decided by W1's trigger alone.<br>- The reading is asked for once B5b and B8 merge (B11). If it comes in with the laptop's Low `maze-night90` under 30 fps, or with a frame over 50 ms, the hand-off carries a note: the lever that answers it is the roots no longer casting (C44), with its cost, for the user's call.<br>- The cull's margins are geometric and pinned by tests (B8). The reading never narrows them. | The user's ruling (device rows never gate). The row cannot come in time for a lever inside Part B. | A weak GPU stays slower at the night's peak until the user takes the lever. |
| PB4 | **Tuning:** one value a commit, from a hand-off's lever list only (B7 has them in order), readability first, then cost. Each value commit re-shoots the whole night set on Low and High, not only its own view. | A lever for one view moves others: the canyon's mist, the grade and the exposure touch every night view. | — |
| PB5 | **The AO-on-indirect-light item** (stage 1b ledger line 400) is built in Part B only if B4's lantern ratio on High misses −10 % with soft corner shadows on and passes with them off. Otherwise it closes, with the numbers. The off reading uses the step drill's own AO toggle at the corridor view (`stepView`, B4 step 3), with no `main.ts` hunk. | It was a "revisit in the final night tuning", not a commitment. Building it is a shader change to every lit material. | High keeps the AO fade it has. |
| PB6 | **A lit-lantern `ending` view is not added** unless the controller rules the lit ending must be guarded (stage 1b hand-off: "Add a guarded view only if the lit ending should be guarded"). | The scratch view showed the frame +0.3 % and the guard unmoved. | — |
| PB7 | **The R8-7 track and the wind check become committed views** (B3), replacing the scratch drivers (the stage 1b `r87.mjs`, Task 9's `t9-drive2.mjs`). | Task 9's concern 3: the scratch drivers ran the bench page's own phases first, about 30 s uncapped, on the shared chip. A committed view runs only what it is asked. | A few dozen lines of dev code. |

## Review Focus

1. **A lever taken for one view moves another.** A Husk light change brightens the floor under the people at the gate; a mist change lifts the base at night.
   - The expected behaviour: every night view stays in its bounds after every value commit, on Low and High.
   - → B2 step 4 and B7 step 3 re-shoot the whole night set, not only the lever's own view.
2. **A timing row taken on a loaded chip passes as a result.** This includes a run beside another lane's Chrome, a Rosetta Chrome, or a load of 8 or more.
   - The expected behaviour: the row is void and re-run inside the same window.
   - → B6 step 1 and B10 step 1: every row records the 1-minute load before and after, the Chrome process count, and `vmmap <pid> | grep "Code Type"` (ARM64) for every Chrome process. The report marks void rows; the window ends only when every bound row has a valid run.
3. **Husks rising into view for the first time, and a debug jump among them,** on a stepping run. The bench's run holds today (C14), so its Husks stay underground; B5a step 1 finds why.
   - The expected behaviour: no frame over 50 ms, and no program compiled at first sight.
   - → B5a's `maze-husks` scene and its test; B6 step 2 (`VSYNC=1`) reads its worst frame.
4. **A first start after Part B changes what the test draws** (B9).
   - The expected behaviour: Auto re-measures exactly once; a player's saved Custom choice and their manual preset stay as they are; the test never freezes the title.
   - → B9 step 1 pins it.
5. **A lost and restored graphics context at night with Husks out, then a second run.**
   - The expected behaviour: Husks draw after the restore in their sets, one preset lower, with the message (§6.6); the second run draws them again.
   - → B10 step 4, the drill (`?drill=lose-context`) on a night view with Husks risen.

## Carried into Part B

Sources are repo-relative. Ledger lines are line numbers in the named `progress.md`, which is git-ignored: `s1b` is `sdd/2026-11-27-graphics-stage1b-light-sky/`, `s2` is `…-stage2-base/`, `s3` is `sdd/2026-11-28-graphics-stage3-maze/` and `s5` is `…-stage5-husks/`.

| # | Item | Source | Owner | Part B task | Cost if wrong |
|---|---|---|---|---|---|
| C1 | The probe draws the herd, so Auto prices the herd it will pay for. Accepted by the story session "with R6-9's work"; `PROBE_LOOK` is bumped in the same commit | stage 5 plan lines 1136, 1183; s5 ledger lines 176, 178 | graphics (`probe.ts`) | B9, its own lane after r69card (N6) | Auto picks a preset too high where Husk fragments are dear |
| C2 | A view cull of the herd. The story session takes a small `scene.ts` hunk: the aware `eye()` also hands over the camera's forward on the ground, in a holder made once, with no allocation. Cull by the view cone widened by the shadow margin; H12 and H15 kept. Unconditional, on every preset; it culls against the camera actually drawing, a cutscene's story camera too, and allocates nothing | s5 ledger lines 176, 178, and the controller's and the story session's rulings after line 195 | story session (`scene.ts`), graphics (`herd.ts`, `aware.ts`) | B8 | night-90 stays at 1.69–1.98 M triangles |
| C3 | A weak-GPU reading at the max count (90 near the player; triangles 2.5–3.3× today's, flat on the M5). From the user's Windows laptop only, not the phone or iPad rows. It never gates, and triggers nothing inside Part B: a hand-off note names the lever (I-16) | s5 ledger lines 176, 178; the controller's ruling on I-16 | the user (laptop row) | B11 (owed, asked for once B5b and B8 merge), PB8, B12 | a laptop stall at a Husk crowd |
| C48 | `CULL_ASPECT` 16:9 (herd.ts:62): a 90° story shot wider than 16:9 may cull a corner Husk 33.7 m or more deep. The fov guard reads numeric literals only (herd.test.ts:429). Deferred to Part B's view cull | s5 ledger line 187 | graphics | B8: the cone is the drawing camera's own (its half-width is in the holder), so the cone holds on any screen. Closed for the cone (N4). The reach cull's 16:9 bound stays deferred (B12 carries it) | a Husk missing at a wide screen's corner in a story shot |
| C4 | Max-count triangles 2.5–3.3× before's, accepted for T9 | s5 ledger line 176; `task-9-report.md` lines 363–389, 428–432, 720 | graphics | B6 (measure), B8 (levers) | as C2 |
| C5 | Husk/wall at −27 % (10 m) and −17 % (20 m) after T14 with today's Husk; re-read once T9 and T14 are in; it gates the design merge carrying T14 | s3 ledger line 187; `s3/task-14-report.md` | graphics (read, fix), story session (gate) | B1, B2 | Husks read less against the lighter wall; the T14 design merge waits |
| C6 | corridor-night p10 read masked; F-7 kept (gates darker than walls) | s3 ledger line 188 | graphics | B4 | an unmasked p10 reads the pieces, not the corridor |
| C7 | hide-night mean +22.5 %, accepted | s3 ledger lines 189, 191 | story session (accepted) | B4, info row | — |
| C8 | Shut gate at 5 m, night, lantern on: leaf/wall 0.72 → 0.93, passed as it stands; F-7's gain on gate leaves is kept on file for play-tests | s3 ledger line 194; the controller's ruling on Q5 | story session | B4 re-read, **information only**: the 0.91–0.95 band; outside it goes to the story session and gates nothing | a gate leaf reads as a wall by lantern |
| C9 | Dusk corridor +41 %: information only | the controller's ruling of 2026-11-28 | — | B4, info row | — |
| C10 | `WIND.uTime` froze in scenes and talks; fixed by 758a182 | s2 ledger lines 340–341; commit 758a182 | story session (fix), graphics (check) | B3, B4 | the fire and tufts hang still in every scene |
| C11 | The cull's radius is about 96 m (reach / `VIEW_EDGE` + `SHADOW_REACH` + `FIGURE_R`), not 49.6 m | `task-9-report.md` line 716 | graphics | B8, info (not a lever: it is the fog's real reach along the view's edge) | — |
| C12 | Scratch drivers ran the bench page's own phases (about 30 s uncapped) before each A/B on the shared chip | `task-9-report.md` line 723 | graphics | B3, B5a, B5b (committed views and scenes) | timings polluted by the driver itself |
| C13 | The shots page waits in real time against the game's clamped dt: the first High `husk-burns` caught a half-risen Husk | `task-9-report.md` line 444 | graphics (`shots.ts`) | B3 | a Husk view reads a figure mid-rise |
| C14 | The bench's run holds headless: `maze-nightfall`'s 6 Husks stay underground, and nothing steps. The cause is not the pointer lock: the harness pages play in touch mode (main.ts:68–75), and `startRun` already calls `requestLock` (main.ts:359). The likelier cause is a story scene filming (B-1) | `task-9-report.md` line 331; the pre-flight's B-1 | graphics (`bench.ts`); the story session only if B5a's log names `runControl` | B5a step 1 | no bench row ever times a rising or chasing Husk, nor a moving wall |
| C15 | AO on indirect light only (env + hemi), "revisit in the final night tuning" | s1b ledger line 400 | graphics | B4 (decision, PB5) | High's AO hides the lantern's light at night |
| C16 | The ending guard: sun core 4×4 at 1842,688, every channel ≥ 250; halo at 2083,672 ≥ 0.915; Medium and High; re-shot after any grade, bloom, ACES, exposure or MORNING change | s1b ledger line 456; s3 ledger line 10; stage 1b hand-off line 127 | graphics | B4, and B7 after any such change | the ending's sun goes grey |
| C17 | Dawn 3 s brighter (base +9 to +11 %, corridor +44 %), accepted: dawn is not a night view | s1b ledger line 596; stage 1b hand-off lines 95, 129 | — | B4, info row | — |
| C18 | R8-7 Part A: the corridor brightens +20–29 % from EVENING to dusk 12 s on Medium and High; re-judged in stage 3 Task 15 | s1b ledger lines 595, 605; stage 1b hand-off line 122 | stage 3 Task 15 / story session | B4 re-reads the track | dusk brightens on its way to night |
| C19 | base-night re-measured after the people's shadows (c62e15a) meet the light; re-based −14.1 / −7.8 / −9.4 % | stage 1b hand-off line 123 | graphics | B4 | the base's night p10 drifts past −15 % unseen |
| C20 | Low base-night p10 at −14.1 %, 0.9 points inside its bound | stage 1b hand-off line 124 | graphics | B4, B11 | Low's base goes under its night floor |
| C21 | Low base-dusk at its line: +10.5 % by median, −1.3 % by mean, the laptop decides | stage 1b hand-off line 126 | the user (laptop row) | B6 (M5), B11 | — |
| C22 | The committed `ending` view is a day clock; it cannot show the lit-lantern ending | stage 1b hand-off line 128 | controller | PB6 | — |
| C23 | The run's first live light bake is 35–39 ms; split it if the laptop shows it | stage 1b hand-off line 130 | graphics | B6 records; B11 | a hitch at the start on a weak machine |
| C24 | The uncapped start settles 540–900 ms after stage 0's | stage 1b hand-off line 131 | — | B6, info row | — |
| C25 | Two small corridor rises pass R8-7 only under one display level (EMBER → dusk 50 s, GLOAM → dusk 56.8 s) | stage 1b hand-off line 132 | graphics | B4 track rows | — |
| C26 | The moonrise is level in the numbers; the devices judge it | stage 1b hand-off line 133 | the user | B11 | — |
| C27 | M8 (recompile hidden materials after a restored context) and M13 (a loading cover), carried to stage 2; they need `Game.ts` | stage 1b hand-off line 87 | story session | B10 step 4 checks M8's effect on Husks; a fix is a held hunk | a first-sight compile after a restore |
| C28 | R6-9 reads Medium 0.83× and High 0.87× after stage 2 T13 (band 1.0–1.3×) | s2 ledger lines 278, 282; `s2/task-r69card-brief.md` | graphics (r69card) | entry E8; B9, B10 | Auto under-prices Medium |
| C29 | jank-yard (gate 2): its tables are filled, and its `Game.ts` hunk (a second `compileAll` at the constructor's end) is committed as 95d923d with the story session's OK; its review is running | s2 ledger line 282; `s2/task-jankyard-report.md`; the controller's ruling on Q7 | graphics | E7 (not a blocker); B6 reads the first frame | the run's first frame over 50 ms |
| C30 | The soft corner shadows' noise is seeded from `Math.random` per load (pictures differ by up to 14 levels between loads); "a seeded noise is a stage 5 polish item" | s2 ledger line 61 | graphics (`finish.ts`) | B7 step 1 | byte comparisons stay impossible; means only |
| C31 | Per-frame allocations in `BedsView.update` and `CageView.pose`, to be taken in stage 2 T15 | `s2/task-15-carried.md` | graphics (stage 2 T15) | B6 heap check; carried on if open | a heap saw-tooth at the base |
| C32 | Stage 3's weak-machine carries to Task 16, each to be checked as done or carried on:<br>- Low's `textureGrad` and dead POM cost; Medium's stone at 512; the FXC compile time of the relief loops (s3 ledger 100);<br>- Low near detail at 12,528 triangles (s3 ledger 119);<br>- Low 11–14 % over the mockup; High and Medium settling on one of two frames (s3 ledger 153);<br>- the noon corridor no brighter than the base (s3 ledger 160);<br>- `NearDetail.markWhole` allocating in play (s3 ledger 166, 203);<br>- the old `stone` and `floor` textures still painted every run (s3 ledger 204) | s3 ledger lines 100, 119, 153, 160, 166, 203, 204 | graphics (stage 3 T16) | B7 levers, if W1's Low rows miss | Low pays for what it no longer draws |
| C33 | The index chunk is 884.86 kB, 15 kB under the 900 kB trigger | s3 ledger line 206; the controller's ruling on Q8 | the controller | E12: a mini-lane at the batch merge if it passes 900 kB; after that, any Part B commit that crosses again adds to the rule | a 1000 kB chunk fails the build |
| C34 | The cap's take-back check after stage 2 T13: re-shoot `base-breakfast` and `people-cast` on High; if either passes 245 calls, take the cap back | stage 4 hand-off line 250 | people (story session) | B4 | the people's cap stays where it is no longer needed |
| C35 | The `SEAT` re-check after stage 2 T13 | stage 4 hand-off line 251 | story session | B12 records done or open | — |
| C36 | The bench's one long frame (run 1, High `base-noon`, 116.6 ms), not explained | stage 4 hand-off line 257 | graphics | B6 (`VSYNC=1` worst frame), B11 (built page) | a real stall at the base |
| C37 | Medium's texture memory: the user's call; the lever is the people's set at 256 | stage 4 hand-off line 258 | the user | B11; B7 offers it to the user, never takes it (m19) | — |
| C38 | Into stage 5: the cutscene sets' close-ups, the lantern, the shaft; §5.8's ending | stage 4 hand-off lines 219–222; spec §5.8 | controller (Part C) | not in Part B: Part C, written after Part A's Task 10 hand-off | stage 5 closes with them unstyled |
| C39 | The how-to's core-green line is stale (both cores at emissive 1.3; the story core is now `CORE_CRYSTAL` 0x6e9558, emissive 0.9, roughness 0.35 since 585f3dc) | `docs/superpowers/plans/2026-11-27-graphics-new-look-howto.md` item 10, line 33 | graphics | B12 | the next builder copies a dead rule |
| C40 | H4's why-column stale; H6's hole now the projected disc; H13's model omits the crystal | `s5/constraints-and-rulings.md` lines 186–193 | graphics | B12 records | — |
| C41 | The story-core exhibits (`storycore`, `storydoor3`, `storydoor5`, `storyhand`, `storyloose5`) are re-shot whenever grade, fog or exposure changes; a failure goes to the story session with the levers (a) glow card, (b) vertex colour, (c) emissive last | `s3/task-15-carried.md` | graphics (shoot), story session (levers) | B4, B7 | the Act 3 core stops reading as a Husk's |
| C42 | Device results still owed: the laptop's Low row; Auto's pick holds in play (R6-8); no freeze on the first-start test; the iPad's masked alpha clear; dusk, night, moonrise and `ENV`; Auto on an idle M5 picks High; Task 8's device look | stage 1b hand-off lines 137–146; stage 5 plan Task 10 step 5 | the user | B11 (idle M5 in B10) | — |
| C43 | `huskShape()` over 50 ms gives a `main.ts` `warmWhenIdle` hunk | stage 5 plan line 1140 | graphics, story session (`main.ts`) | B6 re-times if Task 10 carried it | a start hitch |
| C44 | Low rows over +1 ms against Task 9 step 2's before: the root stops casting (−1 shadow call, −3,338 shadow triangles a Husk) | stage 5 plan line 1143 | graphics | B8 step 7 only (m19; B7 points there) | — |
| C45 | Task 9's condition 2: the spread scene's herd share is +0.14–0.26 ms on Low (chip timer) | s5 ledger line 170 | story session ("if the cost shows") | B6 reads it on a stepping run | — |
| C46 | C4 margins after T9 at 10 m: Low G/R 1.226, G/B 1.449; High 1.197, 1.521 | `task-9-report.md` | graphics | B1 re-reads | another GPU lands under the rule |
| C47 | Low rim: `HALO.edge` 0.85 stays; it goes back to the story session only if the laptop's rows show it | s5 ledger line 130 | the user, story session | B11 | — |
| C49 | Check 148 (the figures exhibit at night: a person, the hide spot and a Husk told apart). The story session ruled it is neither M4 nor M5 and does not gate. **The bar:** a person within the lantern's 15 m reach reads when the lantern is lit; the 8 m lit reading passes; the dark beyond the lantern is by design. **Stage 3 Task 16, after Task 15's fog:** re-read the person at 8 m, lantern lit; record the 148 hide spot at 11 m, lantern lit, on High and Low, which must read as a recess, not a green strip. If that fails, it goes back to the story session and gates the design merge carrying T16 | s3 ledger lines 208–213 | stage 3 Task 16 (graphics), story session (the bar) | not Part B's work; B4 cites T16's reading if it is in, and B12 carries the row if not | a hide spot that reads as a green strip by lantern |

## Lanes and windows

**The run order (revision 4):**
- B5a goes first. It goes ahead of Part A's Task 10 step 1 as soon as its step 1 finds the cause and a `bench.ts` hunk fixes it. If the fix is a `runControl.ts` hunk, it waits on that OK (N7, re-worded under B-1).
- Then B1, B3 → B4, and B5b and B8 side by side.
- B3's twin commit merges into `gfx/real-world` on its own. B1's floor reading and B2's lane both wait on that merge (I-2).
- Then W1 (B6), then B7 and B9 side by side, then W2 (B10), B11 and B12.
- B1 starts after the batch merge, which is in at c0f86ba.
- B11's laptop row is asked for as soon as B5b and B8 merge, and it never holds a task (I-16).

**Why B8 comes before W1 (the controller's ruling on N5):**
- B8 is unconditional (PB3), so W1 measures the game as it will ship, with the cull in.
- W1's only trigger left is for B8's second lever (the roots' shadow), so that lever is decided on numbers after the cull.
- W1 runs `PRE_CULL` beside the head on the night scenes, so the cull's gain is measured in the same window.
- If the story session's OK of the `scene.ts` hunk is slow, W1 runs without the cull and says so. B8's gain is then read in W2.

| Lane | Tasks | Kind | Cut when | Runs beside |
|---|---|---|---|---|
| `lane/gfx5-b5a` | B5a | dev code (no timing), `bench.ts` hunk to `desktop-3a`; `runControl.ts` held only if step 1's log names it | c0f86ba in (it is). It merges ahead of Task 10's step 1 as soon as step 1 finds the cause and a `bench.ts` hunk fixes it. If the log names `runControl`, it waits on that hunk's OK like any other lane, and Task 10's step 1 does not wait (N7). | anything but a quiet-chip window |
| (a worktree, no lane) | B1 | pictures, no commit | the batch merge in (c0f86ba); its floor step needs B3's twin commit merged into `gfx/real-world` | anything but a quiet-chip window |
| `lane/gfx5-b2` | B2, if B1 misses | held `husk.ts` hunks, pictures | B3's twin commit merged into `gfx/real-world` (I-2), and B1's table in | anything but a quiet-chip window |
| `lane/gfx5-b3` | B3, then B4 | dev code, then pictures | c0f86ba in (it is). Its twin commit merges on its own first. B4 also needs B1 passed (or B2 merged), E4 and E10 | B1, B5b, B8 |
| `lane/gfx5-b5b` | B5b | dev code (no timing) | B5a merged (both edit `bench.ts`) | B3, B4, B8 |
| `lane/gfx5-b8` | B8 | code, held `scene.ts` hunk | c0f86ba in (it is); its counts (step 6) need B5b | B3, B4, B5b |
| (controller's window) | B6 = W1 | timing | B5a, B5b and B8 merged (or B8's hunk still waiting, said so), E5 and E6 as far as they go, the controller's "quiet chip" | nothing: every other lane on this machine pauses its Chrome |
| `lane/gfx5-b7` | B7 | values, pictures | B4's table and W1's rows in | B9 |
| `lane/gfx5-b9` | B9 | code; calibrated in W2 | r69card merged (N6) | B7 |
| (controller's window) | B10 = W2 | timing, with B9's calibration | B7 merged or closed, B8's second lever taken or not, B9 merged, and the quiet chip | nothing |
| `lane/gfx5-b11` | B11 | docs, emulation pictures | the laptop row is asked for once B5b and B8 merge; the lane's commit is after B10 | — |
| `lane/gfx5-b12` | B12 | docs | after B11 | — |

The rule for every lane: a pictures lane stops its Chrome when the controller opens a window, and starts again when the controller closes it.

## Files Part B may touch

| File | Task | Owner rule |
|---|---|---|
| `src/dev/shots.ts`, `tests/dev/shots.test.ts` | B3 (the twin first, merged on its own); B4 step 3 (`stepView`, only if PB5's condition is met) | graphics |
| `src/dev/bench.ts`, `tests/dev/bench.test.ts`, `scripts/bench.sh` | B5a, B5b | graphics; hunks to the story session first (PB-A6) |
| `src/game/runControl.ts` | B5a, only if its step 1 log names the run's control (B-1) | held hunk for the story session's OK (PB-A4) |
| `src/game/Game.ts` | B10 step 4, only for C27's M8 | held hunk for the story session's OK (PB-A4) |
| `src/render/husk.ts`, `tests/render/husk.test.ts` | B2; B7 for B2's levers only; never B8 (B-3) | held hunks (PB-A2) |
| `src/render/husk/herd.ts`, `tests/render/husk/herd.test.ts` | B8 | graphics |
| `src/render/gfx/aware.ts` | B8 | graphics |
| `src/render/scene.ts`, `tests/render/scene.test.ts` | B8 | held hunk (PB-A4) |
| `src/render/gfx/finish.ts`, `tests/render/gfx/finish.test.ts` | B7 step 1 | graphics |
| `src/render/gfx/probe.ts`, `tests/render/gfx/probe.test.ts` | B9 | graphics |
| values named by B7's lever list, each with its own test | B7 | as each file's owner rule says |
| `vite.config.ts` | none: the controller's split is in (6be3c36, E12) | the controller |
| `docs/superpowers/plans/2026-11-27-graphics-device-checklist.md` | B11 | graphics |
| `docs/superpowers/plans/2026-11-27-graphics-new-look-howto.md`, the new hand-off | B12 | graphics |

---

### Task B1: The Husk against the new wall (pictures only; first, because it gates the design merge carrying stage 3 T14)

**Entry:** after the batch merge is in `gfx/real-world` with its one gate: T9 (E1), T14 (E2), jank-yard (E7) and 7cfcb9b. Its floor step (3b) also needs B3's twin commit, merged into `gfx/real-world` (I-2).

**Files:** none in the repo. On `PRE` and `A14`, the hand-applied twin stays uncommitted in the scratch worktree, and its patch is saved beside the report (step 1).
- Report: `sdd/2026-11-28-graphics-stage5-husks/part-b-b1-report.md`.
- Pictures: `$SCRATCH/shots/s5-b1-<side>/`, where `$SCRATCH` is the session's scratch folder (never written into a committed file).

**Interfaces:**
- Consumes these views in `src/dev/shots.ts`, with their crops `husk`, `wall`, `coreMid`, `floor5` and `floor10`, the core's disc reading, and the period means over `PULSE_MS` (`luma.json`'s `period`):
  - `NIGHT_TODAY_VIEWS`: `husk-night-10`, `husk-night-20`, `husk-night-10-lantern`, `husk-night-20-lantern`;
  - `HUSK_FAR_VIEWS`: `husk-night-30`, `husk-night-34`, `husk-night-36`.
- Consumes, for the floor (step 3b), B3's first commit: `husk-night-10-twin`, `washOf` and `greenRule`.
- Produces the B1 table, read by B2, B4 and B12. For each view, preset and side, it holds:
  - the period-mean `|husk − wall|`;
  - the disc's G/R and G/B;
  - the `wall` crop's rgb;
  - on `husk-night-10`, the wash's contribution: its G/R and G/B, and its mean luma against `PRE`'s.

- [ ] **Step 1: Set up the sides.** All are on the controller's ports.
  - `AFTER` is the `gfx/real-world` head after the batch merge (T9, T14, jank-yard and 7cfcb9b, with its one gate).
  - `PRE` (6a79c1b), `A9` (735b6aa) and `A14` (5305cc3) each get a detached worktree: `git worktree add --detach "$SCRATCH/b1-<side>" <commit>`, with `node_modules` linked from this worktree.
  - `PRE` and `A14` lack `HUSK_FAR_VIEWS`; shoot only the four `NIGHT_TODAY_VIEWS` there.
  - Also shoot T9's before (8eac866 + 5ab3759, as Task 9's report built it) and 19237a2 (T14's before). These are information columns.
  - **For the floor (step 3b), once B3's twin commit has merged into `gfx/real-world`:**
    - `AFTER`'s side is the `gfx/real-world` head with that merge. It differs from c0f86ba by dev code only.
    - **On `PRE` and `A14`, the twin view is applied by hand, uncommitted, in the side's scratch worktree** (the controller's ruling on B-2). That is the same way R8-1's `TODAY` side carried the head's tooling. Neither side's `SHOTS` tail matches the head's (`PRE` ends at `...T14_VIEWS,`, with no `S3_T14_VIEWS` or `HUSK_FAR_VIEWS`), so no cherry-pick is tried.
      - Add `husk-night-10-twin` to that side's `ShotName` and `SHOTS`, together with `FOLLOWS`, `washOf`, `greenRule` and `huskAt`'s fourth parameter, as B3's commit has them.
      - Save the hand patch: `git -C "$SCRATCH/b1-<side>" diff > sdd/2026-11-28-graphics-stage5-husks/part-b-b1-twin-<side>.patch`. The report names the file.
      - **Diff the hand view against the committed one** (the twin's view body and its helpers, from the patch against B3's commit). Put the diff in the report. It may differ only in the lists' tails.
      - The worktrees stay until the controller retires them, because removing one throws its hand edit away; the patch is saved first.
- [ ] **Step 2: Shoot.** Three page loads per side; the soft corner shadows' noise differs per load (C30), so compare period means, not bytes.

```bash
node scripts/shots.mjs --out "$SCRATCH/shots/s5-b1-after" --presets low,medium,high --port <P> \
  --only husk-night-10,husk-night-20,husk-night-10-lantern,husk-night-20-lantern,husk-night-30,husk-night-34,husk-night-36
# the same from each side's root, with --out "$SCRATCH/shots/s5-b1-<side>" and that side's port
# the floor (step 3b), on AFTER, PRE and A14, once the twin is in each side; three runs, each one page load a preset,
# and each load shoots the pair back to back (B3's FOLLOWS; asking for the twin brings its pair):
node scripts/shots.mjs --out "$SCRATCH/shots/s5-b1-<side>-twin-<n>" --presets low,high --port <P> --only husk-night-10-twin
```

- [ ] **Step 3: Fill the table and read the bounds.**
  - **Binding (it gates the T14 design merge):** `|husk − wall|` at 10 m and 20 m, lantern off and on, on Low and High: `AFTER ≥ 0.85 × PRE`. Medium is reported.
  - **Binding (C4):** the disc average at 10 m and 20 m on Low and High: G ≥ 1.1 R and G ≥ 1.2 B.
  - **The fade:**
    - 30 m: the core still reads over the wall (`coreMid − wall` > 0; T9 read +0.119);
    - 34 m and 36 m frames differ by ≤ 0.10/255 in the core's crop (the fade ends by 34 m, `CORE_GONE` 1.98).
  - **The befores agree:** `PRE`, 19237a2 and T9's before agree within 2 % on every `|husk − wall|` row.
  - **Reported:** the 10 m `wall` crop's luma against `PRE` and against `A14` (PB-A5: the bound is read against `A14`), and the `A9` and `A14` columns.
- [ ] **Step 3b: The wash's floor (the story session's, binding; PB-A3).**
  - **The difference:** on each of `AFTER`, `PRE` and `A14`, on Low and High, with the lantern off, take `washOf(husk-night-10's wall, husk-night-10-twin's wall)` from period means. The two must come from the **same page load**. Take one difference a load, over three loads.
  - **Hue (binding on `AFTER`):** `greenRule` passes, G ≥ 1.10 R and G ≥ 1.20 B.
  - **Strength (binding on `AFTER`):** the difference's mean luma (the `wall` crop's period `mean` with the Husk, minus the twin's) is ≥ 50 % of `PRE`'s, preset by preset. It must be visible in the crop pair too: the report sets `AFTER`'s and `PRE`'s two crops side by side.
  - **Read beside them:** `PRE`'s and `A14`'s hue and strength.
  - **Information column:** the raw `wall` crop's rgb, with its G/R and G/B. On the T14 lane with today's Husk it read .049/.095/.142, so G/B was 0.67.
  - **Noise:** because the pair shares a page load, High's environment-bake noise (up to about 6 % on walls) cancels in the difference. Report the three loads' spread. A ratio within that spread of its bound is written "not settled", and goes to the controller.
- [ ] **Step 4: Stop and report.**
  - **All pass:** the report says "B1 passes: the Husk rows of the design merge carrying T14 are met", names the picture folders for the user, and B2 is closed unrun.
  - **A binding Husk/wall row misses:** run B2, with this table as its before.
  - **The befores disagree by more than 2 %:** stop before any reading. The baseline is not settled; ask the controller which before stands.
  - **C4 fails while Husk/wall passes:** stop with the crops and numbers. No lever (C4: the lane stops; it never trades 1 away).
  - **The wash's contribution fails its hue or its strength on `AFTER`, before any lever:** say so in the report, with `PRE`'s and `A14`'s and the crop pairs.
    - A reach lever can only shrink the wash, so B2 cannot restore it. It goes to the story session and the user (B2 step 6's "not a lever: escalate").
    - Whether that holds the design merge carrying T14 is the story session's call.
  - No commit: B1 writes only its report.

### Task B2: The core light's wall reach (only if B1 misses; within the story session's floor)

**Entry:** B1 has missed a binding Husk/wall row, and its floor (step 3b) has been read on `AFTER`.

**Lane:** `lane/gfx5-b2`, cut from `gfx/real-world` once B3's twin commit has merged there (I-2), so the twin is on the lane.

**Files:**
- Modify: `src/render/husk.ts`: the pool's light, `new THREE.PointLight(CORE_COLOR, 0, CORE_RANGE, 2)` in `HuskPool`'s constructor (husk.ts:323); `CORE_LIGHT` (husk.ts:13) and `CORE_RANGE` (husk.ts:14) as levers.
- Test: `tests/render/husk.test.ts`.
- Each hunk goes to `desktop-3a` before its commit, and each lands in its own commit after the OK (PB-A2, PB-A3).
- **The light's count stays fixed** (`CONFIG.HUSKS.lights`, 6). **Nothing but this task's three values goes in a hunk.**

**Interfaces:**
- Produces `export const CORE_DECAY = 2` in `src/render/husk.ts` (new), read only by the pool's lights.
- Consumes B1's table as its before, and R8-1's recorded `TODAY` numbers (`sdd/2026-11-27-graphics-stage1b-light-sky/task-8-report.md`) for the other views' bounds (m25).

- [ ] **Step 1: Write the failing test.** Extend the existing test `the pooled Husk lights: HUSKS.lights of them, small, never casting shadows, however big the pool` (husk.test.ts:165–180), using the file's own `pointLights` helper (m10). Inside its loop over the pool's lights, add:

```ts
      expect(l.decay).toBe(CORE_DECAY);
```

- [ ] **Step 2: Run it.** `npx vitest run tests/render/husk.test.ts -t "pooled Husk lights"`. Expected: FAIL, `CORE_DECAY` is not exported.
- [ ] **Step 3: Add `CORE_DECAY = 2` and pass it** to the pool's `PointLight`. Behaviour is unchanged. Run the test (PASS), then the gate. Send the hunk to `desktop-3a`; on its OK, commit `refactor(husk): the core light's falloff is a named value, CORE_DECAY [husk.ts]`.
- [ ] **Step 4: Take the levers in order, one value at a time, stopping at the first value that passes.**
  - **Every value is shot uncommitted on the lane** (m9). Its pinned test is updated with it.
    - B1's seven views are re-shot on Low, Medium and High (three loads), with `husk-night-10-twin` on Low and High for the floor. Each load shoots the pair together.
    - The value also re-shoots `corridor-night-lantern`, `hide-night`, `people-night`, `husk-burns`, `ember-burrow` and `page-night-5` on Low and High (Review Focus 1).
  - **Only the value that passes** (or, at a stop, the last value that keeps every bound) is sent to `desktop-3a` as a hunk, and committed on its OK.
  - **A back-out of a value already committed** is a hunk too: it goes to `desktop-3a` first, then lands as a new commit (`revert`-style, never `reset`).

  The order is approved by the controller and the story session.

  1. **`CORE_DECAY` 2 → 2.5, then 3.** It is first because it is the lever that cuts the light where the wall stands while the figure keeps its own lit front. Against decay 2, the light at a wall 2.5 m from `LIGHT_AT` falls by 2.5^0.5 ≈ 1.6× at decay 2.5 and 2.5× at 3, and the front of the figure, about 1 m off, barely moves. Commit `fix(husk): the core light reaches the wall less: CORE_DECAY <v> [husk.ts]`.
  2. **`CORE_RANGE` 6 → 5, then 4.5.** It is expected to be weak at the wall beside the Husk. Three's range window is `(1 − (d/r)⁴)²`; at 2 m from the light that is 0.976 at range 6 and 0.924 at range 4.5 (m11). Its main effect is on the 20 m row and the far wash. Commit `fix(husk): the core light's reach ends sooner: CORE_RANGE <v> [husk.ts]`.
  3. **`CORE_LIGHT` 3.0 → 2.7, then 2.4, downward only.** It is capped at 3.0 and already there. It dims the figure's front too. Commit `fix(husk): the core light is softer on the new wall: CORE_LIGHT <v> [husk.ts]`.
- [ ] **Step 5: The bounds after each value.**
  - B1's binding rows and C4.
  - The lantern ratio within −10 % of `PRE`.
  - The other re-shot views within B4's bounds (mean and p10 −15 % / +10 %), read against R8-1's recorded `TODAY` numbers. B4's own `TODAY` side comes later (m25).
  - **The floor (binding):** the 10 m wash's contribution, read as in B1 step 3b, on Low and High, with the lantern off. It is how a player sees a Husk coming round a corner.
    - **Hue:** G ≥ 1.10 R and G ≥ 1.20 B.
    - **Strength:** mean luma ≥ 50 % of `PRE`'s, and visible in the crop pair.
  - **Also bound:** the raw `wall` crop's luma within about 10 % of `A14` (PB-A5).
  - **Information:** the raw crop's G/R and G/B.
  - **Reported:** `floor5` and `floor10` (the floor's wash round the feet).
- [ ] **Step 6: Stop conditions.**
  - **Pass:** stop at that value and report the table. The controller tells the story session the T14 merge's Husk rows are met.
  - **A value breaks C4, or another view's bound:** drop that value (it was never committed), report it, and go to the next lever.
  - **A value breaks PB-A5's raw-wall bound** (the raw `wall` crop's luma moves more than about 10 % from `A14`'s): drop it the same way, and report it. It may bind before the 50 % floor (m24).
  - **Reaching −15 % would cost the wash its green** (a value that would pass the Husk/wall bound fails the hue): stop at the last value that keeps the hue, and bring the numbers. Neither bound is traded for the other.
  - **The 50 % strength limit binds** (a value that would help the Husk/wall bound takes the wash under 50 % of `PRE`'s): stop at the last value that keeps it, and bring the numbers and the crop pairs. B2 never rules past that limit.
  - **All three levers spent and still short:** stop with the table and the pictures.
  - **Not a lever, escalate:** the Husk's own silhouette or rim (halo, cracks, stone), and the −15 % bound itself. Each is a call made with the user present, never a hunk. No other lever is tried (C4's priority 1 is never traded, and nothing outside this list is tuned).

### Task B3: Shots tooling: the no-Husk twin, the dusk track, the wind pairs and the risen wait (four commits, one test cycle each)

**Files:**
- Modify: `src/dev/shots.ts`.
- Test: `tests/dev/shots.test.ts`.

**The order (revision 4, I-3):** four commits, each with its own cycle: test, run (FAIL), implement, run (PASS) and the gate, shoot, then commit.
- The twin's cycle comes first. Its commit merges into `gfx/real-world` on its own, before B1 step 3b and B2 (I-2).
- The other three follow on the lane.

**The gate, every commit:** `npm run typecheck && npx vitest run --maxWorkers=3 && npm run build`.
- No chunk may be over 1000 kB, and the index's size is reported.
- The controller's split is in (6be3c36, along `src/people`; index 642 kB), so no lane adds a `manualChunks` rule (E12, m23).

**Interfaces, by commit (all new, all in `src/dev/shots.ts`):**
- **1. The twin.**
  - `'husk-night-10-twin'` in `ShotName`, and `export const NIGHT_TWIN_VIEWS = ['husk-night-10-twin'] as const`, appended to `SHOTS` after the blocks before it.
  - **It is the same view with the herd hidden** (the controller's ruling on I-1): no `jump`, so no re-bake.
    - It runs directly after `husk-night-10` in the same page load. It re-stands the same eye (`stand`) and re-sets the same `wall` and floor crops from the same `huskCorridor` at the same `NIGHT`.
    - It hides the herd by stopping the held Husk and clearing the night (`game.night.clear()`, nightFlow.ts:290). The herd then packs no figure, and the pool lights none.
    - Its test pins the capture moment: the twin is shot on the frame after `clear()`, and at that capture the herd packs no figure, no pool light is lit, and no Husk has re-spawned or risen (controller's guard).
    - It waits the pair's settle, and reads the same period mean over `PULSE_MS`.
    - `huskAt` gains a fourth parameter, `husk = true` (private); the twin's path skips the `jump`, the `holdHusk` and the rise wait.
  - It throws, which skips it with the reason, when:
    - the view shot just before it on this page was not its pair (`'the twin must follow husk-night-10'`);
    - or a Husk is shown when it reads (`'a Husk is in the twin'`).
  - **The follow-on rule:** `export const FOLLOWS: Readonly<Partial<Record<ShotName, ShotName>>> = { 'husk-night-10-twin': 'husk-night-10' }` (commit 3 adds the wind pairs to it).
    - `shotsWanted` brings a follower's leader: asking for `husk-night-10-twin` also shoots `husk-night-10`. Asking for `husk-night-10` alone is unchanged.
    - `shotOrder` puts each follower directly after its leader.
    - So the pair always shares one page load, and High's environment-bake noise (up to about 6 % on walls) cancels in the difference (N3).
  - `export function washOf(withHusk: Rgb, twin: Rgb): Rgb`: each channel of the first minus the second, to 4 places. It is the Husk's own contribution to a crop.
  - `export function greenRule(c: Rgb): { gr: number | null; gb: number | null; pass: boolean }`.
    - `pass` is true when G > 0, G ≥ 1.10 R and G ≥ 1.20 B. These are written as products, so a channel at or under 0 is never divided by.
    - `gr` and `gb` are G/R and G/B to 3 places, or null when that channel is at or under 0.
- **2. The dusk track.**
  - `export const DUSK_TRACK: readonly TimePoint[]`: dusk 0, 6, 12, 20, 28, 36, 45, 50, 55.2, 56.8, 58.4 and 60 s, then night 3, 6 and 12 s (stage 1b's R8-7 track), each on day 1. Also `export const DAWN_INFO: TimePoint = { day: 1, phase: 'dawn', t: 3 }`.
  - `export function trackName(where: 'corridor' | 'base', tp: TimePoint): string`, giving `track-corridor-dusk-55.2`, `track-base-night-3` and so on.
  - `export const TRACK_VIEWS`: the 32 names written as **literals** (`as const`), so they widen `ShotName` and `Record<ShotName, View>` (m14). A test pins them equal to `trackName` over both places, `DUSK_TRACK` and `DAWN_INFO`, in order.
  - A track view jumps to its `tp`, then holds time with `game.timeScale = 0` (Game.ts:205) until its SHOT, and restores the scale after (m13). No new clock helper is made: the name `holdClock` is taken (runFlow.ts:147).
  - `export interface TrackFault { at: number; against: 'previous' | 'darkest' | 'settled'; by: number }`.
  - `export function trackFaults(means: readonly number[], settled: number): TrackFault[]`, stage 1b's F1-4 rule:
    - a point fails against the previous point, or against the darkest so far, when it is brighter by more than 3 % **and** more than 1/255 (0.0039);
    - a point fails against `settled` (the night 12 s mean) when it is darker by more than 3 % **and** more than 1/255;
    - `at` is the index; `by` is the difference in luma, to 4 places.
- **3. The wind pairs.**
  - `export const WIND_VIEWS = ['wind-talk-a', 'wind-talk-b', 'wind-burn-a', 'wind-burn-b'] as const`: one SHOT a view, so `runShots`' loop is unchanged (m15).
    - `FOLLOWS` gains `'wind-talk-b': 'wind-talk-a'` and `'wind-burn-b': 'wind-burn-a'`.
    - A `-b` view does not jump or re-stand. It waits 1000 ms after its `-a`, then reads the same crops.
  - `wind-talk-a`: the talk with Rook, opened as `people-talk` opens it, with the eye at `FIRESIDE` facing `CAMPFIRE`.
    - Crops: `fire`, `grass` and `still` (a house wall, lit by the fire's side only).
    - If the open talk owns the eye, frame the talk's own view, and put `fire` and `grass` inside it.
  - `wind-burn-a`: `husk-burns`'s scene. Crops: `tuft`, `mist` and `still` (a wall face above the mist's height).
  - `export function windMoved(a: Rgb, b: Rgb): boolean`. It is true when any channel of the crop's period-mean colour (`ShotReading.period.crops[name].rgb`) differs at all between a and b.
- **4. The risen wait.**
  - `async function untilRisen(game: Game, limitMs: number): Promise<void>` (private). It replaces the timed `risen()` (shots.ts:1228), which is removed.
    - It waits frame by frame until every shown `HuskMesh` in the scene graph has `bodyY === 0` (husk.ts:57, :109). The core `Husk` has no `rise` field (I-4), and no game file is touched.
    - After `limitMs` (10,000) of real time it throws `'the Husk did not finish rising'`, which skips the view with its reason.

- [ ] **Step 1: The twin's cycle.**
  - **Test first,** in `tests/dev/shots.test.ts`:

```ts
test('washOf: the Husk\'s own share of a crop, channel by channel', () => {
  expect(washOf([0.05, 0.09, 0.14], [0.03, 0.06, 0.13])).toEqual([0.02, 0.03, 0.01]);
});
test('greenRule: G ≥ 1.10 R and G ≥ 1.20 B, never dividing by a dark channel', () => {
  expect(greenRule([0.02, 0.03, 0.01])).toEqual({ gr: 1.5, gb: 3, pass: true });
  expect(greenRule([0.049, 0.095, 0.142]).pass).toBe(false);          // G/B 0.669
  expect(greenRule([0.02, 0.0221, 0.0184]).pass).toBe(true);          // just over 1.10 and 1.20
  expect(greenRule([-0.002, 0.02, 0])).toEqual({ gr: null, gb: null, pass: true });
  expect(greenRule([0.01, 0, 0.01]).pass).toBe(false);                // no green at all
});
test('a twin and its pair share one page: asking for the twin shoots both, back to back', () => {
  expect(shotOrder(shotsWanted('?only=husk-night-10-twin')!)).toEqual(['husk-night-10', 'husk-night-10-twin']);
  const all = shotOrder([...SHOTS]);
  expect(all.indexOf('husk-night-10-twin')).toBe(all.indexOf('husk-night-10') + 1);
  expect(shotsWanted('?only=husk-night-10')).toEqual(['husk-night-10']); // the pair alone is as before
});
```

  - **Run:** `npx vitest run tests/dev/shots.test.ts -t "washOf|greenRule|twin"`. It fails first (the names are not exported), then passes after the change. Then run the gate.
  - **Shoot:** `node scripts/shots.mjs --out "$SCRATCH/shots/s5-b3-twin" --presets low,high --port <P> --only husk-night-10-twin`. Expected:
    - in each preset's one page load, `husk-night-10` logs and then the twin straight after it;
    - the twin is not skipped;
    - no dev-server `ENV` line falls between the pair's two SHOT lines;
    - the twin's `wall` crop is lower in G than `husk-night-10`'s.
  - **Commit** `feat(shots): husk-night-10's no-Husk twin, the same view with the herd hidden, and the wash a Husk leaves on the wall [shots.ts]`.
  - Tell the controller its hash, for its own merge into `gfx/real-world` (I-2).
- [ ] **Step 2: The dusk track's cycle.**
  - **Tests:**

```ts
test('DUSK_TRACK is stage 1b R8-7 track, in order', () => {
  expect(DUSK_TRACK.map((p) => `${p.phase} ${p.t}`)).toEqual([
    'dusk 0', 'dusk 6', 'dusk 12', 'dusk 20', 'dusk 28', 'dusk 36', 'dusk 45', 'dusk 50',
    'dusk 55.2', 'dusk 56.8', 'dusk 58.4', 'dusk 60', 'night 3', 'night 6', 'night 12',
  ]);
});
test('trackName and TRACK_VIEWS: the literal names are the computed ones, in order', () => {
  expect(trackName('corridor', { day: 1, phase: 'dusk', t: 55.2 })).toBe('track-corridor-dusk-55.2');
  expect(trackName('base', { day: 1, phase: 'night', t: 3 })).toBe('track-base-night-3');
  const points = [...DUSK_TRACK, DAWN_INFO];
  expect([...TRACK_VIEWS]).toEqual([...points.map((p) => trackName('corridor', p)), ...points.map((p) => trackName('base', p))]);
  for (const v of TRACK_VIEWS) expect(SHOTS).toContain(v);
});
test('trackFaults: a rise over 3 % and over 1/255 fails, against the previous and the darkest', () => {
  expect(trackFaults([0.1, 0.1, 0.104], 0.05)).toEqual([{ at: 2, against: 'previous', by: 0.004 }, { at: 2, against: 'darkest', by: 0.004 }]);
  expect(trackFaults([0.1, 0.1, 0.1038], 0.05)).toEqual([]); // 3.8 % but under 1/255
  expect(trackFaults([0.01, 0.0103], 0.005)).toEqual([]);    // 3 % exactly, and under 1/255
});
test('trackFaults: darker than the settled night by over 3 % and over 1/255 fails', () => {
  expect(trackFaults([0.1, 0.05], 0.06)).toEqual([{ at: 1, against: 'settled', by: -0.01 }]);
});
```

  - **Implement:** the track views reuse `corridor-dusk`'s and `base-dusk`'s eye and crops, through the existing view builders. Each reports the clock it read at the SHOT. If that differs from its `tp` by more than 0.05 s, the view throws and is skipped with its reason.
  - **Run** them (FAIL, then PASS), then the gate.
  - **Shoot:** `--only track-corridor-dusk-0,track-corridor-night-12 --presets high`. Expected:
    - both log;
    - each reports a clock equal to its `tp`;
    - the dev server's `ENV` lines are at most the jump's two a view (far, then back, on a live light; m12). If they repeat every frame, stop and ask: the hold is not holding.
  - **Commit** `feat(shots): the dusk track on a held clock, with R8-7's rise rule [shots.ts]`.
- [ ] **Step 3: The wind pairs' cycle.**
  - **Tests:**

```ts
test('windMoved: a frozen crop is the same to the last bit; any change is a move', () => {
  const c: Rgb = [0.1, 0.2, 0.3];
  expect(windMoved(c, [...c])).toBe(false);
  expect(windMoved(c, [0.1, 0.2001, 0.3])).toBe(true);
});
test('a wind pair shares one page: asking for -b shoots -a straight before it', () => {
  expect(shotOrder(shotsWanted('?only=wind-talk-b,wind-burn-b')!)).toEqual(['wind-talk-a', 'wind-talk-b', 'wind-burn-a', 'wind-burn-b']);
});
```

  - **Implement**, then **run** them (FAIL, then PASS) and the gate.
  - **Shoot:** `--only wind-talk-b,wind-burn-b --presets high`. Expected: four SHOT lines, none skipped, and each `-b` 1000 ms (±50) after its `-a`.
  - **Commit** `feat(shots): the wind pairs, a talk and the burn scene shot a second apart [shots.ts]`.
- [ ] **Step 4: The risen wait's cycle.**
  - **Test:** `test('untilRisen\'s check: risen when every shown HuskMesh has bodyY 0, a hidden one not counted')`. It runs on a pure `allRisen(figures: readonly { shown: boolean; bodyY: number }[]): boolean`, which `untilRisen` loops on (new, exported for the test).
  - **Implement:** every view that shows a Husk calls `untilRisen`: the four `NIGHT_TODAY_VIEWS`, `HUSK_FAR_VIEWS`, `husk-burns`, `ember-gate`, `ember-burrow` and `wind-burn-a`.
  - **Run** it (FAIL, then PASS), then the gate.
  - **Shoot:** `--only husk-night-10,husk-burns --presets high`. Expected: both log, and each Husk stands (`bodyY` 0) in its picture.
  - **Commit** `fix(shots): a Husk view waits for its Husk to stand [shots.ts]`.

### Task B4: The whole-game night readability table (pictures)

**Files:** none in the repo, except step 3's `stepView` if PB5's condition is met: `src/dev/shots.ts` and `tests/dev/shots.test.ts` (m17).
- Report: `sdd/2026-11-28-graphics-stage5-husks/part-b-b4-report.md`.
- Pictures: `$SCRATCH/shots/s5-b4-<side>/`.

**Interfaces:**
- Consumes: B1's or B2's table; B3's views and `trackFaults`; the gfx head's views listed below; the look page's exhibits.
- Produces the Part B readability table (`after` = the gfx head with B1–B3 in), read by B7, B10 and B12.

**The views, on Low, Medium, High and Ultra:**
- **Night and dusk in the game:**
  - the corridors and the hide spot: `corridor-dusk`, `corridor-night`, `corridor-night-lantern`, `hide-night`;
  - the base: `base-dusk`, `base-night`;
  - the pages: `page-night-5`, `page-night-15`;
  - the Husks: `husk-night-10`, `husk-night-20`, `husk-night-10-lantern`, `husk-night-20-lantern`, `husk-night-30`, `husk-night-34`, `husk-night-36`;
  - the people: `people-dusk`, `people-night`, `people-scream`;
  - the story's night: `story-dark-night`, `husk-burns`, `ember-gate`, `ember-burrow`, `shaft-night`, `core-prop-night`, `vault-glyph-night`;
  - the shut gate: `gate-night-5-lantern`;
  - the ending and the counts: `ending`, `base-breakfast`, `people-cast`. (`maze-programs` is shot alone, in step 1's own run: I-13.)
- **The tools:** `TRACK_VIEWS` (Low, Medium and High), `WIND_VIEWS` (High), and the twin pair (`husk-night-10-twin`, Low and High).
- **The look page** (`--query 'look=maze'`): `figureshusk`, `threehusk`, `storycore`, `storydoor3`, `storydoor5`, `storyhand`, `storyloose5`.
- **Sides:**
  - `after`;
  - `TODAY` (73c14cd), **read from R8-1's recorded numbers**, not shot (I-14; Baselines). A view R8-1 did not shoot has no `TODAY` column, and the report says so;
  - each stage's own before, where its ledger names one (`PRE` for the Husk rows, 19237a2 for the maze rows).
- Ultra is **report only** (the controller's ruling on Q11; Auto never picks it): pictures and crops here, and one uncapped row in W1. No bound reads it.

- [ ] **Step 1: Shoot.** Three page loads for `after`, and one for each before.

```bash
node scripts/shots.mjs --out "$SCRATCH/shots/s5-b4-after" --presets low,medium,high,ultra --port <P> --only <the game list>
node scripts/shots.mjs --out "$SCRATCH/shots/s5-b4-after-track" --presets low,medium,high --port <P> --only <TRACK_VIEWS, comma-joined>
node scripts/shots.mjs --out "$SCRATCH/shots/s5-b4-after-wind" --presets high --port <P> --only wind-talk-b,wind-burn-b
node scripts/shots.mjs --out "$SCRATCH/shots/s5-b4-after-programs" --presets low,high --port <P> --only maze-programs   # alone, on a fresh page (I-13)
node scripts/shots.mjs --out "$SCRATCH/shots/s5-b4-after-look" --presets low,high --port <P> --query 'look=maze' \
  --only figureshusk,threehusk,storycore,storydoor3,storydoor5,storyhand,storyloose5
```

- [ ] **Step 2: Fill the table.** Each row is a check, with its bound and its source:

| Row | Bound | Source |
|---|---|---|
| `corridor-night`, `corridor-night-lantern`, `hide-night`: mean and p10 against `TODAY`; corridor-night's p10 from `masked` | −15 % / +10 % (hide-night's mean: accepted at +22.5 %, flagged if it moves more than 2 points from it) | R8-1; C6, C7 |
| Lantern ratio (`corridor-night-lantern` / `corridor-night`) | within −10 % of `TODAY` | R8-1 |
| `base-night` p10 against `TODAY`, on the merged content | −15 % (the re-base −14.1 / −7.8 / −9.4 % reported beside it) | C19, C20 |
| `base-dusk` mean, Low | ≤ +10 % of `TODAY` (at its line; reported) | C21 |
| `corridor-dusk` mean | information (+41 % ruled) | C9 |
| `page-night-5`, `page-night-15`: page against the floor beside it | −15 % of `TODAY` | §5.9 |
| Husk rows | B1's bounds, re-read on `after` | C5, C46 |
| `people-night`, `people-scream`, `people-dusk`: person against what stands behind | −15 % of the stage 4 hand-off's numbers; framing unchanged | §5.9; story rule (the scream keeps its framing) |
| `husk-burns`, `ember-gate`, `ember-burrow`, `story-dark-night`: framing and the Husk standing | same framing as T8's previews; Husk fully risen (B3's wait) | C13; story constraints |
| `gate-night-5-lantern`: leaf and leaf/wall | **information only:** leaf ≥ 0.1054; leaf/wall in the 0.91–0.95 band (passed at 0.93); F-7: leaf/wall < 1. Outside the band goes to the story session; it gates nothing | C8 |
| Story-core exhibits | C4's disc rule at 10 m and farther; G > R and G > B closer | C41; C4 |
| `ending`, Medium and High | sun core 4×4 at 1842,688 ≥ 250 every channel; halo at 2083,672 ≥ 0.915 | C16 |
| Track, `trackFaults` on each preset's corridor and base means | no fault; cross-checked once on High against `r87.mjs` (the controller holds it; its folder is not written here) | R8-7; C18, C25 |
| Dawn 3 s, base and corridor | information against stage 1b's +9 to +11 % and +44 % | C17 |
| Wind: `fire`, `grass`, `tuft`, `mist`, each `-a` against its `-b` | `windMoved` true on every one; `still` within 1/255 | C10 |
| `base-breakfast`, `people-cast`: calls, High | ≤ 245, else the cap is taken back (the story session's) | C34 |
| `maze-programs`: programs before and after the run's compile, in its own `--only maze-programs` run | before = after (nothing compiles mid-run). The counts are reported. T14's Low 64 and High 77 predate T9's five herd programs, so they are information | s3 ledger line 196; I-13 |
| AO decision (PB5) | lantern ratio on High within −10 % of `TODAY`; with AO off (step 3) it is `step-ao`(lantern) / `step-ao`(night) (m16) | C15 |

- [ ] **Step 3: The AO decision (PB5).**
  - If the High lantern ratio misses −10 %, shoot `corridor-night` and `corridor-night-lantern` on High once with soft corner shadows off, and give the controller both ratios.
    - **As ruled (N2):** the step drill runs at a view the page names, and turns soft corner shadows off through the same setting the menu uses (`graphics.set('ao', false)`). This replaces the stored-Custom route: on the shots page, `bench.fixPreset` (main.ts:481) chooses the preset over a stored Custom. There is no `?ao=0` and no `main.ts` hunk.
    - **New, in `src/dev/shots.ts`:** `export function stepView(search: string): ShotName`. It returns `?stepAt=`'s view when that names one in `SHOTS`, else `base-dusk`. `stepDrill` calls `views()[stepView(location.search)]` where it now calls `views()['base-dusk']`, so `main.ts`'s call is unchanged.
    - **Test first:**
      - `test('stepView: the drill\'s view from ?stepAt=, base-dusk without it or for a name not in SHOTS')`;
      - its expectations: `stepView('?step=1&stepAt=corridor-night-lantern')` is `'corridor-night-lantern'`; `stepView('?step=1')` and `stepView('?step=1&stepAt=nowhere')` are `'base-dusk'`.
      - Run `npx vitest run tests/dev/shots.test.ts -t stepView`: FAIL, then PASS after the change. Run the gate.
    - **Shoot:** `?shots=1&preset=high&step=1&stepAt=corridor-night-lantern`, then the same with `stepAt=corridor-night`, through `scripts/shots.mjs`'s step mode.
    - **The ratio with AO off** is `step-ao` at `corridor-night-lantern` over `step-ao` at `corridor-night`, from the crops each view sets (m16). The same ratio from the two `step-before`s is the AO-on check.
    - **Commit:** `feat(shots): the step drill runs at a view the page names [shots.ts]`.
  - Otherwise write "C15 closed" with the numbers.
- [ ] **Step 4: Report.** Put the table in, with each miss marked and its source's lever named. Name the folders for the user, with these pictures beside the mockup's: the corridor at night with the lantern lit, the hide spot at night, the base at night, and a Husk at 10 m.
  - No commit, except step 3's.
  - A miss does not stop B4: it goes to B7 as a lever item.

### Task B5a: Why the bench's run holds, the stepping wall wave `maze-husks`, and one formatter with `maze-run`'s jump on its own line

**Why:**
- Task 10's step 1 asks for the worst frame "including the night's first Husk rising in view and a debug jump among Husks".
- The bench's Husks never rise, because its run holds (C14). That is not for want of a pointer lock: the harness pages play in touch mode (main.ts:68–75), and `startRun` already calls `requestLock` (main.ts:359), which engages there (runControl.ts:125–129).
- The likelier cause is a story scene filming. `pauseReason` returns `'scene'` before it checks the lock (pause.ts:43), and the bench never marks `trailer` and `night1` seen, as the shots page's `prepare` does (shots.ts:1904).
- So the first step finds the cause, and the fix follows it (the controller's ruling on B-1).
- B5a also splits `maze-run`'s jump frame out of the worst frame. The story session ruled that frame the near detail's full refill, by design (M1). And it gives the bench one row formatter (I-9).

**When:** its own lane, `lane/gfx5-b5a`, cut from `gfx/real-world` at or after c0f86ba (E1, E2). B5b follows it on `bench.ts`.
- **The condition (N7, re-worded under B-1):** B5a goes ahead of Task 10's step 1, wherever that runs (its own window or W1), as soon as the cause is found and fixed in a `bench.ts` hunk.
- If the log names `runControl` instead, the fix is a held `runControl.ts` hunk (PB-A4). B5a then waits on that OK like any other lane, and Task 10's step 1 does not wait for it.

**Files:**
- Modify: `src/dev/bench.ts`, `scripts/bench.sh`.
- Test: `tests/dev/bench.test.ts`.
- Held, only if step 1's log names `runControl`: `src/game/runControl.ts`.
- Every `bench.ts` hunk goes to `desktop-3a` before its commit (PB-A6).

**Interfaces:**
- Produces, all new:
  - **The log (step 1, dev only):** at each scene's timed start and end, the bench page logs `BENCH-STEP <scene> filming=<b> talking=<b> t=<s>`.
    - `filming` is `game.cutscene.filming()`, and `talking` is `game.systems.some((s) => s.holding?.() ?? false)`. Both are public on `Game`.
    - `t` is `game.clock.timePoint().t`, so a stepping run shows `t` moving.
  - **The fix, if the log shows `filming=true`:** the bench marks `trailer` and `night1` seen before its first scene, as `prepare` does: `completeMission(game.people, id, DAY)` for each. There is no undo, because the page's run is the bench's alone (m2).
  - **`maze-husks`, §7's and §11's wall wave with 6 Husks** (the controller's ruling on I-6):
    - It is appended to F-14's exported `PHASES` after `maze-run`, with `timedOnly: true`.
    - `set()` jumps the clock to night `t = CONFIG.WAVE_TIMES[1] − (SETTLE_MS + 1000) / 1000`, which is 72 s, and turns god mode on.
    - So the timed window opens at 74 s, and wave 2 (75 s) moves the walls about 1 s into it.
    - **Where it stands, so the rise is in view:** `debugSpawn` brings each Husk out of the burrow nearest the player (nightFlow.ts:398). So `set()` takes the burrow in `game.world.burrows` nearest the north gate's cell, and stands the player on the neighbour of that burrow's cell with no wall between them at `t` (`wallsAt`), facing the burrow (`yawToward`). If no neighbour is open, it stands on the burrow's own cell, facing `corridorYaw`.
    - Its `each` spawns the bench's `HUSKS` (6) with `debugSpawn` on its first call in the window, once (a flag that `set()` clears). Their 2 s rise (`CONFIG.HUSK.emerge`) is then timed, and they chase the player.
    - **The debug jump among Husks (I-7):** on the first `each` with `progress × PHASE_MS ≥ JUMP_AMONG_MS` (5000, new), once, after the rise, the player is put at the place of the first of the six, facing back the way it came. The six are the last six of `game.night.husks` at the spawn, kept by index. That frame is not a by-design refill, so it counts in the scene's worst frame and its 50 ms bound. The smoke run says which frame it was.
  - **`maze-run`'s jump frame, on its own line:**
    - `Phase.markMs?: () => number`: how far into the timed window a scene's one by-design event falls. `mazeRunPhase` gives its `sprintMs`, the moment it lands the 120 m jump.
    - `export function splitMark(intervalsMs: readonly number[], markMs: number): { markMs: number; worstOtherMs: number }` (pure). The mark's frame is the first interval that starts at or after `markMs`, counting each interval's start as the sum of those before it. It returns that frame's time and the worst of the rest.
    - `PhaseReport` gains `markMs?: number` and `worstOtherMs?: number`, set only for a scene with `markMs`. `worstMs` stays the worst of all frames, as F-14 has it.
  - **One formatter (I-9):** `export function benchLines(report: BenchReport): string[]` (pure), where `BenchReport` is the `BENCH` line's object (new name for its existing shape).
    - It gives `bench.sh`'s rows as they print today: the `start` row, the header, and one row a scene with every field `bench.sh` prints now.
    - A scene with a mark gets two rows: its own, with `worst_ms` set to `worstOtherMs`, and then `<scene> jump <markMs> ms (the near detail's full refill, by design: never a regression)`.
    - The page puts `lines: benchLines(report)` into the `BENCH` JSON, and `bench.sh`'s inline script prints `r.lines` instead of formatting the rows itself.
  - `PhaseCheck` is exported (m3), for the tests' `aCheck` fixture.
- Consumes:
  - `debugSpawn(p, tp)` (nightFlow.ts:398), `game.night.god`, `game.world.burrows`, `cellIdx`, `cellCenter`, `corridorYaw`, `yawToward`, `wallsAt`, `HUSKS`, `CONFIG.WAVE_TIMES`, `CONFIG.HUSK.emerge`;
  - F-14's `Phase`, `timedOnly` and `mazeRunPhase`;
  - `completeMission` (`src/story/missions`).

- [ ] **Step 1: Find the cause** (B-1).
  - Add the `BENCH-STEP` log, then run one smoke run (not a timing run): `PORT=<P> scripts/bench.sh low`.
  - Read the four scenes' lines:
    - **`filming=true` with `t` still:** a story scene holds the run. Go to step 2.
    - **`talking=true`:** a talk holds it. Stop and report: that is a new cause, and the controller rules the fix.
    - **Both false and `t` still:** the hold is in the run's control. Write a held `runControl.ts` hunk with its test into `task-b5a-hunk-runcontrol.diff`. Stop for the story session's OK, and **mark the step blocked** with the reason "`runControl.ts` is the story session's: the bench's hold waits for its OK".
    - **`t` moving in every scene:** the run already steps, and C14 no longer holds. Say so, and go to step 3.
  - The log stays: it is dev only, and W1 reads it to show each timed scene stepped.
- [ ] **Step 2: The fix, if a scene was filming.**
  - **Test first:** `test('the bench marks trailer and night1 seen before its first scene, as the shots page does')`. It mocks `completeMission` (`vi.mock('../../src/story/missions')`), runs the bench's prepare on a stand-in game, and expects the two calls with `'trailer'` and `'night1'`.
  - **Run** it (FAIL), **implement** it, then **run** it (PASS) and the gate.
  - **Smoke run again:** every scene's `t` now moves.
  - Record the four existing scenes' calls, husks and drawn counts, before and after the fix (counts, not timings: no window is open). The report says whether the fix moved them, before W1 opens.
- [ ] **Step 3: Test the rest first,** in `tests/dev/bench.test.ts`.
  - **The exact-list test:** F-14's (bench.test.ts:279–281) is updated in place, both its names array and its `timedOnly` array, not added beside it (m1):

```ts
test('the bench\'s scenes: maze-husks appended after F-14\'s four, timed only like maze-run', () => {
  expect(PHASES.map((p) => p.name)).toEqual(['base-noon', 'maze-nightfall', 'base-dusk', 'maze-run', 'maze-husks']);
  expect(PHASES.map((p) => p.timedOnly === true)).toEqual([false, false, false, true, true]);
});
test('maze-husks: set at wave 2 less the settle and a second; the six spawn on the window\'s first frame, once', async () => {
  const husks = PHASES.find((p) => p.name === 'maze-husks')!;
  await husks.set(standIn);
  expect(standIn.clock.jumpTo).toHaveBeenLastCalledWith({ day: 1, phase: 'night', t: CONFIG.WAVE_TIMES[1] - (SETTLE_MS + 1000) / 1000 });
  husks.each!(standIn, 0); husks.each!(standIn, 0.01);
  expect(standIn.night.debugSpawn).toHaveBeenCalledTimes(6);
});
test('splitMark: the frame after the mark on its own, the worst of the rest beside it', () => {
  expect(splitMark([17, 17, 17, 61, 17], 51)).toEqual({ markMs: 61, worstOtherMs: 17 });
});
test('maze-run marks its jump: markMs is the sprint\'s length in the window', () => {
  const run = PHASES.find((p) => p.name === 'maze-run')!;
  run.set(standIn);
  expect(run.markMs?.()).toBeCloseTo((((SPRINT_CELLS * CONFIG.CELL) / CONFIG.PLAYER.sprint) * 1000), 6); // a full three-cell sprint on BENCH_SEED
});
test('benchLines: bench.sh\'s rows as they print today, and maze-run\'s jump on its own row', () => {
  const lines = benchLines({ ...aReport, phases: [aPhase('base-noon'), { ...aPhase('maze-run'), worstMs: 61, markMs: 61, worstOtherMs: 21 }], checks: [aCheck, aCheck] });
  expect(lines[1]).toBe(`${'low'.padEnd(7)} scene            frames   avg_ms   p95_ms worst_ms     fps`);
  expect(lines.filter((l) => l.includes('maze-run'))).toHaveLength(2);
  expect(lines.find((l) => l.includes('maze-run') && !l.includes('jump'))).toContain('21.00');
  expect(lines.at(-1)).toContain('maze-run jump 61 ms');
});
```

  - `aReport`, `aPhase` and `aCheck` are fixtures written in the test file, with the shapes `BENCH` logs today.
  - The stand-in game's `clock.jumpTo` and `night.debugSpawn` are `vi.fn()`. The tests check what the scenes change, never a frame loop: Vitest runs in `node`, with no `requestAnimationFrame` (I-5).
  - **Run:** `npx vitest run tests/dev/bench.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** `maze-husks`, `markMs`, `splitMark`, `benchLines` and `bench.sh`'s print of `r.lines`. Send the hunk to `desktop-3a`.
- [ ] **Step 5: Run the tests and the gate,** then one smoke run (not a timing run): `PORT=<P> scripts/bench.sh low`. Expected:
  - the rows read as they did before for the four existing scenes;
  - `maze-husks` prints, its husks are the night's own plus 6, and its `BENCH-STEP` lines show `t` moving across 75 s;
  - the herd's draws are 4 + 2, and its calls are more than `maze-nightfall`'s;
  - `maze-run` prints two rows, and its `jump` row's frame is the scene's longest. If it is not, the split is off by one frame: fix the index, never the bound;
  - which of `maze-husks`' frames was the jump among the Husks.
  - A smoke run's numbers are never a baseline, `maze-run`'s least of all. Its first baseline is W1's (B6). T14's fix round 2 (5305cc3) is already in at c0f86ba.
- [ ] **Step 6: Commit,** each on its OK:
  - `feat(dev): the bench logs whether each scene's run steps [bench.ts]`;
  - if step 2 ran: `fix(dev): the bench marks the opening and the first night seen, so no story scene holds its run [bench.ts]`;
  - or, if step 1 named `runControl`: the held hunk, in its own commit, `fix(game): the bench's run steps (dev only) [runControl.ts]`;
  - `feat(dev): one formatter for the bench's rows, maze-run's jump frame on its own row [bench.ts, bench.sh]`;
  - `feat(dev): the bench's wall wave, 6 Husks rising at wave 2 and a jump among them, maze-husks [bench.ts]`.
  - Tell the controller that Task 10's step 1 can use `maze-husks`.

### Task B5b: Bench tooling: triangles, the night's max count, the packed count, and the result on the page

**When:** `lane/gfx5-b5b`, cut once B5a is merged (both edit `bench.ts`). It runs beside B3, B4 and B8, and lands before W1.

**Files:**
- Modify: `src/dev/bench.ts` (`PHASES`, `PhaseCheck`, `runBench`, `collect`).
- Test: `tests/dev/bench.test.ts`.
- Every hunk goes to `desktop-3a` before its commit (PB-A6).

**Interfaces:**
- Produces, all new:
  - `export function tallyFrame(info: { render: { calls: number; triangles: number } }, calls: number[], tris: number[]): void` (pure). `collect` calls it once a frame in the timed window, in place of its inline `calls.out.push`.
    - It pushes that frame's calls and triangles. It follows `collect`'s existing pattern: arrays made once a scene, before the timed window, and no object a frame (m4).
  - `PhaseCheck.triangles: { avg: number; max: number }`, from `callsOf(tris)`.
  - `PhaseCheck.packed: { avg: number; max: number }`: the herd's `count` a frame, the figures packed after the cull (m7). B8 reads it.
  - `maze-night90`, appended after `maze-husks`, not timed only:
    - The same place as `maze-husks`, at `NIGHTFALL`.
    - `set()` calls `debugSpawn` until `game.night.husks.length` is 90, then waits `CONFIG.HUSK.emerge` s and 500 ms more, so the window times the standing herd. It is the night's real max, Task 9's night-90.
  - `benchLines` (B5a) adds `tris <avg> avg <max> max` and `packed <avg> avg <max> max` to each scene's row, after `calls`.
  - When the run ends, the bench page writes `benchLines`' output into a `<pre>` on the page, as well as logging the `BENCH` line, so the user's laptop reading (B11) can be read and photographed without DevTools.
- Consumes: B5a's scenes, the fix that steps the run, `benchLines`, and what B5a consumes.

- [ ] **Step 1: Write the failing tests** in `tests/dev/bench.test.ts`:
  - B5a's exact-list test is updated in place again: the names gain `'maze-night90'`, and `timedOnly` gains `false` (m1).

```ts
test('tallyFrame: each frame\'s calls and triangles, as the renderer counts them', () => {
  const info = { render: { calls: 0, triangles: 0 } }, calls: number[] = [], tris: number[] = [];
  for (const [c, t] of [[120, 1_000_000], [125, 1_200_000], [121, 1_100_000]]) {
    info.render.calls = c; info.render.triangles = t;
    tallyFrame(info, calls, tris);
  }
  expect(calls).toEqual([120, 125, 121]);
  expect(callsOf(tris)).toEqual({ avg: 1_100_000, max: 1_200_000 });
});
test('benchLines: each scene\'s row carries its triangles and its packed figures', () => {
  const lines = benchLines({ ...aReport, phases: [aPhase('maze-night90')], checks: [{ ...aCheck, husks: 90, calls: { avg: 121, max: 125 }, triangles: { avg: 1_690_000, max: 1_700_000 }, packed: { avg: 41.5, max: 44 } }] });
  expect(lines.at(-1)).toContain('90 husks');
  expect(lines.at(-1)).toContain('tris 1690000 avg 1700000 max');
  expect(lines.at(-1)).toContain('packed 41.5 avg 44 max');
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/dev/bench.test.ts`. Expected: FAIL (`tallyFrame`, `maze-night90`, `triangles` and `packed` are not there).
- [ ] **Step 3: Implement** the names above, and send the hunk to `desktop-3a`.
- [ ] **Step 4: Run the tests and the gate,** then one smoke run (not a timing run): `PORT=<P> scripts/bench.sh low`. Expected:
  - every scene prints, with `tris` and `packed` set;
  - `maze-night90` reports 90 husks;
  - the herd's draws are 4 + 2;
  - the page shows the lines in its `<pre>`.
- [ ] **Step 5: Commit,** one commit each, on `desktop-3a`'s OK:
  - `feat(dev): the bench counts triangles and the packed herd [bench.ts]`
  - `feat(dev): the bench's night at its max count, maze-night90 [bench.ts]`
  - `feat(dev): the bench page shows its result on the page, for a device run [bench.ts]`

### Task B6: Window W1, the baseline timing (quiet chip; the controller opens it)

**Files:** none in the repo.
- Report: `sdd/2026-11-28-graphics-stage5-husks/part-b-w1-report.md`.
- Raw logs: `$SCRATCH/bench/s5-w1/`.

**Interfaces:**
- Consumes: B5a's and B5b's scenes, `tris` and `packed`, and B5a's `BENCH-STEP` log; the jank-yard's first-frame reading (E7); Task 10's numbers; Task 9 step 2's before (today's Husk; C44).
- Produces the W1 table, read by B7, B8's second lever, B9 and B10.
- **The cull is in** (B8, run order above). If B8's `scene.ts` hunk is still waiting for its OK when the window opens, W1 runs without it, the report says so, and B8's gain is read in W2.

- [ ] **Step 1: Before each run, record** the 1-minute load (`sysctl -n vm.loadavg`) before and after, and the Chrome count (`pgrep -f "Google Chrome" | wc -l`). After the run's Chrome starts, run `vmmap <pid> | grep "Code Type"`; it must say ARM64 for every Chrome process.
  - A run that touches load ≥ 8 is void, and is run again in the window.
  - Every run uses its own `mktemp -d` profile (bench.sh does this).
  - Never `/usr/local/bin/timeout`.
  - **The same record and the same void rule cover step 4's headed checks** (I-15): the load before and after each, the Chrome count, and ARM64 by `vmmap`.
- [ ] **Step 2: Run, in this order,** three rounds of each, alternating presets:

```bash
PORT=<P> scripts/bench.sh high medium low ultra                         # uncapped, the bench's size (1512×945 at 2×)
PORT=<P> VSYNC=1 scripts/bench.sh high medium low                       # the 50 ms rule
PORT=<P> SIZE=3360,1890 DPR=2 scripts/bench.sh high                     # the Dell's size (stage 1b's)
PORT=<P> SIZE=3360,1890 DPR=2 VSYNC=1 scripts/bench.sh high
```

  Then, in the same window, from a detached worktree at `PRE_CULL`:

```bash
PORT=<P2> scripts/bench.sh high medium low                               # the cull's before; the night scenes are the ones read
PORT=<P2> VSYNC=1 scripts/bench.sh low
```

  - **The other stages' benches (PB2):** the rows of stage 2 Task 15, stage 3 Task 16 and stage 5 Task 10 that have not run are taken here, each at the commit its own task names. Task 10's rows are taken at `PRE_CULL`, so Part A's numbers stay Part A's. Any that ran stand, and are cited, not re-run.
  - **Ultra's row is report only** (Q11).
- [ ] **Step 3: Read the bounds.** Every row is valid (step 1) or re-run.

| Row | Bound | Source |
|---|---|---|
| High, every scene, both sizes, uncapped | average ≤ 16.7 ms, p95 < 20 ms | §2, §11; stage 1b targets |
| Every preset, every scene, `VSYNC=1` worst frame | ≤ 50 ms after the start settles, `maze-husks`' rise included. For `maze-run` the bound reads `worstOtherMs`, the worst frame without the jump's | §2 anti-goal; stage 5 Performance rules |
| Every timed scene steps | B5a's `BENCH-STEP` lines show `t` moving in every scene that should step. A held scene's row is void, and is reported | B-1, C14 |
| `maze-run`'s first baseline | W1's rows are `maze-run`'s first baseline numbers. T14's fix round 2 (5305cc3, the `alongPath` allocation fix) is in at c0f86ba. No smoke run's numbers count | the story session's ruling on F-14 |
| `maze-run`'s jump frame (`markMs`), every preset, both modes | **reported on its own line**, beside the worst frame without it. It is the near detail's full refill after a 120 m jump, by design (the story session's M1), and is **never read as a regression** against any bound or any earlier run | the story session's ruling on F-14 |
| The run's first frame (jank-yard) | < 50 ms, cold and warm, three starts each | E7, C29 |
| High `base-noon`, `maze-husks`: calls, triangles | < 400 calls, < 1.5 M triangles | §7, PB3 |
| High `maze-nightfall`: calls, triangles | < 250 calls, < 1.5 M | stage 3's line |
| `maze-night90`, every preset: calls, triangles, worst frame | worst ≤ 50 ms; calls and triangles reported against `PRE_CULL` and Task 9's night-90 (Low 1.69 M, Medium 1.91 M, High 1.98 M; `task-9-report.md` line 720); Low's triangles against §7's 1.5 M reported as the cull's result | PB3, C4 |
| B8's second lever, the trigger | `maze-husks` High over 1.5 M triangles; or a `maze-night90` worst frame over 50 ms; or Low more than 1 ms a frame slower than Task 9 step 2's before (today's Husk), on any Husk scene that before has (I-11). `PRE_CULL` is the cull's own before, so it is reported and never triggers | PB3, C44, stage 5 plan line 1143, B8 step 7 |
| Low, every scene, against `TODAY`'s Low | ≤ +10 % | stage 1b's Low line, C21 |
| Low against Task 9 step 2's before | ≤ +1 ms a frame; over it is the trigger above | stage 5 plan line 1143, C44, I-11 |
| Start settle; `huskShape()` time; the worker's first paint of `huskstone`/`huskroot`; the first live light bake | reported; `huskShape()` over 50 ms → B6 step 5 | C23, C24, C43 |

- [ ] **Step 4: Check what the bench does not see,** in headed Chrome on a throwaway profile, frame counter on, each check under step 1's record and void rule (I-15). These are stage 1b Task 10's step 3 checks, with Husks added:
  - the step drill (`?shots=1&preset=high&step=1`): `ao`, `glow` and `undo` under 50 ms;
  - a resolution step, 100 % → 70 % mid-run, under 50 ms;
  - a whole dusk on High (`?dusk=1`): no `ENV` frame over 25 ms; `over50` 0;
  - Chrome's Performance panel over 60 s of a chase among Husks at High: the JS heap does not saw-tooth (C31 and C32's `markWhole`: name the allocator if it does);
  - the same 60 s chase, with High's Dynamic resolution and keep-smooth left on:
    - the render scale stays at 0.85 or above (§11);
    - no "Graphics: … turned down to keep the game smooth" notice shows (§6.5).
    - The report names the accessor it read the scale from.
- [ ] **Step 5: Hunks, only if carried.** If `huskShape()` is over 50 ms, write Task 10 step 3's `main.ts` hunk (build it in `warmWhenIdle` at the title) for the story session (PB-A4). If Task 10 already wrote it, cite it.
- [ ] **Step 6: Report.** Give the W1 table with the void rows marked, and each miss with its source's lever. Tell the controller to close the window. No commit.

### Task B7: Tune, one value a commit

**Files:** only the files of the levers taken, each with its test; `src/render/gfx/finish.ts` and `tests/render/gfx/finish.test.ts` for step 1; `src/render/husk.ts` only for B2's levers on a Husk miss (PB-A2).

**Interfaces:**
- Consumes B4's and W1's misses.
- Produces value commits, each named in the hand-off with its before, after and cost.
- Step 1 adds `export function seedPdNoise(gtao: GTAOPass, seed: number): void` (new) in `src/render/gfx/finish.ts`.

- [ ] **Step 1: The seeded noise (C30).** It comes first, so every later re-shoot repeats from load to load.
  - **Test first:** `test('seedPdNoise: one seed gives the same denoise noise on two passes, byte for byte')`. Build two `GTAOPass`es as `Finish` does, seed both with `SEED` (new constant, 1), and expect their `pdNoiseTexture.image.data` to be equal. Expect a third pass seeded with 2 to differ.
  - **Implement:** rebuild the 64 × 64 data in place with `new SimplexNoise({ random: mulberry32(seed) })` (`src/core/rng.ts:8`), the same formula as `GTAOPass._generateNoise`, then set `needsUpdate = true` (m18).
  - **Check (I-12):** the noise texture is pinned byte for byte by the test. The pictures are read by their means: `base-afternoon`'s and `corridor-afternoon`'s High crops from two page loads stay within 1/255 of each other and of before. High's frame does not repeat between loads anyway: the env bake differs in about 466k pixels (progress.md line 166).
  - **Commit:** `fix(gfx): the soft corner shadows' noise is seeded, so pictures repeat [finish.ts]`.
- [ ] **Step 2: Take the levers for each miss, in the order its source lists, one value a commit.**
  - **A night readability miss in the maze:** the stage 3 Task 16 hand-off's levers. If T16 is not in: `s3/task-14-carried.md` and `s3/task-15-carried.md`, and the levers in the stage 3 plan's Task 16, in their order.
  - **A base miss:** stage 2 Task 15's.
  - **A people miss:** none is a graphics lever. The people's set at 256 on Medium (C37) is the user's call: B7 offers it with its numbers, and never takes it (m19).
  - **A Husk miss:** B2's levers only, within B2's floor, as held `husk.ts` hunks (PB-A2). The Husk's own silhouette or rim (`HALO`, the cracks, the stone) is not a lever: escalate, as B2 step 6 says.
  - **A story-core miss:** the story session's levers (a) glow card, (b) vertex colour, (c) emissive last, offered as a patch, never committed (C41).
  - **A Low timing miss:** C32's items not yet done, in the listed order: `markWhole`'s allocation, the dead `stone`/`floor` paints, Low's dead POM cost. C44 (the root stops casting) is B8 step 7's alone (m19).
  - **A start miss:** C43's hunk.
- [ ] **Step 3: After each value commit,** re-shoot B4's whole game list on Low and High, plus the ending guard on Medium and High if the change touches grade, bloom, ACES, exposure or MORNING (C16), plus the story-core exhibits if it touches grade, fog or exposure (C41).
  - Any bound in B4's table that newly misses → back the value out with a new commit, and report.
- [ ] **Step 4: Stop conditions.**
  - Stop when every B4 and W1 row passes, or when every listed lever is spent: then report the table.
  - No value outside a hand-off's list is touched.
  - Timing is not read here: W2 reads it.
- [ ] **Step 5: Commits** are each `fix(<area>): <what reads better or costs less>: <NAME> <old> → <new> [<file>]`, the gate green at each.

### Task B8: A view cull for the herd (unconditional, on every preset, before W1; test-first, with a held `scene.ts` hunk), then the roots' shadow if triggered

**Why:** C2 and C4.
- Today's cull (166122d) drops a figure only when it is wholly under the floor (`bodyY + HUSK_H ≤ 0`), or past `cullReach` of the eye. At night that reach is about 96 m: the fog's reach over `VIEW_EDGE`, plus `SHADOW_REACH` and `FIGURE_R`.
- So at the night's max count every figure near the player is drawn in both passes, wherever the camera looks.
- **The ruling** (the controller on Q10, the story session agreeing): the cull runs unconditionally, on every preset, because night-90 on Low is 1.69 M triangles, over §7's 1.5 M, on the preset Auto gives weak machines.

**When:** cut from `gfx/real-world` at or after c0f86ba, where E1, E2 and E12 are in. It runs beside B3, B4 and B5b, and lands before W1 (the controller's ruling on N5), so W1 measures with it in. Its step 6 counts need B5b's `maze-night90`.

**The story session's binding requirements.** Each has its own test, written first (step 1):
- **BR1, the camera actually drawing.** The cull is against the camera that draws the frame: the player's eye after `placeEye`, and a cutscene's story camera after `placeCamera` (scene.ts:377), with that camera's own field of view and aspect.
- **BR2, the shadow margin.** A figure outside the cone whose shadow could fall into view, or whose light could reach it, is kept.
- **BR3, no allocation.** `tellEye`, the herd's eye handler and the sync make no object, array, closure or string a frame. The holder is made once.
- **BR4, H12 kept.** The herd's meshes stay `frustumCulled = false`. Their `visible` is never toggled, whatever the cull keeps. The cull is the herd's own, in its sync, never three's.
- **BR5, H15 kept.** The sync runs at render time from the root's `updateMatrixWorld`, before projection. `tellEye` runs before `finish.draw` (scene.ts:432–435). So a figure that comes into view, by a turn, a hard cut, a debug jump or a cutscene's first frame, is packed on that same render, shadow pass included. That is zero-frame lag, and story rule 1.

**Files:**
- Modify: `src/render/gfx/aware.ts` (`Aware.eye`, a new `GroundAhead`), `src/render/husk/herd.ts`.
- Test: `tests/render/husk/herd.test.ts`.
- Held: `src/render/scene.ts` (`tellEye` and the holder beside it), and its test in `tests/render/scene.test.ts`. The story session OKs them (PB-A4), and they land in their own commit after the OK.
- Second lever only: `src/render/husk/herd.ts` (the root mesh's `castShadow`). It changes what the story's shots show, so the hunk goes to `desktop-3a` first.

**Interfaces:**
- Produces, all new:
  - In `aware.ts`: `export interface GroundAhead { x: number; z: number; halfTan: number }`. The fields describe the camera drawing this frame:
    - `x` and `z` are its forward on the ground, of unit length, or `(0, 0)` when it looks within about 0.06° of straight up or down;
    - `halfTan` is the tangent of half its horizontal field of view, `tan(fov / 2) × aspect`.
  - `Aware.eye?(x: number, z: number, ahead?: Readonly<GroundAhead>): void`. Today's callers that pass two numbers (the look page, the shots tools) are unchanged, and a herd that hears no `ahead` culls by reach alone, as today.
  - In `herd.ts`:
    - `export const VIEW_MARGIN = SHADOW_REACH + FIGURE_R` (about 16.75 m), the shadow margin.
    - `export function inViewCone(dx: number, dz: number, ax: number, az: number, halfTan: number, margin: number): boolean` (pure). For a figure at (`dx`, `dz`) from the eye, with the unit ground forward (`ax`, `az`), it is true when any of these holds:
      - the figure is within `margin` of the eye;
      - it lies inside the cone of half-width `atan(halfTan)` about the forward;
      - its distance to the nearer of the cone's two edge rays is at most `margin`.
      - With `(ax, az) = (0, 0)` it is always true.
  - The herd's eye handler copies `ahead`'s three numbers into fields made at build, and keeps no reference to the caller's holder.
  - The sync adds the cone test after the floor and reach tests. Its loop and slot packing are unchanged.
  - `inViewCone` and the eye handler sit inside the herd's update-path markers (`// ---- the update path` … `// ---- end of the update path`, herd.ts:201–259), so the source scan covers them (m5).
  - **The pool's lights are unchanged** (the controller's ruling on B-3): `HuskPool.placeLights` (husk.ts:347–365, `nearestLitInto`) still chooses among all shown figures, culled or not. A Husk round a corner is culled, but its light washing the wall in view is the corner warning the story session's floor protects. B8 does not touch `husk.ts`.
- The held `scene.ts` hunk:
  - One `const ahead: GroundAhead = { x: 0, z: 0, halfTan: 1 }`, made once beside `tellEye`.
  - In `tellEye`, before the walk, the drawing camera's forward from its quaternion `q`: `fx = −2(q.x·q.z + q.w·q.y)`, `fz = −(1 − 2(q.x² + q.y²))`. The length on the ground is `l = hypot(fx, fz)`.
  - Then `ahead.x = l < 1e-3 ? 0 : fx / l`, `ahead.z = l < 1e-3 ? 0 : fz / l`, and `ahead.halfTan = Math.tan(degToRad(camera.fov / 2)) * camera.aspect`.
  - The walk calls `aware[i].eye?.(x, z, ahead)`.
  - **The fallback, if the story session declines `halfTan` when it sees the hunk (the controller's ruling on N4):**
    - The holder is `{ x, z }`, and `GroundAhead` has no `halfTan`.
    - The cone is fixed at `CULL_FOV` and `CULL_ASPECT` (90° at 16:9, so `halfTan = tan(45°) × 16/9`), and C48 stays deferred for the cone too.
    - BR1's tests then check the story camera's forward only, and the fov sweep runs at 16:9 only.
  - scene.ts has one `camera`, which `placeEye` and `placeCamera` both place (scene.ts:362, 377), so reading it is reading the camera that draws. Its quaternion is its world rotation, because it has no parent; the test pins that.
- Consumes: `cullReach`, `CULL_FOV`, `SHADOW_REACH`, `FIGURE_R`, `HUSK_H` and `CORE_RANGE` (husk.ts:14).

- [ ] **Step 1: Write the failing tests,** one at least for each binding requirement, in `tests/render/husk/herd.test.ts`:

```ts
describe('the view cull (Part B): a figure outside the drawing camera\'s cone, past its shadow margin, is not packed', () => {
  test('inViewCone keeps what is ahead and what is near; drops what is behind and far; no ground forward culls nothing', () => {
    const m = VIEW_MARGIN, t = Math.tan(Math.PI / 4) * (16 / 9);
    expect(inViewCone(0, -30, 0, -1, t, m)).toBe(true);           // ahead
    expect(inViewCone(0, 30, 0, -1, t, m)).toBe(false);           // behind, far
    expect(inViewCone(0, 30, 0, 0, t, m)).toBe(true);             // no ground forward
  });
  test('BR2: the shadow margin: behind within it, or past an edge ray by less than it, is kept', () => {
    const m = VIEW_MARGIN, t = Math.tan(Math.PI / 4) * (16 / 9), e = Math.atan(t), d = 40;
    expect(inViewCone(0, m - 0.01, 0, -1, t, m)).toBe(true);
    expect(inViewCone(0, m + 0.01, 0, -1, t, m)).toBe(false);
    const out = (k: number): [number, number] => [d * Math.sin(e) + k * Math.cos(e), -d * Math.cos(e) + k * Math.sin(e)];
    expect(inViewCone(...out(m - 0.01), 0, -1, t, m)).toBe(true);
    expect(inViewCone(...out(m + 0.01), 0, -1, t, m)).toBe(false);
  });
  test('BR2: the margin covers the core light, so a culled figure cannot light anything in view', () => {
    expect(SHADOW_REACH).toBeGreaterThanOrEqual(CORE_RANGE); // so VIEW_MARGIN ≥ CORE_RANGE + FIGURE_R
  });
  test('BR1: the cone holds for every camera the game draws with: any point of a Husk on screen, past the margin, is in it', () => {
    // For the player's VIEW_FOV and every story fov up to CULL_FOV (the literal-fov scan at herd.test.ts:429), at
    // aspects 1, 16/9, 2.4 and 32/9, every pitch from −89° to 89° in 1° steps, and a 33 × 33 grid of screen points,
    // from the eye's 1.7 m and from every story camera's height: each eye.up in SCENES (src/story/scenes/index.ts:14),
    // read by the test, so a new high or low shot widens the sweep (m6):
    // each ray, met with the heights 0, HUSK_H / 2 and HUSK_H, gives a ground point (ahead of the eye, within cullReach
    // of the night's fog). Every such point whose ground distance is over VIEW_MARGIN passes inViewCone with that
    // camera's ground forward and its own halfTan.
    expect(misses).toEqual([]);
  });
  test('a herd that hears no ahead culls by reach alone, as today', () => {
    eye(0, 0); sync();
    expect(stone(herd).count).toBe(2); // figures at (0, −30) and (0, 30)
  });
  test('a herd told the ground forward packs only the figures in the cone or its margin, in order', () => {
    eye(0, 0, { x: 0, z: -1, halfTan: 16 / 9 }); sync();
    expect(stone(herd).count).toBe(1);
    expect(slotXZ(herd, 0)).toEqual([0, -30]);
  });
  test('BR3: the holder is copied, not kept: changing it after eye() changes nothing until the next eye()', () => {
    eye(0, 0, holder /* { x: 0, z: −1, halfTan: 16 / 9 } */); holder.z = 1; sync();
    expect(slotXZ(herd, 0)).toEqual([0, -30]);
  });
  test('BR4: H12 kept: every herd mesh stays frustumCulled false and visible, with the cull keeping some, none or all', () => {
    for (const facing of [{ x: 0, z: -1 }, { x: 0, z: 1 }, { x: 1, z: 0 }]) {
      eye(0, 0, { ...facing, halfTan: 16 / 9 }); root.updateMatrixWorld();
      for (const mesh of meshes(herd)) { expect(mesh.frustumCulled).toBe(false); expect(mesh.visible).toBe(true); }
    }
  });
  test('BR5: H15 kept: the facing turned, then the render, and the figure now ahead is packed on that render', () => {
    eye(0, 0, { x: 0, z: -1, halfTan: 16 / 9 }); root.updateMatrixWorld(); // the render's walk
    expect(slotXZ(herd, 0)).toEqual([0, -30]);
    eye(0, 0, { x: 0, z: 1, halfTan: 16 / 9 }); root.updateMatrixWorld(); // no explicit sync between
    expect(slotXZ(herd, 0)).toEqual([0, 30]);
  });
});
```

  **BR3's allocation check** extends the existing source scan, `sync and everything it calls make no array, object, closure or string` (herd.test.ts:514–534), rather than counting allocations at run time, which node cannot do (m5):
  - its list of names the update path must contain gains `'inViewCone('`, and the eye handler's name;
  - its forbidden patterns stay as they are, so the cone test and the copy into the build-time fields make no object.

  And in `tests/render/scene.test.ts`, for the held hunk, through the real `draw()`, on the file's own `rig(presetValues('high', DESKTOP))` kit, with a real `HuskHerd` in `kit.scene` as the stage 5 Task 9 test there does (scene.test.ts:1229–1248; I-10):

```ts
test('BR1: the herd hears the ground forward and half-width of the camera that draws: the player\'s eye, then a story camera', () => {
  kit.placeEye({ x: 0, z: 0, yaw: θ, pitch: 0.3 }, 0, 0, 1.7); kit.draw();
  expect([heard.x, heard.z]).toEqual([close(Math.sin(θ)), close(-Math.cos(θ))]); // rotation order YXZ (scene.ts:320)
  expect(heard.halfTan).toBeCloseTo(Math.tan(degToRad(VIEW_FOV / 2)) * aspect, 6);
  kit.placeCamera(storyCam /* at the burn: looking the other way, fov 90 */); kit.draw();
  expect([heard.x, heard.z]).toEqual(groundForwardOf(storyCam));       // the story camera's, not the player's yaw
  expect(heard.halfTan).toBeCloseTo(Math.tan(degToRad(90 / 2)) * aspect, 6);
});
test('BR3: one holder, made once: the ahead the herd hears is the same object on every draw', () => {
  kit.draw(); const first = heardRef; kit.draw();
  expect(heardRef).toBe(first);
});
test('BR5: a hard cut to a story camera facing a Husk: that draw\'s render packs it', () => {
  const { kit } = rig(presetValues('high', DESKTOP)); applySky(NIGHT, kit.lights, kit.scene);
  const figs: HerdFigure[] = [{ shown: true, x: 0, z: VIEW_MARGIN + 10, yaw: 0, bodyY: 0, armL: 0, armR: 0, core: 0.5, clock: 0 }];
  const herd = new HuskHerd(4, () => figs); kit.scene.add(herd.root);
  kit.placeEye({ x: 0, z: 0, yaw: 0, pitch: 0 }, 0, 0, 1.7); kit.draw(); kit.scene.updateMatrixWorld();
  expect(herd.count).toBe(0); // behind the player's eye, past the margin
  kit.placeCamera({ x: 0, y: 1.7, z: 0, lookX: 0, lookY: 1.7, lookZ: 1, fov: 60 }); kit.draw(); kit.scene.updateMatrixWorld();
  expect(herd.count).toBe(1); // the cut's own draw: no frame late
  kit.scene.remove(herd.root); herd.dispose(); kit.dispose();
});
test('the camera looking straight down gives no ground forward: the herd culls by reach alone', () => {
  kit.placeEye({ x: 0, z: 0, yaw: 0, pitch: -Math.PI / 2 }, 0, 0, 1.7); kit.draw();
  expect([heard.x, heard.z]).toEqual([0, 0]);
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/husk/herd.test.ts -t "view cull|update path"`. Expected: FAIL (`inViewCone`, `VIEW_MARGIN` and `GroundAhead` are not exported, and the scan finds no `inViewCone(` on the update path).
- [ ] **Step 3: Implement** `GroundAhead`, `Aware.eye`'s third argument, `VIEW_MARGIN`, `inViewCone`, and the herd's use of them.
  - Run the herd tests (PASS) and the gate.
  - The herd side does nothing until a caller passes `ahead`, so it lands on its own: commit `perf(husk): the herd can cull by the drawing camera's cone, widened by the shadow margin [herd.ts, aware.ts]`.
- [ ] **Step 4: The held-hunk stop.** Write the `scene.ts` hunk and its four `scene.test.ts` tests into `task-b8-hunk-scene.diff`.
  - The tests fail on the lane without the hunk: run `npx vitest run tests/render/scene.test.ts -t "BR1|BR3|BR5|straight down"` and expect FAIL.
  - Send it to `desktop-3a` for its OK. **Mark the step blocked** with the reason "`scene.ts` is the story session's: the `tellEye` hunk waits for its OK", and carry on with step 5's tooling and step 6's counts, which need no hunk.
  - On the OK, apply the hunk byte-equal to what was OK'd, run the tests (PASS) and the gate, and commit it alone: `feat(scene): the eye also tells which way the drawing camera faces on the ground, and how wide it sees, for the herd's view cull [scene.ts]`.
- [ ] **Step 5: Pictures**, on Low and High, to show the cull takes nothing that should be seen:
  - views: `husk-night-10`, `husk-night-20`, `husk-burns`, `ember-gate`, `ember-burrow`, `people-scream`, `story-dark-night`, and the look page's `threehusk`;
  - each crop's mean must stay within 1/255 of before the hunk (m8: B7's seed lands after B8, so there is no byte rule here);
  - a story shot at 90° (the burn) at the bench's 16:9 and at 21:9 (`--size 2205,945`), each with its Husks drawn. The cone is the drawing camera's own, so a 21:9 corner Husk must be there. If the reach cull's 16:9 bound (C48) drops one past 33.7 m, report it as C48's case, not this cull's.
- [ ] **Step 6: The counts** on B5b's smoke run (not a timing run): `maze-night90`'s calls and triangles on Low, Medium and High, before and after the hunk.
  - The colour pass and the shadow pass count only packed figures. The lights still choose among all shown figures (B-3). Record how many of the 90 are packed (B5b's `packed`), and Low's triangles against §7's 1.5 M.
  - W1 times the cull against `PRE_CULL`. The laptop reading (B11) is asked for once B5b and B8 merge; it tells what the cull buys on a weak GPU, and never gates (PB8).
- [ ] **Step 7: The second lever, only if W1 triggers it** (PB3, PB8). This step owns C44; B7 points here (m19).
  - **The trigger (B6's table):** `maze-husks` on High over 1.5 M triangles; or a `maze-night90` worst frame over 50 ms; or Low more than 1 ms a frame slower than Task 9 step 2's before (today's Husk), on a Husk scene that before has (the controller's ruling on I-11; C44; stage 5 plan line 1143). `PRE_CULL` is the cull's own before: it is reported, and never triggers.
  - **The laptop reading triggers nothing here** (the controller's ruling on I-16). It is owed and never gating. If it comes in with Low `maze-night90` under 30 fps, or with a frame over 50 ms, B12's hand-off carries a note naming this lever and its cost, for the user's call.
  - The lever: **the root stops casting** on every preset (C44). That is −1 shadow call, and −3,338 shadow triangles a packed Husk. It is a ruling with its cost (the roots' shadow goes), as Task 10 step 4 wrote it.
  - Write the test first: `test('the root casts no shadow: the herd draws 4 colour and 1 shadow call')`, with `drawCost`. Send the hunk to `desktop-3a`, then commit `perf(husk): the roots cast no shadow [herd.ts]`. W2 times it.
- [ ] **Step 8: Stop.** If both levers are in and a trigger row still misses, stop with the counts. H8 forbids a LOD and PB8 forbids narrowing the margin, so there is no third lever. It is the user's call, with W2's numbers, and the laptop's if they are in.

### Task B9: The probe draws the herd (its own lane, a second `PROBE_LOOK` bump, calibrated in W2)

**Why:** C1. Auto should price the Husk herd the game will pay for. The story session accepted it "with R6-9's work" (s5 ledger line 178).
- The stage 5 plan's rule (line 1183, and Global Constraints): a probe change bumps `PROBE_LOOK` in `probe.ts` in the same commit, so players on Auto see the graphics test once more. Auto's choices are then re-checked on the test devices (owed, B11).
- R6-9's work is r69card (gate 3, `sdd/2026-11-27-graphics-stage2-base/task-r69card-brief.md`): a card layer and one blended sheet in the probe's scene, then a calibration (≥ 5 alternating pairs, Medium's median in 1.0–1.3×). It edits the same file and bumps `PROBE_LOOK` once.

**Sequencing (the controller's ruling on N6: the fallback stands):**
- r69card is mid-calibration, and has been told not to add the herd. It lands as briefed, with its own bump and its own calibration.
- B9 runs on its own lane, `lane/gfx5-b9`, cut from `gfx/real-world` once r69card is merged. It makes the **second** `PROBE_LOOK` bump.
- Its calibration rides in W2 (B10 step 2), not in a window of its own. The one-window plan (WP) is declined.
- Stage 3 Task 13 (Auto's test corridor) folds into this lane only if it touches `probe.ts` at the same time. Otherwise it keeps its own lane and bump.
- **Two bumps cost no player a second test.** Nothing is released, so no player's stored record carries r69card's `PROBE_LOOK`. Every player who starts after the release sees the test once.

**Files:**
- Modify: `src/render/gfx/probe.ts`: `buildProbeScene` (probe.ts:265), the staged first frames, the probe's dispose, and `PROBE_LOOK` (probe.ts:34).
- Test: `tests/render/gfx/probe.test.ts`.

**Interfaces:**
- Produces, all new:
  - `export const PROBE_HUSKS = 6`, the bench's count (`HUSKS`), a night's handful.
  - `export const PROBE_FIGURES: readonly HerdFigure[]`: six standing figures on the probe corridor's floor, 4 to 24 m from its camera, inside its view, each facing it. Each has `shown` true, `bodyY` 0, `core` 1, `armL` and `armR` 0, and a `clock` of 0, 1.1, 2.2, 3.3, 4.4 and 5.5 s, so the pulses differ.
- `buildProbeScene(aspect, cardOf)` (its signature on r69card's base, m20) adds `new HuskHerd(PROBE_HUSKS, () => PROBE_FIGURES)` to the corridor's view, under these rules:
  - **The probe's own rules (the r69card brief):** the herd is staged like stage 2 Task 12b's meshes (`stageFirstFrames`, "start counting once every staged mesh is shown"), allocates nothing per frame, and is culled off and disposed with the probe's scene (`HuskHerd.dispose`).
  - **The cull:** the probe tells the herd no eye, so it culls nothing, and every figure stands above the floor, so all six are packed.
  - **The sets:** until they paint, the herd uses the stand-ins, as every material does. The report says whether the sets were painted when the probe ran.
- `PROBE_LOOK` becomes the value on the lane's base, plus 1. The base already has r69card's bump, so this is the second.

- [ ] **Step 1: Write the failing tests** in `tests/render/gfx/probe.test.ts`:
  - `test('the probe scene draws the herd: 4 colour and 2 shadow calls, PROBE_HUSKS × 7688 colour triangles')`, using `drawCost` from `tests/render/drawCost.ts`;
  - `test('the probe herd is staged with the first frames, and disposing the probe frees it')`;
  - `test('the probe herd packs all PROBE_HUSKS figures: no eye, all above the floor')`;
  - **the bump's pin:** update the existing `autostamp` test's `expect(PROBE_LOOK).toBe(<base value>)` (probe.test.ts, about line 1570; `toBe(1)` at c0f86ba, r69card's value on the lane's base) to the base value + 1, rather than add a second pin (m20);
  - and, unless a test already pins it (grep `PROBE_LOOK` under `tests/render/gfx/`): `test('a record from an older PROBE_LOOK re-tests Auto once, and leaves a chosen preset or Custom as it is')` (Review Focus 4).
- [ ] **Step 2: Run them.** `npx vitest run tests/render/gfx/probe.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement,** then run the tests (PASS) and the gate.
- [ ] **Step 4: Commit** `feat(gfx): the first-start test draws six Husks, so Auto prices the herd [probe.ts]`.
  - If stage 3 Task 13 folds in (it touches `probe.ts` at the same time, N6), the bump is in whichever of the lane's probe commits comes first, and the tests pin one bump for the lane.
- [ ] **Step 5: Calibrate in W2** (B10 step 2 runs it, in the controller's quiet chip), as the r69card brief's step 4 says:
  - R6-9: one statistic (`frameMs`, the mean with a tenth off each end) on both sides, ≥ 5 alternating pairs, every pair at load < 8, raw samples saved, and native ARM64 checked by `vmmap` for every Chrome process.
  - **Done when** Medium's median ratio is in 1.0–1.3×. Report High's, with the vsync caveat.
  - Also report Auto's pick on this M5 before and after (first start, three times), the test's total time, and its share for the herd (the chip timer round `Finish.draw`, as the brief says).
  - If the herd pushes the test past its time budget, or Medium out of band, and the card layer and sheet cannot bring it back: stop and report. The alternative, raising Medium's price in the verdict's budgets, is a ruling for the controller and the story session (the brief's step 5).

### Task B10: Window W2, the final timing, the floor and the drills (quiet chip)

**Files:** none in the repo.
- Report: `sdd/2026-11-28-graphics-stage5-husks/part-b-w2-report.md`.
- Raw logs: `$SCRATCH/bench/s5-w2/`.

- [ ] **Step 1: Repeat W1's steps 1–3** on the gfx head with B7, B8 and B9 in. Every W1 bound holds. `maze-run`'s jump frame is again its own line, beside the worst without it, and is never read as a regression (B6's table). Also: every row that a lever touched is no worse than W1 by more than 1 ms a frame, or by more than 5 % (whichever is larger), unless the lever was a cost lever.
- [ ] **Step 2: R6-9, with B9's herd in the probe** (N6: B9's calibration rides here). It is run with B9 step 5's reports. One run covers:
  - B9's herd in the probe, the second `PROBE_LOOK` bump;
  - any B7 cost lever;
  - B8's view cull, which lowers the game side's `maze-night90` and `maze-husks` and can push the ratio up.

  The game side adds B5a's `maze-husks` to the bench's three views, so the herd's price in the test is set against its cost in play.
  - Run it as R6-9 is written: one statistic (`frameMs`, the mean with a tenth off each end) on both sides, ≥ 5 alternating pairs, every pair at load < 8, raw samples saved. Use the tools stage 2 Task 13 and r69card used (their reports name them).
  - **Done when** Medium's median ratio is 1.0–1.3×. Report High's, with the vsync caution.
  - Record whether an idle M5 makes Auto pick High (C42).
- [ ] **Step 3: Low on the floor, on the M5:**
  - with `?preset=low`, Low's Husk pictures show 256 px stone, flat relief, lit cracks with no wrap, and the halo for bloom; the core's disc is green, with the halo's hole round it (H6);
  - Low's W2 rows are within W1's +1 ms and `TODAY`'s Low +10 %.
- [ ] **Step 4: The drills** (Review Focus 5), each in a throwaway profile, each under W1 step 1's record and void rule: the load before and after, the Chrome count, and ARM64 by `vmmap` (I-15). A drill whose run touches load ≥ 8 is void, and is run again in the window.
  - **The software renderer:** headless Chrome with `--use-angle=swiftshader`, as stage 0 did (stage 0 plan line 574). Expected: `SOFTWARE_NOTICE` on the title, Auto at Low, and a night view with Husks drawn.
    - It is heavy CPU: run it inside W2, after the timing rows, never beside another lane's timing.
  - **The lost context:** `?drill=lose-context` (main.ts:364, `src/dev/drill.ts`) on a run jumped to night with the bench's 6 Husks risen. Expected:
    - "Graphics restarting…", then a restore at one preset lower with its message (§6.6);
    - the Husks drawn after the restore in their sets;
    - no frame over 50 ms after the restore settles (a gap here is C27's M8: write it up for the story session, as a held `Game.ts` hunk under PB-A4 if the fix is there);
    - a second run, after the first is disposed, draws its Husks.
  - **The crash on start:** simulate it as stage 0's drill did. Expected: the next start is a preset lower.
- [ ] **Step 5: Report** the W2 table, the R6-9 pairs, the drills and the void rows. Tell the controller to close the window. No commit.

### Task B11: The device rows (owed, never gating) and the no-cost emulation

**Files:** Modify `docs/superpowers/plans/2026-11-27-graphics-device-checklist.md`.

- [ ] **Step 1: Emulate at no cost,** outside the windows, with tools that exist. The size and pixel ratio change; the preset is passed by hand. This is not a device result: it checks only that the frame composes and reads at a phone's and an iPad's size.

```bash
node scripts/shots.mjs --out "$SCRATCH/shots/s5-b11-phone" --presets low --size 896,414 --dpr 2 --port <P> \
  --only corridor-night,corridor-night-lantern,husk-night-10,base-night,page-night-5
node scripts/shots.mjs --out "$SCRATCH/shots/s5-b11-ipad" --presets low,medium --size 1180,820 --dpr 2 --port <P> \
  --only corridor-night,corridor-night-lantern,husk-night-10,base-night,page-night-5
```

  `shots.mjs` sets `mobile: false` and has no touch flag, so Auto's pick and the touch controls cannot be emulated without new tooling. They stay owed.
- [ ] **Step 2: Add the rows** under "Fill in the table", one column per device, each marked **owed, not gating**:
  - on Low a Husk rises, chases and sinks with no hitch;
  - the core's disc is green (C4); the core reads at 30 m with no lantern; the cracks and roots read at 3 m with the lantern lit;
  - the night's first Husk causes no freeze on the laptop's Direct3D (time it);
  - **the weak-GPU reading at the night's max count (C3, PB8), the Windows laptop only** (not the phone or iPad):
    - Serve the dev build over the network (`npm run dev:lan`; the bench page is dev-only).
    - On the laptop, open `http://<the Mac's address>:<port>/?bench=1&preset=low` in an incognito window.
    - Wait for the bench's lines on the page (B5b's `benchLines`; about two minutes). Write down, or photograph, the `maze-night90`, `maze-husks` and `maze-nightfall` lines.
    - Do it again with `preset=` set to the preset Auto picked there, if that is not Low.
    - Write the date and the build's commit beside the reading, before or after B8's `scene.ts` hunk, so it can be read against the cull.
    - **When:** asked for as soon as B5b and B8 merge, not after W2 (I-16). The row is written into the checklist then, and the reading fills it whenever it comes.
    - It never gates, and triggers nothing inside Part B (PB8). If Low `maze-night90` is under 30 fps, or has a frame over 50 ms, B12's hand-off carries a note naming the lever (the roots no longer cast, C44) and its cost, for the user's call.
  - **after B9's `PROBE_LOOK` bump (the second, after r69card's):** on the laptop and the iPad, the first start shows the graphics test once more (and only once), and Auto's pick holds in play (R6-8; the stage 5 plan line 1183's "Auto's choices are re-checked on the test devices");
  - Low's 30 fps floor at the base, at dusk and at night (C20, C21);
  - Auto's pick holds in play (R6-8); no freeze while "Testing your graphics…" shows (C42);
  - the iPad's masked alpha clear (C42);
  - the moonrise (C26);
  - the rim on Low (C47);
  - Medium's texture memory (C37);
  - the High row's long frame on a built page (C36);
  - the first live light bake (C23).
  - Each row names the lever that answers it if it fails.
- [ ] **Step 3: Commit** `docs: the device rows for the night pass, owed and not gating`. The laptop row may go in its own earlier commit, once B5b and B8 merge (I-16).

### Task B12: The whole-upgrade hand-off, the how-to and the leak scan

**Files:**
- Create: `docs/superpowers/plans/<date written>-graphics-upgrade-handoff.md`.
- Modify: `docs/superpowers/plans/2026-11-27-graphics-new-look-howto.md`.

- [ ] **Step 1: Fix the how-to.**
  - Item 10's core-green rule ("Rules you must hold", line 33) now reads: the herd's core is at `CORE_I` 1.3 (`src/render/husk/pure/glow.ts`), and the story core is `CORE_CRYSTAL` 0x6e9558 at emissive 0.9, roughness 0.35, both judged by C4's disc rule (C39).
  - Add Task 10's four lines, if Part A did not (stage 5 plan lines 1158–1162).
  - Add one line, with its line of code: "a cull that needs which way the eye faces hears it through `Aware.eye`'s ground forward, a holder `scene.ts` makes once; a thing that keeps it copies the two numbers."
- [ ] **Step 2: Write the hand-off,** in the stage 4 hand-off's format:
  - **What landed,** stage by stage.
  - **Every ruling and lever taken,** with its cost if wrong: H1–H16, PB1–PB8, PB-A1–PB-A6, the story session's floor and binding requirements (B2, B8), and C4 as applied.
  - **Measured:**
    - the Global Constraints' ledger against W2;
    - B4's readability table;
    - B1's Husk table;
    - the W1 → W2 deltas;
    - R6-9.
  - **Carried:** every C-row of this plan not closed, each with its owner, and the device rows owed.
  - **The laptop's note** (PB8, I-16): if its reading is in and Low `maze-night90` is under 30 fps, or has a frame over 50 ms, and B8's second lever was not taken, the note names that lever (the roots no longer cast, C44), its cost (the roots' shadow goes) and the reading. If the reading is not in, the row is carried as owed.
  - **The questions below,** as the controller answered them.
- [ ] **Step 3: The leak scan,** the controller's, as in the stage 5 plan's Task 10 step 6:
  - Run `git log -p --format='COMMIT %h %s%n%b' <stage 5 base>..HEAD`.
  - Grep it for home paths (from `$HOME`), home-relative paths, the system's temp folders, the username (from `whoami`), and scratch-folder paths.
  - The patterns are the controller's, and are not written into this plan, so that the plan never matches its own scan.
  - Expected: no output.
  - Any hit is reported, and the commit that holds it is fixed before any merge. A history rewrite that a fix needs is written down for review, not run.
- [ ] **Step 4: The gate,** then commit `docs: the graphics upgrade hand-off (stage 5 Part B)`.

## Not in Part B

- **Part C:** the shaft, the cutscene sets and their close-ups, the ending's slope and the lantern's restyle (§5.8; stage 4 hand-off lines 219–222). It is its own plan, which the controller writes after Part A's Task 10 hand-off.
- Any edit to `storyProps.ts` or `props.ts`: they are never edited by a graphics lane.
- The burn's flare, the burn scene's camera, and any change to when or where a Husk rises, moves, catches or sinks.
- The core lights' count (PB-A3 allows decay, range and `CORE_LIGHT` downward only), `CORE_LIGHT` above 3.0, `scene.ts`'s lantern and `CONFIG.LANTERN_RANGE`.
- The Husk's own silhouette, rim, halo, cracks or stone, and B1's −15 % bound: a call made with the user present, never a hunk (B2).
- A LOD of any kind (H8), burrow debris (H10), a second Husk kind.
- Building AO on indirect light only, unless PB5's condition is met.
- Device gating of any kind.

## Questions

### Answered (2026-11-28, the controller and the story session; stage 5 ledger, after line 195)

| # | Asked | Answer | Where it lives now |
|---|---|---|---|
| 1 | §5.8's stage 5 restyle | Part C, its own plan, written after Part A's Task 10 hand-off. The story session decides who builds what; `storyProps.ts` and `props.ts` are never edited by a graphics lane. | Is not, Not in Part B, C38 |
| 2 | B1's baseline | `PRE` = 6a79c1b; `A9` and `A14` are information. | Baselines, B1 |
| 3 | The wall-reach levers | Decay, then range, then `CORE_LIGHT` downward only; the count fixed; each a held hunk. The story session added the floor: the 10 m wash passes the green rule. PB-A5 approved. | PB-A3, PB-A5, B1 step 3, B2 |
| 4 | One W1 for four plans | Yes, if they have not run; any that ran stand. | PB2, B6 step 2 |
| 5 | The shut gate | Information, the 0.91–0.95 band; outside it goes to the story session. | C8, B4's table |
| 6 | The R8-7 driver | The controller holds it; a cross-check only. | B4's table |
| 7 | jank-yard | Not a blocker; it merges in the batch. | E7, C29 |
| 8 | The index chunk | The controller's mini-lane at the batch merge, if over 900 kB. It landed at 6be3c36, along `src/people` (642 kB). | E12, C33 |
| 9 | Does `maze-run` step the run? | Read it from F-14's diff. It does not; see N1 and B-1. | B5a |
| 10 | Is night-90 a busiest view? | The view cull is unconditional, on every preset; further levers only if triggered; night-90 stays a stress row. | PB3, PB8, B8, the run order |
| 11 | Ultra in timing | Report only. | B4, B6 |
| 12 | The AO-off reading | No query and no `main.ts` hunk. The stored Custom setting was ruled first, then replaced by `stepView` (N2). | PB5, B4 step 3 |
| N1 | Does `maze-run` step the run? | It does not. **Re-ruled in revision 4 (B-1):** the lock is not the cause (touch mode; `startRun` already calls `requestLock`). B5a step 1 logs the pause reason, and the fix follows the cause: most likely a `bench.ts` hunk marking `trailer` and `night1` seen. A held `runControl.ts` hunk only if the log names the run's control. | B5a |
| N2 | The stored Custom is overwritten on the shots page | A `shots.ts`-only `stepView` (`?stepAt=`) runs the drill's AO toggle at the corridor view. It replaces the Custom route. | B4 step 3, PB5 |
| N3 | The wash's floor | Binding (the story session). **Hue:** the Husk-minus-twin difference in the 10 m `wall` crop, lantern off, reaches G ≥ 1.10 R and G ≥ 1.20 B, on `PRE`, `A14` and `AFTER`. **Strength:** its mean luma stays ≥ 50 % of `PRE`'s, and is visible in the crop pair; if 50 % binds, B2 stops with numbers and pictures. **How:** the twin is shot in the same page load, on Low and High, so High's env-bake noise cancels. The raw crop is information. | PB-A3, B1 step 3b, B2, B3 |
| N4 | `halfTan` in the `scene.ts` holder | Yes: `{ x, z, halfTan }`. It closes C48 for the cone. The story session sees it with the hunk; if it declines it there, the fallback stands (a fixed 90° at 16:9, C48 deferred). | B8, C48 |
| N5 | B8 before W1 | Yes. If the `scene.ts` OK is slow, W1 runs without the cull and says so, and W2 reads the cull's gain. | the run order, B6, B8 |
| N6 | One probe lane | No, the fallback stands. r69card is mid-calibration and adds no herd. B9 has its own lane and a second `PROBE_LOOK` bump, and is calibrated in W2; WP is declined. Stage 3 Task 13 folds in only if it touches `probe.ts` at the same time. Nothing is released, so the second bump makes no player sit the test twice. | B9, B10 step 2, PB2 |
| N7 | B5 before Task 10 | Yes. **Re-worded in revision 4 (B-1):** B5a goes ahead of Task 10 step 1 as soon as its step 1 finds the cause and a `bench.ts` hunk fixes it, as a small lane with its hunks to the story session. If the log names `runControl` instead, it waits on that hunk's OK like any other lane, and Task 10 step 1 does not wait. The rest is B5b. | B5a, B5b, the run order |
