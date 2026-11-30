# Graphics upgrade: hand-off (stages 0 to 5, with stage 5 Part C)

The real-world graphics upgrade puts the whole game in look C, the look the owner approved: the base, the maze, the people, the Husks, the shaft, the story's props and the ending, on four presets that Auto picks from a first-start test. The design is `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md`. This file is the whole-upgrade hand-off of stage 5 Part B's Task B12. Part C's hand-off is a section of it, as the story session asked (Part C's Q10: one document).

- **This is a draft.** Written at f1ca4fe; C9 merged after, at d529b77. The windows W-LK, W-C2 and W2 had not run.
  - **W-LK and W-C2 have since run, and their numbers are in.** W-LK passed and the `huskLights` wiring merged (gfx 8758907, design febfeb0); W-C2 is done (63 rows, 0 void).
  - Every number a window still owes is a marked placeholder: `[W2]`, and `[B11]` for the device rows. The list is at the end, with what fills each.
  - **W-C3 has since run, and its numbers are in** (the Shadows menu row on the fix, the guide trail, the trodden grass and the walking Husk). "Since the draft: lanes after B12" lists the five lanes that landed after this was written.
  - Nothing here estimates a number. Where a later ruling moved a plan, the ruling is followed, and the differences are listed at the end.
- **Where it is:** `gfx/real-world`. The story session merges it into `design/the-living-maze`, last as 60b26f8 (gfx at 7893547). Nothing is on `main`, and nothing is pushed.
- **Gate:** at f1ca4fe, 4481 passed and 1 skipped, index 679.40 kB; at d529b77, 4489 passed and 1 skipped, index 682.84 kB. No chunk is over 1000 kB.
- **Sources.** The working ledgers were local and aren't in the repo; commits named here carry the record.
  - Where a fact lives only in a ledger or a window's report, this file states it: the tables below for B1, B4, W1 and task C8 are the record of those pictures and timings.
  - Plans sit next to this file and are cited by file and section heading. Frame-time targets and stage 1b's timings are in `2026-11-27-graphics-stage1b-numbers.md`.
- **People are named by role:** the story session (which owns the story's files and rules on what the story needs), the graphics controller, and the owner.

## Terms used here

**Windows:** a window is a stretch of time when the M5 (the Mac every bound is read on) is kept quiet for timing or pictures, with every other session's Chrome paused. From here they ran W-LK, then W-C2, W-C3 and W2's heap chase (351e8ee); the rest of W2 is still owed.
- **W1:** Part B's baseline timing window (Task B6), at a72f955. Done.
- **W2:** Part B's final timing window, with the probe's calibration and the drills (Task B10). Its heap chase ran at 351e8ee, two runs; the timing, the calibration and the drills are owed.
- **W-LK:** timing, drills and a few pictures of Low's three Husk pool lights (`huskLights`) in the real game, before the story session's wiring merged. Done: passed, and the wiring merged (gfx 8758907).
- **W-C1:** Part C's first pictures window: the befores on `C0` and each task's step 1 pictures. Done.
- **W-C2a:** a pictures-only window for the trap's fire, the look page and the ending's slope. Done.
- **W-C2:** Part C's timing window (task C9 steps 3–6). Done: 63 rows, 0 void.
- **W-C3:** the guide's, trodden grass's and the walking Husk's timings and pictures, plus the Shadows menu row repeated on the shadowswitch fix (faf8cff). Ran: 52 runs, 1 void (re-run). Its numbers are in "Where later rulings moved the plans" (the Shadows row) and "Since the draft: lanes after B12".

**Baselines,** from the Part B and Part C plans' "Baselines named in this plan":
- **`TODAY`** = 73c14cd, the renderer before the upgrade. Its night numbers are stage 1b Task 8's (R8-1), read from that record and not shot again.
- **`PRE`** = 6a79c1b, the gfx head before the batch that merged Part A's Task 9 and stage 3's Task 14: today's Husk on today's wall.
- **`AFTER`:** the batch merge c0f86ba; for the floor, the head once B3's twin had merged. B1 shot it at 578d1db.
- **`A9`** = 735b6aa (new Husk, old wall) and **`A14`** = 5305cc3 (old Husk, new wall): information columns beside `PRE`.
- **`PRE_CULL`** = 9b6e428, the gfx commit just before B8's view cull merged: Task 10's before.
- **`C0`** = 2074805, the gfx head at Part C's entry (the Part C plan's "52b7d6f or later"): every Part C before.

**Numbering:**
- **Tasks:** Part A's are Task 1 to Task 10 (`2026-11-28-graphics-stage5-husks.md`); Part B's are B1 to B12 (B7 is the tuning, one value a commit); Part C's are C1 to C10, written "task C8" outside Part C's section. Each is a "Task" heading of its plan.
- **C-rows:** C1 to C49 are Part B's carried concerns (Part B plan, "Carried into Part B"), numbered apart from Part C's tasks. **P-rows** (P16) are Part C's carried items (Part C plan, "Carried into Part C").
- **E-rows:** each plan's entry conditions. E8 here is Part C's: Part B's B7, B9 and W2 merged before W-C1's befores. W-C1 in fact ran after B7 and B9 only (see the end).
- **SR-3:** the story session's stage 3 ruling on the lantern: toward 2700 K, about 12 m of falloff, inside `CONFIG.LANTERN_RANGE`. Whichever of stage 3 Task 16 or task C8 was cut first carried it (Part C plan, P7 and E5).
- **H1–H16** are Part A's rulings, **PB1–PB8** Part B's and **PC1–PC10** Part C's (each plan's "Rulings made in this plan"); **PB-A1–PB-A6** are Part B's amendments.
- **BL1–BL8:** Part C's budget lines, the bounds W-C2 reads (Part C plan, "The budget lines").
- **R-numbers** (R6-9, R8-1, R8-1b, R8-7) are stage 1b's rulings (the stage 1b hand-off). **Q** and **N** are a plan's questions and the notes answered with them. **I-16** is the graphics controller's ruling on the laptop row (Part B plan, PB8).
- **§ numbers** are sections of the design spec.
- **The laptop** is the older Windows test laptop, the device rows' weak GPU.

## What landed

**Stage 0: the settings and Auto** (hand-off: `2026-11-27-graphics-stage0-handoff.md`).
- The settings model, Auto, keep-smooth, and the scene applying graphics values (cf48a5f).
- Probe stalls, the dev bench, idle warm steps and the drills, merged as 4185f84 (gfx at cc990ef).

**Stage 1a: the people's kit bake** (plans: `2026-11-27-graphics-stage1a-kit-bake.md`, `2026-11-27-graphics-stage1a-kit-identity.md`).
- `npm run bake:kit`, pinned bit for bit to the GLB build (cc5bd91); the final review's fixes (9bdac8b).

