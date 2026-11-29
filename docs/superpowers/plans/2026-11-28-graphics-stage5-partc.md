# Stage 5 Part C: The Story's Pieces in Look C (the Shaft, the Cutscene Props in Close-up, the Ending's Slope and Sky, the Lantern), Implementation Plan

> Paths written `sdd/<plan>/…` are in the plan workspace: a git-ignored folder at the repo root that holds each plan's ledger, briefs, reports and review packages.

**Status: revision 2.2 (2026-11-29), ready to execute.** The controller re-read it (no blocking findings), and desktop-3a gave C4–C8 its final read and passed them.
- Revision 2.2 folds in desktop-3a's final read of C4–C8 (s5 ledger lines 282 and 287: "OK, with 3 small text changes and answers to N1/N2/N4"): F1–F3, and the answers to open questions N1, N2 and N4, each tagged "(desktop-3a final read, <id>)". It also takes the controller's ruling on N3 (s5 ledger line 288), tagged "(the controller, N3)". Text only; no re-review. It reads `gfx/real-world` at 52b7d6f, where N4 landed (b669580: final.ts only).
- Revision 2.1 folds in plan review 2's text fixes (`sdd/2026-11-28-graphics-stage5-husks/part-c-plan-review-2.md`: "ready for desktop-3a's final read") with the controller's rulings on them (s5 ledger lines 272–280): N1 and m1–m7. Text only; no re-review.
- Revision 2 folds in, in one pass:
  - the controller's rulings on rev 1's questions Q3–Q11 (s5 ledger lines 236–245), with Q7 and Q10 replaced by desktop-3a's;
  - desktop-3a's answers on rev 1 (s5 ledger line 248: their sections OK as written, with Q1, Q2, Q6, Q7, Q10, C5 and C6);
  - plan review 1's fixes (`sdd/2026-11-28-graphics-stage5-husks/part-c-plan-review-1.md`) with the controller's rulings on them (s5 ledger line 260);
  - desktop-3a's ceiling for the lantern's near pool (s5 ledger line 271).
- Revision 1 folded in jtidy's `castsInTurn` (read then on lane/gfx2-jtidy at 852023b; on gfx since the jtidy merge, aed2b24). The cast path it wrote is now Appendix A, not executed (Q3).
- Written with no GPU. Rev 2 read `gfx/real-world` at d9331f1: after the B5b merge (3caa80e), the jtidy merge (aed2b24) and the story's build-free follow-up (3c2c889, `Game.ts` only). Rev 2.1 re-reads it at 578d1db (B3's burn pair and B5a's jump fix: `shots.ts`, `bench.ts` and their tests only), and every line reference into those four files was re-checked there (review 2 m2).
- It is finalised after Part A's Task 10 hand-off. T10's measurements fill only the lines marked **`[T10]`**. Each such line states now the rule it must meet. No design line waits on T10 (the controller's ruling, s5 ledger line 232).
- desktop-3a reviewed rev 1's sections touching their files (OK as written). Rev 2 changes C4, C5, C6, C7 and C8 again; those deltas go to them before any lane starts (E2). Their files: `shaft.ts` (C4), `storyProps.ts` and the hand-off (C5), `beyond.ts` (C6), `sky.ts` and `Game.ts` (C7) and `scene.ts` (C8).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The last things the game draws that are still in the old look are restyled in look C: the lift shaft, the story's props as the cutscenes film them close up, the ending's grass slope under its dawn sky, and the lantern. No cutscene's timing, lines, names, framing or program count after the build's compile moves, and Low pays nothing for High's detail.

**Architecture:**
- **One way to put a set on a piece made for vertex colours** (PC2). `projectUv` is a material patch: an object-space box projection in metres, the mockup's `projUV`, with the plane chosen per fragment from the face's own flat normal, so a texture coordinate never jumps inside a face. `flatGain` is a colour uniform that divides out the set's own linear-light mean, so the piece keeps its authored palette and gains the set's detail. Neither touches geometry, so the shaft and slope swaps stay material-only.
- **A material-only swap in a story or hot file** is a held hunk for desktop-3a's OK (`shaft.ts`, `beyond.ts`, `sky.ts`, `scene.ts`). Each hunk's tests pass on a scratch apply before it is sent.
- **Anything else in a story file is desktop-3a's lane** (`storyProps.ts`'s wiring, `Game.ts`'s sky pick). Graphics supplies gfx files, the tests for their side, and before/after pictures re-shot on their lane's SHA.
- **Every new material is compiled at build** (PC5):
  - The shaft and the slope are in the scene from the first compile.
  - The story props get a warm group of one hidden mesh per new material, in the scene from `StoryPropsView`'s construction.
  - A browser view, `story-programs`, proves it: the program count before equals the count after.
- **Pictures first:** each piece whose design needs a picture opens with "shoot X in a cleared window; rule on Y".

**Tech Stack:** three.js 0.187, TypeScript, Vite, Vitest. Headless Chrome is driven by `scripts/shots.mjs` (pictures and crops) and `scripts/bench.sh` (frame times).

**Spec:** `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md`: §1, §2, §5.8, §5.9, §6.1, §6.5, §7 and §11.
**Parent plan:** `docs/superpowers/plans/2026-11-28-graphics-stage5-husks.md`. Part C is named only by pointer there and in Part B (`docs/superpowers/plans/2026-11-28-graphics-stage5-partb.md`, lines 98 and 413, C38). The controller's rulings are Q1 at s5 ledger line 197 and line 232, and desktop-3a's split (binding) is at lines 211–212.

## What Part C is, and is not

**Part C is:**
- **The shaft** (`src/render/shaft.ts`). Its walls wear a look C steel plate, still unlit and held by DisplayHold. A lamp pool goes in only if C4 step 1's plate reads flat and dead; it makes the walls fall dark away from the lamps (C4).
- **The story props in close-up** (`src/render/storyProps.ts`): the stone over Ivo, the cache's slab, the core door's socket, the beams at the gates, and the fire trap set and burnt. They wear the maze's dressed stone, the base's timber and the yard's bark (C5).
  - The core is not restyled (PC4).
  - The trap's flames stay cones on `partsMaterial` (Q6).
- **What Part C swaps, and what it carries.** The cutscenes also film pieces Part C does not restyle:
  - the base's and the maze's own sets, in look C from stages 2 and 3;
  - three pieces still on the old vertex-coloured `partsMaterial`, all carried (see "Not in Part C"): the exit door (props.ts:294), the landmarks (landmarks.ts:181) and the runner course (runnerProps.ts:89). The ending's doorway shot and `testIntro`'s course framing show them.
- **The ending's ground** (`src/render/beyond.ts`): the slope wears a new `turf` set, ported from the mockup's look C `groundP`, over the slope's own vertex colours (C6, Q5).
- **The ending's sky and fog,** only as C7 step 1 rules: "the same sky and light, with fog pushed far out" (§5.8), and the ending guard (Part B C16) re-pinned. The story's held half-dome and sun card stay (Q4).
- **The lantern** (`src/render/scene.ts`), under SR-3's owner rule: whichever of stage 3 Task 16 or C8 is cut first carries SR-3, and the other only re-reads (C8). Every night check it moves is re-read.
- **The views,** the measure under the same `bench.ts`, and the hand-off (C1, C9, C10).

**Part C is not:**
- **Geometry, placement, names, cameras or timing of any story piece.** Those are desktop-3a's lane. Graphics supplies materials and sets.
- **The story core's crystal,** emissive or glow (C4, H13, C41 lock it).
- **Grass blades on the slope** (PC8).
- **A cast shadow from the lantern** (PC6).
- **Any change to `CONFIG.LANTERN_RANGE`** (PC7).
- **The base's and the maze's own looks** (stages 2 and 3), and the people (stage 4).
- **The Husks** (Parts A and B).

## Entry conditions

| # | On `gfx/real-world` | Where it is on 2026-11-29 | Needed by |
|---|---|---|---|
| E1 | Part A's Task 10 hand-off (`docs/superpowers/plans/2026-11-28-graphics-stage5-handoff.md`) | not started (it needs the GPU, held for the owner's game) | finalising this plan: the `[T10]` lines only. No lane waits on it except C9 |
| E2 | desktop-3a has reviewed C4, C5, C6, C7 and C8 (their files) | rev 1's sections OK as written (s5 ledger line 248); rev 2's deltas to C4–C8 go to them through the controller | every lane |
| E3 | Part B's B8 (the view cull, `GroundAhead.eyeY`, `spill`) | **in** at 578d1db (scene.ts:452 and 467, aware.ts:17–28, herd.ts:353–369) | C6 (the B8 guard) |
| E4 | Stage 3 Task 15 (the placed fog; `keepSkyFog` for the ending, ee5b992) | the ending hunk is in (`keepSkyFog`, scene.ts:72–84); the task's window run is still open | C6, C7 |
| E5 | SR-3's lantern: stage 3 Task 16 or C8, whichever is cut first (SR-3's owner rule, desktop-3a) | Task 16 not started | C8's scope: carry SR-3, or re-read only |
| E6 | The index chunk under 900 kB | **in:** 648.44 kB at 31e8b8c (rev 1's reading). later merges (to 578d1db) changed code since; C1's gate re-reads the size | every code lane |
| E7 | C1 merged into `gfx/real-world` on its own, and `story-programs` reading equal on `C0` (S12) | — | every before picture (each before is an export of a commit that has C1's views), and every C task after C1 |
| E8 | **Part B's look-moving work merged:** B7 (the grade, fog, exposure and core light), B9 (the herd in the probe) and W2 (B10, the final window) | not yet | W-C1 and `C0`'s befores. W-C1 runs after W2, and P11's margins are re-read on that head. A grade, fog, exposure or core-light commit that lands after `C0` re-shoots every Part C before (review S7) |

## Baselines named in this plan

- **`C0`:** the `gfx/real-world` head at Part C's entry, **52b7d6f or later** (it holds desktop-3a's `exitSites`, b669580, which C1 step 0 calls: desktop-3a final read, N4): Part B's B7, B9 and W2 merged (E8, review S7) and C1 merged (E7), whichever lands last (review 2 m1, the controller's ruling). It is not C1's merge head when Part B's look-moving work lands after C1, since E8 reads the look after that work. A re-merge of C1 from its step 6 moves `C0` to the new head. It is every graphics lane's before, shot from `git archive C0 | tar -x -C <export>` and never from a working tree.
- **`CN-base`:** the commit a lane is cut from. When that is past `C0`, the lane's before is its own base, exported the same way.
- **`S-base` and `S-head`:** desktop-3a's lane's base and head, for the pieces they wire (C5's props, C7's sky pick). Graphics re-shoots before and after on these, never on its own lane.
- **`T10`:** the head Part A's Task 10 measured. Its rows are the budget's before where the head has not moved since (C9).

## Global Constraints

### Carried from Part B, verbatim where they bind Part C