**Stage 1b: light and sky** (hand-off: `2026-11-27-graphics-stage1b-handoff.md`; numbers: `2026-11-27-graphics-stage1b-numbers.md`).
- Light from the sky (71645a2), Auto's test drawing the new look (4c10598), a night that reads with the Husk's core green from 10 m (95e5747), measured against stage 0 (d47c702), and the how-to (e331cfb). The final review's wave: e5ab8d6.
- **A caveat since** (d9331f1, in the stage 1b numbers doc's "How it was measured" and in the stage 4 hand-off): Part B's bench smoke run showed the bench from before B5a held by the opening scene's filming in every scene, so the stage 1b and stage 4 bench tables most likely timed a paused run. They are valid against each other only. B5a's fix marks the opening and the first night seen (f5c6781).

**Stage 2: the base in look C** (plan: `2026-11-27-graphics-stage2-base.md`).
- The base composed on the look page (e27711e), grass, flowers and paths (f74652f), fire and air (4e0f11a), the scene hooks (7c6daa4), and the probe drawing grass and a pine (38f43be).
- The base drawn in look C in the game (8eac866), and the fields, goats and cage (bc3ed4f).
- Gate 2, no frame over 50 ms after a run's build (ad154cf), and gate 3, Auto's test priced from the work rate (329bde2). A graphics change in play builds no pipeline in a frame (3fb0660).
- Task 15's timing rows are cited in W1: gate 4 (Low against f2184ab) passes on all six rows, the tightest `base-noon` at +0.78 ms average. Gate 2's first frame is at worst 33.4 ms over 36 runs.

**Stage 3: the maze in look C** (plan: `2026-11-28-graphics-stage3-maze.md`).
- The canyon's light (424b38f), the stone materials (33899ee), the near detail (5ac8885), far ivy and mist (0cc2b36), and the corridor composed on the look page (448f5ab).
- The maze in look C in the game (99ff72c, lane/gfx3-t14 at 5305cc3), the placed fog (8033e63), and the tidy lane's weak-machine carries (31e8b8c).
- Task 16's timing rows ran in W1: High calls under 250 at `maze-nightfall` (151), `corridor-afternoon` (218) and `corridor-dusk` (163); Low against Task 14's before +0.17 to +0.41 ms, inside its 1 ms.

**Stage 4: the people** (hand-off: `2026-11-28-graphics-stage4-handoff.md`; run by the story session).
- Batches 1 to 6, the last merged as f4b3bce; the shadow terminator for the bodies (318c868) and the face layer (7103d1a); the kit downloaded gzipped, 3.76 MB to 1.84 MB (daf470d).

**Stage 5 Part A: the Husk in look C** (plan: `2026-11-28-graphics-stage5-husks.md`).
- Task 1, the Husk's stone and root sets, `PAINT_VERSION` 3 (f9e3fea); Task 2, the figure ported vertex for vertex (9715d78); Task 3, the idle layer and glow as pure numbers on both screen routes (60ad560); Task 4, regions on the look page (5cbf43c).
- Task 5, the materials (ff41747); Task 6, the herd: every Husk in 4 draws and 2 shadow draws, synced at render time (f2184ab, then its fix round 03ebaca).
- Task 7, the Husk on the maze look page (a04534f); Task 8, the night tuned and the story core read on its own crystal (2fbf1f2), with its dev levers (075b767).
- The story session's core patch (19237a2, lane/story-core at 585f3dc) and pre-review fixes (6a79c1b, at 758a182).
- Task 9, every Husk drawn by one herd (e512700, lane/gfx5-t9 at 735b6aa).
- **Task 10 wrote no hand-off of its own.** Its timing rows ran in W1 at `PRE_CULL` (Part B's PB2), and its hand-off items are in this file.

**Stage 5 Part B: the night pass** (plan: `2026-11-28-graphics-stage5-partb.md`).
- **B1** (pictures, no commit): the Husk against the new wall passes. B2 was not triggered.
- **B3,** the shots tooling: the no-Husk twin, the dusk track, the wind pairs and the risen wait (9b6e428), and the burn pair's still crop (68ae787).
- **B4** (pictures, no commit): the whole-game night table. Its misses went to B7.
- **B5a,** the bench steps and its wall wave `maze-husks` (b6047e5; commits 0ba6ec1, f5c6781, e7aa1fc, 3902aff), and the jump frame's index (578d1db, at 99e3a83).
- **B5b,** the bench's triangle and packed-herd counts and `maze-night90` on the night's real spread (3caa80e).
- **B6,** window W1 (no commit). Its readings are in "Measured", below.
- **B7,** tuning (2074805): the seeded soft-shadow noise (bd7bf44), Low's stone skipping the relief it doesn't draw (135578e), the hide-night piece mask (aa55f6b), no clouds in Low's day dome (3a7112d, with the story session's `scene.ts` line 3639e8e and the menu hint 3d3eaf3), and `FIRE_INTENSITY` 12 (2ed6ee8).
- **B8,** the herd's view cull, with the story session's `scene.ts` holder (1e11742, lane/gfx5-b8 at 870970f).
- **B9,** the first-start test drawing the herd, `PROBE_LOOK` 3 (f03f813, lane/gfx5-b9 at ed7c201). Its calibration rides in W2.
- **Mini-lanes, graphics:** the chunk split along `src/people`, index 911 → 642 kB (6be3c36); the hide spot's recess in look C (2b163e7, with the story session's wiring c49b563); no compile waiting on a frame that never comes (683273f); one depth program a depth material, and no garbage at a cell crossing (6a46944); MainWarm per lights state and `huskLights` (526360f); `FireOpts.lowFlameGain`, and aware things hearing the glow as drawn (f1ca4fe).
- **Mini-lanes, the story session's:** no garbage each frame from the people, the use prompt and the Husks' wake check (e9322cd); a Husk's pool light stepping its intensity (f06abac).
- **Owed:** B10 (window W2, but for its heap chase), B11 (the device rows) and this file's placeholders.

**Stage 5 Part C:** in its own section, below.

## Rulings and levers, each with its cost if wrong

### H1–H16 (Part A), as applied

| # | Ruling, as applied | Cost if wrong |
|---|---|---|
| H1 | One herd draws every Husk: four `InstancedMesh`es, 4 draws and 2 shadow draws at any count (f2184ab). `HuskMesh` keeps every state and draws nothing (e512700). | The herd's fixed 4 + 2 calls are paid with no Husk in view: `maze-nightfall` High rose 8.4 calls before the reach cull (166122d). A herd of count 0 draws nothing. |
| H2 | The figure and its two sets are the Husk mockup (option C)'s, ported vertex for vertex and byte for byte (9715d78, f9e3fea), pinned against the mockup's own source. | A mockup change doesn't flow in by itself; the port tests fail first. |
| H3 | Today's states and timings drive the figure; the mockup's idle layer rides on top, on each figure's own pulse clock (60ad560). | The core's centre doesn't sway with the body (about 1.5 cm; Task 5's review, deferred). B8's trace's best fit for Low's 3–9/255 load-to-load core-disc dimming is the sway against the read mask. |
| H4 | Every glow term, and their sum, is a share of the core's radiance; the sum is clamped to 1. `glowPeak` is 0.992 since Task 8 set `CRACK.near` 0.715. The cracks fade with the core by 34 m (735b6aa). | One constant, `CRACK.fall`. The why-column's "within 1.3 m" is stale since Task 8: the crack share is 0.14 at 1.3 m, still inside `CORE_RANGE`'s 6 m. |
| H5 | No white mix at the core's centre. `CORE_I` is 1.3, not the plan's expected ~1.85: stage 1b Task 8's 3 failed C4 and went back to 1.3 (e2a03bb), and Task 8 kept it (21d4010). | The core is dimmer than the disc rule's ceiling allows (1.880 in Task 3's model). Readability is 2.2–4.0 × today's at 1.3 (Task 8). |
| H6 | The halo is additive, fogged by the core's own factor, never mixed toward the fog. Its hole is the core's own projected disc, derived in the shader (edd5f55), not the plan's fixed hole. | A thin bright rim on Low at 3 m where the halo meets the core; `HALO.edge` 0.85 stays (C47, a device row). |
| H7 | Husks take the canyon's mist but the open sky's light: no sky share, no bounce. | A Husk is slightly lighter than the shaded walls at dusk. |
| H8 | No level of detail: every preset draws the same figure. | The max count's triangles, answered by B8's cull: `maze-night90` Low is 0.46 M (W1), against Task 9's 1.69 M. |
| H9 | The first-start test drew no Husk. **Superseded by B9** (f03f813): the probe draws the herd, so Auto prices it (C1). | Until W2's calibration, Auto may read one notch low: the safe side. |
| H10 | No burrow debris; the rise keeps today's burrow mark and the creeping roots. | The rise reads less violent than the mockup's dusk view. |
| H11 | The sets stay 512 px (Low 256). | 8 MiB of texture on Medium and up, 2 MiB on Low. |
| H12 | The herd's meshes are never frustum culled. B8's view cull is the herd's own, in its sync. | A shown Husk inside the cull's margin is drawn though off screen. |
| H13 | `storyProps.ts` is edited only if the rendered story core fails C4. It did at 10 m loose (G/R 1.073–1.098), so the story session patched it (585f3dc): `CORE_CRYSTAL` = `CORE_COLOR` × 0.3 (0x6e9558), emissive 0.9, roughness 0.35. H13's "plain emissive sphere" model stays as a lower check only. | The carried core under the lantern reads G/R 1.026 High / 1.028 Low against the 1.03 wanted; the story session accepted the 0.004 as the lantern's. A later change that trips the story core's test is a `storyProps.ts` hunk to them, never a looser rule. |
| H14 | The Husk's exhibits stand on the maze look page; there is no Husk page. | — |
| H15 | The herd syncs at render time from its root's `updateMatrixWorld`, before projection uploads; one pack per drawn frame (71e7deb). | One more sync per `scene.updateMatrixWorld()` call, a few dozen floats a shown figure. |
| H16 | The disc rule is pinned at 10 m and 20 m; green dominance at 2, 3 and 5 m; the reach to 32 m reported. | If every distance was meant, that needs a greener fog or a shorter fade, not a Husk value. |

### PB1–PB8 (Part B)

| # | Ruling, as applied | Cost if wrong |
|---|---|---|
| PB1 | Computer first: every bound was read on the M5 in desktop Chrome. The laptop, iPad and phone rows are owed and gate nothing (B11 not yet written). | A weak-machine miss shows only when the owner runs the sheet. |
| PB2 | Quiet-chip windows: W1 ran (B6), holding stage 2 Task 15's, stage 3 Task 16's and stage 5 Task 10's rows. W2's heap chase ran (351e8ee); the rest of W2 is owed `[W2]`. | One window per task would have blocked every other session several times. |
| PB3 | §7's 1.5 M binds at `base-noon` and `maze-husks`; `maze-nightfall` keeps under 250 calls and 1.5 M; `maze-night90` is a stress row. The view cull runs on every preset. | One cull lane the M5's numbers didn't demand. It also cut `maze-night90` Low to 0.46 M. |
| PB4 | Tuning one value a commit, from a lever list, readability first, re-shooting the whole night set. B7 committed four changes, one at a time; visMin, wet stone, A2C off and the paths' cheaper material were priced and not taken. | A lever for one view moves others. |
| PB5 | The AO-on-indirect item was built only if B4's lantern ratio missed with AO on and passed with it off. **It did not fire; C15 closed** (B4). | High keeps the AO fade it has. |
| PB6 | No lit-lantern `ending` view. | — |
| PB7 | The R8-7 track and the wind check are committed views (B3, 9b6e428). | A few dozen lines of dev code. |
| PB8 | The laptop's reading triggers nothing inside Part B. It is not in; see the laptop's note below. | A weak GPU stays slower at the night's peak until the owner takes the lever. |

### PB-A1–PB-A6 (Part B's amendments)

| # | Amendment, as applied | Cost if wrong |
|---|---|---|
| PB-A1 | Part B's lanes are `lane/gfx5-bN` (b3, b3fix, b5a, b5b, b7, b8, b9). | none |
| PB-A2 | `husk.ts` may change in B2, and in B7 only for B2's levers, each a held hunk. B2 was not triggered, so no Part B lane touched `husk.ts`. The pool light's stepping (f06abac) is the story session's own lane. | A story-visible light change lands without the story session. |
| PB-A3 | B2's levers in order (decay, `CORE_RANGE`, `CORE_LIGHT` downward), behind the story session's floor. None was needed: B1 passed. | The wash loses its green, and a Husk round a corner is seen late. |
| PB-A4 | Held hunks offered: B8's `scene.ts` holder (in 1e11742). B6's `main.ts` hunk wasn't needed (`huskShape()` at most 17.8 ms). B5a's `runControl.ts` hunk wasn't needed (the cause was the filming pause). C27's `Game.ts` hunk waits on W2's lost-context drill `[W2]`. | none: each is held |
| PB-A5 | The 10 m wash is read against `A14`. B4: the 10 m wall is within 0.2 % of A14. | A real wash loss hides inside the wall's own change. |
| PB-A6 | Every `bench.ts` hunk went to the story session first: B5a's four, the jump index, B5b's three, and task C9's story phase, each committed byte-equal after its OK. | none |

### The story session's floor (B2) and binding requirements (B8)

- **B2's floor, binding:** the 10 m wash's own light, the `wall` crop of `husk-night-10` less its no-Husk twin's, shot in the same page load, on Low and High, lantern off.
  - **Hue,** G ≥ 1.10 R and G ≥ 1.20 B: on `AFTER`, G/R 1.470 (Low) and 1.533 (High); G/B 3.437 and 4.330. **Pass.**
  - **Strength,** at least 50 % of `PRE`'s: 1.885 × (Low) and 1.911 × (High). **Pass.**
  - The story session accepted B1 on these: gate 5 of the design merge carrying stage 3 Task 14 is met.
- **B8's binding requirements,** each with a test written first (1e11742):
  - **BR1, the camera actually drawing:** the holder is written in `tellEye` from the camera that draws the frame, the player's eye or a cutscene's story camera, with its own field of view and aspect. The burn's one Husk is drawn at 16:9 and 21:9 on both sides of B8's window.
  - **BR2, the shadow margin:** a figure outside the cone is kept while its shadow can fall in view (the shadow's reach, `FIGURE_R` and the spill). The pool's lights still choose among all shown figures, culled or not (the graphics controller's ruling).
  - **BR3, no allocation:** `tellEye`, the herd's eye handler and the sync make nothing a frame; the holder is made once.
  - **BR4, H12 kept:** the herd's meshes stay `frustumCulled = false`, and their `visible` is never toggled.
  - **BR5, H15 kept:** the sync runs at render time, and `tellEye` runs before the draw, so a figure coming into view is packed on that render, shadow pass included.
  - **The holder,** by N4: `{ x, z, halfTan }`, and later `eyeY` too, from which the herd works out the spill (`spill`, `src/render/husk/herd.ts:366`).
  - B8's window: every crop the cull could change moves at most 0.54/255 (Low) and 0.31/255 (High). The Low core disc's 3–9/255 load-to-load dimming was traced to the idle sway against the read mask, not to the cull.

### C4, as applied (the story session's ruling, binding)

- **The rule:** the core's disc average reads G ≥ 1.1 R and G ≥ 1.2 B at night, on Low and High, from 10 m out. Closer in, the centre may go pale if the disc stays green-dominant. The burn's flare is exempt. The same rule judges the story core.
- **The priority:** (1) the Husk against the wall at 10 and 20 m within −15 % of before, on the whole figure; (2) the disc rule; (3) the centre up close. If (1) and (2) conflict, stop with crops and numbers; (1) is never traded.
- **Where it stands:**
  - the herd's core at `CORE_I` 1.3: B1's medians on `AFTER`, G/R 1.198–1.461 and G/B 1.407–1.553, with no bound inside a spread;
  - after task C8's lantern (d20): the 10 m disc G/R 1.200 / 1.199 and G/B 1.406 / 1.526 (Low / High), unchanged within noise;
  - the story core: loose and socketed pass; the carried core under the lantern is the accepted 0.004 short (H13).

### Levers taken outside the lists

| Lever | Where | Cost if wrong |
|---|---|---|
| `FIRE_INTENSITY` 9 → 12, with the story session's OK on three conditions | 2ed6ee8 (`src/render/base.ts:426`) | base-night Low passed its 3-load condition at −14.4 %, thin (the worst load −17.2 %, the flicker's phase); B4's re-shoot at 878d1a3 read −12.2 %. |
| No clouds in Low's day dome | 3a7112d, 3639e8e, 3d3eaf3 | A value to revert; the ending is unchanged (its sky isn't the day dome). |
| hide-night passes on 8 × 8 blocks (the story session's criterion), not by a lever | B7's block read of B4's pictures (no commit) | none to the game: its dark tenth is fine wall detail (8 × 8 p10 −11.8 % on every preset). The owner may overrule from the pictures. |
| `huskLights`: Low keeps 3 of the Husks' 6 pool lights, fixed for a run | 8512d8e (in 526360f). The story session's wiring (lane/story-huskLights) merged as gfx 8758907 (design febfeb0) after W-LK passed: 18 run starts with none over 50 ms (worst 33.3 ms) and none linking in a draw; Low at 3 lights against 6 is 0.09 to 0.27 ms faster on the four scenes B7 priced. The Shadows Off result is under "Where later rulings moved the plans" | 0.11 ms at noon on Low against N = 2. A player who drops to Low mid-run waits for the next run. |
| MainWarm keeps its record per lights state | 9891ffd, 4a0a23a, 8f3188e (in 526360f) | The first switch each way after a count change redraws each unlit kind once, linking nothing. |
| A pool light steps its intensity in `CORE_LIGHT`/48 steps (the story session's) | f06abac | A standing Husk's light moves in steps of about 2.5 %. |
| `lowFlameGain` for the trimmed fire, with aware things hearing the glow as drawn | f1ca4fe (8afe3ab, 3746112, 26c1e6a). The trap's own gain, 0.35, is the story session's 7dd2eb8 (lane/story-lowflame), merged into gfx as 875613a after W-LK | A no-float device now also gets the Husk's no-glow halo (1.5 ×): the same fix. |

## Measured

### The Global Constraints' bounds against W2

The bounds of B6 step 3 (Part B plan, "Global Constraints"), with W1's reading (the head a72f955, 1512 × 945 at 2×) and the W2 column owed but for the heap row, read in W2's heap chase at 351e8ee.

| Row | Bound | W1 | W2 |
|---|---|---|---|
| High, every scene, uncapped | average ≤ 16.7 ms, p95 < 20 | worst `base-noon` 11.87 / 15.20 (bench size), 11.93 / 15.20 (the older Windows test laptop's screen size, 3360 × 1890 at 2×): pass | `[W2]` |
| `VSYNC=1` worst frame, every preset and scene | ≤ 50 ms after the start settles | 16.8 ms everywhere but `base-noon`'s one 516.6–533.3 ms frame: `bench.sh` opening the bench as Chrome's first page (C36), gone when the page opens after Chrome is up | `[W2]` |
| High `base-noon` | < 400 calls, < 1.5 M | 204 calls, 0.86 M: pass | `[W2]` |
| High `maze-husks` | < 400 calls, < 1.5 M | 131 calls, 0.98 M: pass | `[W2]` |
| High `maze-nightfall` | < 250 calls, < 1.5 M | 151 calls, 1.24 M: pass | `[W2]` |
| `maze-night90`, every preset | worst ≤ 50 ms; calls and triangles reported | vsync worst 16.8 ms; 0.46 / 0.63 / 1.00 M (Low / Medium / High) against Task 9's 1.69 / 1.91 / 1.98 M | `[W2]` |
| The herd's draws | 4 colour + 2 shadow at any count | pinned by tests; 4.1 % of `maze-nightfall` High's triangles at `PRE_CULL` (H9's 10 % line) | `[W2]` |
| B8's second lever, the trigger | `maze-husks` High > 1.5 M, or a `maze-night90` frame > 50 ms, or Low > +1 ms over Task 9's before | 0.98 M; 16.8 ms; +0.17 to +0.40 ms: not triggered | `[W2]` |
| Low against `TODAY`'s Low (C21) | ≤ +10 % | +15.1 % to +47.7 %: **miss** (pixels, not CPU: B7's diagnostic) | `[W2]` |
| Low against Task 9 step 2's before | ≤ +1 ms a frame | +0.17 to +0.40 ms: pass | `[W2]` |
| Low against Task 14's before | ≤ +1 ms a frame | +0.17 to +0.41 ms: pass | `[W2]` |
| Every timed scene steps | `t` moves | yes | `[W2]` |
| The run's first frame (gate 2) | < 50 ms | cited: worst 33.4 ms over 36 runs | `[W2]` |
| `huskShape()` | > 50 ms → a `warmWhenIdle` hunk | at most 17.8 ms: Low's three samples in a row (4.4, 7.6 and 5.7 ms) counted as one call; High 14.6 ms. No hunk | `[W2]` |
| The heap, a 60 s chase among Husks, High | no saw-tooth | **miss** at W1: 9.03 MB/s sampled, 129 drops in 60 s. After the alloc lane and the story session's heap lane, 6.0 MB/s (6a46944); after the pool light's stepping, 5.61 MB/s, 104 drops (f06abac). What remains is mostly three.js's uniform upload | **miss**, held at f06abac's level: 5.59 and 5.65 MB/s, 108 and 107 drops in 60 s (351e8ee, two runs), 38 % under W1. The heap 24.5–31.6 MB; first 5 s → last 5 s 25.5 → 27.4 and 27.5 MB (+1.9 and +2.0 MB; f06abac +2.2), so no climb. The shadow path's program-key churn 0.0 MB (getParameters and key+join). The top allocators in 60 s: three.js's `setValueV3f` 106 MB (f06abac 107; 6a46944 130–131), its `setValueM4` 19 MB, then `leaves` 9.9 and 10.4 MB |
| The step drill (AO, Glow, undo) | ≤ 50 ms | ≤ 17.6 ms; the route change 83.3–83.4 ms, read before the switch fix (3fb0660) | `[W2]` |
| The resolution step, the whole dusk, keep-smooth | ≤ 50 ms | the resolution step and the dusk worst 17.7 ms; keep-smooth held its scale at 1.0, with one 72.7 ms frame, likely the chase's set-up: pass | `[W2]` |
| R6-9, Auto's probe with the herd | Medium's median ratio 1.0–1.3 × | not run (B9's calibration rides in W2) | `[W2]` |
| The drills: the software renderer, the lost context, the crash on start | as B10 step 4 | not run in W1 (drills, not timing rows) | `[W2]` |

### B4's readability table (the night, against `TODAY`)

B4's pictures (no commit), with B7's re-reads where B7 moved a row (base-night, re-shot at 878d1a3). This table is their record.

| Row | Bound | Reading | Result |
|---|---|---|---|
| corridor-night, mean and masked p10 | −15 % … +10 % | Low +5.6 % / +0.0 %; pass on every preset | pass |
| hide-night p10, unmasked | −15 % … +10 % | −20.1 / −21.4 / −21.4 % (Low / Medium / High); on 8 × 8 blocks −11.8 % on every preset | pass by ruling (8 × 8) |
| hide-night mean | +22.5 %, accepted (C7) | +22.5 / +23.0 / +22.9 % | information |
| base-night p10 | −15 % | B4: Low −16.8 %, High −17.1 %. After `FIRE_INTENSITY` 12: Low −12.2 %, High −14.3 %, Medium −13.7 % on six pooled loads | pass after B7 |
| page-night-5 glow crop | −15 % | Medium and High −18.4 / −18.3 %; Low +4.0 % | pass by ruling (e): page-night-15's glow/wall rose 21–24 % |
| corridor-night-lantern | −15 % | mean +33.8 to +37.0 %, p10 +14.6 % (Medium) and +14.4 % (High) | flag: stage 3 Task 14's intended lantern rise, not a miss |
| The shut gate at 5 m, lantern lit (C8) | 0.91–0.95, information | 0.934–0.936 in B4; 1.075 / 1.073 after task C8's lantern, with the band moved to 1.05–1.10 | information |
| The Husk rows | B1's bounds | about 2 × `PRE`; the disc, the fade and the wash pass | pass |
| R8-7's dusk track | no frame mean rises | no fault on any of the 6 tracks | pass |
| The wind in a talk and a burn (C10) | every crop moves, `still` within 0.05/255 | both pass | pass |
| `maze-programs` | before = after | Low 63, High 77 | pass |
| The ending's sun (C16) | core ≥ 250 every channel, halo ≥ 0.915 | passes on Medium and High at both SHAs | pass |
| `base-breakfast` calls, High (C34) | 250, hard (the story session's ruling) | 248 | pass, margin 2 |
| AO on indirect light (PB5, C15) | the step fires only on a lantern-ratio miss | did not fire | closed |

### B1's Husk table

B1's pictures (no commit); this table is their record. The bound is `|husk − wall|` on `AFTER` (578d1db) at least 0.85 × `PRE` (6a79c1b), at 10 and 20 m, lantern off and on. `A9` (735b6aa: new Husk, old wall) and `A14` (5305cc3: old Husk, new wall) are information.

| Preset | View | AFTER / PRE | A9 / PRE | A14 / PRE |
|---|---|---|---|---|
| Low | husk-night-10 | 2.681 | 2.872 | 0.810 |
| Low | husk-night-20 | 2.092 | 2.383 | 0.696 |
| Low | husk-night-10-lantern | 2.418 | 2.605 | 0.822 |
| Low | husk-night-20-lantern | 2.094 | 2.392 | 0.695 |
| Medium (reported) | husk-night-10 | 2.368 | 2.570 | 0.795 |
| Medium (reported) | husk-night-20 | 2.018 | 2.327 | 0.682 |
| Medium (reported) | husk-night-10-lantern | 2.131 | 2.319 | 0.808 |
| Medium (reported) | husk-night-20-lantern | 2.020 | 2.332 | 0.695 |
| High | husk-night-10 | 2.309 | 2.515 | 0.792 |
| High | husk-night-20 | 2.066 | 2.371 | 0.695 |
| High | husk-night-10-lantern | 2.086 | 2.279 | 0.804 |
| High | husk-night-20-lantern | 2.072 | 2.370 | 0.703 |

- Every `AFTER` load is above 0.85 × every `PRE` load. **Pass, 8 of 8.**
- Today's Husk on the new wall (`A14`) alone would miss, at 0.69–0.82 × `PRE`. The new Husk closes the gap.
- The fade: the 30 m core over the wall +0.128 / +0.136 / +0.140 (Low / Medium / High); 34 m against 36 m within 0.08/255.
- **The baseline:** `PRE` and 19237a2 agree within 0.17 %. Task 9's before reads 3.1–4.5 % higher, all in the Husk crop. The graphics controller set it aside (it lacks 7ef4c72, the smooth-shaded parts material).

### The W1 → W2 deltas

Average ms a frame, uncapped, at the bench's size. W1 is the head a72f955. Every W2 value and delta is owed.

| Scene | Low W1 | Low W2 | Medium W1 | Medium W2 | High W1 | High W2 |
|---|---|---|---|---|---|---|
| base-noon | 2.58 | `[W2]` | 5.19 | `[W2]` | 11.87 | `[W2]` |
| maze-nightfall | 1.89 | `[W2]` | 4.54 | `[W2]` | 8.41 | `[W2]` |
| base-dusk | 2.09 | `[W2]` | 4.07 | `[W2]` | 7.82 | `[W2]` |
| maze-run | 1.80 | `[W2]` | 3.82 | `[W2]` | 11.21 | `[W2]` |
| maze-husks | 1.86 | `[W2]` | 3.92 | `[W2]` | 8.09 | `[W2]` |
| maze-night90 | 1.71 | `[W2]` | 3.84 | `[W2]` | 7.84 | `[W2]` |
| story (task C9's phase, d529b77; not in W1) | — | 1.62 | — | 3.17 | — | 7.75 |

- **The `story` row is W-C2's, not W2's:** the story phase's uncapped average on 8758907 (the bench size). Low and Medium are the means of W-C2's three loads, worked from its raw rows (Low 1.61, 1.62, 1.63; Medium 3.21, 3.11, 3.20). High is one load, 7.75 ms (p95 11.0 ms); W-C2 ran no second High load.
- B10 step 1's rule: every row a lever touched is no worse than W1 by more than 1 ms a frame or 5 %, whichever is larger, unless the lever was a cost lever. The deltas: `[W2]`.
- The same-bench rule holds: W1's rows were timed on the post-B5a `bench.ts`, and W2 times on the same bench. `maze-run`'s jump row is compared only between rows from the fixed index (578d1db).

### R6-9: Auto's pick

- **Gate 3 closed** with r69card (329bde2): Medium priced × 1.19 and High × 1.22 from the work-rate calibration, with the story session's OK. Frame times stay unpriced.
- **B9** (f03f813) adds the herd to the probe and bumps `PROBE_LOOK` to 3, so every Auto record is measured once more.
- **W2's calibration:** Medium's median ratio `[W2]` (band 1.0–1.3 ×), High's `[W2]`, whether an idle M5 makes Auto pick High `[W2]` (C42), and whether the herd's sets were painted when the probe measured `[W2]`.

## Carried

### Part B's C-rows not closed

| # | What is left | Owner | Where it goes |
|---|---|---|---|
| C1 | The probe draws the herd (f03f813); its calibration is owed | graphics | W2 `[W2]` |
| C3 | The laptop's weak-GPU reading at the max count | the owner (laptop row) | B11 `[B11]`; the laptop's note, below |
| C21 | Low against `TODAY` misses by +15 to +48 % (W1). B7 found it is pixels, not CPU: at a quarter of the pixels `base-noon` drops 2.58 → 1.92 ms, the whole gap to `TODAY`, and every scene's pixel-independent part is within 0.05 ms of `TODAY`'s whole frame. The levers taken were the clouds and `huskLights`; the rest were priced and declined | graphics; the owner on the laptop | W2 re-reads `[W2]`; the laptop row `[B11]` |
| C23 | The run's first live light bake: 12.5 ms on High in W1; split it if the laptop shows it | graphics | B11 `[B11]` |
| C26 | The moonrise, level in the numbers | the owner | B11 `[B11]` |
| C27 | M8 (recompile hidden materials after a restored context) and M13 (a loading cover) | the story session (`Game.ts`) | W2's lost-context drill `[W2]`; a fix is a held `Game.ts` hunk |
| C28 | R6-9 with the herd in the probe | graphics | W2 `[W2]` |
| C31 | The per-frame allocations in `BedsView.update` and `CageView.pose` (stage 2 Task 15). Nothing has closed them | graphics | open: W2's heap chase (351e8ee) still samples both, `BedsView.update` 0.9 and 1.1 MB in 60 s and `CageView.pose` 0.05 and 0.20 MB (f06abac 1.2 and 0.15), together 0.3–0.4 % of the 336–339 MB sampled |
| C32 | Stage 3's weak-machine carries still open: the full dead-POM variant for Low (needs `maze.ts` plumbing and a no-compile ruling), the relief loops' FXC compile time, Low 11–14 % over the mockup, High and Medium settling on one of two frames, and the noon corridor against the base. Closed: `markWhole`'s allocation (7a271d2, 83cd3cb), the dead stone and floor paints (c5d117d), Low's relief fade (135578e) | graphics | a tidy lane after W2 |
| C35 | The `SEAT` re-check after stage 2 Task 13. Nothing records it done | the story session | open |
| C36 | `base-noon`'s 517–533 ms vsync frame is `bench.sh` opening the bench as Chrome's first page. The harness fix (open `about:blank` first, then navigate) is owed before W2's vsync rows | graphics (tooling) | before W2; B11's High row on a built page `[B11]` |
| C37 | Medium's texture memory, the owner's call; the lever is the people's set at 256 | the owner | B11 `[B11]` |
| C41 | The story-core exhibits are re-shot whenever grade, fog or exposure changes; a failure goes to the story session with its levers | graphics (shoot), the story session (levers) | a standing rule |
| C42 | Device results: the laptop's Low row; Auto's pick holds in play (R6-8); no freeze on the first-start test; the iPad's masked alpha clear; dusk, night, moonrise and `ENV`; Task 8's device look | the owner | B11 `[B11]`; the idle M5 in W2 `[W2]` |
| C47 | Low's rim at 3 m: `HALO.edge` 0.85 stays unless the laptop shows it | the owner, the story session | B11 `[B11]` |
| C48 | Closed for the cone by the holder's `halfTan` (N4). The reach cull's 16:9 bound (`CULL_ASPECT`, `src/render/husk/herd.ts:71`) stays: a 90° story shot wider than 16:9 may cull a corner Husk 33.7 m or more deep | graphics | open, no lane |
| C49 | Check 148: re-read the person at 8 m and the hide spot at 11 m, lantern lit, after stage 3 Task 15's fog. C8's re-read found the hide spot already reads as a green vine strip in the before (information) | stage 3 Task 16 (graphics), the story session (the bar) | stage 3 Task 16 |

**Closed in Part B, one line each:**
- C2 and C4: the view cull (1e11742); `maze-night90` 0.46 / 0.63 / 1.00 M.
- C5 and C46: B1 passes, about 2 × `PRE`; the disc's medians above.
- C6, C7, C9, C17, C18, C25: B4's rows (above). C8: information, its band moved with task C8's lantern (Part C).
- C10: the wind moves in a scene and a talk (B3's window). C11: information.
- C12, C13, C14: the committed views and the stepping bench (B3, B5a). C14's cause was the filming pause, not the lock; B5a's second hunk marks the opening scenes seen (f5c6781).
- C15: the AO step did not fire. C16: the ending guard passes; re-shoot it after any grade, bloom, ACES, exposure or MORNING change.
- C19 and C20: base-night after `FIRE_INTENSITY` 12 (above). C22: PB6.
- C24: the start's settle is reported in W1's section 6. C29: gate 2, worst 33.4 ms. C30: seeded (bd7bf44). C33: the chunk split (6be3c36).
- C34: 250 on High, hard; 248 today. Any later piece in `base-breakfast` brings its own lever.
- C38: Part C (below). C39: this commit's how-to fix. C40: H4, H6 and H13 as applied (above).
- C43: `huskShape()` at most 17.8 ms. C44: not triggered (W1). C45: the herd's Low share, +0.17 to +0.40 ms in W1's Husk scenes.

### Device rows owed (B11, never gating)

- **B11 is not done:** its rows are not in `2026-11-27-graphics-device-checklist.md` at f1ca4fe. Each is owed `[B11]`:
  - on Low a Husk rises, chases and sinks with no hitch; the core's disc is green; the core reads at 30 m with no lantern; the cracks and roots read at 3 m, lantern lit;
  - the night's first Husk causes no freeze on the laptop's Direct3D;
  - the laptop's weak-GPU reading at the night's max count (C3, PB8);
  - after B9's `PROBE_LOOK` bump, the first start shows the test once more, and Auto's pick holds in play (R6-8);
  - Low's 30 fps floor at the base, at dusk and at night (C20, C21); the iPad's masked alpha clear; the moonrise (C26); the rim on Low (C47); Medium's texture memory (C37); the High row's long frame on a built page (C36); the first live light bake (C23).
- Part C's own: the laptop's Low `story` phase, and the iPad's trailer (Part C's section).
- The no-cost emulation (B11 step 1, phone and iPad sizes) has not run either.

## The laptop's note (PB8, I-16)

- **The reading is not in.** The row is carried as owed `[B11]`.
- **When it comes in:** if the laptop's Low `maze-night90` is under 30 fps, or has a frame over 50 ms, the lever is B8's second one, since W1 never triggered it:
  - **the lever:** the roots no longer cast (C44): −1 shadow call, and −3,338 shadow triangles a Husk;
  - **its cost:** the roots' shadow goes;
  - it is the owner's call, with the reading and its build's commit beside it.
- **For context, on the M5:** Low `maze-night90` averages 1.71 ms a frame at 0.46 M triangles, with a vsync worst of 16.8 ms (W1).
- The cull's margins are geometric and pinned by tests. The reading never narrows them.

## The questions, as answered

Part B's questions, answered 2026-11-28 by the graphics controller and the story session (Part B plan, "Questions"), with what came of each.

| # | Asked | Answer | Since |
|---|---|---|---|
| 1 | §5.8's stage 5 restyle | Part C, its own plan. `storyProps.ts` and `props.ts` are never edited by a graphics lane | Part C landed; see its section |
| 2 | B1's baseline | `PRE` = 6a79c1b; `A9` and `A14` information | B1 passed against `PRE`; T9's before set aside |
| 3 | The wall-reach levers | decay, range, then `CORE_LIGHT` downward; the count fixed; the floor binding | not needed (B1 passed) |
| 4 | One W1 for four plans | yes | W1 held stage 2 Task 15's, stage 3 Task 16's and Task 10's rows |
| 5 | The shut gate | information, the 0.91–0.95 band | 0.934–0.936 in B4; the band moved with task C8's lantern |
| 6 | The R8-7 driver | a cross-check only | replaced by B3's committed views |
| 7 | jank-yard | not a blocker | gate 2 merged (ad154cf) |
| 8 | The index chunk | the graphics controller's mini-lane if over 900 kB | 6be3c36: 911 → 642 kB |
| 9, N1 | Does `maze-run` step the run? | it does not; the lock is not the cause | the cause was the filming pause (B5a) |
| 10 | Is night-90 a busiest view? | the view cull runs on every preset; night-90 stays a stress row | B8; Low 1.69 → 0.46 M |
| 11 | Ultra in timing | report only | W1 reports it |
| 12, N2 | The AO-off reading | no query and no `main.ts` hunk; the `stepView` route | PB5 did not fire |
| N3 | The wash's floor | binding: hue and strength on the twin-subtracted crop | both pass |
| N4 | `halfTan` in the holder | yes, `{ x, z, halfTan }` | in 1e11742, with `eyeY` added for the spill |
| N5 | B8 before W1 | yes | W1 ran with the cull in |
| N6 | One probe lane | no: B9 has its own lane and a second `PROBE_LOOK` bump | f03f813; calibrated in W2 `[W2]` |
| N7 | B5 before Task 10 | yes, as a small lane | b6047e5 |

## For the how-to

This commit updates `2026-11-27-graphics-new-look-howto.md`:
- item 10's core-green rule, now both cores as they are (C39);
- Part C's five lines (C10 step 1);
- Part A's four lines (stage 5 plan, Task 10 step 7);
- the `Aware.eye` line (B12 step 1).

## Stage 5 Part C: the shaft, the close-ups, the ending and the lantern

Part C put the story's own pieces in look C: the lift shaft, the story's props in close-up, the ending's ground and the lantern. Plan: `2026-11-28-graphics-stage5-partc.md`. The story session's split binds it (PC1): graphics supplies gfx files, held hunks and pictures; the story session's lanes wire its own files.

### What landed

- **C1,** the Part C views: the story props in close-up at their beats' sites, the ending at four moments, and `story-programs` (17886c9, lane/gfx5-c1 at 916c078).
- **C2,** the box projection and the held patch: `projectUv`, `flatGain`, `LINEAR_MEANS` and `holdWith` (a72f955, at ccdf256). A compile smoke in one headless Chrome linked all four programs.
- **C3,** two painted sets, `shaftplate` and `turf` (3ed5306, at d75a8dc). `turf` was later replaced by `meadow` (C6).
- **C4,** the shaft's walls in riveted steel plate with the lamps' pool, held at build (7893547, at d24e511; the story session OK'd the `shaft.ts` hunk byte-equal). The mean at `SHAFT_AT` is −13.8 to −14.4 % of before on every preset, day and night, inside −15 %; draw calls unchanged.
- **C5,** the story props' look C materials and their warm twins (85bbab7, at c96cbd8), worn by the story session's lane (lane/story-c5 at 8760d6b and f0998d3, merged with the look page's fix as 166b352). Every prop crop moved within ±10 % (largest +9.1 %), and the trap's swap doesn't read as a jump.
- **C6,** the ending's slope in `meadow`, short grass without blades, over its own vertex colours, and B8's guard (0b6e230, at 98801ff; the `beyond.ts` hunk OK'd byte-equal). The slope's crops are within ±10 % (largest 2.2 %) and green-dominant; the ending's sun core reads (255, 255, 251), halo 0.9576.
- **C7,** the ending's sky: closed with W-C1's pictures. The slope's far half keeps a third to a half of its colour to the last band, so §5.8's line is met. Steps 2–5 did not run: no ending `Sky`, no `sky.ts` hunk.
- **C8,** the lantern in look C's warm white: 0xffd3a2, intensity 44.7, decay 2, as the story session ruled; its reach and no-cast kept (2f3a36d, at 2be4c7a; `src/render/scene.ts:180-182`).
- **C9,** the bench's story phase: the trailer, the burn, the socket and the ending, filmed as its last phase, with voids shown on the row. **Landed** at d529b77 (lane/gfx5-c9 at d79476b), merged on f1ca4fe; the story session OK'd the `bench.ts` hunk byte-equal. Its bench numbers are in, from W-C2 (C9 steps 3–6): the story films' worst frame is 16.8 ms on every preset at `VSYNC=1`, and the uncapped average on High is 7.75 ms. They fill BL2 to BL4 below.
- **The story session's lanes in Part C:** the dawn sky as a whole dome round the door (a9c7b12, at 5a6b974), and the lit trap burning with the base's fire, trimmed, its logs in bark through set, lit and burnt (7aab912, at 9d1e5df, carrying lane/gfx-trapfire at bc869a7).
- **Mini-lanes:** the look page keeps its textures (352e548, 95dcaa3, 08ade6a, in 166b352); `FireOpts.lowFlameGain` and the glow as drawn (f1ca4fe).
- **After W-LK:** W-LK passed and the `huskLights` wiring merged (gfx 8758907, design febfeb0). The trap's `lowFlameGain` 0.35 (lane/story-lowflame, 7dd2eb8) merged into gfx as 875613a (gate 4490 passed and 1 skipped, index 682.85 kB). See "Carried from Part C".
- **Owed:** nothing from W-C2, which is done (63 rows, 0 void). The Shadows menu row repeated on the shadowswitch fix (merged as faf8cff) was read by window W-C3, which has run; see "Where later rulings moved the plans".

### Rulings PC1–PC10, as applied

| # | Ruling, as applied | Cost if wrong |
|---|---|---|
| PC1 | Each task carries an owner mark. C4, C6 and C8 were held hunks in the story session's files, each OK'd byte-equal; C5 was split, the story session wiring `storyProps.ts`. | A hunk lands in the wrong session's commit. |
| PC2 | A set goes on a story piece through `projectUv` and `flatGain`, never new UVs; the plane is picked per fragment from the face's flat normal. `LINEAR_MEANS` holds mazerock, timber, bark and meadow (`src/render/gfx/projectUv.ts:116-121`). | One more program per kind, compiled at build. A one-pixel seam where a quad straddles two faces of different planes. |
| PC3 | The shaft stays unlit and held: a `MeshBasicMaterial` held at build by `holdWith`, one program `displayHold:projUv+pool`. W-C1 found the plate perfectly flat (p10 = p90 within 0.003), so the lamp pool went in, reach 12 m and floor 0.55 (`LAMP_POOL`, `src/render/cutscene/shaftLook.ts:27`). | The shaft reads slightly darker than before (within −15 %); any later darkening goes to the story session. |
| PC4 | The story core is not restyled: `propLooks().body('core', …)` is null. W-C2a: its crops are within 1/255 before and after. | — |
| PC5 | No new program after the build's compile. The props' warm twins (`propLooks().warm`) and the story session's glow twins (`storyGlowWarm`, f0998d3) are in from construction. `story-programs` read unequal at `C0` (+1, the core's glow card compiling at the socket, a real compile), and equal at f0998d3 (68 → 68 Low, 82 → 82 High). | A program linked mid-scene: a hitch over 50 ms at the burn, the drag or the socket. |
| PC6 | The lantern casts no shadow (`src/render/scene.ts:367`). | No lantern shadows; Part C's plan keeps the cast path as its Appendix A, not executed. |
| PC7 | `CONFIG.LANTERN_RANGE` stays 15; the falloff moved by decay only. | — |
| PC8 | No grass blades on the slope. **`turf` was the wrong set for a bladeless slope:** it is the mockup's soil under its blades, and `flatGain` divided its dark mean out into a checkerboard of mud and white flecks. `meadow` replaced it (11bd574): even short grass, 8 m a copy, `flatGain('meadow')` 1.302 / 1.142 / 1.351, near neutral. | The ending's grass is a ground, not blades: an even lawn, flatter than the mockup's tall blades. |
| PC9 | A new set needs no `PAINT_VERSION` bump; Part C changed no existing painter. | `turf`'s orphaned cache records stay until the next bump (bounded). |
| PC10 | Only `shaftplate` joins the sets painted at page start, first (`STORY_DRAWN_SETS`, `src/render/gfx/paint/sets.ts:86`). `meadow` is asked for at the run's build. | On a slow first start the trailer may open on the plate's 1 × 1 stand-in; one stale `meadow` paint stays after a Texture quality change. |

### The budget lines BL1–BL8

Each is read in W-C2 on the M5 in desktop Chrome, every row with its load, its Chrome count and ARM64, the same `bench.ts` on both sides.

| # | Line | The rule | Value |
|---|---|---|---|
| BL1 | Draw calls and triangles in every Part C view on High | equal to the before's; under §7's 400 calls and 1.5 M | 8 of 13 views equal exactly (5 differ, all named here); `husk-burns` +2 calls and +128 triangles (the trap fire's swap, 7aab912), the four ending views +992 triangles each, calls equal (the dawn dome, 5a6b974). Both are the story session's lanes, not Part C meshes. Largest view `shaft-night`, 204 calls and 1.21 M; `husk-burns` 169 calls and 1.416 M. **Met**, with the story deltas named |
| BL2 | The worst frame through the `story` phase, `VSYNC=1`, Low, Medium and High | under 50 ms in every one of the four films | 16.8 ms in every film on Low, Medium and High, both sides (576, 732, 840 and 1440 frames). **Pass** |
| BL3 | The `story` phase's average and 95th percentile on High | average ≤ 16.7 ms; p95 < 20 ms | `VSYNC=1`: 16.67 average, 16.7 p95. Uncapped: 7.75 average, 11.0 p95. **Pass** |
| BL4 | Low, every bench scene and the `story` phase, after against before | no slower by more than 1 ms a frame | Mean delta −0.33 to +0.00 ms in all seven rows (3 alternating loads each way). **Pass** |
| BL5 | Programs: the run's count at build, and `story-programs` before and after | before = after; the build's count rises by at most the new programs | In view, before 64 → 65 (Low) and 78 → 79 (High), after 70 → 70 and 84 → 84. The build's count 64 → 70 and 78 → 84: +6, not +4. **Met by attribution:** Part C's own +4 are exact; the glow twin is the story's deliberate trade; one `depthKind` program is not yet traced (a CPU follow-up owns it) |
| BL6 | The build's compile time | within the before's time plus the new programs' mean compile time; the run's first frame under 50 ms | High 4706 → 4949 ms (+243 ms; limit +241); Low 4088 → 4150 ms (+63 ms; limit +255). First frame 3.6 to 17.6 ms in all 12 starts. **Met by ruling** on High: the +2 ms is inside a load spread of about 230 ms, and the 6 real programs allow +362 ms at the same rate |
| BL7 | Texture memory of the new sets, computed, not measured (side² × 4 B × maps × 4/3) | `shaftplate` (1 map, 512): High 1.33 MiB, Low 0.33 MiB. `meadow` (2 maps, 512: `src/render/gfx/paint/groundSets.ts:137`): High 2.67 MiB, Low 0.67 MiB. The props add 0 | computed, not measured |
| BL8 | A first start's worker paint of `shaftplate` (page start) and `meadow` (the run's build) | no frame over 50 ms on the main thread while they land; the worker's time recorded | Fresh profile, 2 loads each of High and Low: no frame over 50 ms while either set lands, no upload of 1 ms or more. Worker time: `shaftplate` 69 to 77 ms (High) and 26 to 33 ms (Low); `meadow` 46 to 48 ms and 56 to 89 ms. One 66 to 83 ms frame early in each page is not the paint: BEFORE shows it on High (Low BEFORE showed none in its one load; reported, not ruled). **Pass** |

- **BL5's count has moved since the plan's "+4"** (1 shaft, 2 props, 1 slope): the props' three warm twins (mazerock, timber, bark) read +3 at `story-programs`, and the story session's glow twins are new too. W-C1 read `story-programs` at 67 → 68 (Low) and 81 → 82 (High) on the story session's head before the glow twins, against 64 → 65 and 78 → 79 at `C0`. W-C2 read the build's count at +6 on both presets (Low 64 → 70, High 78 → 84). The six: Part C's own four, exact (the held shaft, the props' two, the slope's); the story session's glow twin, warmed at the build (before, the same program compiled in play inside `huskBurns`, a 139 to 579 ms hitch, now gone); and one `depthKind` program with no mesh against it, not yet traced, which a CPU follow-up owns (a program-list diff, 8758907 against 2074805). The cost if the follow-up finds a Part C program: about 60 ms of build time, behind the cover.
- **BL8 reads "`shaftplate` and `meadow`"** (the graphics controller's ruling at task C9), since `meadow` replaced `turf`.

### C8's re-read table

W-C1 shot three candidates beside `C0`; the story session picked d20. Values are Low / High (High with the light held), percentages against the befores. These are W-C1's pictures for C8 step 1 (no commit), and this table is their record.

| # | Bound | Before (`C0`) | d20 (decay 2, 44.7), as committed |
|---|---|---|---|
| 1 | The story core under the lantern reads as before (the story session's call) | core10 0.8271 / 0.8121; storyloose5 0.8725 / 0.8645 | 0.8266 / 0.8117; 0.8761 / 0.8682 |
| 2 | The floor at 5 m, at 10 m, and the Husk at 10 m, each ≥ −15 % | 0.1300 / 0.1374; 0.0749 / 0.0753; 0.4233 / 0.3875 | +16.2 / +16.1 %; −1.5 / −1.5 %; 0.0 / −0.4 %: pass |
| 3 | R8-1b's lantern ratio within −10 %, ruled one-sided (a floor; the top is capped by the ceiling) | 4.238 / 4.308 | +49.7 / +50.1 %: pass |
| 4 | The nearest wall doesn't clip (peak channel; the gate's whole frame) | 163 / 178; 219 / 220 | 207 / 221; 223 / 224, no 255: pass |
| 5 | The 5 m floor ≤ about +30 % over today | — | +16.2 / +16.1 %: pass |
| 6 | A wall or opening at 12–14 m still reads | 0.0937 / 0.0939 | −6.0 / −6.1 %, reads: pass |
| 7 | The 10 m disc: G ≥ 1.1 R, G ≥ 1.2 B; the 20 m disc within 1/255 | G/R 1.202 / 1.199, G/B 1.409 / 1.527 | 1.200 / 1.199, 1.406 / 1.526: pass; 20 m 0.79 / 0.20, Low's inside its 2.0/255 noise |
| 8 | The gate's leaf/wall, band moved to 1.05–1.10 (\|leaf/wall − 1\| ≥ 0.05) | 0.936 / 0.933 | 1.075 / 1.073: inside the moved band |
| 9 | Check 148: the hide spot at 11 m a recess; the person at 8 m reads | person 0.1314 / 0.1316, hide 0.1257 / 0.1258 | person +1.6 / +1.4 %, hide −0.5 / −0.6 %, picture unchanged: pass |
| 10 | The story's night views still show the lantern | — | unchanged within noise |

- **3b, the recess near (about 5 m, 45°), night, lantern on:** recess/wall under 0.309 Low / 0.313 High (`C0` 0.289 / 0.294), beside 0.304 / 0.308 (`C0` 0.327 / 0.332), against ≤ 0.45. Pass; no flips (C8's own pictures, no commit).
- **Which lane carried SR-3:** C8 (lane/gfx5-c8, committed 2be4c7a). It was cut from 2074805 while stage 3 Task 16 had not started, so by SR-3's owner rule it carried the lantern, and Task 16 only re-reads.

### Part C's questions, as answered

| # | Asked | Answer | Since |
|---|---|---|---|
| Q1 | `shaft.ts` and `beyond.ts` | the story session's files: material-only held hunks | C4 and C6, each OK'd byte-equal |
| Q2, N1 | The lantern | 0xffd3a2, decay 2, the intensity re-solved; decays 2, 1.9 and 1.8 pre-shot | d20 picked (44.7) |
| Q3 | A lantern cast | none | PC6 |
| Q4 | The ending's sky | keep the held half-dome and sun card | the story session made the dawn sky a whole dome round the door (a9c7b12) after a 2–3 px blue sliver at the long wall's end |
| Q5 | The slope's colours | `flatGain` over the vertex colours | kept, under `meadow` |
| Q6 | The trap's flames | cones on `partsMaterial` | **replaced:** the cones read toy-like, so the trap burns with the base's fire, trimmed (7aab912), and `body('trap', 'lit')` is bark |
| Q7 | The shaft's look | no swatch; W-C1's frame rules the plate | the plate ruled flat; the lamp pool in |
| Q8 | Canyon light on the props | plain stone | carried |
| Q9 | The `story` bench phase | yes, as a `bench.ts` hunk under the same-bench rule | C9 (d529b77) |
| Q10 | The hand-off | one document | this section |
| Q11 | The gate's workers | `--maxWorkers=2` | — |
| N2 | The exit door and the landmarks | a named follow-up after Part C | below |
| N3 | `story-programs`' redesign | a count per scene, if unequal on `C0` | **not needed:** the +1 was a real compile, fixed by the glow twins (f0998d3) |
| N4 | An `exitSites` pin | done (52b7d6f) | C1 step 0 calls it |

### Carried from Part C

- **The lantern's flicker:** not built (Not in Part C). The story session's, if wanted.
- **The trap's fire on Low:** the trimmed fire washes to a yellow sheet on Low (no bloom pass to soften its stacked cards). The lowflame lane's pictures found `lowFlameGain` 0.35 the only gain that reads as separate orange flames; the base's campfire needs none. **0.35, set at 7dd2eb8** (the story session's lane/story-lowflame, on d529b77: `TRAP_FIRE`'s `lowFlameGain`, with a test of the view's own trap fire). It merged into gfx as 875613a after W-LK. **Owner: the story session;** what is left is a look at the Low pictures once it is in.
- **Canyon light on the story props** (`stonePatch`): plain stone for now (Q8). Owner: graphics, if the owner asks.
- **Device rows owed:** the laptop's Low `story` phase, and the iPad's trailer `[B11]`.
- **Deferred minors, none shows in play:** C4's four (a failed first lamps lookup is never retried; no test pins the pool line's place; the 2000 settle cap; one looser unlit loop); the meadow's seven (orphaned `turf` records, 2 % of green texels clip at 255, the blade lattice undersampled at 256, `flatGain` r/b near its 1.4 limit, and three test, doc and scope notes); C9's story-phase code in the production index (+3.44 kB).

### The named follow-up: look C for the exit door and the landmarks (N2)

- The owner approved look C for everything visible, and these two still wear `partsMaterial` (P16): the exit door (`ExitProp`, `src/render/props.ts:284`) and the landmarks (`src/render/landmarks.ts:181`). Both are built in `Game.ts`, not in `maze.ts`, so no material-only `maze.ts` hunk reaches them.
- **Split like C5:** graphics supplies the materials from gfx files, with their tests, warm twins and pictures; the story session's lane wires `landmarks.ts` and the props file.
- **The story session's note:** once the door and landmarks leave it, only the lit trap and the core keep `partsMaterial`'s program, built at the run's start by those two. When they go to look C, a `partsMaterial` twin stays in a warm.
- The runner course (`runnerProps.ts`) stays as it is (never-edit).

## Since the draft: lanes after B12

Five lanes landed after this file was written. A reader taking over needs them in one place. Heads as they stand: gfx 19cdf1b (design aad305b merged in); design aad305b (a481052 plus gfx 5e96b40), where a481052 carries feat/guide (d4192f4) and feat/husk-motion (dd8b4a7); main 64ff943. W-C3's numbers are on the commits named in each row.

| Lane | What it changed | Commits | Proof |
|---|---|---|---|
| shadowswitch | A Shadows change in play waits for its warm, then swaps in an idle slice; the menu shows the new setting at once. Each warm step points the kind's unlit materials at the asked switch's programs. | Merged into gfx as faf8cff (lane commits 1ac4036 and 1875ebb, plus the `scene.ts` hunk, 46958a3) | W-C3 Part 1 (the numbers are in the `huskLights` bullet of "Where later rulings moved the plans"): longest menu task 82 ms against 1105 ms; 0 links after Resume; worst frame after Resume 16.8 ms with the 4 s holds (Low cold had one 50.1 ms frame, ruled within the limit). Gate at 46958a3: 4514 passed and 1 skipped, index 685.87 kB |
| heldbatch | With the menu up on the direct route, a held redraw's start warms up to 16 canvas kinds or 24 ms of them; a frame of play still takes one. The game now tells the Finish which frames are play (`inPlay.ts`, `controller.ts`). | Merged at 0e1798e (lane commits 5a57171, 17b88bd, and ecdf04f, test-only); its runtime is 351e8ee's | W-C3 Part 1, on 351e8ee: on Low, with the kinds warm already, the swap lands 719 ms after the click, after 3 held redraws; W-C3 lists two redraws of 8.0 ms (16 kinds) and 5.6 ms (12 kinds). Gate at 5e96b40: 4521 passed and 1 skipped, index 686.09 kB |
| huskrig | The walking Husk's render: the herd draws the Husk's pose from a joint texture (13 parts, one 56 KiB upload a drawn frame). W-C3 raised two motion notes: the spot snapped in its first frame (0.63 rad), and the scream's shake aliased (50.5 and 33.5 Hz in game time). the orchestrator session fixed both at dd8b4a7 (spot worst frame 0.124 rad; the shake about 17 Hz on the mockup clock). | Lane head 29f29ab; on feat/husk-motion as d51cba6 (29f29ab plus the held `husk.test.ts` hunk), then dd8b4a7 | W-C3 Part 4, on 29f29ab against 3041653: Low rows within +0.05 ms; 0 links in a draw; one upload a drawn frame; no pop at the cull. Part 4 was not re-run at dd8b4a7 (the change adds one number and one call per pose, far below the rows' +0.05 ms). Gate on the export: 4636 passed and 1 skipped, index 714.42 kB |
| trodden grass | A trodden mask (an R8 texture, 128 x 128) written when the guide trail's path changes; the grass reads it and the blades press flat along the trail. | On feat/guide: e859de9 (mask and grass) and ad622d5 (the trail's writer call), merged into feat/guide as cd62aee | W-C3 Part 3: no grass shader error; 58 uploads for 58 re-lays in a 30 s Yard walk, never per frame; the grass stands back up with the trail off |
| the guide trail's timing | The guide trail's cost, read against febfeb0, which predates the guide. The trail draws in the Yard; in the maze it leads only home or to a story or mission target outside the Yard. | cd62aee against febfeb0 | W-C3 Part 2: no shader error on Low or Medium; 0 links in a draw in every walking segment; Low rows within +0.05 ms of before; the walking row's whole cost for the trail is +0.008 ms a frame |

## The placeholders in this draft, and what fills each

| Placeholder | What fills it |
|---|---|
| `[W2]` | Window W2 (B10): the Global Constraints table's W2 column; the W1 → W2 deltas; R6-9's Medium and High ratios with the herd in the probe, the idle M5's pick, and whether the sets were painted; the drills (the software renderer, the lost context with C27's M8, the crash on start); the step drill's route change after the switch fix; Low against `TODAY` (C21). Filled: the heap after the alloc and heap lanes (C31), from W2's heap chase at 351e8ee |
| W-C3 (was a placeholder) | Filled. Window W-C3 ran: the Shadows menu row on the fix, the guide trail, the trodden grass and the walking Husk. The Shadows numbers are in "Where later rulings moved the plans"; the rest are in "Since the draft: lanes after B12" |
| `[B11]` | The device rows (B11): the laptop, the iPad and the phone, owed and never gating |

## Where later rulings moved the plans

Each follows the later ruling; each is listed so a reader of the plans isn't misled.

- **`turf` → `meadow`** (11bd574): Part C's plan names `turf` throughout (tasks C3 and C6, PC8–PC10, BL7, BL8). BL7's figures for `meadow` equal `turf`'s (both 2 maps at 512).
- **Lightkey:** e924909 (the shadow warm keyed by lights state, with a depth-material bump) was reverted by 7b314ae and replaced by a header note (be44001) and the unlit record per program (8f3188e).
- **The glow as drawn** (26c1e6a): aware things hear `glow = finish.plan.glow`, so a device with no half-float targets hears no glow; the Husk's halo follows it too.
- **Task C7 closed with W-C1's pictures:** steps 2–5 did not run, so task C7's held `sky.ts` hunk never existed.
- **Q6's cones were replaced** by the trimmed base fire (7aab912). **W-C1 ran before W2,** so E8 for W-C1 was B7 and B9 merged, not W2.
- **N3's redesign was not needed** (f0998d3). **BL5's "+4"** did not hold: W-C2 read +6 (above).
- **Task C8's bound 3 is one-sided, and bound 8's band is 1.05–1.10** (the story session's rulings on W-C1).
- **C34 is 250 on High, hard,** not 245. **hide-night passed by the 8 × 8 ruling,** not by a lever. **`FIRE_INTENSITY` is 12.**
- **PB5 and C15 closed:** the AO step did not fire.
- **Part A's Task 10 has no hand-off of its own;** W1 ran its rows at `PRE_CULL`, and this file carries its items.
- **H5's `CORE_I` is 1.3,** not the plan's expected ~1.85. **H9 is superseded** by B9.
- **The holder has four numbers,** `{ x, z, halfTan, eyeY }`, not B8's three or B12's "two"; the how-to's line follows the code.
- **heldbatch's play marker** went beyond its brief: the gap between frames alone misreads about one Resume in four or five as a held redraw, which would batch 16 kinds in a frame of play, so the game tells the Finish which frames are play (5a57171). The controller ruled to accept it: `controller.ts` and `inPlay.ts` are graphics files, not hot; cost if wrong, one more seam to keep true. And W-C3's Part 1 ran on 351e8ee, not the fixed head 0e1798e, whose runtime is the same (the fix touched only a test).
- **`huskLights`** (Low 3) is a preset field no plan named: B7's pool-light pricing and the story session's ruling. Its wiring merged after W-LK passed (gfx 8758907, design febfeb0). W-LK's switch drill, in two rounds: a Medium run then Low (worst frame 33.3 and 33.3 ms), then Medium (50.0 and 33.3 ms), then Low again (16.8 and 16.8 ms), none linking in a draw, the Husk light count fixed for each run. The 50.0 ms is exactly three frames. **Shadows Off, cold, is a 1.4 s menu freeze:** W-LK read 1416.6 ms (83.4 ms warm, the same on gfx 0b6e230), and W-C2 reproduced it on 8758907 at 1416.5 and 1399.9 ms, with 55 programs issued before the first held redraw and 240 frames after Resume at 16.8 ms at worst. That is the before for the shadowswitch fix, merged into gfx as faf8cff. **Window W-C3 has proved it,** the same menu row on cold pages, on gfx 351e8ee (faf8cff plus heldbatch's batching; its runtime is the merged head's) against 8758907: the menu's longest main-thread task is **82 ms against 1105 ms before** (the click's own task, which issues the 55 programs, is 43.6 ms on Medium); **0 programs link after Resume**; with the menu held 4 s the **worst frame after Resume is 16.8 ms** (on Low cold there was one 50.1 ms frame, ruled within the limit, below). Two rulings on it, each with its why:
  - **The Resume-after-1-s frames are accepted as a known limit:** 100.0 ms on Medium and 66.7 ms on Low. Why: nothing links; the cost is each cold kind's first use in the driver (40 to 118 ms on the M5), atomic per kind and spread one kind a frame, against BEFORE's single 1.1 to 1.4 s freeze; the 4 s case meets the rule; it happens only on a first-ever change with the driver cache cold. Cost if wrong: a player who flips Shadows and resumes at once sees a few frames of 50 to 100 ms for about 2 s, once. An "Applying..." Resume state is a UX option if the owner wants it.
  - **The 50.1 ms frame meets "at most 50 ms":** it is one three-vsync frame (50.0 nominal) with 0.1 ms of timestamp jitter, on Low cold. Cost if wrong: none for play.
- **The trap's fire on Low** has a gain no plan named: `lowFlameGain` 0.35 (7dd2eb8), from the lowflame lane's pictures, merged into gfx as 875613a after W-LK.
- **The how-to's item 10** cited `husk.ts:131` and `storyProps.ts:227` for a 1.3 emissive on both cores; both were stale (C39).