These come from Part B (lines 146–276), themselves copied from the stage 5 plan. Left out: the Husk's frame, its states and timings, the pool, *What each preset draws* and *What the Husks add* (Husk-only), and *Night readability*'s Task 8 and Task 9 lines (replaced by C8's re-reads).

**Where and when**
- A lane that finds it needs a file outside its task's list stops and tells the controller.
- Never the main checkout; never another lane's worktree.
- Never merge into `design/the-living-maze` or `main`, and never push. Only the story session (`desktop-3a`) merges into design.

**Story rules**
- **Story rule 1:** nothing carries frame history. After a hard cut, a respawn or a debug jump, the frame drawn next shows every Husk where its figure stands.
- **Story rule 2:** no automatic exposure. Nothing here reads the clock or the frame's brightness.

**Performance rules**
- **No frame over 50 ms after the start settles, and no compile at first sight.**
  - Every patched material sets a distinct `customProgramCacheKey` (P5).
  - A material's textures never go from none to some: until painted, `Surfaces` hands out real 1 × 1 stand-ins.
- **Lowering a setting changes uniforms only:** never `visible`, a geometry, a material, a define, a texture or `castShadow`.
- **The worker paints every texture.** Painters are pure `TexelPainter`s reached through the `TextureBank`, with one bank and one worker (P18). A painter change bumps `PAINT_VERSION`.
- **No allocation per frame.**

**Lights, storage and the browser**
- **No new lights.**
- **The first-start test:** any change to what `probe.ts` draws bumps `PROBE_LOOK` in the same commit, so Auto re-measures once. A change that draws nothing new there leaves it alone. (Part C draws nothing new there: `PROBE_LOOK` stays.)
- **Storage:** the two localStorage keys of stage 0 and the IndexedDB database `shiftwall-textures`, nothing else. Never read, write or clear `shiftwall.save.v2.slot1`, `shiftwall.save.v2.slot2` or `shiftwall.save.v1`; browser runs use slot 3.
- **Browser checks:**
  - Use a throwaway headless Chrome profile every time (`mktemp -d`, removed after), never the user's profile or the Chrome extension.
  - Each lane gets its port pair from the controller, who checks `lsof` first. Never 5173, 5198 (the user's preview), 5391, or a port another session's lane holds.
  - Never `/usr/local/bin/timeout`.

**Repository rules**
- **Committed text** holds no home path, no home-relative path, no username, no system temp folder path and no scratch-folder path. Reports name picture folders; commits do not.
- No new dependencies and no binary assets; three.js stays 0.187.
- Modules named *pure* import no `three`, no DOM, no `Math.random` and no `performance.now`.
- **Commits:**
  - Stage with `git add <paths>`, never `-A`.
  - Commit with `git commit -F <file>`.
  - Every message ends with the two attribution lines of the implementer's own session (`Co-Authored-By:` and `Claude-Session:`).
  - Never run `git reset --hard`, `git clean`, `git checkout -- .`, `git restore .` or any `push --force`. One that a task seems to need is written down for review and the task is reported blocked.

**The green rule, as the story session ruled it (C4, binding):**
- It is judged on the core disc's average, not its centre pixel: G ≥ 1.1 R and G ≥ 1.2 B, at night, on Low and High, from 10 m out.
- The same disc rule judges storyProps' core (H13).

### Part C's own constraints (the controller's brief and desktop-3a's split, binding)

- **The split, by kind of change (desktop-3a, binding):**
  - A material-only swap in a story or hot file is graphics' held hunk for their OK (the partsMaterial pattern, ad003fd).
  - Geometry, placement, names, camera or timing in a story file is their lane. Graphics supplies materials and paint sets from gfx files (no hunk) plus before/after shots, re-shot against their lane's SHA.
  - They review the sections touching their files before any lane starts.
- **The scratch apply (review S4, the controller's ruling):** every held hunk's tests run, with the gate, on the hunk applied uncommitted in the lane's worktree, and pass, **before** the hunk is written out and sent. The hunk is then written with `git diff -- <its files> > sdd/2026-11-28-graphics-stage5-husks/task-cN-hunk-<name>.diff` and taken off with `git apply -R <that file>`, never with `git checkout --` or `git restore` (CLAUDE.md). On the OK it is applied byte-equal with `git apply`.
- **Held tests count what the build reaches (review S4):** the shaft and the beyond are hidden until their scene (shaft.ts:74, beyond.ts:133), and `drawCost` walks `traverseVisible` (tests/render/drawCost.ts:51–53). So a held test counts a hidden group's meshes with `traverse`, never with `drawCost`.
  - **What reaches a hidden mesh at the build** (desktop-3a final read, F1): three 0.187's `compile`/`compileAsync` (node_modules/three/src/renderers/WebGLRenderer.js:1400, :1519) gathers the scene's lights with `traverseVisible` (:1412, :1430), so a hidden light stays out of every program's key. It prepares each mesh's material with `traverse` (:1463), hidden or not, so a hidden mesh's program links. But it draws nothing, and on Chrome's Metal backend (ANGLE) a program's pipeline is built only at its first draw (mainWarm.ts:5–15).
  - That first draw is MainWarm's, at the build's end. It shows a hidden mesh's hidden parents for its one draw, then puts them back (mainWarm.ts:137–141).
  - It matters because the shaft's first real draw is the opening cutscene (the trailer, a new player's first view), and the beyond's is under the ending's flash.
  - MainWarm's draw of a mesh under a `visible = false` group is pinned already: tests/render/gfx/mainWarm.test.ts:154, whose line 167 asserts that `figure`, in the hidden `pool` group (:86), is shown with every ancestor (the `shown` helper, :7–8) and drawn. No new MainWarm test is needed.
- **Every piece:**
  - Cutscene timing, lines and names don't move.
  - No new shader program after the build's compile.
  - The pieces join the existing compile and warm lists, and tests pin that.
- **The lantern:** any light change re-runs the 5 m shut gate, the C4 disc rule (G ≥ 1.1 R and G ≥ 1.2 B at 10 and 20 m) and the hide-night recess. Any flip goes back to desktop-3a before it commits.
- **The same bench:** every before/after bench comparison runs the same `src/dev/bench.ts` on both sides. The after's file is copied into the before's export before the run.
- **The B8 note:** the view cull's `eyeY` assumes the ground at y = 0, and the slope falls below it. If Part C puts Husks, or anything the cull reads, on the slope, `spill` (herd.ts:353–369) is revisited first.
  - What the note rests on (review S3): the only reader of `eyeY` is herd.ts:251; every Husk stands on a grid cell at y = 0 (`spawnHusks`, nightFlow.ts:37–39, puts each on a burrow's `cellCenter`, and a `HerdFigure` carries no height, herd.ts:47–64); and the slope lies wholly outside the grid. C6's guard asserts those facts.
  - The ending's crowd are people, outside the herd's cull and not under `beyond`, so the guard holds for them (desktop-3a).
- **jtidy's shadow-warm rule:** a new mesh that casts only on some tiers registers through `castsInTurn(mesh, may)` (shadowWarm.ts:61–89; on gfx since the jtidy merge, aed2b24; its user is people.ts:263), and casts only once its `InTurn.warmed` is true or a wait runs out, so the warm builds its depth first. Part C adds no such caster: the lantern casts no shadow (PC6, the controller's Q3). Appendix A keeps the path a lantern cast would take, not executed.
- **The quiet window, for any picture or timing step:**
  - Chrome only in a window the controller has cleared, one Chrome at a time.
  - A throwaway headless profile.
  - Never `/usr/local/bin/timeout` (it runs Chrome under Rosetta).
  - `--query env=held` on both sides of every brightness A/B on High and Medium.
  - Befores shot from `git archive` exports.
  - No GPU work while the owner's game is running (such a run is void).
- **Weak machines first:** §6.1's drops per preset (below). Low never pays for High's detail.
- **Never edit** `src/render/runnerProps.ts`, `src/render/props.ts` or `src/render/storyProps.ts`. Other story and hot files change only as held hunks. `src/render/shaft.ts` and `src/render/beyond.ts` are desktop-3a's (Phase 4 story files, now on stage 3's story and hot list too: desktop-3a's Q1), and `src/render/sky.ts` is a §9 hot file (review B2).
- **The gate, at every commit and after every batch:** `npm run typecheck && npx vitest run --maxWorkers=2 && npm run build`, with no chunk over 1000 kB. A commit that takes the index past 900 kB stops and reports it (Part B's m23).

**What each preset draws (Part C's pieces; §6.1's Texture quality halves a set's side on Low, `setSide`):**

| Piece | Low | Medium | High | Ultra |
|---|---|---|---|---|
| The shaft's plate `shaftplate` (1 map, albedo) | 256 px | 512 px | 512 px | 512 px |
| The slope's `turf` (2 maps: albedo, normal) | 256 px | 512 px | 512 px | 512 px |
| The props' `mazerock`, `timber` and `bark` | each at its own set's Low size, already painted for the maze and the base | as High | its size | its size |
| Relief or parallax on any Part C piece | none on any preset (no loop is compiled) | none | none | none |
| Lamp pool (C4) | the same arithmetic on every preset: one `exp` a fragment | | | |
| New draws in play | 0 on every preset (PC5's warm meshes are hidden) | 0 | 0 | 0 |

### From the design, verbatim

- §1: They do not want to "burn our rendering process for users with a bad computer".
- §2 anti-goal: **Stutter.** Anything below a steady 60 fps on the M5 Mac in Chrome on High, and any hitch over 50 ms during play on any preset (a shader compiling, a texture uploading, garbage collection).
- §5.8: Everything drawn gets the new look, including what the living-maze Phases 3 and 4 add: corridor locks, runner course props, the Chart House board, the shaft, story props, the cutscenes' sets, and the grass slope beyond the exit under an open dawn sky. Each is restyled in the stage that covers its place: base things in stage 2, maze things in stage 3, and the shaft, the cutscene sets and the ending in stage 5. If a phase adds something after its stage has landed, it is built with the new materials directly (§9). The ending's open sky uses the same sky and light, with fog pushed far out, and is checked like any other view.
- §5.9: Whatever the preset, a player can tell walls, paths, hiding spots, people and Husks apart, by day and by night.
- §6.1: **Low draws straight to the screen with no finishing passes.** Tone mapping, the sky, PBR materials, trees, grass and faces all stay, so it is still clearly the new look.
- §7, 7: Budget *(my call)*: under about 400 draw calls and 1.5 M triangles on High in the busiest views (the base at noon, a corridor at a wall wave). The builder confirms these by measurement.
- §11: No frame over 50 ms on the benchmark path after loading.

### Part C's amendments (each to be approved by the controller; PC-A2 and PC-A3 by desktop-3a too)

| # | Amends | To | Why | Cost if wrong |
|---|---|---|---|---|
| PC-A1 | Lanes `lane/gfx5-tN` | Part C's lanes are `lane/gfx5-cN`, N the task number | one name space | none |
| PC-A2 | The stage 5 plan's Night readability: "`scene.ts`'s lantern and `CONFIG.LANTERN_RANGE` are not changed"; stage 3's M13 | C8 may change the lantern's colour, intensity and decay, as a held `scene.ts` hunk within SR-3's bounds and desktop-3a's ceiling, when C8 is cut before stage 3 Task 16 (SR-3's owner rule). The light's `distance` stays `CONFIG.LANTERN_RANGE`, and the config is never changed (PC7) | the lantern is in Part C's scope (stage 4 hand-off line 221) | a lantern change lands without its re-reads; C8 makes them its gate |
| PC-A3 | Stage 1b's R4-A7 ("render/shaft.ts is not edited"; unlit.ts:11–12) and the stage 5 plan's "Never edit … `scene.ts`" | Material-only held hunks: `shaft.ts` (C4), `beyond.ts` (C6), `sky.ts` (C7, a §9 hot file, only if C7 step 1 rules a change) and `scene.ts` (C8, the lantern's constants). Each passes its tests on a scratch apply, goes to desktop-3a before its commit, and lands in its own commit after the OK | desktop-3a's split names these as graphics' held hunks; stage 1b's plan needs the story session's OK before any `sky.ts` commit | none: held |
| PC-A4 | (new) | A `src/dev/bench.ts` hunk, the `story` phase (C9), is sent to desktop-3a before its commit (Part B's PB-A6) | the bench is both sessions' 50 ms tool | none |
| PC-A5 | Part B's gate, `--maxWorkers=3` | `--maxWorkers=2` throughout (the controller's brief and Q11 ruling) | the brief's line | a slower gate |
| PC-A6 | §5.3: "all surfaces use MeshStandard/Physical" | The shaft stays a held `MeshBasicMaterial` (PC3), under R4-6's standing exception for DisplayHold's display colours (unlit.ts:4–7) | the shaft is unlit by design: nothing lights it but its own lamps' `setLamp` | the shaft lacks PBR shading; the plate's albedo carries its detail |
| PC-A7 | §5.8: "The ending's open sky uses the same sky and light" | The ending keeps the story's own held dawn half-dome and sun card in front of the game's dome (beyond.ts:90–124); the light is the game's (`skyAt(ENDING_LIGHT)`). A move only if C7 step 1's pictures show a seam (the controller's Q4, desktop-3a) | Part B's C16 ending guard is calibrated on the card (R9-4) | the ending's sky is the story's, not the game's dome alone |

## Rulings made in this plan

| # | Ruling | Why | Cost if wrong |
|---|---|---|---|
| PC1 | **Each task carries an owner mark:** graphics, story, or split with the hand-off named. Its files are listed by kind: gfx file, held hunk, or story lane. | desktop-3a's split (binding). | A hunk lands in the wrong session's commit. |
| PC2 | **A set goes on a story piece through `projectUv` and `flatGain`, never through new UVs:**<br>- `projectUv` is a patch: the mockup's `projUV` (mockup-world.html:468–480) in the object's own metres, through each map's own transform (Surfaces repeats a set 1 / metres).<br>- **The plane is chosen per fragment from the face's flat normal** (the derivatives of the object-space position, turned to the vertex normal's side), not per vertex. So it is still one fetch a map, and a texture coordinate can only jump on a face's edge, never inside one (review S2; the controller's ruling). The project already picks a plane per fragment: stone.ts:367–377.<br>- `flatGain(set)` is the colour that divides out the set's **linear-light mean**: each texel sRGB-decoded before averaging, as the GPU filters (review S1; the controller's ruling). So vertex colour × set keeps the authored mean in linear light. | The shaft, the slope and the props carry vertex colours and no UVs: `mergeParts` drops `uv` (props.ts:44–49), and the slope builds none (beyond.ts:58–88). New UVs would be geometry, so desktop-3a's lane. A projection keeps every swap material-only. The box projection is the mockup's own.<br>A per-vertex choice smears the trap's horizontal logs: neighbouring vertices of one facet pick the top plane (u = x) and the −z plane (u = −x), so u jumps by up to the log's 1.7 m across an 8 cm facet (storyProps.ts:76–77, 114–134). | One more program per kind (`projUv` in its key). Each is compiled at build (PC5). A one-pixel seam where a 2 × 2 quad straddles two faces of different planes; C5 step 6's close-ups judge it. |
| PC3 | **The shaft stays unlit and held.** No light is added (the count is fixed; a new light recompiles every lit program).<br>- Its walls wear `shaftplate` on a `MeshBasicMaterial`, held at build by a new `holdWith` (unlit.ts), so `holdDisplaySets` leaves it alone.<br>- `setLamp` still writes `wallMat.color` (shaft.ts:95–100).<br>- The cages and the bulbs stay as they are. | DisplayHold keeps the shaft's authored display colours on both routes (unlit.ts:4–12), under R4-6's standing exception to §5.3 (PC-A6). A lit shaft would need the trailer's `lights` cue (story timing) to drive it. | The shaft stays flat-lit. The lamp pool (C4) answers that if step 1's plate reads flat and dead. |
| PC4 | **The story core is not restyled.** Its `coreMaterial`, crystal, emissive and glow stay as they are; `propLooks().body('core', …)` is null. | C4, H13 and C41 lock it (`CORE_CRYSTAL` 0x6e9558, emissive 0.9, roughness 0.35, fe8af18). | — |
| PC5 | **No new program after the build's compile.**<br>- The shaft is in the scene from the cutscene player's construction (cutscene.ts:144–156, Game.ts:362), and the slope from the story system's (story.ts:109–110, Game.ts:371), both before `compileAll` (Game.ts:393). The compile visits hidden meshes, and both warms show a hidden mesh's parents for their draw (mainWarm.ts:137–141, shadowWarm.ts:185–188).<br>- The story props are built lazily (storyProps.ts:272–287). So `propLooks()` gives a `warm` group with one hidden one-triangle mesh per new material, its vertex layout the props' own (position, normal, colour). The story lane adds it at `StoryPropsView`'s construction, as `burnLight` is.<br>- `mainKind` (mainWarm.ts:49–58) and `depthKind` (shadowWarm.ts:45) then build each pipeline and depth program at the build's warm. The story props' view is made before the run's first compile (Game.ts:295, :306), so its warm group is in from the start.<br>- Pinned by tests (C2, C4, C5, C6), and in the browser by `story-programs` (C1, C9): the count before equals the count after. | fe8af18 and lateMaterials.test.ts:9–13 set the rule for lazily built story meshes. | A program linked mid-scene: a hitch over 50 ms at the burn, the drag or the socket. |
| PC6 | **The lantern casts no shadow** (`castShadow` stays false, scene.ts:364).<br>- A point light's cast is 6 cube passes a frame of every caster in its reach, and Low would pay them.<br>- A cast on some tiers only would flip `numPointLightShadows`, so every lit program's key (three's WebGLPrograms.js:359 and :496), at keep-smooth's "Shadows one step" in play: a recompile, against §2's 50 ms rule. jtidy's `castsInTurn` does not stop that flip: it gates meshes, and the flip is the light's (Appendix A).<br>- **Ruled: no cast** (the controller's Q3, s5 ledger line 237; desktop-3a agrees, line 248). Appendix A keeps the path a cast would take, not executed. | Weak machines first; "Lowering a setting changes uniforms only". | No lantern shadows (the mockups have none either: mockup-maze.html:851–854 and mockup-husks.html:1017–1020 make the lantern with no cast). |
| PC7 | **`CONFIG.LANTERN_RANGE` stays 15.** It is the map memory's sight with the lantern lit (mapMemory.ts:18, mapMemory.test.ts:126), a gameplay number. The light's falloff moves by its decay only. | SR-3 says "within `CONFIG.LANTERN_RANGE`". | — |
| PC8 | **No grass blades on the slope.**<br>- The yard's blades (`render/base/grass.ts`) are masked to the yard by `basemask`, and there are none outside it.<br>- A slope field would be a new system and a new program.<br>- It would be an Aware that hears `eye`, reading the slope's height under y = 0: exactly the B8 note.<br>- Low would pay its instances. | Weak machines first; the B8 note. | The ending's grass is a ground, not blades. The turf's normal map carries the relief. |
| PC9 | **A new set needs no `PAINT_VERSION` bump.** No old bytes are cached under a new key. A change to an existing painter bumps it. Part C changes none. | The paint cache keys by set, side and `PAINT_VERSION` (groundSets.test.ts:48–52). | — |
| PC10 | **Only `shaftplate` joins the sets painted at page start** (`DRAWN_SETS`, as a new `STORY_DRAWN_SETS`), **first in their order**, since the shaft is a new player's first view (the trailer). `turf` is asked for at the run's build and lands long before the ending; the pacer uploads it as any set.<br>- What this does not promise (review M8): the game never waits on `settled()` (only dev pages do), so on a slow first start the trailer may still open on the plate's stand-in, its 1 × 1 mean.<br>- A Texture quality change withdraws only `DRAWN_SETS`' old paints (surfaces.ts:421), so `turf`'s old-quality paint stays in the bank until the page closes: at most 2.67 MiB (BL7). | First start's paint stays small; the plate is painted before anything else. | The trailer's first seconds show a plain plate; the base's sets start one small paint later (BL8 measures it); one stale `turf` paint kept. |

## Review Focus

1. **A story piece first shown mid-scene compiles a program.** That means the trap burnt at 6.4 s of `huskBurns`, the slab shut at `cacheSettle`'s 12.8 s, the socket filled at `coreDoor`'s 4.4 s, a Continue with a prop out, or the ending's first frame.
   - The expected behaviour: no frame over 50 ms; the renderer's program count after the scene equals the count before it.
   - → C5's warm-twin test (each new material has a hidden twin with the same `mainKind` and `depthKind`), C6's and C4's in-scene tests, and C1's `story-programs` view read in C9.
2. **Low pays for High's detail:** a new set painted at High's side on Low, a loop compiled into a Part C program, or a new draw in play.
   - The expected behaviour: Low's sets at half side, no relief anywhere, 0 new draws. Low's rows are no slower than before by more than 1 ms a frame, on the same `bench.ts`.
   - → C3's `setSide` tests, C4/C5/C6's mesh counts (by `traverse`, since the shaft and the beyond are hidden groups: review S4), and C9's Low rows.
3. **Anything the herd's cull reads put on the slope.** The cull's `eyeY` is the camera's height over y = 0; the slope falls to about −8 m.
   - The expected behaviour: the slope lies wholly outside the grid on every seed, and every Husk stands on a grid cell at y = 0. If a change ever breaks either, `spill` is revisited before it lands.
   - → C6 step 2's guard test, the first commit on C6's lane.
4. **A lost and restored graphics context in the trailer or the ending, or a second run on another seed.**
   - The expected behaviour: the held shaft keeps its patch and is never held twice. The sets come back from the bank. The second run's story props have their warm group in the second scene, and the first's materials are freed but never the session's textures.
   - → C2's `holdDisplaySets` tests, C5's dispose test, and C9 step 5's drill (`?drill=lose-context`) on the trailer and on the ending.
5. **The lantern's change flips a night check it moves:** the carried story core reading white under the whiter lantern, the C4 disc at 10 and 20 m lantern on, the 5 m shut gate, the 148 recess, the 8 m person lit, a wall at 12–14 m, or the nearest wall clipping.
   - The expected behaviour: each is re-read on Low and High against C8's bounds table; any flip goes to desktop-3a before the commit.
   - → C8 step 4's table, read on step 3's scratch apply.

## Carried into Part C

Sources are repo-relative. Ledger lines are line numbers in the named `progress.md`: `s3` is `sdd/2026-11-28-graphics-stage3-maze/` and `s5` is `sdd/2026-11-28-graphics-stage5-husks/`.

| # | Item | Source | Owner | Part C task | Cost if wrong |
|---|---|---|---|---|---|
| P1 | The cutscene sets' close-ups, the lantern, the shaft; §5.8's ending | stage 4 hand-off lines 219–222; Part B C38; spec §5.8 | this plan | all | stage 5 closes with them unstyled |
| P2 | desktop-3a's Part C split, and its "every piece" and lantern rules | s5 ledger lines 211–212 | desktop-3a (binding) | every task's owner mark (PC1) | — |
| P3 | Lazily built story meshes share a precompiled program | fe8af18; tests/render/lateMaterials.test.ts:46–73 | graphics, story | C5 (PC5) | a compile at the burn's drop |
| P4 | The ending guard: sun core 4 × 4 at 1842,688 every channel ≥ 250; halo at 2083,672 ≥ 0.915; Medium and High; re-shot after any grade, bloom, ACES, exposure or MORNING change | Part B C16 | graphics | C6 step 7, C7 steps 4 and 6 | the ending's sun goes grey |
| P5 | No lit-lantern `ending` view unless the controller rules it guarded | Part B PB6, C22 | controller | not added | — |
| P6 | The B8 note: `spill`'s `eyeY` assumes the floor at y = 0; only the slope falls under it; "If Husks ever share a scene with that slope, revisit this" | herd.ts:362–365; s5 ledger line 232 | graphics | C6 step 2 (the guard test), Review Focus 3 | a corner Husk culled on a low eye |
| P7 | SR-3: the lantern toward 2700 K with about 12 m falloff, within `CONFIG.LANTERN_RANGE`. Its bounds are R8-1b's lantern ratio, R8-1's floor reach at 5 and 10 m and the Husk at 10 m lantern on (no more than 15 % below today), and the lantern in story scenes still reading. **Owner:** whichever of stage 3 Task 16 or C8 is cut first; the other only re-reads its numbers. **Target:** 0xffd3a2, decay 2, the intensity re-solved on the binding bound. **Condition:** a wall or opening at 12–14 m in `corridor-night-lantern` still reads | `s3/story-rulings.md`, SR-3 (with desktop-3a's owner, target and condition lines of 2026-11-29) | stage 3 Task 16 or C8, by the owner rule | C8 | two lanes change one light |
| P8 | The shut gate at 5 m, night, lantern on: leaf/wall 0.93, passed; the band 0.91–0.95, outside it to desktop-3a | Part B C8 | story session | C8 step 4 (bound 8) | a gate leaf reads as a wall by lantern |
| P9 | Check 148: a person within the lantern's 15 m reads lit (8 m passes); the hide spot at 11 m, lantern lit, High and Low, reads as a recess, not a green strip | Part B C49; s3 ledger line 213 | story session (the bar) | C8 step 4 (bound 9) | a hide spot that reads as a green strip |
| P10 | The story-core exhibits (`storycore`, `storydoor3`, `storydoor5`, `storyhand`, `storyloose5`) re-shot whenever grade, fog or exposure changes; the carried core "read white under the lantern" | Part B C41; storyProps.ts:48–52 | graphics (shoot), story (levers) | C8 step 4 (bound 1, first) | the Act 3 core stops reading as a Husk's |
| P11 | C4 margins at 10 m after T9: Low G/R 1.226, G/B 1.449; High 1.197, 1.521 | Part B C46 | graphics | C8 step 4 (bound 7; a warmer lantern adds red to the disc) | another GPU lands under the rule |
| P12 | Story props' feet are not in the maze layout map's bare set | s3 ledger line 119 | — | C5, information: Part C changes no placement | — |
| P13 | jtidy's `castsInTurn` for a tier-only caster | s5 ledger line 232; shadowWarm.ts:61–89 and :228, on gfx since aed2b24 | graphics | PC6; Appendix A (not executed, Q3) | a tier-only caster's depth built at its first frame; the lantern's key flip is not covered by it |
| P14 | `SUN_CORE_GAIN` 4.5 as a define at build (R9-4); DisplayHold by group name (R4-A7) | beyond.ts:38–47; unlit.ts:4–15 | graphics | C2 (`holdWith`), C6 (the sun untouched) | the sun's core lost; a held material held twice |
| P15 | **The C8 ceiling:** in `corridor-night-lantern` and `gate-night-5-lantern` the nearest wall (about 1–2 m) does not clip on Low or High (no channel at 255 over a visible patch); the 5 m floor reach stays no more than about +30 % over today's (the gate band 0.91–0.95 may shift with it). If 10 m can only be met by breaking it, the flip goes to desktop-3a, likely a decay between today's and 2 | s5 ledger line 271 (desktop-3a) | desktop-3a | C8's bounds table | a lantern that blinds the near wall to light the far one |
| P16 | The pieces still on `partsMaterial` that the cutscenes film: the exit door (props.ts:294), the landmarks (landmarks.ts:181) and the runner course (runnerProps.ts:89). Stage 3 offered a landmarks patch, and ruled the door and the course done with `partsMaterial`'s smoothing (stage 3 plan line 721) | review S10; the controller's ruling (s5 ledger line 269) | desktop-3a | none: carried ("Not in Part C") | §5.8's "everything drawn" claimed with three old-look pieces in shot |

## Lanes and windows

**The run order:**
1. C1 (the views) is cut first and merges on its own, so every later before is an export with its views (E7).
2. Then one cleared window (W-C1), **after Part B's W2 has run and B7 and B9 have merged (E8).** In one Chrome run, one after another, pictures only, no timing:
   - first, `story-programs` alone on a fresh page from `C0`, on Low and High: it must read before = after on `C0` itself before any C task relies on it (C1 step 6, review S12);
   - then step 1 of C4, C5, C6, C7 and C8 (befores and the rulings' pictures).
3. Then C2 (gfx code, no Chrome). **C3 is cut only once C2 has merged** (review 2 N1, the controller's ruling): it edits `projectUv.ts` and its test, which C2 creates (`turf`'s linear mean beside the other sets', so C6 stays material-only). **And C3 paints the plate only after C4 step 1 has ruled its look and mean from today's frame** (desktop-3a's Q7: no swatch first; review B1's order).
4. Then C4, C5 (graphics side) and C6 side by side. C7 follows C6, since both shoot the ending. C8 runs beside any of them.
5. desktop-3a's lane for C5 starts once `propLooks.ts` has merged into gfx (desktop-3a's C5 answer), and for C7 when they choose. Graphics re-shoots on `S-head`.
6. Then the controller's window W-C2 (C9: timing and the programs count), then C10.

| Lane | Tasks | Owner, kind | Cut when | Runs beside |
|---|---|---|---|---|
| `lane/gfx5-c1` | C1 | graphics: dev code (`shots.ts`) | E2 | anything but a timing window |
| (a worktree, no lane) | `story-programs` on `C0` (C1 step 6), then step 1 of C4, C5, C6, C7, C8 | graphics: pictures, in W-C1 | C1 merged, and E8 | nothing in Chrome |
| `lane/gfx5-c2` | C2 | graphics: gfx code | E2 | C8 (not C3: C3 needs C2's files) |
| `lane/gfx5-c3` | C3 | graphics: paint sets | E2, **C2 merged** (C3 edits `projectUv.ts` and its test), and C4 step 1's ruling on the plate (its look and mean, from today's frame) | C5, C8 |
| `lane/gfx5-c4` | C4 | graphics, with a held `shaft.ts` hunk | C2 and C3 merged | C5, C6, C8 |
| `lane/gfx5-c5` | C5 (graphics side) | split: gfx files here; the wiring in desktop-3a's lane | C2 merged | C3, C4, C6, C8 |
| (desktop-3a's lane) | C5's wiring (once `propLooks.ts` is in gfx), C7's sky pick | story | the graphics side merged | — |
| `lane/gfx5-c6` | C6 | split: gfx files and a held `beyond.ts` hunk here; the shape stays theirs. Its first commit is the B8 guard (C6 step 2) | C2 and C3 merged | C4, C5, C8 |
| `lane/gfx5-c7` | C7 (graphics side, only if step 1 rules a change) | split: a held `sky.ts` hunk here; `Game.ts` theirs | C6 merged | C8 |
| `lane/gfx5-c8` | C8 | graphics, with a held `scene.ts` hunk | E5 settled by the owner rule, and C8 step 1's ruling | any |
| (controller's window W-C2) | C9 | timing | C4–C8 merged or closed, E1 in | nothing: every other lane pauses its Chrome |
| `lane/gfx5-c10` | C10 | docs | after C9 | — |

`shots.ts` changes in C1 only. A later task that finds it needs a view stops and asks for C1's block to grow, so no two lanes edit one `SHOTS` tail.

## Files Part C may touch

| File | Task | Owner rule, kind |
|---|---|---|
| `src/dev/shots.ts`, `tests/dev/shots.test.ts` | C1 | graphics, dev code |
| `src/render/gfx/projectUv.ts` (new), `tests/render/gfx/projectUv.test.ts` (new) | C2 (C3 adds `turf`'s linear mean) | graphics, gfx file |
| `src/render/gfx/unlit.ts`, `tests/render/gfx/unlit.test.ts` | C2 (`holdWith`, `isHeld`) | graphics, gfx file |
| `src/render/gfx/paint/storySets.ts` (new), `src/render/gfx/paint/groundSets.ts`, `src/render/gfx/paint/sets.ts`, `tests/render/gfx/storySets.test.ts` (new), `tests/render/gfx/groundSets.test.ts`, `tests/render/gfx/paintSets.test.ts` | C3 | graphics, paint sets |
| `src/render/cutscene/shaftLook.ts` (new), `tests/render/cutscene/shaftLook.test.ts` (new) | C4 | graphics, gfx file |
| `src/render/shaft.ts`, `tests/render/shaft.test.ts` | C4 | **desktop-3a's file** (Phase 4; on stage 3's story and hot list): **held hunk**, material only |
| `src/render/cutscene/propLooks.ts` (new), `tests/render/cutscene/propLooks.test.ts` (new) | C5 | graphics, gfx file |
| `src/render/storyProps.ts`, `tests/render/lateMaterials.test.ts`, `tests/render/storyProps.test.ts` | C5 | **desktop-3a's file: story lane** (never edited by graphics; the test code is supplied in the hand-off) |
| `src/render/cutscene/slopeLook.ts` (new), `tests/render/cutscene/slopeLook.test.ts` (new) | C6 | graphics, gfx file |
| `src/render/beyond.ts`, `tests/render/beyond.test.ts` | C6 | **desktop-3a's file** (Phase 4; on stage 3's story and hot list): **held hunk**, material only |
| `src/render/sky.ts`, `tests/render/sky.test.ts` | C7, only if step 1 rules it | **§9 hot file: held hunk** (review B2) |
| `src/game/Game.ts` | C7, only if step 1 rules it | **desktop-3a's file: story lane** |
| `src/render/scene.ts`, `tests/render/scene.test.ts` | C8 | **hot file: held hunk** (the lantern's three constants and their tests) |
| `src/dev/bench.ts`, `tests/dev/bench.test.ts` | C9 (the `story` phase) | graphics; the hunk to desktop-3a first (PC-A4) |
| `docs/superpowers/plans/2026-11-27-graphics-new-look-howto.md`; Part C's section of B12's whole-upgrade hand-off (`docs/superpowers/plans/<date written>-graphics-upgrade-handoff.md`) | C10 | graphics, docs |

## The budget lines (filled after T10; each rule stated now)

Each line is read on the M5 Mac in desktop Chrome, at the bench's size, in W-C2, with every row recording the 1-minute load before and after, the Chrome process count, and `vmmap <pid> | grep "Code Type"` (ARM64) for every Chrome process (Part B's Review Focus 2). A row that fails those is void and re-run in the same window.

| # | Line | The rule it must meet (binding now) | Value |
|---|---|---|---|
| BL1 | Draw calls and triangles in every Part C view on High (`shaft`, `shaft-night`, the close-ups, the four ending views) | **equal to the before's.** Part C adds no draw and no triangle in play (PC5). The story lane's own geometry, if any, is measured on `S-base` and `S-head`. Every view stays under §7's 400 calls and 1.5 M triangles | `[T10]` before; after must equal it |
| BL2 | The worst frame after the start settles, through the `story` phase (C9: the trailer, the burn, the socket and the ending), `VSYNC=1`, on Low, Medium and High | **under 50 ms on every preset**, in every one of the phase's four films | `[T10]` |
| BL3 | The `story` phase's average and 95th percentile on High | average 16.7 ms or less; 95th percentile under 20 ms (stage 1b's targets) | `[T10]` |
| BL4 | Low, every bench scene and the `story` phase, after against before, the same `bench.ts` on both sides | **no slower than the before by more than 1 ms a frame** | `[T10]` |
| BL5 | Programs: the run's count at build, and `story-programs`' before/after | before = after on Low and High. The build's count rises by at most the new programs: 1 held shaft, 2 props (with and without a roughness map), 1 slope = **+4** | `[T10]` build count before; after = before + 4 |
| BL6 | The build's compile time (the run's `compileAll`, behind the loading cover) | no more than `[T10]`'s time + 4 × `[T10]`'s mean compile time per program (its compile time over its program count), on Low and High (review M1). The run's first frame stays under 50 ms (jank-yard's gate) | `[T10]` |
| BL7 | Texture memory of the new sets (computed, not measured: side² × 4 B × maps × 4/3 for mips) | `shaftplate`: High 1.33 MiB, Low 0.33 MiB; `turf`: High 2.67 MiB, Low 0.67 MiB. The props add 0 (their sets are drawn already) | as computed |
| BL8 | A first start's worker paint of `shaftplate` (page start) and `turf` (the run's build) | no frame over 50 ms on the main thread while they land (the pacer's uploads); the worker's time is recorded | `[T10]` |

---

### Task C1: The Part C views and the programs check (owner: graphics; dev code)

**Why:** every piece is judged in pictures, and its before must be an export that already has the views (E7). The close-ups are views nothing shoots today. The ending is shot only at 2.6 s (`ENDING_AT`, shots.ts:1000).

**Files:**
- Modify: `src/dev/shots.ts` (the `ShotName` union at lines 58–77, a new `PART_C_VIEWS` block after `WIND_VIEWS` (line 145), the `SHOTS` tail at lines 236–240, `shotOrder` at lines 248–257, and the views' table, `views()` at line 2420, whose shaft and ending entries are at lines 2449–2471).
- Test: `tests/dev/shots.test.ts`. Its site test imports the story's own placers read-only (rescue.ts, fire.ts, final.ts, story/sites.ts), never a story harness.

**Interfaces:**
- Consumes:
  - `filmScene(game, call, at, lights?)` (shots.ts:2215), and `endingSite` (shots.ts:2201), which calls the story's `exitSites` from step 0 on (desktop-3a final read, N4);
  - the scenes from `src/story/scenes/*.ts`, imported read-only;
  - `huskBurns`'s site set-up (shots.ts:2015–2032) and `rescueCache` (shots.ts:1459) for the cache;
  - the `maze-programs` reading (shots.ts:2604) for the programs count.
- Produces, in `shots.ts`:
  - `export const PART_C_VIEWS = ['story-stone', 'story-slab', 'story-trap-burnt', 'story-socket', 'story-socket-filled', 'story-timber', 'ending-out', 'ending-back', 'ending-sky', 'story-programs'] as const satisfies readonly ShotName[]`, appended to `SHOTS` after `WIND_VIEWS`. The lit trap is `husk-burns` (T8's preview, at `BURN_AT`), so it is not shot twice. In this plan, **the close-ups** are `husk-burns` and the block's first six.
  - `export const ENDING_VIEWS = ['ending', 'ending-out', 'ending-back', 'ending-sky', 'story-programs'] as const satisfies readonly ShotName[]`. `shotOrder` puts every one of them last, in this order (it puts only `'ending'` last today).
  - `export const PART_C_AT: Readonly<Record<Exclude<(typeof PART_C_VIEWS)[number], 'story-programs'>, number>>`: each view's moment, read from its scene's data, never a literal. A story re-time then moves the view with it:
    - `story-stone`: `rescueFound`'s second camera key + 2 (the kneel, act2.ts:69–70);
    - `story-slab`: `cacheSettle`'s `slab` sound cue + 0.4 (in close as the drag begins, act2.ts:129);
    - `story-trap-burnt`: the cue that sets the trap `burnt` + 0.6 (act34.ts:59, 6.4 s);
    - `story-socket`: `coreDoor`'s first `socket` cue + 2 (it is set `empty` at 0), and `story-socket-filled`: the cue that sets the socket `filled` + 1 (act34.ts:105, 4.4 s);
    - `story-timber`: `finalStart`'s first `timber` prop cue + 1;
    - `ending-out`: 11, `ending-back`: 15.5 and `ending-sky`: the 19 s cut + 2. Each of these is a camera key of `ending` (act34.ts:258–266), or 2 s past the cut.
  - Each close-up is filmed at the time of day the beats play it in: stone, slab, trap and socket at `NIGHT`; timber at `DUSK` (`finalStart`'s "Dusk. And nobody is shutting the gates.").
  - **Each close-up's site is its beat's own, by source line** (review S12). `export function partCSite(view: Exclude<(typeof PART_C_VIEWS)[number], 'story-programs'>, world: World, rescue: { ivo: number; cache: number }): SceneSite` copies the beat's placer, as `endingSite` (shots.ts:2201) copies final.ts's `exitSites`:
    - `story-stone` (`rescueFound`, cued at rescue.ts:150) and `story-slab` (`cacheSettle`, rescue.ts:266): the beat's `anchors(c, r)` (rescue.ts:85–86), that is Ivo's spot `siteSpot(r.ivo)` (rescue.ts:80) and `cacheSpot(c.walls, r.cache)` (rescue.ts:73, exported and already used by the dawn views, shots.ts:1615). The view takes `rescue`'s two cells from `rescueSite` (story/sites.ts:146), as the beat does.
    - `story-trap-burnt` (`huskBurns`, cued at fire.ts:226): `{ trap }`, placed as `husk-burns` places it (shots.ts:2021, filmed at :2032).
    - `story-socket` and `story-socket-filled` (`coreDoor`, cued at fire.ts:202): `{ socket: socketSite(c).spot }` (fire.ts:37–45), the anchor of the core door's outside cell on `coreDoorSide`, facing the wall.
    - `story-timber` (`finalStart`, cued at final.ts:127): `{ gate: gateSpot(c) }` (final.ts:72–74, `insideGate(nearestGate(sealed.outside), FINAL.gateIn)`), with no crowd: the beams alone.
    - the four ending views: `exitSites(world.exit)`, the ending's own (final.ts:47; final.ts:141 cues it), through `endingSite` (step 0) (desktop-3a final read, N4).
  - `story-programs`: shot alone on a fresh page (`?only=story-programs`). It plays the trailer to `SHAFT_AT`, each close-up's scene to its moment, then the ending to `ending-sky`'s moment. It carries the renderer's program count before its first frame and at its end, as `maze-programs` does. Equal means nothing compiled on the way. It crosses clock jumps (night, dusk, the ending's morning), which may compile for reasons of their own, so it must read equal on `C0` itself (step 6) before any C task relies on it. If it does not, it becomes a count per scene (step 6, (the controller, N3; s5 ledger line 288)).

- [ ] **Step 0: `endingSite` calls `exitSites`, and is exported, in its own step** (review 2 m3; desktop-3a final read, N4). C1's site test imports it, and today it is module-private and copies final.ts's placer by hand (`function endingSite`, shots.ts:2201–2206).
  - **C1's route:** desktop-3a exported a pure `exitSites(exit: Pick<ExitPlacement, 'cell' | 'side'>): SceneSite` from final.ts (final.ts:47) in its lane, at b669580, merged into gfx at 52b7d6f (lane/story-exitsite). The ending's cue takes its site from it (final.ts:141), and final.test.ts:500 pins that.
  - So `endingSite`'s body becomes `return exitSites(exit);` (imported read-only from `../story/beats/final`), and `function endingSite` becomes `export function endingSite`. `BEYOND_METRES` (shots.ts:1004–1005), then unused, goes with the copy. The ending views' site is the beat's own, with no copy left to drift.
  - `shots.ts` is a stage 1b dev file that C1 owns in Part C (the files table), not on stage 3's story and hot list, so this is an ordinary commit on C1's lane. Were it on that list, it would be a held hunk to desktop-3a, with a scratch apply first.
  - Run the gate, and commit it alone: `refactor(dev): the ending views' site is the story's exitSites, exported for Part C's site test [shots.ts]`.
- [ ] **Step 1: Write the failing tests** in `tests/dev/shots.test.ts`.

```ts
/** The views stage 5 Part C appends after Part B's blocks. */
const partC = (): number => PART_C_VIEWS.length;

test('Part C: the story pieces\' views come last, after Part B\'s blocks', () => {
  expect(PART_C_VIEWS).toEqual([
    'story-stone', 'story-slab', 'story-trap-burnt', 'story-socket', 'story-socket-filled', 'story-timber',
    'ending-out', 'ending-back', 'ending-sky', 'story-programs',
  ]);
  expect(SHOTS.slice(-partC())).toEqual(PART_C_VIEWS);
  expect(SHOTS.slice(-partC() - WIND_VIEWS.length, -partC())).toEqual(WIND_VIEWS); // Part B's last block just before
});

test('shotOrder: every ending view is shot last, the ending first among them (the morning light stays to the run\'s end)', () => {
  expect(shotOrder(SHOTS).slice(-ENDING_VIEWS.length)).toEqual(ENDING_VIEWS);
  expect(shotOrder(['ending-sky', 'corridor-night', 'ending', 'story-stone'])).toEqual(['corridor-night', 'story-stone', 'ending', 'ending-sky']);
});

test('Part C\'s moments are the scenes\' own: each ending moment is a camera key, or 2 s past the cut; each lies inside its scene', () => {
  const keys = ACT34_SCENES.ending!.camera.map((k) => k.t);
  expect(keys).toContain(PART_C_AT['ending-out']);
  expect(keys).toContain(PART_C_AT['ending-back']);
  expect(PART_C_AT['ending-sky']).toBe(ACT34_SCENES.ending!.camera.find((k) => k.cut)!.t + 2);
  for (const [view, t] of Object.entries(PART_C_AT)) {
    expect(t, view).toBeGreaterThan(0);
    expect(t, view).toBeLessThan(sceneOf(view).length);
  }
});
```

`sceneOf(view)` is a small test helper that maps each view to its `Scene` (`rescueFound`, `cacheSettle`, `huskBurns`, `coreDoor`, `finalStart`, `ending`).

```ts
test('each close-up stands where its beat puts its scene (review S12): the beats\' own formulas, which the story tests pin to the cues', () => {
  const w = createWorld(7), walls = wallsAt(w, NIGHT_TP, freshRun()), rescue = { ivo: 1234, cache: 1240 }; // any two maze cells
  const { sealed } = w.base, [ux, uz] = SIDE_UNIT[coreDoorSide(sealed)], at = anchorOf(sealed.outside, coreDoorSide(sealed));
  const anchors = { site: { ...cellCenter(rescue.ivo), yaw: 0 }, cache: cacheSpot(walls, rescue.cache) }; // rescue.ts:80, :85–86
  expect(partCSite('story-stone', w, rescue), 'rescue.ts:150').toEqual(anchors); // pinned to the cue by rescue.test.ts:251–254
  expect(partCSite('story-slab', w, rescue), 'rescue.ts:266').toEqual(anchors);
  const socket = { socket: { x: at.x, z: at.z, yaw: Math.atan2(ux, -uz) } }; // fire.ts:37–45
  expect(partCSite('story-socket', w, rescue), 'fire.ts:202').toEqual(socket); // pinned to the cue by fire.test.ts:423
  expect(partCSite('story-socket-filled', w, rescue)).toEqual(socket);
  const gate = { gate: insideGate(nearestGate(sealed.outside), CONFIG.FINAL.gateIn) }; // final.ts:72–74
  expect(partCSite('story-timber', w, rescue), 'final.ts:127').toEqual(gate); // final.ts:126–127 cue the finalSave's spot, pinned by final.test.ts:197–199
  for (const v of ['ending-out', 'ending-back', 'ending-sky'] as const) expect(partCSite(v, w, rescue)).toEqual(exitSites(w.exit)); // final.ts:47, :141; pinned to the cue by final.test.ts:500 (N4)
});
```

`NIGHT_TP`, `freshRun` and the two rescue cells are the test's own fixtures (any night, a fresh `RunState`, two open maze cells of seed 7). The trap's site is pinned by `husk-burns`' existing test. The ending's site is pinned to its cue by final.test.ts:500, and `endingSite` calls `exitSites` from step 0 on (desktop-3a final read, N4).

- **Every earlier block's test counts from the end past Part C too** (review M5; review 2 m2 completes the list). A helper `const tail = (): number => partB() + partC();` replaces `partB()` wherever a block is counted from the end, and `const endingViews = ENDING_VIEWS as readonly ShotName[];` serves the order tests. The full list, checked at 578d1db (step 3 re-checks each by its text, not its line, since the file moves):
  - tests/dev/shots.test.ts:369, :376, :382, :389 and :396 (both terms): `partB()` → `tail()`;
  - :404: `SHOTS.slice(-tail(), -tail() + NIGHT_TWIN_VIEWS.length)`;
  - :624: `SHOTS.slice(-TRACK_VIEWS.length - WIND_VIEWS.length - partC(), -WIND_VIEWS.length - partC())`;
  - :746: `SHOTS.slice(-S3_T15_VIEWS.length - tail(), -tail())`;
  - :810: `SHOTS.at(-1 - tail())`;
  - :1182: `SHOTS.slice(-WIND_VIEWS.length - partC(), -partC())`;
  - :113 and :1016: `expect(shotOrder(SHOTS).at(-1)).toBe('ending')` becomes `expect(shotOrder(SHOTS).at(-ENDING_VIEWS.length)).toBe('ending')`;
  - :116: `[...SHOTS.filter((n) => n !== 'ending' && !led(n)), 'ending']` becomes `[...SHOTS.filter((n) => !endingViews.includes(n) && !led(n)), ...ENDING_VIEWS]`;
  - :815: `[...TRACK_VIEWS, ...WIND_VIEWS, 'ending']` becomes `[...TRACK_VIEWS, ...WIND_VIEWS, ...PART_C_VIEWS.filter((n) => !endingViews.includes(n)), ...ENDING_VIEWS]`.
  - :106 (`shaft-night` straight after `ending` in `SHOTS`) is unchanged: Part C appends to `SHOTS`, and only `shotOrder` moves the ending views.

- [ ] **Step 2: Run them.** `npx vitest run tests/dev/shots.test.ts`. Expected: FAIL (`PART_C_VIEWS`, `ENDING_VIEWS`, `PART_C_AT` and `partCSite` are not exported).
- [ ] **Step 3: Implement** the block, the views, `PART_C_AT`, `partCSite` and `shotOrder`'s rule, and make the `tail()` list's edits, each found by its text. Each close-up's framing is the scene's own camera at that moment: the view only holds the scene there (`filmScene`), and changes no camera.
- [ ] **Step 4: Run the tests (PASS) and the gate.** Commit: `feat(dev): stage 5 Part C's views: the story props in close-up at their beats' sites, the ending at four moments, and the story's programs check [shots.ts]`.
- [ ] **Step 5: Merge on its own.** The controller merges `lane/gfx5-c1` into `gfx/real-world` before any later lane is cut. `C0` is the head once E8 also holds (Baselines), which may be later than this merge.
- [ ] **Step 6: `story-programs` on `C0`, first in W-C1** (review S12; E7). From the `C0` export, alone on a fresh page, on Low and High.
  - Expected: before = after on both.
  - If either is unequal, the view counts compiles that are not Part C's (a clock jump, a scene's first light). **Stop before any later C task** and redesign the view on C1's lane as **a count per scene** (the controller, N3; s5 ledger line 288):
    - it reads the renderer's program count before and after each scene on its own, once that scene's clock jump has settled, and Part C's check is that each scene's before equals its after;
    - it also reports the count between scenes, so a compile at a clock jump stays visible, never hidden;
    - it adds no warm per time of day: that would change the game's warm path, which lives in hot files, for a question outside Part C;
    - a jump between scenes that compiles goes to the timing window (W-C2) as a hitch candidate, read from the bench's worst frames, not fixed in C1.
  - C1 is re-merged and step 6 re-run; `C0` moves to the new head.

### Task C2: The projection and the held patch (owner: graphics; gfx files)

**Why:** PC2 and PC3. Every later swap is material-only only because this exists.

**Files:**
- Create: `src/render/gfx/projectUv.ts`, `tests/render/gfx/projectUv.test.ts`.
- Modify: `src/render/gfx/unlit.ts` (`isHeld`, a new `holdWith`), `tests/render/gfx/unlit.test.ts`.

**Interfaces:**
- Produces, in `projectUv.ts` (not pure: it imports three):
  - `export function projectedUv(px: number, py: number, pz: number, nx: number, ny: number, nz: number, out: [number, number]): [number, number]`. This is the mockup's `projUV` at tile 1 (mockup-world.html:468–480), with **`n` the face's flat normal** (PC2): a top face when |ny| ≥ |nx| and |ny| ≥ |nz| gives (x, −z); else a side when |nx| ≥ |nz| gives (−sign(nx)·z, y); else (sign(nz)·x, y). It is in metres and writes into `out`. It is the CPU twin of the shader, for the tests.
  - `export const PROJECT_UV_KEY = 'projUv'`.
  - `export function projectUvPatch(shader: THREE.WebGLProgramParametersWithUniforms): void`: one function, shared.
    - **Vertex:** it declares `varying vec3 vProjP; varying vec3 vProjN;` and sets `vProjP = position; vProjN = normal;` just after `#include <uv_vertex>`: object space, so the set rides with the piece (the slab's drag, the lamps' rise).
    - **Fragment:** just after `#include <uv_pars_fragment>`, it declares the two varyings and, under each of `USE_MAP`, `USE_NORMALMAP` and `USE_ROUGHNESSMAP`, the map's transform uniform (`uniform mat3 mapTransform;` and so on), a global `vec2 pMapUv;` and `#define vMapUv pMapUv` (likewise `pNormalMapUv`, `pRoughnessMapUv`). three's own chunks (`map_fragment`, `normal_fragment_begin` and `_maps`, `roughnessmap_fragment`) then read the projected UV, one fetch a map as before.
    - Just after the fragment's `void main() {`, it computes the face's normal, `vec3 f = normalize( cross( dFdx( vProjP ), dFdy( vProjP ) ) );`, turned to the vertex normal's side (`if ( dot( f, vProjN ) < 0.0 ) f = -f;`), picks the plane from `f` by `projectedUv`'s rule into `vec2 pUv`, and writes each map's `p<Map>Uv = ( <map>Transform * vec3( pUv, 1.0 ) ).xy`.
    - The cost is a cross, a normalize and a dot a fragment, on every preset alike (no define per preset). The derivatives are core in WebGL 2's GLSL ES 3.0. The fragment declares each transform as the vertex shader does, and three gives both stages the same float precision, so the shared uniforms match.
    - It throws an error naming `projectUv` when `#include <uv_vertex>`, `#include <uv_pars_fragment>` or the fragment's `void main() {` is missing.
  - `export function projectUv<M extends THREE.MeshStandardMaterial>(mat: M): M`. It sets `onBeforeCompile = projectUvPatch` and `customProgramCacheKey = () => PROJECT_UV_KEY`.
  - `export const LINEAR_MEANS: Readonly<Record<string, readonly [number, number, number]>>`: per set, the linear-light mean of its albedo map, each texel sRGB-decoded before averaging (review S1). The values are pinned at the first green run from the 512 paint (`paintAll('<set>@512')`, High's side), and the test holds each within 1 % of the paint **at every size the gain is applied to: 64, 256 and 512** (review 2 m4: the gain must hold where it is used). `mazerock`, `timber` and `bark` are here; C3 adds `turf`.
  - `export function flatGain(set: string): THREE.Color`: per channel, `1 / LINEAR_MEANS[set][k]`. It throws for a set with no entry.
  - **The stand-in period** (what this changes from rev 1): until a set is painted, its 1 × 1 stand-in is `flat`'s colour, whose linear value is below the linear mean by the set's own contrast, so a piece reads up to that much darker for those frames. The props' three sets are painted at page start (`DRAWN_SETS`) and `turf` at the run's build, so no cutscene meets it in practice.
- Produces, in `unlit.ts`:
  - `export function holdWith(m: THREE.MeshBasicMaterial, key: string, patch: (shader: THREE.WebGLProgramParametersWithUniforms) => void): THREE.MeshBasicMaterial`. It holds `m` now: its `onBeforeCompile` runs `patch`, then `holdDisplay`. Its key is `` `${DISPLAY_HOLD_KEY}:${key}` ``. There is one composed function per key, made the first time and kept, so every material held with one key shares one `onBeforeCompile`.
  - **A key reused with a different patch throws** an error naming `holdWith` and the key (review M2): a silent reuse would hand the second caller the first one's shader.
  - `isHeld(m)` is true of it too, so `holdDisplaySets` (unlit.ts:79–96) skips it and holds nothing twice.
- Consumes: `setSpec` (sets.ts:44), `paintAll` (painters.ts:101), `holdDisplay`, `DISPLAY_HOLD_KEY` and three's `ShaderLib`; in the tests, read-only, `StoryPropsView` (storyProps.ts:219), `createShaft` and `createBeyond`, for their real geometry.

- [ ] **Step 1: Write the failing tests.** In `tests/render/gfx/projectUv.test.ts`:

```ts
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { LINEAR_MEANS, PROJECT_UV_KEY, flatGain, projectUv, projectUvPatch, projectedUv } from '../../../src/render/gfx/projectUv';

const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-world.html', import.meta.url), 'utf8');
/** The mockup's own projUV, to hold the port to it. */
const projUV = new Function('THREE', `${html.slice(html.indexOf('function projUV'), html.indexOf('const BX'))}; return projUV;`)(THREE) as
  (g: THREE.BufferGeometry, tile?: number) => THREE.BufferGeometry;
const shaderOf = (id: 'basic' | 'standard') =>
  ({ vertexShader: THREE.ShaderLib[id].vertexShader, fragmentShader: THREE.ShaderLib[id].fragmentShader, uniforms: {} }) as unknown as THREE.WebGLProgramParametersWithUniforms;
/** Each triangle of `g`: its corners in object space and its flat normal, turned to its vertex normals' side. */
function faces(g: THREE.BufferGeometry): Array<{ p: THREE.Vector3[]; n: THREE.Vector3; vn: THREE.Vector3[] }>;
/** sRGB byte to linear light. */
const lin = (b: number): number => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** The linear-light mean of a set's albedo, each texel decoded first: the first map's side × side RGBA texels from paintAll(`${set}@${side}`) (as groundSets.test.ts:10–15 reads them). */
function linearMean(set: string, side: 64 | 256 | 512): [number, number, number];
const SIDES = [64, 256, 512] as const; // every size the gain is applied to (review 2 m4)

describe('projectUv: the mockup\'s box projection, in the object\'s metres, its plane chosen per face (PC2)', () => {
  test('on flat-faced shapes, where every vertex normal is its face\'s, projectedUv gives what the mockup\'s projUV gives', () => {
    const out: [number, number] = [0, 0];
    for (const g of [new THREE.BoxGeometry(2.7, 1.9, 0.3), new THREE.IcosahedronGeometry(0.8, 0)]) {
      const want = projUV(g.clone(), 1).getAttribute('uv'), p = g.getAttribute('position'), n = g.getAttribute('normal');
      for (let i = 0; i < p.count; i++) {
        projectedUv(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), out);
        expect(out[0], `${g.type} ${i} u`).toBeCloseTo(want.getX(i), 6);
        expect(out[1], `${g.type} ${i} v`).toBeCloseTo(want.getY(i), 6);
      }
    }
  });

  test('review S2, a guard on projectedUv only: on every story piece\'s real geometry, its rule never jumps a texture coordinate inside a face', () => {
    const scene = new THREE.Scene(), props = new StoryPropsView(scene), pieces: Array<[string, THREE.BufferGeometry]> = [];
    for (const [id, state] of [['stone', 'fallen'], ['slab', 'shut'], ['slab', 'open'], ['trap', 'set'], ['trap', 'burnt'], ['socket', 'empty'], ['socket', 'filled'], ['timber', 'jammed']] as const) {
      props.apply([{ id, state, x: 0, z: 0, yaw: 0 }]);
      pieces.push([`${id} ${state}`, (scene.getObjectByName(`story-${id}`) as THREE.Mesh).geometry]);
    }
    const shaft = createShaft(), beyond = createBeyond(createWorld(7).exit);
    pieces.push(['shaft walls', (shaft.group.getObjectByName('shaftWalls') as THREE.Mesh).geometry]);
    pieces.push(['slope', (beyond.group.getObjectByName('slope') as THREE.Mesh).geometry]);
    const a: [number, number] = [0, 0], b: [number, number] = [0, 0];
    const uv = (p: THREE.Vector3, n: THREE.Vector3, out: [number, number]) => projectedUv(p.x, p.y, p.z, n.x, n.y, n.z, out);
    for (const [name, g] of pieces) {
      for (const f of faces(g)) {
        for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
          uv(f.p[i], f.n, a); uv(f.p[j], f.n, b);
          // one plane for the face is an orthographic projection: two corners are never farther apart in UV than in space
          expect(Math.hypot(a[0] - b[0], a[1] - b[1]), name).toBeLessThanOrEqual(f.p[i].distanceTo(f.p[j]) + 1e-6);
        }
      }
    }
    // and the rule it replaces (each corner by its own vertex normal) breaks it on the trap's logs: the test bites
    const logs = pieces.find(([n]) => n === 'trap set')![1];
    const smeared = faces(logs).some((f) => { uv(f.p[0], f.vn[0], a); uv(f.p[1], f.vn[1], b); return Math.hypot(a[0] - b[0], a[1] - b[1]) > 3 * f.p[0].distanceTo(f.p[1]); });
    expect(smeared).toBe(true);
    props.dispose(); shaft.dispose(); beyond.dispose();
  });

  test('the patch: the vertex keeps object space after three\'s uv chunk; the fragment picks the face\'s plane and feeds three\'s own map reads', () => {
    const s = shaderOf('standard');
    projectUvPatch(s);
    expect(s.vertexShader.indexOf('vProjP = position;')).toBeGreaterThan(s.vertexShader.indexOf('#include <uv_vertex>'));
    const pars = s.fragmentShader.indexOf('#include <uv_pars_fragment>'), main = s.fragmentShader.indexOf('void main() {');
    for (const w of ['#define vMapUv pMapUv', '#define vNormalMapUv pNormalMapUv', '#define vRoughnessMapUv pRoughnessMapUv', 'uniform mat3 mapTransform;']) {
      expect(s.fragmentShader.indexOf(w), w).toBeGreaterThan(pars);
      expect(s.fragmentShader.indexOf(w), w).toBeLessThan(main);
    }
    expect(s.fragmentShader.indexOf('cross( dFdx( vProjP ), dFdy( vProjP ) )')).toBeGreaterThan(main);
    expect(s.fragmentShader).toContain('#include <map_fragment>'); // three's own read, of the projected UV through the define
  });

  test('it throws, naming itself, where three\'s chunks are missing (a three upgrade fails loudly, once)', () => {
    expect(() => projectUvPatch({ vertexShader: 'void main() {}', fragmentShader: shaderOf('basic').fragmentShader, uniforms: {} } as never)).toThrow(/projectUv/);
    expect(() => projectUvPatch({ vertexShader: shaderOf('basic').vertexShader, fragmentShader: 'void main() {}', uniforms: {} } as never)).toThrow(/projectUv/);
  });

  test('every projected material keys one program, with one shared patch: nothing per material', () => {
    const a = projectUv(new THREE.MeshStandardMaterial()), b = projectUv(new THREE.MeshStandardMaterial({ vertexColors: true }));
    expect([a.customProgramCacheKey(), b.customProgramCacheKey()]).toEqual([PROJECT_UV_KEY, PROJECT_UV_KEY]);
    expect(a.onBeforeCompile).toBe(projectUvPatch);
    expect(b.onBeforeCompile).toBe(projectUvPatch);
  });

  test('review S1: flatGain divides out each set\'s linear-light mean; on the highest-contrast set the lit mean is the authored colour within 2 %', () => {
    const sets = ['mazerock', 'timber', 'bark'];
    for (const side of SIDES) for (const s of sets) for (let k = 0; k < 3; k++) {
      expect(Math.abs(LINEAR_MEANS[s][k] / linearMean(s, side)[k] - 1), `${s}@${side} ${k}`).toBeLessThanOrEqual(0.01);
    }
    const contrast = (s: string) => Math.max(...[0, 1, 2].map((k) => linearMean(s, 512)[k] / lin(setSpec(s).flat[k])));
    const worst = sets.reduce((x, y) => (contrast(y) > contrast(x) ? y : x)); // the report names it
    const g = flatGain(worst), authored = new THREE.Color(0x706a60); // storyProps.ts:38's STONE
    for (const side of SIDES) {
      const m = linearMean(worst, side);
      for (const [k, c] of [authored.r, authored.g, authored.b].entries()) {
        const lit = c * m[k] * [g.r, g.g, g.b][k]; // vertex colour × the painted set × the gain, averaged in linear light
        expect(Math.abs(lit / c - 1), `${worst}@${side} ${k}`).toBeLessThanOrEqual(0.02);
      }
    }
    expect(() => flatGain('nosuchset')).toThrow();
  });
});
```

`faces` and `linearMean` are the test's own helpers; their bodies follow their comments (an indexed geometry, the slope's, is walked by its index).

**The S2 test is a guard on `projectedUv` only** (review 2 m5, the controller's ruling). One plane a face is a contraction, so its loop is true by construction and fails only if `projectedUv` itself breaks; its last lines show that the rule it replaces does jump on the real pieces. It says nothing of the GLSL. **The shader's check is the patch test's text pin** (one face normal, from the derivatives of an object-space position, before three's map reads) **plus the close-ups** in C4, C5 and C6. A face edge can still show a seam one pixel wide where two faces pick different planes. On these faceted pieces that is where the shading already breaks (PC2).

And in `tests/render/gfx/unlit.test.ts`, with the same `shaderOf` helper:

```ts
test('holdWith: held at build with its own patch first; holdDisplaySets leaves it and holds the rest; one function a key', () => {
  const m = holdWith(new THREE.MeshBasicMaterial({ vertexColors: true }), PROJECT_UV_KEY, projectUvPatch);
  expect(isHeld(m)).toBe(true);
  expect(m.customProgramCacheKey()).toBe(`${DISPLAY_HOLD_KEY}:${PROJECT_UV_KEY}`);
  const shaft = new THREE.Group();
  shaft.name = 'shaft';
  shaft.add(new THREE.Mesh(new THREE.BoxGeometry(), m), new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  const own = m.onBeforeCompile;
  expect(holdDisplaySets(shaft)).toBe(1); // the plain one alone
  expect(holdDisplaySets(shaft)).toBe(0); // and a second call holds nothing (a restored context, a second run)
  expect(m.onBeforeCompile).toBe(own);
  const s = shaderOf('basic');
  m.onBeforeCompile(s, {} as THREE.WebGLRenderer);
  expect(s.fragmentShader).toContain('#define vMapUv pMapUv');
  expect(s.fragmentShader).toContain('gl_FragColor.rgb = displayHeld( gl_FragColor.rgb );');
  expect(holdWith(new THREE.MeshBasicMaterial(), PROJECT_UV_KEY, projectUvPatch).onBeforeCompile).toBe(own);
  expect(() => holdWith(new THREE.MeshBasicMaterial(), PROJECT_UV_KEY, () => {})).toThrow(/holdWith.*projUv/); // review M2
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/render/gfx/projectUv.test.ts tests/render/gfx/unlit.test.ts`. Expected: FAIL (the module and `holdWith` do not exist).
- [ ] **Step 3: Implement** `projectedUv`, the patch, `projectUv`, `LINEAR_MEANS` (pinned from the first green run of the S1 test's `linearMean(set, 512)`), `flatGain`, `holdWith` (with its throw), and `isHeld`'s widening (a module-level `Map` from key to composed function beside `holdDisplay`, which `isHeld` also reads). The GLSL keeps the mockup's ties (`>=`) and its `sign` exactly, so the shader and `projectedUv` agree on every edge.
- [ ] **Step 4: Run the tests (PASS), the existing `tests/render/beyond.test.ts` (unchanged, PASS) and the gate.** Commit: `feat(gfx): a story piece made for vertex colours can wear a set: the mockup's box projection in metres on each face's own plane, the set's linear-light mean divided out, and a held material with a patch of its own [projectUv.ts, unlit.ts]`.

### Task C3: The two new sets (owner: graphics; paint sets)

**Why:** the shaft and the slope need a look C surface nothing paints today. The props reuse sets that are drawn already: `mazerock`, `timber` and `bark`.

**Entry:** E2, and C4 step 1's ruling on the plate (its look and its mean). **The order, stated** (review B1, the controller's ruling after desktop-3a's Q7): there is no swatch first. Today's frame plus C4 step 1's pictures rule the plate, then C3 paints it. The turf needs no ruling: the slope's vertex colours stay under it through `flatGain` (Q5). **C3's `shaftplate` bounds depend on that ruling** (review 2 m7): the linear-mean range below is a starting value, and C4 step 1(b)'s ruled mean replaces it, in the interface and in the test alike.

**Files:**
- Create: `src/render/gfx/paint/storySets.ts` (`shaftplate` and its painter), `tests/render/gfx/storySets.test.ts`.
- Modify: `src/render/gfx/paint/groundSets.ts` (`turf`, a port of the mockup's `groundP`); `src/render/gfx/paint/sets.ts` (`STORY_SETS` into `SETS`; `STORY_DRAWN_SETS = ['shaftplate']` first in `DRAWN_SETS`, PC10); `src/render/gfx/projectUv.ts` (`turf`'s entry in `LINEAR_MEANS`); `tests/render/gfx/groundSets.test.ts`; `tests/render/gfx/paintSets.test.ts` (line 369's `DRAWN_SETS` pin, and line 548's families test, which gains `STORY_SETS`: review 2 m6); `tests/render/gfx/projectUv.test.ts` (`turf` joins the S1 test's sets).

**Interfaces:**
- Produces:
  - `turf: TexelSet = { kind: 'texels', maps: 2, size: 512, metres: 3, strength: 2, rough: 0.95, flat: <its painted mean>, paint: groundP() }`.
    - `groundP` is ported byte for byte, at look C's defaults: soil [0.27, 0.21, 0.14], green [0.25, 0.31, 0.13], seed 41 (mockup-world.html:300–309).
    - The values come from mockup-world.html:1228 (`pbr(512, groundP({}), 2)`, strength 2) and :712–714 (look C's ground at `projUV(geo, 3)`, 3 m a copy).
  - `shaftplate: TexelSet = { kind: 'texels', maps: 1, size: 512, metres: 2, strength: 0, rough: 1, flat: <its painted mean>, paint: shaftPlate(17) }`. It is pure and seeded (no `Math.random`), and is a detail albedo, since the shaft's palette is its vertex colours:
    - plates 2 m a copy, with a seam round each;
    - rivets along the seams;
    - rust streaks running down from the rivets;
    - grime gathered in the plates' lower third.
  - Its linear mean is between 0.80 and 0.95 in every channel, **unless C4 step 1(b) rules another mean, which then sets the range** (review 2 m7). So vertex colour × plate stays within −15 %/+10 % of today's display level without a gain: `setLamp` writes `.color`, so the gain cannot ride there (PC3).
  - `export const STORY_SETS: Readonly<Record<string, SetSpec>> = { shaftplate }`, and `export const STORY_DRAWN_SETS: readonly string[]` (frozen).

- [ ] **Step 1: Write the failing tests.** In `groundSets.test.ts`:
  - `turf` joins the `describe.each` list (opaque, tiles, unit normals, a pinned `fnv`) and the wrap test;
  - the mockup extraction gains `groundP`, `html.slice(html.indexOf('function groundP'), html.indexOf('function dirtP'))`, and `Mockup` gains `'groundP'`;
  - add:

```ts
test("turf is the mockup's look C ground: groundP at its defaults, 512, 3 m a copy, strength 2", () => {
  expect(GROUND_SETS.turf).toMatchObject({ kind: 'texels', size: 512, maps: 2, metres: 3, strength: 2, rough: 0.95 });
  const ours = (GROUND_SETS.turf as TexelSet).paint, theirs = mockup.groundP();
  for (let i = 0; i < 60; i++) {
    const u = ((i * 37) % 101 + 0.5) / 101, v = ((i * 53) % 97 + 0.5) / 97, a = texel(), b = texel();
    ours(u, v, a);
    theirs(u, v, b);
    expect([a.r, a.g, a.b, a.h]).toEqual([b.r, b.g, b.b, b.h]);
  }
  expect(setKey('turf', 'high')).toBe('turf@512');
  expect(setKey('turf', 'low')).toBe('turf@256'); // Low pays half a side (Review Focus 2)
});
```

  In `storySets.test.ts`, on `paintAll('shaftplate@64')`:
  - opaque;
  - tiles (the seam bound of groundSets.test.ts:64–69);
  - wraps exactly a copy over in u and v;
  - the same bytes every time (pinned `fnv`);
  - `setKey('shaftplate', 'low')` is `'shaftplate@256'`;
  - its `flat` within 2 of the painted mean;
  - every channel's linear mean in C4 step 1(b)'s ruled range ([0.80, 0.95] unless it rules otherwise).

  In `paintSets.test.ts`:

```ts
expect(STORY_DRAWN_SETS).toEqual(['shaftplate']);
expect(Object.isFrozen(STORY_DRAWN_SETS)).toBe(true);
expect(DRAWN_SETS).toEqual(['shaftplate', ...Object.keys(PEOPLE_SETS), ...BASE_SETS, ...MAZE_DRAWN_SETS, 'huskstone', 'huskroot']); // the trailer's plate painted first (PC10)
expect(DRAWN_SETS).not.toContain('turf'); // asked at the run's build, long before the ending (PC10)
```

  And the families test at paintSets.test.ts:548 gains the story's family (review 2 m6). Its title becomes "…SETS is the checker and the nine families", and its list:

```ts
const families = [BUILDING_SETS, GROUND_SETS, PLANT_CARDS, FX_CARDS, MAZE_SETS, MAZE_CARDS, PEOPLE_SETS, HUSK_SETS, STORY_SETS];
```

  In `projectUv.test.ts`, the S1 test's `sets` gains `'turf'` (its linear mean pinned in `LINEAR_MEANS`, within 1 % at 64, 256 and 512).

- [ ] **Step 2: Run them.** `npx vitest run tests/render/gfx/groundSets.test.ts tests/render/gfx/storySets.test.ts tests/render/gfx/paintSets.test.ts tests/render/gfx/projectUv.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** both sets and `turf`'s linear mean. Record the pins from the first green run. No `PAINT_VERSION` bump (PC9: new sets).
- [ ] **Step 3b: The plate's picture, before the merge** (no Chrome). Paint the plate at 64 into the session's scratch folder as a PNG, beside C4 step 1's crop of `shaft` at `SHAFT_AT` from `C0`, and send both to desktop-3a through the controller. Any change they ask for lands on this lane before it merges: a change to the painter **after** C3 merges bumps `PAINT_VERSION` (PC9), which repaints every set once at the next page start.
- [ ] **Step 4: Run the tests (PASS) and the gate.** Commit: `feat(gfx): the shaft's steel plate and the ending's turf, the mockup's look C ground [storySets.ts, groundSets.ts, sets.ts]`.

### Task C4: The shaft in look C (owner: graphics; a gfx file, then a held material-only `shaft.ts` hunk)

**Why:** §5.8 names the shaft. desktop-3a's guess: mostly material, so ours.

**Files:**
- Create: `src/render/cutscene/shaftLook.ts`, `tests/render/cutscene/shaftLook.test.ts`.
- **Held:** `src/render/shaft.ts` (lines 2 and 75 only: one import, and the walls' material) and its test in `tests/render/shaft.test.ts`. They go to desktop-3a, and land in their own commit after the OK (PC-A3).

**Interfaces:**
- Consumes: `holdWith`, `projectUvPatch` and `PROJECT_UV_KEY` (C2); `shaftplate` (C3); `sessionSurfaces` (surfaces.ts:393).
- Produces, in `shaftLook.ts`:
  - `export const SHAFT_SET = 'shaftplate'`.
  - `export const SHAFT_KEY: string`: `PROJECT_UV_KEY`, or `'projUv+pool'` with the pool. **The pool's key replaces the walls' key and never adds one** (desktop-3a's Q7, review B1), so BL5's +4 holds either way.
  - `export function shaftWallMaterial(s: Surfaces = sessionSurfaces()): THREE.MeshBasicMaterial`. It is `new MeshBasicMaterial({ vertexColors: true, map: s.set(SHAFT_SET).map })`, held with `holdWith(m, SHAFT_KEY, shaftPatch)`, and keeps `.color` for `setLamp`. `shaftPatch` is `projectUvPatch`, plus the lamp pool if it is in.
  - **The lamp pool (in only if step 1's plate reads flat and dead, desktop-3a's Q7):**
    - `export const LAMP_POOL = { reach: 6, floor: 0.35 } as const` (starting values, tuned in step 5).
    - The wall's fragment colour is multiplied by `mix(floor, 1, exp(−|y − uLampY| / reach))`, where `y` is the fragment's height in the shaft's frame (`vProjP.y`, C2's varying: the walls stand at the group's origin, shaft.ts:78 and 88).
    - `export const LAMP_Y: THREE.IUniform<number>`: **one module-level uniform** (review S5, the controller's ruling). The patch binds `shader.uniforms.uLampY = LAMP_Y`, so nothing is forwarded through `holdWith` and there is one program.
    - `LAMP_Y.value` is written in the walls material's `onBeforeRender(renderer, scene, camera, geometry, object)`: the `shaftLamps` sibling's `position.y` (shaft.ts:80–81, by the name the shaft's test pins), plus the lamps' middle **in the lamps' own frame**: the centre of the cages mesh's geometry box (`shaftLampCages`, at identity in `shaftLamps`), computed once. The sibling and the middle are found once and kept. Nothing is made a frame, and no number of `shaft.ts` is copied. (A world box would count `lamps.position.y` twice: test 2 catches it.)
- The held hunk, whole (review M7: one added import, no line re-added):

```diff
 import { mergeParts, part, type Part } from './props';
+import { shaftWallMaterial } from './cutscene/shaftLook';
@@
-  const wallMat = new THREE.MeshBasicMaterial({ vertexColors: true });
+  const wallMat = shaftWallMaterial(); // look C: the shaft's plate, held at build (gfx/unlit's holdWith)
```

  With the pool in, the new line's comment adds: `; its lamp pool reads the shaftLamps group by that name (cutscene/shaftLook), which shaft.test pins` (desktop-3a's Q7).

- [ ] **Step 1: Shoot, in W-C1, and rule.**
  - Shoot `shaft` and `shaft-night` on Low, Medium and High, from the `C0` export, with `--query env=held` on Medium and High.
  - Send them to the controller and desktop-3a with three questions to rule on:
    - (a) unlit and held (PC3), or lit;
    - (b) the plate's look (plates, rivets, rust, grime) and its mean, from today's frame: there is no swatch first and no mockup or reference picture of the shaft (desktop-3a's Q7). This ruling is C3's entry;
    - (c) the lamp pool: in if the plate, on today's flat-lit walls, would read flat and dead.
  - **Mark the step blocked** until the rulings come, and carry on with C2's work, which does not depend on them.
- [ ] **Step 2: Write the failing tests.** In `tests/render/cutscene/shaftLook.test.ts`:

```ts
test('the walls\' material: held at build on one program, the plate\'s map, vertex colours, a colour setLamp can write', () => {
  const a = shaftWallMaterial(), b = shaftWallMaterial();
  for (const m of [a, b]) {
    expect(m).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(m.vertexColors).toBe(true);
    expect(isHeld(m)).toBe(true);
    expect(m.map).toBe(sessionSurfaces().set(SHAFT_SET).map); // a real texture from the start: its stand-in, then its paint
  }
  expect(a.onBeforeCompile).toBe(b.onBeforeCompile);
  expect(a.customProgramCacheKey()).toBe(`${DISPLAY_HOLD_KEY}:${SHAFT_KEY}`);
  a.color.setScalar(0.08); // setLamp's write at the lamps' lowest: a uniform
  expect(a.color.r).toBe(0.08);
});

test('Q7: the walls add one program and the pool adds none: the shaft keys two programs, with the pool or without', () => {
  const shaft = createShaft();
  (shaft.group.getObjectByName('shaftWalls') as THREE.Mesh).material = shaftWallMaterial();
  const scene = new THREE.Scene();
  scene.add(shaft.group);
  holdDisplaySets(scene);
  const keys = new Set<string>();
  shaft.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) keys.add(((o as THREE.Mesh).material as THREE.Material).customProgramCacheKey()); });
  expect([...keys].sort()).toEqual([DISPLAY_HOLD_KEY, `${DISPLAY_HOLD_KEY}:${SHAFT_KEY}`].sort()); // the cages and bulbs share DisplayHold's
  shaft.dispose();
});

test('the lamp pool follows the lamps up the shaft, as far as setLift carries them, on one module-level uniform', () => {
  const shaft = createShaft(), walls = shaft.group.getObjectByName('shaftWalls') as THREE.Mesh;
  const lamps = shaft.group.getObjectByName('shaftLamps')!, m = shaftWallMaterial();
  walls.material = m;
  const call = () => m.onBeforeRender({} as never, {} as never, {} as never, walls.geometry, walls, null as never);
  shaft.setLift(0); call();
  const low = LAMP_Y.value, lowY = lamps.position.y;
  shaft.setLift(1); call();
  const high = LAMP_Y.value, highY = lamps.position.y;
  expect(high - low).toBeCloseTo(highY - lowY, 6); // the pool's middle rides with the lamps (shaft.ts:91–94)
  expect(low).toBeGreaterThan(lowY); // the lamps' own middle, in their frame, above their origin: a world box would fail this
  const s = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} } as never as THREE.WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(s, {} as THREE.WebGLRenderer);
  expect(s.uniforms.uLampY).toBe(LAMP_Y); // review S5
  shaft.dispose();
});
```

  The third test is written only if step 1 rules the pool in; the second stands either way.

  And the held test, in `tests/render/shaft.test.ts`. It counts the shaft's meshes with `traverse`, since the shaft is hidden (shaft.ts:74) and `drawCost` sees only what is shown (review S4). (desktop-3a final read, F1): three's compile links a hidden mesh's program (its materials by `traverse`, WebGLRenderer.js:1463; only its lights by `traverseVisible`, :1412) but draws nothing. The shaft's pipelines are built by MainWarm's draw, which shows the hidden `shaft` group for it (mainWarm.ts:137–141). That matters because the shaft's first real draw is the opening cutscene. MainWarm's draw under a `visible = false` group is pinned by tests/render/gfx/mainWarm.test.ts:154 (line 167, the `figure` in the hidden `pool`).

```ts
test('look C: the walls wear the shaft\'s plate, held at build; the cages and bulbs stay as they were, held at the compile', () => {
  const shaft = createShaft();
  const mat = (name: string) => (shaft.group.getObjectByName(name) as THREE.Mesh).material as THREE.MeshBasicMaterial;
  expect(isHeld(mat('shaftWalls'))).toBe(true);
  expect(mat('shaftWalls').map).toBe(sessionSurfaces().set(SHAFT_SET).map);
  for (const name of ['shaftLampCages', 'shaftBulbs']) {
    expect(isHeld(mat(name)), name).toBe(false); // held by their group's name at the kit's compile, as today (unlit.ts:79)
    expect(mat(name).map, name).toBeNull();
  }
  const scene = new THREE.Scene();
  scene.add(shaft.group);
  expect(holdDisplaySets(scene)).toBe(2); // the cages and the bulbs; the walls already are
  let meshes = 0;
  shaft.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; }); // every mesh, hidden or not: compile links each, MainWarm draws each (desktop-3a final read, F1)
  expect(meshes).toBe(3); // no new draw (PC5)
  shaft.dispose();
});
```

- [ ] **Step 3: Run them.** `npx vitest run tests/render/cutscene/shaftLook.test.ts` (FAIL: no module). `npx vitest run tests/render/shaft.test.ts -t "look C"` on the lane without the hunk (FAIL).
- [ ] **Step 4: Implement `shaftLook.ts`.** Run its tests (PASS) and the gate. The shaft does not wear it until the hunk lands, so it commits alone: `feat(gfx): the shaft's walls in look C, a steel plate held as the shaft is [cutscene/shaftLook.ts]` (with `, and the lamps' pool` if it is in).
- [ ] **Step 5: The scratch apply, and pictures** (review S4).
  - Apply the hunk and its held test in the lane's worktree, uncommitted. Run `npx vitest run tests/render/shaft.test.ts tests/render/cutscene/shaftLook.test.ts` and the gate. Expected: PASS. A failure is fixed in `shaftLook.ts` or in the hunk before anything is sent.
  - With the hunk still applied, shoot `shaft` and `shaft-night` against step 1's befores, on Low, Medium and High, with `env=held` on both sides of Medium and High.
  - The bound: the shaft's mean at `SHAFT_AT` within −15 %/+10 % of before, with the pool's floor taken into account if it is in. The look is desktop-3a's call.
  - Tune `LAMP_POOL`'s `reach` and `floor` one value a commit, each with its pair of pictures.
- [ ] **Step 6: The held-hunk stop.**
  - Write the hunk with `git diff -- src/render/shaft.ts tests/render/shaft.test.ts > sdd/2026-11-28-graphics-stage5-husks/task-c4-hunk-shaft.diff`, then take it off with `git apply -R` on that file. Send it with step 5's pictures and test output.
  - Send it to desktop-3a for its OK, and **mark the step blocked** with the reason "`shaft.ts` is the story session's: the material swap waits for its OK". Carry on with C5 and C6.
  - On the OK, apply it byte-equal with `git apply`, run the tests (PASS) and the gate, and commit it alone: `feat(shaft): the walls wear look C's steel plate [shaft.ts]`.

### Task C5: The story props in close-up (owner: split. Graphics supplies `propLooks.ts`, its tests, the warm group and pictures; desktop-3a's lane wires `storyProps.ts`)

**Why:** §5.8's "story props" and "the cutscenes' sets", as the cutscenes film them close up. desktop-3a's guess: the close-ups are theirs (cameras, framing). The props' file is never-edit for graphics.

**Files (graphics):**
- Create: `src/render/cutscene/propLooks.ts`, `tests/render/cutscene/propLooks.test.ts`.

**Files (desktop-3a's lane):** `src/render/storyProps.ts`, `tests/render/lateMaterials.test.ts`, and `tests/render/storyProps.test.ts` if they want it. Graphics writes the hand-off (step 5), never the file.

**Interfaces:**
- Consumes: `projectUv` and `flatGain` (C2); the sets `mazerock` (mazeSets.ts:305), `timber` (buildingSets.ts:208) and `bark` (groundSets.ts:106), all in `DRAWN_SETS` already; `mainKind` (mainWarm.ts:49) and `depthKind` (shadowWarm.ts:45) in the tests; `mergeParts` and `part` (props.ts, imported read-only) in the tests.
- Produces, in `propLooks.ts`:
  - `export type PropKind = 'stone' | 'slab' | 'trap' | 'core' | 'socket' | 'timber'`. This is storyProps.ts:18's `Kind`; the story lane's test checks they agree.
  - `export const PROP_SETS = { stone: 'mazerock', slab: 'mazerock', socket: 'mazerock', timber: 'timber', trap: 'bark' } as const`. The maze's dressed stone for what is maze stone, the base's timber for the beams, and the yard's bark for the trap's logs.
  - `export interface PropLooks`:
    - `body(kind: PropKind, state: string): THREE.MeshStandardMaterial | null`: the material a prop's body wears in that state. It is null for `core` in every state (PC4), and for `trap` in `lit` (its flames are cones: Q6), so the body keeps `partsMaterial` or `coreMaterial`. The same object every call.
    - `readonly warm: THREE.Group`: named `storyPropWarm`. It holds one mesh per material `body` hands out (3: stone, timber, bark). Each is hidden, casts, receives, is one triangle, and has the layout `mergeParts` gives (position, normal, colour; Float32, non-indexed).
    - `dispose(): void`: frees the three materials and the warm geometry, never the session's set textures.
  - `export function propLooks(s: Surfaces = sessionSurfaces()): PropLooks`. Each material is:
    - `projectUv(new MeshStandardMaterial({ map, normalMap, roughnessMap, roughness: roughnessMap ? 1 : set.rough, metalness: 0, vertexColors: true, side: THREE.DoubleSide }))`, with `color` = `flatGain(set)`;
    - `DoubleSide`, as `partsMaterial` is (props.ts:72–74), so the story's parts read from any side;
    - and `flatGain` keeps the props' authored palette (`STONE` 0x706a60 and the rest, storyProps.ts:39–60) as their means.

- [ ] **Step 1: Shoot, in W-C1 (the close-ups, from `C0`), and rule** (review S8: this step joins W-C1).
  - The close-ups on Low and High; `husk-burns` and `story-trap-burnt` also on Medium with `env=held`.
  - One question is left to rule on: **(a) the sets per kind** (`PROP_SETS`).
  - Two were ruled on rev 1 and are not asked again:
    - the trap's flames stay cones on `partsMaterial` (the controller's Q6). If the `husk-burns` pictures read toy-like, desktop-3a places the base's fire FX (`buildFireFx`, fire.ts:412) at the trap later, in their own lane: new draws, no new programs, since the base's FX are compiled already (desktop-3a's Q6);
    - plain stone on the story props, `projectUv` alone, no canyon light (the controller's Q8).
- [ ] **Step 2: Write the failing tests** in `tests/render/cutscene/propLooks.test.ts`:

```ts
const kinds: Array<[PropKind, string]> = [['stone', 'fallen'], ['slab', 'shut'], ['slab', 'open'], ['trap', 'set'], ['trap', 'burnt'], ['socket', 'empty'], ['socket', 'filled'], ['timber', 'jammed']];

test('each prop and state wears its set, projected, its authored palette kept; the core and the lit trap keep theirs', () => {
  const looks = propLooks();
  for (const [kind, state] of kinds) {
    const m = looks.body(kind, state)!;
    expect(m.map, `${kind} ${state}`).toBe(sessionSurfaces().set(PROP_SETS[kind as keyof typeof PROP_SETS]).map);
    expect(m.customProgramCacheKey()).toBe(PROJECT_UV_KEY);
    expect(m.vertexColors).toBe(true);
    expect(m.side).toBe(THREE.DoubleSide);
    expect(m.color.equals(flatGain(PROP_SETS[kind as keyof typeof PROP_SETS]))).toBe(true);
    expect(looks.body(kind, state)).toBe(m); // the same object every call
  }
  for (const state of ['loose', 'carried', 'socketed']) expect(looks.body('core', state)).toBeNull(); // PC4
  expect(looks.body('trap', 'lit')).toBeNull();
  looks.dispose();
});

test('PC5: every material body hands out has a hidden twin in warm, of the props\' own main and depth kind', () => {
  const looks = propLooks();
  const mats = new Set(kinds.map(([k, s]) => looks.body(k, s)!));
  const twins = looks.warm.children as THREE.Mesh[];
  expect(twins.length).toBe(mats.size); // 3: stone, timber, bark
  for (const m of mats) {
    const twin = twins.find((t) => t.material === m)!;
    expect(twin.visible).toBe(false);
    expect(twin.castShadow && twin.receiveShadow).toBe(true);
    const prop = new THREE.Mesh(mergeParts([part(new THREE.BoxGeometry(1, 1, 1), 0x706a60, [0, 0, 0])]), m);
    prop.castShadow = prop.receiveShadow = true;
    expect(mainKind(twin)).toBe(mainKind(prop)); // the build's main warm draws its pipeline
    expect(depthKind(twin)).toBe(depthKind(prop)); // and the shadow warm its depth program
  }
  looks.dispose();
});

test('dispose frees the materials and the twins\' geometry, never the session\'s textures', () => {
  const looks = propLooks(), m = looks.body('stone', 'fallen')!, map = m.map!;
  let freed = 0, textures = 0;
  m.addEventListener('dispose', () => freed++);
  map.addEventListener('dispose', () => textures++);
  looks.dispose();
  expect(freed).toBe(1);
  expect(textures).toBe(0);
});
```

- [ ] **Step 3: Run them.** `npx vitest run tests/render/cutscene/propLooks.test.ts`. Expected: FAIL (no module).
- [ ] **Step 4: Implement `propLooks.ts`.** Run the tests (PASS) and the gate. Commit: `feat(gfx): the story props' look C materials and their warm twins, for the story's lane to wear [cutscene/propLooks.ts]`.
- [ ] **Step 5: The hand-off to desktop-3a's lane** (`sdd/2026-11-28-graphics-stage5-husks/task-c5-handoff.md`, sent through the controller). **It is sent once step 4's `propLooks.ts` is merged into `gfx/real-world`**, and their lane is cut from that head (desktop-3a's C5). It holds the four things they wire, and the test to pin them, as written; the wiring and the test are theirs:
  1. `StoryPropsView`'s constructor makes `propLooks()` and adds its `warm` to the scene, as `burnLight` is (storyProps.ts:243–246), so the run's compile and both warms reach it.
  2. In `show()`, the body's material is `looks.body(kind, p.state) ?? (kind === 'core' ? this.coreMaterial : this.plain)`. A swap between programs compiled at build compiles nothing.
  3. `dispose()` removes `warm` and calls `looks.dispose()`.
  4. In `tests/render/lateMaterials.test.ts`:

```ts
test('the story props in look C: every kind and state shown wears a material whose twin was in the scene from construction', () => {
  const scene = new THREE.Scene(), v = new StoryPropsView(scene);
  const warm = scene.getObjectByName('storyPropWarm')!;
  expect(warm).toBeDefined(); // before any prop is shown: the run's compile walks it
  const twins = new Map((warm.children as THREE.Mesh[]).map((t) => [t.material, t]));
  for (const [id, state] of [['stone', 'fallen'], ['slab', 'shut'], ['slab', 'open'], ['trap', 'set'], ['trap', 'burnt'], ['socket', 'empty'], ['socket', 'filled'], ['timber', 'jammed']] as const) { // (desktop-3a final read, F2): propLooks' own list, socket empty too
    v.apply([{ id, state, x: 0, z: 0, yaw: 0 }]);
    const body = scene.getObjectByName(`story-${id}`) as THREE.Mesh;
    expect(mainKind(body), `${id} ${state}`).toBe(mainKind(twins.get(body.material as THREE.Material)!));
  }
  v.dispose();
  expect(scene.getObjectByName('storyPropWarm')).toBeUndefined();
});
```

  Beside the four, the hand-off says:
  - their lane keeps every name, look, glow, light, placement and state as they are, and graphics re-shoots step 1's views on `S-base` and `S-head` (step 6);
  - (rev 2's question about an `exitSites` pin is answered and done, so the hand-off no longer asks it: b669580, C1 step 0 (desktop-3a final read, N4).)
- [ ] **Step 6: Pictures on their SHA.**
  - The close-ups, before (`S-base`) and after (`S-head`), on Low and High, with `env=held` on High.
  - The bounds:
    - each prop's crop mean within ±10 % of before (`flatGain` keeps the palette);
    - the core's exhibits unchanged within 1/255 (`storycore`, `storyloose5`; PC4).
  - `story-programs` alone on a fresh page, on Low and High: before = after.
  - The trap's logs go bark (`set`), plain (`lit`: `body` is null, so the embers keep `partsMaterial`, storyProps.ts:122–127), then bark again (`burnt`). The report shows `husk-burns` at the light-up and the burn for that step, and says whether the swap reads as a jump.
  - **If it reads as a jump, the fix is desktop-3a's, not Part C's** (desktop-3a final read, F3). Their lane would split the lit stack's flames (the three cones, storyProps.ts:124–126) into a mesh of their own in `storyProps.ts`, so the logs keep bark through `lit`, and `body('trap', 'lit')` then hands out bark for the logs. Part C changes nothing for it but that one `body` entry, on their ask, with its warm twin already there (bark's).
  - The report says what differs, most visible first. desktop-3a judges the look.

### Task C6: The ending's ground (owner: split. Ours: `turf`, `slopeLook.ts` and a held material-only `beyond.ts` hunk; theirs: the slope's shape, the sky's objects, and everything placed on the slope)

**Why:** §5.8's "the grass slope beyond the exit". desktop-3a's guess: mixed, the shape theirs and the ground ours.

**Files:**
- Create: `src/render/cutscene/slopeLook.ts`, `tests/render/cutscene/slopeLook.test.ts`.
- **Held:** `src/render/beyond.ts` (one import after line 6; line 110, the slope's material) and its test in `tests/render/beyond.test.ts`. They go to desktop-3a, and land in their own commit after the OK.

**Interfaces:**
- Consumes: `projectUv`, `flatGain` (C2), `turf` (C3); in the B8 guard, read-only, `spawnHusks` (nightFlow.ts:37–39), `cellCenter` and `N` (grid.ts:3, :72–75) and `ACT34_SCENES` (act34.ts:288).
- Produces, in `slopeLook.ts`:
  - `export const SLOPE_SET = 'turf'`.
  - `export function slopeMaterial(s: Surfaces = sessionSurfaces()): THREE.MeshStandardMaterial`. It is `projectUv(new MeshStandardMaterial({ map, normalMap, roughness: turf.rough, metalness: 0, vertexColors: true }))` with `color = flatGain('turf')`, on `FrontSide` (beyond.test.ts:70–82 pins it). The slope's authored vertex colours (its green scatter and far haze) stay under the turf (the controller's Q5).
- The held hunk, whole:

```diff
 import { glowMaterial } from './props';
+import { slopeMaterial } from './cutscene/slopeLook';
@@
-  const slope = new THREE.Mesh(slopeGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
+  const slope = new THREE.Mesh(slopeGeometry(), slopeMaterial()); // look C: the mockup's ground, projected from above
```

- [ ] **Step 1: Shoot, in W-C1, the befores.**
  - Shoot `ending`, `ending-out`, `ending-back` and `ending-sky` on Low, Medium and High, from `C0`, with `env=held` on Medium and High.
  - The turf's colour is ruled (Q5), so this step asks nothing of its own: it is C6's befores, and C7 step 1's question is asked on the same pictures.
- [ ] **Step 2: The B8 guard, the lane's first commit** (review S3 and S8). Before any other change on C6's lane, write this test in `tests/render/cutscene/slopeLook.test.ts`, run it (PASS: it pins today's world), run the gate, and commit it alone: `test(gfx): B8's guard: the ending's slope lies outside the grid, every Husk stands on a grid cell at y = 0 [slopeLook.test.ts]`.

```ts
test('B8: the slope lies outside the grid and every Husk stands on a grid cell at y = 0 (spill counts the eye over y = 0: herd.ts:362–365)', () => {
  const edge = (N / 2) * CONFIG.CELL; // the grid's outer edge, from its middle (grid.ts:60 and 74)
  for (const seed of [1, 7, 42, 2026]) {
    const w = createWorld(seed), b = createBeyond(w.exit);
    b.group.updateMatrixWorld(true);
    const slope = b.group.getObjectByName('slope') as THREE.Mesh, pos = slope.geometry.getAttribute('position'), v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(slope.matrixWorld);
      expect(Math.max(Math.abs(v.x), Math.abs(v.z)), `seed ${seed}, vertex ${i}`).toBeGreaterThanOrEqual(edge - 1e-6);
    }
    for (const h of spawnHusks(w, 1)) {
      const c = cellCenter(w.burrows[h.id]);
      expect([h.x, h.z], `seed ${seed}, husk ${h.id}`).toEqual([c.x, c.z]); // core/husk.ts:75–77
      expect(Math.max(Math.abs(h.x), Math.abs(h.z))).toBeLessThan(edge);
      expect('y' in h).toBe(false); // a Husk has no height, nor has the herd's figure (herd.ts:47–64): it stands on y = 0
    }
    b.dispose();
  }
  expect(ACT34_SCENES.ending!.cast).toEqual([]); // the ending's crowd are people, outside the herd's cull (act34.ts:255)
});
```

  - **Why the guard holds** (desktop-3a's C6): the herd's cull reads `spill(ahead.eyeY, …)` (herd.ts:251), and its note says only ground falling under y = 0 could make that too small (herd.ts:362–365). The only such ground is the slope. The test pins that the slope stands wholly outside the grid, that Husks spawn on grid cells and carry no height, and that the ending casts no one. The ending's crowd are people (people.ts), never Husks, so nothing the herd culls ever stands on the slope.
- [ ] **Step 3: Write the failing tests** in `tests/render/cutscene/slopeLook.test.ts`:

```ts
test('the slope\'s material: turf, projected from above, faces up as the slope does, its palette kept', () => {
  const m = slopeMaterial();
  expect(m.map).toBe(sessionSurfaces().set(SLOPE_SET).map);
  expect(m.normalMap).toBe(sessionSurfaces().set(SLOPE_SET).normalMap);
  expect(m.customProgramCacheKey()).toBe(PROJECT_UV_KEY);
  expect(m.side).toBe(THREE.FrontSide);
  expect(m.vertexColors).toBe(true); // Q5: the slope's own colours stay under the turf
  expect(m.color.equals(flatGain(SLOPE_SET))).toBe(true);
});

test('on the slope, the projection is the top face\'s: u along the wall, v back toward the door, in metres', () => {
  const out: [number, number] = [0, 0];
  expect(projectedUv(12, -3.4, 40, 0.05, 0.99, -0.1, out)).toEqual([12, -40]);
});
```

  And the held test, in `tests/render/beyond.test.ts`. It counts the beyond's meshes with `traverse`, since the beyond is hidden (beyond.ts:133) and `drawCost` sees only what is shown (review S4). (desktop-3a final read, F1): three's compile links a hidden mesh's program (its materials by `traverse`, WebGLRenderer.js:1463; only its lights by `traverseVisible`, :1412) but draws nothing. The beyond's pipelines are built by MainWarm's draw, which shows the hidden `beyond` group for it (mainWarm.ts:137–141). That matters because the beyond's first real draw is under the ending's flash. MainWarm's draw under a `visible = false` group is pinned by tests/render/gfx/mainWarm.test.ts:154 (line 167, the `figure` in the hidden `pool`).

```ts
test('look C: the slope wears the turf, compiled with the beyond at build; the sky and the sun stay as they are', () => {
  const b = createBeyond(W.exit);
  const slope = b.group.getObjectByName('slope') as THREE.Mesh, m = slope.material as THREE.MeshStandardMaterial;
  expect(m.map).toBe(sessionSurfaces().set(SLOPE_SET).map);
  expect(m.customProgramCacheKey()).toBe(PROJECT_UV_KEY);
  expect(slope.receiveShadow).toBe(true);
  let meshes = 0;
  b.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; }); // every mesh, hidden or not: compile links each, MainWarm draws each (desktop-3a final read, F1)
  expect(meshes).toBe(3); // no new draw
  const scene = new THREE.Scene();
  scene.add(b.group);
  expect(holdDisplaySets(scene)).toBe(2); // the sky and the sun, as before (the slope is lit, never held)
  b.dispose();
});
```

- [ ] **Step 4: Run them.** `npx vitest run tests/render/cutscene/slopeLook.test.ts` (FAIL: no module). `npx vitest run tests/render/beyond.test.ts -t "look C"` without the hunk (FAIL).
- [ ] **Step 5: Implement `slopeLook.ts`.** Run its tests (PASS) and the gate. Commit alone: `feat(gfx): the ending's slope material in look C, the mockup's ground under the slope's own colours [cutscene/slopeLook.ts]`.
- [ ] **Step 6: The scratch apply, and pictures** (review S4).
  - Apply the hunk and its held test in the lane's worktree, uncommitted. Run `npx vitest run tests/render/beyond.test.ts tests/render/cutscene/slopeLook.test.ts` and the gate. Expected: PASS.
  - With it still applied, shoot the four ending views against step 1's befores, on Low, Medium and High, with `env=held` on both sides of Medium and High. The bounds:
    - the slope's crops (the grass under the people at `ending-out`; the near grass at `ending-sky`) mean within ±10 % of before, and green-dominant (G > R and G > B);
    - the people's crops within ±5 % (the slope lights them only by bounce).
- [ ] **Step 7: The ending guard (P4) and the held-hunk stop.**
  - With the hunk still applied, re-read C16 on Medium and High at `ending`: sun core 4 × 4 at 1842,688, every channel ≥ 250; halo at 2083,672 ≥ 0.915.
  - Write the hunk with `git diff -- src/render/beyond.ts tests/render/beyond.test.ts > sdd/2026-11-28-graphics-stage5-husks/task-c6-hunk-beyond.diff`, then take it off with `git apply -R` on that file.
  - Send it to desktop-3a with the pictures, the test output and the guard's numbers, and **mark the step blocked** with the reason "`beyond.ts` is the story session's: the slope's material waits for its OK".
  - On the OK, apply it byte-equal with `git apply`, run the tests (PASS) and the gate, and commit alone: `feat(beyond): the slope wears look C's turf [beyond.ts]`.

### Task C7: The ending's sky and fog (owner: split, ruling-gated. Ours: an ending `Sky` as a held `sky.ts` hunk; theirs: `Game.ts`'s pick)

**Why:** §5.8: "The ending's open sky uses the same sky and light, with fog pushed far out, and is checked like any other view."
- Today the ending already draws the game's MORNING light and fog, through `skyAt(ENDING_LIGHT)` (the `const` at Game.ts:85, its comment at :84; the pick at :906), `FOG_DAY`'s 110 m against the held night's 25 m.
- `keepSkyFog` keeps the Sky's own fog colour there (scene.ts:72–84; Game.ts:909).
- In front of the game's dome it also draws its own held dawn half-dome and sun card (beyond.ts:90–124), which the ending guard is calibrated on (R9-4). **They stay** (the controller's Q4): they move only if step 1's pictures show a seam, as PC-A7 says.
- **What today's fog leaves of the slope,** worked out from `fogDensity` and `fogLeftAt` (skyLook.ts:19–27; `FOG_LEFT_AT_FAR.day` 0.05, skyLook.ts:13): under the 110 m fog a thing keeps `exp(−(d · fogDensity(110))²)` of its colour, so 41 % at 60 m, 30 % at 70 m and about 20 % at 80 m, the slope's far end. So the slope's far half is mostly fog today. Whether that reads lost is step 1's picture.
- **The far plane does not move** (review M10). `skyView` keeps it at `viewFar(FOG_DAY)`, 130 m (`VIEW_FAR`, scene.ts:138; `skyView` at scene.ts:154–157), for any `fogFar` of 110 m or more. A thinner fog leaves more of a thing at 130 m, and the far plane cuts it there with no fog in front:

  | `fogFar` | 60 m | 80 m | 100 m | 130 m (the far plane) |
  |---|---|---|---|---|
  | 110 (today) | 41 % | 21 % | 8 % | 2 % |
  | 160 | 66 % | 47 % | 31 % | 14 % |
  | 200 | 76 % | 62 % | 47 % | 28 % |
  | 300 | 89 % | 81 % | 72 % | 57 % |

  Rev 1's 300 m would leave 57 % of whatever the far plane cuts. So the candidates are **160 m and 200 m**, and each is checked for a hard edge at 130 m (step 4).

**Files (only if step 1 rules the fog pushed):**
- **Held:** `src/render/sky.ts` and its test in `tests/render/sky.test.ts`. `sky.ts` is a §9 hot file, so the change goes to desktop-3a as a hunk and lands in its own commit after the OK (review B2; PC-A3).
- desktop-3a's lane: `src/game/Game.ts:906`, the pick.

**Interfaces (only if step 1 rules the fog pushed):**
- Produces, in `sky.ts`:
  - `export const ENDING_FOG_FAR`: the value step 4's pictures rule, 160 or 200.
  - `export const ENDING_SKY: Readonly<Sky>`: `Object.freeze({ ...skyAt({ day: 1, phase: 'day', t: 0 }), fogFar: ENDING_FOG_FAR })`, the same time point as `ENDING_LIGHT` (Game.ts:85). It is made once, so a frame makes nothing. Its exposure is MORNING's 0.85, so the guard's calibration holds.
- The story lane's pick, at Game.ts:906: `const sky = this.beyondShown ? ENDING_SKY : skyAt(tp), look = skyView(sky);`.

- [ ] **Step 1: Shoot, in W-C1 (C6 step 1's pictures), and rule.**
  - One question: **is the slope's far half lost in the 110 m fog at `ending-sky` and `ending-out`?** (The arithmetic above says its far end keeps about a fifth of its colour.)
  - The dome and card are not asked again (Q4).
  - If the answer is no, the task closes with the pictures and the guard's numbers, and §5.8's line is recorded as met. Steps 2–5 are not run.
- [ ] **Step 2: Write the failing test** (only if step 1 rules the push), in `tests/render/sky.test.ts`:

```ts
test('the ending\'s Sky is the morning\'s, fog pushed out: the light, exposure, background and far plane unchanged', () => {
  const morning = skyAt({ day: 1, phase: 'day', t: 0 });
  expect({ ...ENDING_SKY, fogFar: morning.fogFar }).toEqual(morning);
  expect([160, 200]).toContain(ENDING_SKY.fogFar);
  expect(Object.isFrozen(ENDING_SKY)).toBe(true);
  expect(skyView(ENDING_SKY)).toEqual(skyView(morning)); // the far plane stays viewFar(FOG_DAY), 130 m (scene.ts:154–157)
  expect(fogDensity(ENDING_SKY.fogFar)).toBeLessThan(fogDensity(morning.fogFar)); // fogDensity: gfx/skyLook.ts:25
});
```

- [ ] **Step 3: The scratch apply.** On C7's lane, write the test and `ENDING_SKY` in the worktree, uncommitted. Run `npx vitest run tests/render/sky.test.ts` (FAIL before `ENDING_SKY`, PASS after) and the gate.
- [ ] **Step 4: Pictures, with a scratch pick** (review M10). With the hunk still applied, apply the one-line pick at Game.ts:906 from a scratch diff (`sdd/2026-11-28-graphics-stage5-husks/task-c7-pick.diff`, `git apply`), for the shoot only: graphics never commits it. Shoot once with `ENDING_FOG_FAR` at 160 and once at 200.
  - Shoot the four ending views on Medium and High with `env=held`, against C6 step 1's befores.
  - **The hard-edge check:** at `ending-back` (looking back at the wall and the door) and `ending-sky`, no line or band shows where the far plane cuts at 130 m, at the crop the report names. A hard edge rules that value out. If both show one, the push is dropped and the task closes as in step 1's "no".
  - Re-read C16 (P4) and C6 step 6's slope bounds on the chosen value.
  - Take the pick off with `git apply -R` on its diff (never `git checkout --` or `git restore`).
- [ ] **Step 5: The held-hunk stop.**
  - Write the hunk with `git diff -- src/render/sky.ts tests/render/sky.test.ts > sdd/2026-11-28-graphics-stage5-husks/task-c7-hunk-sky.diff`, then take it off with `git apply -R` on that file.
  - Send it to desktop-3a with step 4's pictures, the test output, the guard's numbers and the one-line pick for their lane. **Mark the step blocked** with the reason "`sky.ts` is a §9 hot file: the ending's Sky waits for desktop-3a's OK".
  - On the OK, apply it byte-equal with `git apply`, run the tests (PASS) and the gate, and commit it alone: `feat(sky): the ending's Sky, the morning's with its fog pushed out [sky.ts]`.
- [ ] **Step 6: The guard on their SHA.**
  - On `S-head` (their pick landed), re-shoot the four ending views on Medium and High with `env=held`, against `S-base`. Re-read C16 (P4) and the slope's bounds from C6 step 6.
  - A guard miss goes back to them with the numbers. The ending guard is never tuned past.

### Task C8: The lantern (owner: graphics if C8 is cut before stage 3 Task 16, with a held `scene.ts` hunk; every flip to desktop-3a before the commit)

**Why:** the stage 4 hand-off carries "the lantern" into stage 5 (line 221). SR-3 rules its direction (P7). desktop-3a set its owner, target and condition on 2026-11-29 (s3 `story-rulings.md`, SR-3's last four lines; s5 ledger line 248), the controller its solve (ledger line 267, review S6), and desktop-3a its ceiling (ledger line 271).

**Scope** (E5; the owner rule, desktop-3a's Q2):
- **Whichever of stage 3 Task 16 and C8 is cut first carries SR-3. The other only re-reads its numbers.** One lane per light.
- **If C8 is cut first,** it carries SR-3: steps 1–5 below. Task 16 then re-reads on its own lane.
- **If Task 16 was cut first,** C8 runs step 1's befores and step 4's re-reads with Part C's pieces in, and changes nothing unless desktop-3a asks after seeing the story's night views. Steps 2, 3 and 5 are not run.
- **No cast** (PC6; the controller's Q3). The cast path is kept, not executed, in Appendix A.
- `CONFIG.LANTERN_RANGE` unchanged (PC7): it is the map memory's 15 m, a gameplay number. **The levers are intensity and decay, never the range.**

**The target** (SR-3, desktop-3a): the look C mockups' **0xffd3a2** ("about 2700 K, as the eye adapted to it sees it", mockup-maze.html:851–852), **decay 2**, its intensity re-solved. The mockups' ±4 % flicker (mockup-husks.html:2087) is not in this plan: it would move every lantern picture between frames, and the brightness A/Bs need a still lantern. desktop-3a may ask for it as its own item.

**Files:**
- **Held:** `src/render/scene.ts:177–179` (`LANTERN_COLOR`, `LANTERN_INTENSITY`, `LANTERN_DECAY`) and its tests in `tests/render/scene.test.ts` (Task 8 F1-1 at lines 701–719; its `toBeCloseTo(12, 10)` at :711).

**Interfaces:**
- Unchanged: `setLantern(on)` (scene.ts:371–373), `nightExposure`'s divide (scene.ts:370), `LANTERN_AT` (scene.ts:180), the light's `distance` (`CONFIG.LANTERN_RANGE`), and `castShadow = false` (scene.ts:364).

**The solve** (review S6, the controller's ruling). The intensity is solved on SR-3's **binding** bound: R8-1's floor reach at 5 m and at 10 m, and the Husk at 10 m with the lantern on, each no more than 15 % below today. With a steeper decay the far one binds, so the solve holds the 10 m floor at −15 %.
- **The arithmetic,** in linear light, as a guide only. three r187's point light falls off as `1 / max(d^decay, 0.01) × saturate(1 − (d / distance)^4)^2` (lights_pars_begin.glsl.js:56–69). The window term is the same on both sides (`distance` stays 15 m), so it cancels. The lantern is about 1.35 m over the floor (the eye's 1.7 m, `LANTERN_AT`'s −0.35), so a floor point `x` m out is `d = √(x² + 1.35²)` from it. 0xffd3a2 is 1.150 times 0xffc27a's luminance (Rec. 709 weights, each channel sRGB-decoded first). Today is decay 1.3 at intensity 12.

  | decay | intensity (10 m floor at −15 %) | 1.5 m (the nearest wall) | 5 m | 13 m (the 12–14 m band) |
  |---|---|---|---|---|
  | 2 (the target) | about 44.7 | +162 % | **+36 %: past the ceiling** | −29 % |
  | 1.9 | about 35.5 | +123 % | +27 % | −27 % |
  | 1.8 | about 28.2 | +90 % | +19 % | −25 % |

  - The steepest decay that keeps 5 m within the ceiling's +30 % is about 1.94.
  - The 20 m disc lies past the lantern's 15 m cutoff, so the lantern never reaches it: that reading is a control, and should not move.
  - R8-1 reads the shot, after ACES, which squeezes the top. The pictures judge, never this table.
- **So the target alone breaks desktop-3a's ceiling** (step 4's bound 4). If the pictures agree, **the flip goes to desktop-3a, with decay as the lever**: a decay between today's 1.3 and 2 (the arithmetic's 1.9 or 1.8), which is the likely answer by their own note. C8 does not pick it.

- [ ] **Step 1: Shoot, in W-C1, the befores and three candidates.**
  - **The befores,** on Low and High, from `C0`:
    - `corridor-night-lantern`, `gate-night-5-lantern`, `hide-night`, `husk-night-10-lantern` and `husk-night-20-lantern`;
    - the look page's figures exhibit lit (check 148), and the story-core exhibits (`storycore`, `storyloose5`) under the lit lantern (P10);
    - the story's night views: `story-dark-night`, `husk-burns`, `story-stone`, `story-socket`.
  - **The candidates, pre-shot in the same window,** so desktop-3a can rule from one set of pictures: decays 2, 1.9 and 1.8, each with 0xffd3a2 and the table's intensity. Each is a scratch export of `C0` with scene.ts:177–179 set to that row (the export is the workspace's, never a worktree). The same views, on Low and High, with `env=held` on High.
  - Lay each beside maze-night-lantern.jpg and husks-C-corridor-lantern.jpg (`docs/superpowers/specs/2026-11-26-real-world-graphics/`).
  - Send the pictures and step 4's table for all three to the controller and desktop-3a. desktop-3a picks the decay from bounds 1–10 against the arithmetic's ~1.94 limit (desktop-3a final read, N1). **Mark the step blocked** until desktop-3a rules the decay. Carry on with the rest of the plan.
- [ ] **Step 2: Write the failing test** (held), in `tests/render/scene.test.ts`, beside Task 8 F1-1's:

```ts
test('the lantern (stage 5 Part C): look C\'s warm white, its decay and intensity as ruled, its reach the map memory\'s, and it never casts', () => {
  const { kit } = rig('high');
  const lantern = kit.camera.getObjectByName('lantern') as THREE.PointLight;
  expect(lantern.color.getHex()).toBe(0xffd3a2); // SR-3's target (desktop-3a, 2026-11-29)
  expect(lantern.decay).toBe(RULED_DECAY);
  expect(lantern.distance).toBe(CONFIG.LANTERN_RANGE); // the map memory's sight (mapMemory.ts:18): a gameplay number (PC7)
  expect(lantern.castShadow).toBe(false); // PC6: a cast flips every lit program's key (Appendix A)
  kit.dispose();
});
```

  - `RULED_DECAY` is step 1's ruled literal, written into the test.
  - F1-1's `toBeCloseTo(12, 10)` (scene.test.ts:711) moves to the ruled intensity in the same hunk; its comment's "LANTERN_INTENSITY" stays true.
  - Run it in the lane's worktree before the values change: `npx vitest run tests/render/scene.test.ts -t "stage 5 Part C"`. Expected: FAIL (`expected 16761466 to be 16765858`: today's 0xffc27a against 0xffd3a2).
- [ ] **Step 3: The scratch apply.** Set scene.ts:177–179 to the ruled row, uncommitted, in the lane's worktree. Run `npx vitest run tests/render/scene.test.ts` (PASS) and the gate.
- [ ] **Step 4: The re-reads, with the scratch apply in place.** Each is read on Low and High, against step 1's befores, with `env=held` on High. The table goes in this order (P10 first, as SR-3's "show first" says):

  | # | Reading | Where | Bound | Source |
  |---|---|---|---|---|
  | 1 | The carried core under the whiter lantern | `storycore`, `storyloose5`, lantern lit | reads as before: desktop-3a's call | P10; SR-3 "show first" |
  | 2 | R8-1's floor reach at 5 m and 10 m, and the Husk at 10 m, lantern on | `corridor-night-lantern`, `husk-night-10-lantern` | each no more than 15 % below today | SR-3; S6 |
  | 3 | R8-1b's lantern ratio | as R8-1b reads it | within −10 % | SR-3 |
  | 4 | **The C8 ceiling:** the nearest wall (about 1–2 m) | `corridor-night-lantern`, `gate-night-5-lantern` | no clip on Low or High: no channel at 255 over a visible patch | desktop-3a, ledger line 271 |
  | 5 | **The C8 ceiling:** the 5 m floor reach | `corridor-night-lantern` | no more than about +30 % over today | desktop-3a, ledger line 271 |
  | 6 | The 12–14 m band | `corridor-night-lantern` | a wall or opening at 12–14 m still reads (the map marks cells seen to 15 m, §5.9) | SR-3's condition |
  | 7 | The C4 disc, lantern on | `husk-night-10-lantern`; `husk-night-20-lantern` as the control | the disc average G ≥ 1.1 R and G ≥ 1.2 B, the margins against P11's; the 20 m one unchanged within 1/255 (past the cutoff) | P11 |
  | 8 | The shut gate at 5 m | `gate-night-5-lantern` | leaf/wall in the 0.91–0.95 band; the band may shift with bound 5, and a shift is desktop-3a's call | P8; ledger line 271 |
  | 9 | Check 148 | the figures exhibit lit | the hide spot at 11 m reads as a recess, not a green strip; the person at 8 m lit reads | P9 |
  | 10 | The story's night views | step 1's four | the lantern's light still reads in them: desktop-3a judges | SR-3 |

  - **A flip** is any reading that goes from a pass to a miss, a lit leaf to a dark one, or a recess to a strip.
  - If 10 m (bound 2) can only be met by breaking bound 4 or 5, the flip goes to desktop-3a, with a decay between today's and 2 as the likely answer (ledger line 271).
  - If decay 2 cannot meet both of bound 2's distances inside bounds 7 and 8 and R8-1b (bound 3), the flip goes to desktop-3a with decay as the lever (ledger line 267).
  - If the 12–14 m band drowns (bound 6), the flip goes to desktop-3a: the lever is intensity or decay, never `LANTERN_RANGE` (SR-3).
- [ ] **Step 5: The held-hunk stop.**
  - Write the hunk with `git diff -- src/render/scene.ts tests/render/scene.test.ts > sdd/2026-11-28-graphics-stage5-husks/task-c8-hunk-lantern.diff`, then take it off with `git apply -R` on that file.
  - Send it with step 4's table and pictures, every flip named first. The hunk does not commit until desktop-3a has ruled on each flip.
  - **Mark the step blocked** with the reason "`scene.ts` is the story session's: the lantern's values wait for its OK".
  - On the OK, apply it byte-equal with `git apply`, run the tests (PASS) and the gate, and commit alone: `feat(scene): the lantern in look C's warm white, its decay as ruled, its reach and its no-cast kept [scene.ts]`.

### Task C9: The measure (owner: graphics, in the controller's window W-C2; fills the `[T10]` lines)

**Entry:** E1 (T10's hand-off, for the before rows and the method), C4–C8 merged or closed, and the controller's "quiet chip" message.

**Files:**
- Modify: `src/dev/bench.ts`, `tests/dev/bench.test.ts`. The `story` phase is a `bench.ts` hunk under the same-bench rule, to desktop-3a before its commit (PC-A4; the controller's Q9).

**Interfaces:**
- Produces: a `story` phase, last in `PHASES` (bench.ts:600), since the ending keeps the run's morning light to its end. In real time, through the cutscene player as `filmScene` does (shots.ts:2215) but never held, it films four scenes in order, each from 0 to its end (review S9):
  1. the trailer (the shaft);
  2. `huskBurns` (the trap's light-up and burn);
  3. `coreDoor` (the socket);
  4. the ending.
- Its lines go through `benchLines` like every phase.

- [ ] **Step 1: Write the failing test** in `tests/dev/bench.test.ts`: `test('the story phase is last: the trailer, the burn, the socket, then the ending, each to its end (the ending\'s light stays to the run\'s end)')`, with `expect(PHASES.at(-1)!.name).toBe('story')`, and its films in that order from the phase's own list: `['trailer', 'huskBurns', 'coreDoor', 'ending']`. Run `npx vitest run tests/dev/bench.test.ts` (FAIL).
- [ ] **Step 2: Implement the phase,** run its test (PASS) and the gate. Write the hunk with `git diff -- src/dev/bench.ts tests/dev/bench.test.ts > sdd/2026-11-28-graphics-stage5-husks/task-c9-hunk-bench.diff` and send it to desktop-3a. On the OK, commit alone: `feat(dev): the bench films the story's scenes: the trailer, the burn, the socket and the ending [bench.ts]`.
- [ ] **Step 3: The rows, in W-C2. The same bench on both sides** (review M12).
  - **The before side is a scratch export,** at least `C0` (or `T10`'s commit if that is later), with the post-hunk `src/dev/bench.ts` copied in, so both sides run the same bench, `story` phase included (the controller's Q9).
  - Run `scripts/bench.sh high medium low`, then with `VSYNC=1`, on both sides.
  - Fill BL1–BL4 and BL6. Each row carries the load, Chrome count and ARM64 records, and a void row is re-run in the window.
- [ ] **Step 4: Programs and counts.**
  - `story-programs` alone on a fresh page, on Low and High, both sides (BL5).
  - The calls and triangles of every Part C view on High, both sides (BL1).
  - The first start's paint and uploads of `shaftplate` and `turf`, on a fresh profile (BL8).
- [ ] **Step 5: The drill.** `?drill=lose-context` on the trailer at `SHAFT_AT` and on the ending at `ending-out`, on High:
  - the shaft, the props and the slope draw after the restore, one preset lower, with the message (§6.6);
  - a second run draws them again (Review Focus 4).
- [ ] **Step 6: Stop on a miss.** A BL row that misses its rule stops the task with the table. Part C has no lever of its own past its values, so the miss goes to the controller and desktop-3a with the numbers.

### Task C10: The hand-off (owner: graphics; docs)

**One document** (desktop-3a's Q10, the controller's ruling): Part C's hand-off is a section of Part B's whole-upgrade hand-off, B12's `docs/superpowers/plans/<date written>-graphics-upgrade-handoff.md`. If Part C lands after B12, the section is appended there. If before, it is written as that section, and B12 takes it in.

**Files:**
- Modify: `docs/superpowers/plans/2026-11-27-graphics-new-look-howto.md`.
- Modify (or create as B12's file, if Part C lands first): `docs/superpowers/plans/<date written>-graphics-upgrade-handoff.md`, its section "Stage 5 Part C: the shaft, the close-ups, the ending and the lantern".

- [ ] **Step 1: The how-to's lines,** one each, with its line of code:
  - a story piece made for vertex colours and no UVs wears a set through `projectUv` and `flatGain`, never new UVs; its plane is the face's, picked per fragment;
  - a held one (the shaft, the beyond) through `holdWith`, never by setting `onBeforeCompile` on a held group's material;
  - a piece built after the run's compile joins a warm group of hidden twins (`propLooks().warm`), pinned by `mainKind` and `depthKind`;
  - a held test counts a hidden group's meshes with `traverse`, never `drawCost`;
  - nothing the herd's cull reads goes on the slope without revisiting `spill` (C6's B8 guard).
- [ ] **Step 2: The section:**
  - what landed, with every ruling PC1–PC10 and its cost if wrong;
  - BL1–BL8 filled;
  - C8's re-read table, and which lane carried SR-3;
  - what is carried on: the flicker, the trap's fire FX (desktop-3a's, if the burn reads toy-like), canyon light on the props, and any device row owed (the laptop's Low `story` phase, the iPad's trailer).
  - **A named follow-up after Part C: look C for the exit door and the landmarks** (desktop-3a final read, N2). The owner approved look C for everything visible, and these two still wear `partsMaterial` (P16). It is split like C5: graphics supplies the materials from gfx files, with their tests, warm twins and pictures; desktop-3a's lane wires `landmarks.ts` (landmarks.ts:181) and the props file (`ExitProp`, props.ts:294).
- [ ] **Step 3: The leak scan.** `git log -p --format='COMMIT %h %s%n%b' C0..HEAD`, grepped for home paths, home-relative paths, the system temp folder, the username and scratch-folder paths, prints nothing.
- [ ] **Step 4: Commit:** `docs: stage 5 Part C's section of the upgrade hand-off, and the how-to's new lines`.

---

## Not in Part C

- **Any geometry, UV, placement, name, camera, framing, timing or line of a story piece.** That is desktop-3a's, including fire FX at the trap if the burn reads toy-like (Q6).
- **The story core** (PC4), and the Husks.
- **Grass blades or plant cards on the slope** (PC8).
- **A lantern cast** (PC6; Q3; the path kept in Appendix A), its flicker, and any change to `CONFIG.LANTERN_RANGE` (PC7).
- **Lit shaft lighting,** unless C4 step 1 rules it (PC3).
- **Canyon light on the story props** (`stonePatch`): plain stone (Q8).
- **A lit-lantern ending view** (P5).
- **The pieces Part C carries as they are** (P16; review S10): the runner course (`runnerProps.ts:89`, never-edit), the exit door (`ExitProp`, props.ts:294, never-edit) and the landmarks (landmarks.ts:181, a story file) keep `partsMaterial`. No cheap material-only `maze.ts` hunk reaches them: the door and landmarks are built in Game.ts:282–285, from props.ts and landmarks.ts, not in `maze.ts`. They are listed for the hand-off.

## Rulings on rev 1's questions

Every rev 1 question is answered. Each line gives the answer and where it is recorded.

1. **`shaft.ts` and `beyond.ts`:** desktop-3a's (Phase 4 story files). C4 and C6 stay material-only held hunks, and the files-by-owner table lists both. (desktop-3a, s5 ledger line 248.)
2. **The lantern:** whichever of stage 3 T16 or C8 is cut first carries SR-3, and the other only re-reads. The target is 0xffd3a2, decay 2, the intensity re-solved. A wall or opening at 12–14 m in `corridor-night-lantern` still reads, and the lever is intensity or decay, never `LANTERN_RANGE`. P10 comes first in C8's table. (desktop-3a, ledger line 248; SR-3; the solve, ledger line 267; the ceiling, ledger line 271.)
3. **A lantern cast:** none. The cast path is kept as Appendix A, not executed. (The controller, ledger line 237.)
4. **The ending's sky:** keep the held half-dome and sun card. They move only if C7 step 1's pictures show a seam. (The controller, ledger line 238.)
5. **The slope's colours under the turf:** `flatGain` over the vertex colours. (The controller, ledger line 239.)
6. **The trap's flames:** cones on `partsMaterial`. desktop-3a places `buildFireFx` later in their own lane if the `husk-burns` pictures read toy-like (new draws, not compiles). (The controller, ledger line 240; desktop-3a, line 248.)
7. **The shaft's look:** no swatch first. Today's frame plus C4 step 1 rule the plate, then C3 paints it. The lamp pool goes in if the plate reads flat and dead, and the hunk's comment says `shaftLook` reads `shaftLamps`. (desktop-3a, ledger line 248, accepted by the controller.)
8. **Canyon light on the props:** plain stone. (The controller, ledger line 242.)
9. **The `story` bench phase:** wanted, as a `bench.ts` hunk under the same-bench rule. The before side runs the post-hunk bench on a scratch export. (The controller, ledger line 243.)
10. **The hand-off:** one document, a section of B12's. (desktop-3a, ledger line 248, accepted by the controller.)
11. **The gate's workers:** `--maxWorkers=2` throughout (PC-A5). (The controller, ledger line 245.)

## Open questions for rev 2, and their answers

1. **N1, the lantern's decay: ruled** (desktop-3a final read, N1). Yes: C8 step 1 pre-shoots decays 2, 1.9 and 1.8 in one window (W-C1), and desktop-3a picks from step 4's bounds 1–10 against the arithmetic's ~1.94 limit. (Why it was asked: decay 2, solved on the 10 m bound, breaks the ceiling at 5 m, +36 % against +30 %.)
2. **N2, the carried door and landmarks: ruled** (desktop-3a final read, N2). A named follow-up after Part C, carried in C10's hand-off section: look C for the exit door and the landmarks, since the owner approved look C for everything visible. Split like C5: graphics supplies the materials, and desktop-3a's lane wires `landmarks.ts` and the props file. Part C itself still carries them as they are (P16): no material-only `maze.ts` hunk reaches them (Game.ts:282–285).
3. **N3, `story-programs`' redesign: ruled** (the controller, N3; s5 ledger line 288). A count per scene. If `story-programs` reads unequal on `C0`, C1 redesigns the view to read the program count before and after each scene on its own, once that scene's clock jump has settled, and to report the count between scenes, so a clock jump's compile stays visible. C1 adds no warm per time of day (that would change the game's warm path, in hot files, for a question outside Part C). A jump between scenes that compiles goes to the timing window as a hitch candidate, read from the bench's worst frames. C1 step 6 carries it.
4. **N4, an `exitSites` pin: done** (desktop-3a final read, N4). desktop-3a exported a pure `exitSites(exit)` from final.ts (final.ts:47) in its lane and pinned the ending's cue to it (final.test.ts:500). That is b669580, merged into gfx at 52b7d6f (lane/story-exitsite). C1 step 0's `endingSite` calls it, and shots.ts:2201–2206 drops its hand copy. `C0` is 52b7d6f or later (Baselines).

---

## Appendix A: a lantern cast (not executed, Q3)

The controller ruled no lantern cast (Q3, s5 ledger line 237), and desktop-3a agrees (line 248). This appendix keeps the path a cast would take, should one ever be ruled in, as its own amendment. **Nothing here is a step of this plan.** Since the jtidy merge (aed2b24), everything it cites is on gfx.

- **What jtidy gives:**
  - `export function castsInTurn(mesh: THREE.Object3D, may: () => boolean): InTurn` and `interface InTurn { readonly warmed: boolean }` (src/render/gfx/shadowWarm.ts:85 and :62; the block at :61–89).
  - The warm draw counts a registered mesh as a caster while `may()` is true (`mayCast`, :104). It draws that mesh casting, puts its `castShadow` back, and sets `warmed = true` for good (:228).
  - Its one user is the people. people.ts:263 has `const depth = castsInTurn(mesh, () => tierCasts(this.toldTier))` (`tierCasts` at :32), and a figure casts only when `castsOn(tier, depth, waited)` (:51) says so: `tierCasts(tier) && (depth.warmed || waited >= DEPTH_WAIT_S)`, with `DEPTH_WAIT_S = 2` s of play (:42).
- **The path:**
  1. **The tier rule,** as one gfx function: `lanternCasts(v: Readonly<GraphicsValues>): boolean`.
  2. **A caster that casts only in the lantern's light** (its `castShadow` false today) registers at its build with `const depth = castsInTurn(mesh, () => lanternCasts(told))`. Its owner sets `mesh.castShadow` frame by frame only while `lanternCasts(told) && (depth.warmed || waited >= DEPTH_WAIT_S)`: the people's `castsOn`, with the lantern's rule. A mesh that already casts for the sun is not registered, since it casts whatever the lantern does.
  3. **The light** gets `lantern.castShadow = lanternCasts(v)` in `applyGraphics`, beside `sun.castShadow = on` (scene.ts:244–245). `toggled` (scene.ts:243) widens to say when the lantern's cast changed as well as the sun's, so the caller compiles. This is a held `scene.ts` hunk.
  4. **Tests,** in the style of jtidy's item 9b (tests/render/gfx/shadowWarm.test.ts:154):
     - a registered mesh does not cast before `warmed` and does after;
     - it casts after `DEPTH_WAIT_S` with no warm;
     - `applyGraphics` returns true when only the lantern's cast changes.
- **The cost: the program-key flip.** The flip belongs to the light, so `castsInTurn` does not touch it.
  - A point light that casts is added to `pointShadowMap` (three's WebGLLights.js:430–446). `numPointLightShadows` is in every lit program's key (WebGLPrograms.js:359 and :496). So each change of `lantern.castShadow` rebuilds every lit program.
  - It changes at keep-smooth's "Shadows one step" in play whenever `lanternCasts` turns off at a level above low. `STEP_ORDER` is at smooth.ts:10; the shadows step stops at low, never off (smooth.ts:14–20). A High-and-Medium-only cast would therefore flip in play, against §2's 50 ms rule.
  - It also changes at any preset change, and at each lighting (`setLantern`, scene.ts:371–373) if the cast follows the lantern's lighting.
  - `castsInTurn` cannot hold this back. The warm reads a light only through `casting` (shadowWarm.ts:109: `castShadow` and shown), and its traverse asks `mayCast` of meshes alone (:162). A light passed to `castsInTurn` is never read.
- **A second gap: the distance programs.**
  - A point light's casters draw with `MeshDistanceMaterial` (or `customDistanceMaterial`), not the sun's `MeshDepthMaterial` (WebGLShadowMap.js:435–443).
  - ShadowWarm's `warmed` (shadowWarm.ts:121) is kept per mesh and material, and `depthKind` (:45) names no light kind.
  - So a lantern that first casts after the run's first warm finds every wall and prop already warmed, and three builds the distance programs at the lantern's first cast frame.
  - Only a warm draw with the lantern already casting builds them. Closing this needs `warmed` and `depthKind` keyed by the light kinds casting at the draw: a shadowWarm.ts change.
- **What avoids both: a cast fixed from the build,** in the sun's own switch: `lantern.castShadow = on` beside `sun.castShadow = on` (scene.ts:244–245).
  - It then changes only when the sun's does: shadows on or off, the player's choice. keep-smooth never makes that change, and it already recompiles (`toggled`).
  - The run's first warm draws with both lights casting, so both depth kinds are built.
  - Its cost is every shadowed tier, Low included, paying 6 cube passes a frame of every caster within the lantern's 15 m.
  - By day the lantern is dark (intensity 0, scene.ts:372), but the passes still draw. Setting `lantern.shadow.autoUpdate = false` while it is dark skips them with no key change (WebGLShadowMap.js:170). The warm's draw must then mark the lantern's shadow due (`shadow.needsUpdate = true`, put back after) or it skips it too: one shadowWarm.ts line.
- **Its gate:** BL1–BL4 re-run on Low with the cast, and C8 step 4's re-reads (the shut gate at 5 m, the C4 disc at 10 and 20 m, check 148), because a cast darkens the recess and the floor behind every bar. Any flip goes to desktop-3a.
