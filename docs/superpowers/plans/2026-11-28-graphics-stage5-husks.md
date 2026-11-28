# Real-world graphics, stage 5 Part A: the Husk in look C — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw every Husk in look C, "Cracked monolith": one cracked stone figure gripped by roots, with the core's green light showing through the cracks. It must work on every preset at that preset's cost, move exactly as today's Husk moves, and read at night at least as well as today's.

**Architecture:**
- **Where it lives.** The new Husk is built beside today's in new files:
  - `src/render/husk/` holds its shape, its materials and its *herd*.
  - `src/render/husk/pure/` holds the maths Node can test.
  - `src/render/gfx/paint/huskSets.ts` holds its two texture sets.
- **How it draws.** One herd draws every Husk: four `InstancedMesh`es (stone, root, core, halo) that share one instance buffer, synced from the pool's figures at render time, before three uploads it (H15).
  - That is 4 calls and 2 shadow calls, however many Husks are out.
  - The figures keep all of today's logic and draw nothing.
- **Order of work.** It is seen on the maze look page first, and tuned there for the night.
- **The swap.** The game takes it through one small offered hunk in `husk.ts`:
  - `HuskPool` builds the herd and writes it.
  - `HuskMesh` keeps its state and its arm pivots, and gives up its meshes.

**Tech Stack:**
- TypeScript and three.js 0.187: `MeshStandardMaterial` with `onBeforeCompile`, `ShaderMaterial`, `InstancedMesh`, `InstancedBufferAttribute`, `MeshDepthMaterial`.
- From earlier stages: stage 1b's texture worker, cache and upload pacer; stage 2's texture sets and `Surfaces`; stage 3's canyon uniforms and maze look page.
- Vite and vitest (Node, no DOM).

**Spec:** `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md` (§5.7, §5.9, §6.1, §6.6, §7, §8 stage 5, §9, §11).

**Reference:** the Husk mockup (option C). It is the user's pick, and lives in the spec's folder.
- Its painters and its figure are ported from it. Tasks 1 and 2 run its own source in their tests, as `tests/render/gfx/mazeSets.test.ts` runs the maze mockup's.
- Every number a task needs from it is quoted below. Its functions are named in each task; anchor on the names, because the line numbers drift.
- The target pictures sit beside it, approved by the user: `husks-C-close.jpg`, `husks-C-corridor-dark.jpg`, `husks-C-corridor-lantern.jpg`, `husks-C-dusk.jpg` and `husks-lineup-all.jpg`.

**Siblings:**
- `docs/superpowers/plans/2026-11-28-graphics-stage3-maze.md`, whose rulings M4 and M5 this plan settles for Husks.
- Stage 2's pre-flight rulings P1–P19, which bind here too.
- Stage 1b's Task 8 rulings F1-1 to F1-6.

## Global Constraints

### Where and when
- **Where:** each task has its own worktree and branch, `lane/gfx5-tN`, cut from the head of `gfx/real-world`.
  - The controller merges lanes in the batches of *Order*, and runs the gate after each batch.
  - Never the main checkout; never another lane's worktree.
  - Never merge into `design/the-living-maze` or `main`, and never push. Only the story session (`desktop-3a`) merges into design.
- **Readiness:**
  - *Lane-ready now* means the task needs nothing unmerged and edits no file another lane-ready task edits.
  - *After Task N* means the lane is cut after Task N has merged.
  - *After stage 1b Task 8 merges* means the task needs that lane's (`lane/gfx-t8`) night look and its tooling:
    - the night's `NIGHT` Sky (exposure 0.97, fog `0x1e2a48`);
    - `FOG_TAIL {from: 1.85, to: 2.03}` in `src/render/gfx/fogFirst.ts`;
    - the shots page's Husk views `husk-night-10`, `husk-night-20` and their `-lantern` twins;
    - their crops `husk`, `wall`, `coreMid`, `floor5`, `floor10`, and the core's disc reading the story session asked of it (C4);
    - `huskAt(tp, metres, lantern)`, the period means over `PULSE_MS`, and F1-3's core emissive and `CORE_LIGHT`.
  - *After stage 3 Task 11 merges* means the task needs `composeCorridor`, `mazeView`, `along` and the `figures` exhibit.
  - A lane that finds it needs a file outside its task's list stops and tells the controller.

### Who owns what
- Never edit `src/story/**`, `src/people/**`, `src/game/**`, `src/core/**`, `src/config.ts`, `characters.ts`, `clips.ts`, `props.ts`, `storyProps.ts`, `maze.ts`, `chunks.ts`, `scene.ts` or `main.ts`. They may be imported.
- `src/render/husk.ts` and `tests/render/husk.test.ts` are edited only in Task 9. Each hunk goes to `desktop-3a` before its commit, and each lands in its own commit.
- A change wanted in `storyProps.ts` is written as a patch and offered, never committed (Task 8).

### What stays as it is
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

### Story-side constraints that bind C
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

### What each preset draws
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

### What the Husks add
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

### Performance rules
- **No frame over 50 ms after the start settles,** and no compile at first sight:
  - The herd is in the scene from the pool's construction. Its five programs compile at `Game.compileAll`, through `night.warmUp` → `pool.revealAll(true)`, and through `ShadowWarm` for the depth program.
  - Every patched material sets a distinct `customProgramCacheKey` (P5).
  - Every herd mesh sets `frustumCulled = false` (P4, ruling H12).
  - A material's textures never go from none to some: until painted, `Surfaces` hands out real 1 × 1 stand-ins.
- **Lowering a setting changes uniforms only:** never `visible`, a geometry, a material, a define, a texture or `castShadow`.
- **The worker paints every texture.** Painters are pure `TexelPainter`s reached through the `TextureBank`, with one bank and one worker (P18). A painter change bumps `PAINT_VERSION`.
- **No allocation per frame.** `HuskHerd.sync` (which the render-time sync of H15 runs) and `idleLayer` write into arrays made at build, and make no object, array, closure or string. Sway, root creep and the halo's turn toward the eye are computed in shaders.

### Story rules
- **Story rule 1:** nothing carries frame history. After a hard cut, a respawn or a debug jump, the frame drawn next shows every Husk where its figure stands.
- **Zero-frame lag (the story session's pre-flight condition):** the herd shows the figures' state **on the render of the same frame** in which that state was set — a `hideHusk`, a shroud, a freeze, a release, a respawn or a debug jump made anywhere in a frame's update is already in the herd when that frame renders, shadow pass included. So the herd syncs itself at render time, from its root's `updateMatrixWorld`, before three uploads its instance data (H15), never only at the end of `nightFlow`'s step. The pool's six lights are placed in the same sync (Task 9), so a hidden figure's light is off on that render too.
- **Story rule 2:** no automatic exposure. Nothing here reads the clock or the frame's brightness.

### Night readability
§5.9, and stage 1b's R8-1 and R8-1b. On Low and High a player tells Husk, person, wall, path and hide spot apart, by pictures and by numbers.
- **On the look page (Task 8):** the regions of `figureshusk` against `figurestoday`, and of `threehusk` against `threetoday` (three Husks in one view, for the core lights' green wash), in the same frame.
- **In the game (Task 9),** before against after the swap, with stage 1b's crops and period means:
  - the Husk's contrast against the wall beside it (`|husk − wall|`) at 10 m and 20 m, lantern off and on: **no more than 15 % lower**;
  - `corridor-night`, `corridor-night-lantern` and `hide-night` mean and p10: **no more than 15 % lower and no more than 10 % higher**;
  - **the lantern ratio** within −10 %;
  - the 10 m `wall` crop (the green wash) within about 10 %.
- A miss is not tuned past the levers its task lists: stop and report with the table.
- `scene.ts`'s lantern and `CONFIG.LANTERN_RANGE` are not changed.

### Lights, storage and the browser
- **No new lights.** The look page's exhibits stand in, for each figure, the one light `HuskPool` would give it.
- **The first-start test:** any change to what `probe.ts` draws bumps `PROBE_LOOK` in the same commit, so Auto re-measures once. A change that draws nothing new there leaves it alone.
- **Storage:** the two localStorage keys of stage 0 and the IndexedDB database `shiftwall-textures`, nothing else. Never read, write or clear `shiftwall.save.v2.slot1`, `shiftwall.save.v2.slot2` or `shiftwall.save.v1`; browser runs use slot 3.
- **Browser checks:**
  - Use a throwaway headless Chrome profile every time (`mktemp -d`, removed after), never the user's profile or the Chrome extension.
  - Each lane gets its port pair from the controller, who checks `lsof` first. Never 5173, 5198 (the user's preview), 5391, or a port another session's lane holds.
  - Never `/usr/local/bin/timeout`.

### Repository rules
- **Committed text** holds no home path, no home-relative path, no username, no system temp folder path and no scratch-folder path. Reports name picture folders; commits do not.
- No new dependencies and no binary assets; three.js stays 0.187.
- Modules named *pure* import no `three`, no DOM, no `Math.random` and no `performance.now`. They may import `src/config`, `src/core` and other pure modules, such as `src/render/gfx/tone.ts`.
- **The gate, at every commit and after every batch:** `npm run typecheck`, `npx vitest run --maxWorkers=3` and `npm run build`, with no chunk over 1000 kB (today: index 797 kB, three 666 kB). If the index chunk passes 900 kB, add a `manualChunks` rule for `src/render/husk/` in `vite.config.ts`.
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

## Rulings made in this plan

| # | Ruling | Why |
|---|---|---|
| H1 | One herd draws every Husk: four `InstancedMesh`es sharing one instance matrix buffer, written each frame from the pool's figures. `HuskMesh` keeps every state and draws nothing. | 6 calls whatever the count (42 today at 6 Husks), one program each, one upload a frame. The pool's API and `nightFlow.ts` are untouched. |
| H2 | The figure is the Husk mockup (option C)'s `huskC()`, ported vertex for vertex. The two sets are its `huskStonePainter` (`stoneC`) and `rootPainter`, ported byte for byte. | The user approved that figure. A port test against the mockup's own source leaves nothing to drift. |
| H3 | Today's states and timings drive the figure. The mockup's idle layer (arm drift, splay wobble, sway, head twitch, root creep) is added on top, at its amplitudes, on each figure's own pulse clock. The splay is today's 0.08 plus the mockup's ±0.02 wobble. | Behaviour and the story's beats stay; the figure stops standing dead still between lunges. |
| H4 | "The cracks' light is the core's green … reaching no further than the core's" means two things. Every glow term (crack, wrap, floor) is a share of the core's own radiance, in exactly `CORE_COLOR`, and so is their **sum**. Past the core's radius (hd ≥ `CORE_R`), crack + floor + wrap ≤ 1 at every distance from its centre (`glowPeak`, 0.983 at look C's shares), and the shader clamps the sum to 1 (`glowShare`). So no crack pixel is ever brighter than the core, and the fog takes the cracks no later than the core. The roots carry no crack light, only the core's wrap close by. | It holds both readings, by radiance and by reach: the crack light also stays within 1.3 m of the core, inside the core light's 6 m. The shader sums the terms, so a bound on each alone would let the chest out-shine the core (1.08 at `CRACK.floor` 0.1). If the story meant something else, the cost is one constant, `CRACK.fall`. |
| H5 | The core's centre drops the mockup's 15 % white mix. Its radiance `CORE_I` starts at today's core emissive as stage 1b Task 8 leaves it (3 on `lane/gfx-t8`), and is lowered only as far as the green rule needs (C4: the disc average, H16's distances, both routes). | ACES desaturates a bright core. At the night's exposure (0.97), 10 m out, a 15 % white centre fails G ≥ 1.1 R from a radiance of about 1.1, and a pure green centre holds to about 1.3. The disc average (C4) holds to about 1.85 (G/R 1.102 at 1.85, 1.099 at 1.9), so 3 comes down to about 1.85. Closer than 10 m the centre goes pale, as C4 allows. The white mix would cost the core a sixth of its brightness. The burn's white flare is the story's own. |
| H6 | The halo is additive and fogged by its own factor, the core's (three's FogExp2 and `FOG_TAIL`). It is never mixed toward the fog colour. With Glow off it is `HALO.noGlow` times stronger. **It has a hole over the core's disc:** its weight is multiplied by `smoothstep(HALO.hole, 1.3 · HALO.hole, r)`, where `HALO.hole = CORE_R / HALO.size` (0.125 of the card). That covers the core's disc from any distance, because the card is pulled toward the eye. So every pixel of the disc is the core's alone, on either route to the screen. | Adding the fog colour would light fogged pixels. On Low the halo stands in for bloom. **The routes:** on Low's *direct* route, each material tone-maps itself, the blend adds on screen and clips at 1. There, a halo over the core whitens it: G/R 1.00 at 10 m (C3). On the *composed* route (Medium and up), the halo adds before the tone mapping and the core holds (G/R 1.11). The hole costs no halo light over the core itself, which bloom gives back on the composed route. |
| H7 | Husks take the canyon's mist (`CANYON.uMist`, `uMistColor`, `uDim`) but keep the open sky's light: no sky share by height, no bounce. They read no layout map; a Husk is never in the Yard. | Stage 3 Task 11 found the Husk's body barely separates from the fog at night, so a canyon-shaded body would read worse. The mist puts its feet in the dusk floor mist, which fixes M5's pasted-on look. Cost if wrong: a Husk is slightly lighter than the shaded walls at dusk. |
| H8 | No geometry level of detail: every preset draws the same figure. Low saves through its 256 px sets, relief off, the wrap term off, and no shadow where Shadows is Off. | The silhouette is the tell (§5.7), and 46k triangles for 6 Husks is small. Cost if wrong on a weak GPU: the 45k shadow triangles; the lever is Task 10's step 4. |
| H9 | The first-start test (`probe.ts`) draws no Husk. | The probe ranks a machine by what every frame pays. The herd is 6 calls and under 100k triangles against the probe's 2,000 slabs, grass, tree and corridor, and a night has a handful of Husks out. Task 10 checks the share; if it crosses its line, the probe gains the herd in Part B. Cost if wrong: Auto picks one preset too high on a machine whose fragment cost on Husks is unusual, and dynamic resolution takes up the slack. |
| H10 | No burrow debris (the mockup's `buildBurrow`). The rise keeps today's burrow mark (repainted in stage 3) and the figure's own creeping floor roots. | Burrows are stage 3's and the story's `ember-burrow` framing. Cost: the rise reads less violent than the mockup's dusk view. |
| H11 | The sets stay the mockup's 512 px (Low 256), not §6.1's 1024. | The mockup painted them at 512. At 3 m a Husk covers about 230 px a metre on screen against the set's 640 texels a metre. |
| H12 | The herd's meshes are not frustum culled (P4's first choice). | Instances move every frame, and three does not refit an instanced sphere. Cost: the shown Husks behind the eye are drawn, at most the few within 28 m. |
| H13 | `storyProps.ts` is not edited unless the numbers say the story's core fails the same disc rule (C4; Task 8 step 6). | C4 judges both cores by one rule. The story's core is a plain emissive sphere at 1.3, so its disc is uniform. In the model it passes at 10 m (G/R 1.106) and at 20 m, with no story edit. |
| H15 | **The herd syncs itself at render time, before projection.** It is built with a source of figures (`() => readonly HerdFigure[]`, made once by its owner). At build, its root's `updateMatrixWorld` is overridden once, by an own function that runs `sync(figures())`, then `onSync` (the pool's lights, Task 9), then the original `Group.prototype.updateMatrixWorld`. The sync reads only its figures (no clock of its own) and allocates nothing. So a second call in one frame (the shots tool, compile, a test) writes the same arrays: it is idempotent and needs no frame guard. There are no `onBeforeShadow` or `onBeforeRender` hooks. Explicit `sync` calls stay where Task 9 lists them, for `compileAll` and tests. The herd's meshes stay `frustumCulled = false` (H12), and their `visible` is never toggled by count: a count of 0 draws nothing on its own. | **The story session's pre-flight condition:** a hide set after `nightFlow`'s step, such as `story.ts`'s `hideHusk`, must be out of the herd on that same render, shadow pass included.<br>**Why updateMatrixWorld:** three's `render()` calls `scene.updateMatrixWorld()` first (WebGLRenderer.js:1667), and that walk reaches every child, culled or hidden or not. `projectObject` then uploads the instance data (`objects.update`, once a frame), before the shadow pass and the colour pass. So a hook's write reaches the GPU a render late, and only `count` is read live. With packing, a hide in a hook would draw the hidden figure's stale slot. The game never sets `matrixWorldAutoUpdate` false.<br>**Cost if wrong:** one more sync per `scene.updateMatrixWorld()` call, a few dozen floats a shown figure. |
| H16 | **The disc rule's distances** (C4's "from 10 m out"):<br>- It is pinned at 10 m and 20 m, the game's Husk views.<br>- Green-dominance is pinned at 2, 3 and 5 m.<br>- Its reach out to 32 m is reported, not bound. | **Why:** past about 25 m the core is mostly fog (27 m at `CORE_I` 1.8). The fog's own colour (0x1e2a48, G/B 0.41 on screen) fails G ≥ 1.2 B at any `CORE_I` up to 3, while the 32 m rule wants the core seen there.<br>**Cost if wrong:** if the story session meant every distance, that needs a greener fog or a shorter fade, not a Husk value. The report carries the numbers. |
| H14 | The Husk's exhibits stand on the maze look page, which gains optional regions and fov (Task 4). There is no Husk look page. | The corridor, the canyon, the four lights and `?only=` are already there. A Husk only ever stands in the maze. |

## Review Focus

1. **A figure hidden, released or re-shown between frames:** a freeze, `hideHusk` in the burn scene, a release at dawn, a figure taken and given back in one frame.
   - The herd draws exactly the figures whose body is visible, **on that frame's own render** (shadow pass included), whatever point in the frame's update hid or showed them. The sync runs in the herd root's `updateMatrixWorld`, before projection uploads the slots (H15).
   - No ghost of a released figure is left, and no slot is stale: the arrays and their versions say so, not only `count`.
   - A hidden figure's light is off, or on another figure, on that same render.
   - → Tasks 6 and 9.
2. **A hard cut, a respawn or a debug jump with Husks near.** On that frame's own render every instance stands, turns and sinks where its figure does. Nothing is lagged or eased from the old place. → Task 6.
3. **Detail distance, Glow, Texture quality or Shadows changed in play, twice in a row, while the Husk sets still paint.**
   - The last choice wins.
   - No program changes (keys, defines and `version` stay), and nothing throws.
   - → Tasks 5 and 6.
4. **The pool full.** All 92 figures shown for the compile (`revealAll(true)`), then back.
   - Every slot is drawn, `count` never passes the capacity, and more figures than slots never throws.
   - `revealAll(false)` returns to the shown set.
   - → Tasks 6 and 9.
5. **A second run after the first is disposed (`disposeObjects`), and a lost and restored graphics context.**
   - The session's shape and materials draw again: three re-uploads them, and they compile at that run's `compileAll`.
   - Each run's herd has its own instance buffers.
   - → Task 6. The restore is checked in the browser in Task 10.

## Order

```
Batch A, now, in parallel:              1 Husk sets   2 the figure's shape   3 rig and glow maths   4 look page regions
Batch B:                                5 materials (1, 2, 3)
Batch C:                                6 the herd (2, 3, 5)
Batch D, after stage 3 Task 11 merges:  7 exhibits and the first pictures (4, 6)      <- the first whole pictures, before any wiring
Batch E, after stage 1b Task 8 merges:  8 the night, tuned on the look page (7)
Batch F, with the story session's OK:   9 the swap in husk.ts (8)
Batch G:                                10 measure, rule on the probe, hand off (9)
Part B, once stage 2 Task 13, stage 3 Task 14 and this plan's Task 9 are in the game:   11 the final night pass
```

- Within a batch no two tasks touch the same file.
- Task 1 bumps `PAINT_VERSION` from 2 to 3. `lane/gfx2-t5-s7` also takes 3, so whichever of the two merges second takes 4. The rule is that the controller takes the higher plus one at the merge.
- Tasks 2 and 4 merged at 9715d78. Tasks 1 and 3 are cut from a head that holds them, so Task 3 may import `pure/frame.ts`.
- **Test conventions:**
  - A helper no Interfaces block names (`differing`, `box`, `luma`, `stub`, `flags`, `fig`, …) is local to its test file and does what its name says.
  - A test body shown as `…` is fully said by its title and the comment beside it.
  - `HIGH`, `LOW`, `tell` and `drawCost` come from `tests/render/drawCost.ts`; `MEDIUM` is `presetValues('medium', LOOK_DEVICE)`.

---

### Task 1: The Husk's texture sets — lane-ready now · batch A

**Files:**
- Create: `src/render/gfx/paint/huskSets.ts`
- Modify:
  - `src/render/gfx/paint/sets.ts`: `SETS` takes `...HUSK_SETS`.
  - `src/render/gfx/painters.ts`: `PAINT_VERSION` + 1.
  - `src/render/gfx/paint/mazeSets.ts`: `relief` is exported. That is one word, and nothing else changes.
  - `tests/render/gfx/paintSets.test.ts`: the `families` of "every set has a plain name… SETS is the checker and the seven families" gain `HUSK_SETS`. The title becomes "eight families".
- Test: `tests/render/gfx/huskSets.test.ts`

**Interfaces:**
- Consumes: `fbm`, `vnoise`, `hash2`, `wrap`, `smooth`, `mix`, `clamp01` from `./noise`; `TexelPainter` and `TexelSet` from `./pbr`; `relief` from `./mazeSets`.
- Produces:
  ```ts
  export interface HuskStone { M: number; big: number; bigW: number; fine: number; fineW: number; strata: number; lichen: number; pal: readonly [number, number, number] }
  /** The mockup's stoneC. */
  export const STONE_C: Readonly<HuskStone>;   // { M: 0.8, big: 4, bigW: 0.011, fine: 11, fineW: 0.003, strata: 0, lichen: 0.25, pal: [0.36, 0.34, 0.31] }
  export function huskStonePainter(seed: number, P: Readonly<HuskStone>): TexelPainter;
  export function rootPainter(seed: number): TexelPainter;
  export const HUSK_SETS: Readonly<Record<'huskstone' | 'huskroot', TexelSet>>;
  ```
- The sets are relief sets (pbr.ts): albedo with its mask in alpha (0 in a crack or a split), normal with its height in alpha, and cavity in R with roughness in G. The mockup's worker paints them as follows:
  - `huskstone`: `paint(512, huskStonePainter(37, stoneC), 0.03, 0.8, [1.6, 1.0])`, so 512 px, 0.8 m a copy, relief depth 0.03, cavity [1.6, 1.0].
  - `huskroot`: `paint(512, rootPainter(43), 0.012, 0.3, [1.4, 0.8])`.
  - `flat` and `rough` (the stand-ins) are each set's painted mean.

- [ ] **Step 1: Write the failing tests**

```ts
// The mockup's painters script, run from its source as mazeSets.test.ts runs the maze mockup's:
// from its `function mulberry32` to its `self.onmessage` (its paint and noise are the maze mockup's, byte for byte).
test.each(['huskstone', 'huskroot'] as const)('%s paints what the Husk mockup (option C) paints, byte for byte, at 128 and at 512', (name) => {
  for (const side of [128, 512]) {
    const m = WORKER[name], theirs = mockup.paint(side, m.painter(m.seed), m.depth, m.tile, m.aoK), ours = paint(`${name}@${side}`), n = side * side * 4;
    expect(differing(ours.subarray(0, n), theirs.albedo)).toBe(0);
    expect(differing(ours.subarray(n, 2 * n), theirs.normal)).toBe(0);
    expect(differing(ours.subarray(2 * n, 3 * n), theirs.orm)).toBe(0);
  }
});
test('the sets are look C\'s: 3 maps, 512 px square, 0.8 m and 0.3 m a copy, their relief and cavity', () => {
  expect(HUSK_SETS.huskstone).toMatchObject({ kind: 'texels', maps: 3, size: 512, metres: 0.8, relief: { depth: 0.03, cavity: [1.6, 1.0] } });
  expect(HUSK_SETS.huskroot).toMatchObject({ kind: 'texels', maps: 3, size: 512, metres: 0.3, relief: { depth: 0.012, cavity: [1.4, 0.8] } });
  expect(SETS.huskstone).toBe(HUSK_SETS.huskstone); expect(setKey('huskroot', 'low')).toBe('huskroot@256');
});
test('the stand-ins are the painted means: flat within 3 levels a channel, rough within 0.02', …);
test('the painters are the mockup\'s factories: another seed paints another stone', …);
```

- [ ] **Step 2: Run it.** `npx vitest run tests/render/gfx/huskSets.test.ts`. Expected: FAIL, with no module `huskSets`.
- [ ] **Step 3: Port** the mockup's `vor`, `huskStonePainter` and `rootPainter` into `huskSets.ts`, line for line.
  - The one change, as `mazeSets.ts` made it: a painter's `o.m` is `o.a`.
  - Build each set with `mazeSets.ts`'s `relief()`, exported from where it lives, not copied.
  - Add `HUSK_SETS` to `paintSets.test.ts`'s families, so its "the checker and the families" test stays whole.
  - `PAINT_VERSION` goes from 2 to 3.
- [ ] **Step 4: Run the tests and the gate.** Expected: PASS, `tests/render/gfx/paintSets.test.ts` and `mazeSets.test.ts` included.
- [ ] **Step 5: Commit** `feat(gfx): the Husk's stone and root sets, painted as the Husk mockup (option C) paints them`.

---

### Task 2: The figure's shape — lane-ready now · batch A

**Files:**
- Create:
  - `src/render/husk/pure/frame.ts`
  - `src/render/husk/shape.ts`
- Test: `tests/render/husk/shape.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // pure/frame.ts: the figure's frame, the mockup's and today's husk.ts's
  export type V3 = readonly [number, number, number];
  export const CORE_COLOR = 0xbfff9a;
  export const CORE_AT: V3 = [0, 1.68, -0.15];
  export const LIGHT_AT: V3 = [0, 2.5, -0.7];
  export const SH_X = 0.26, SH_Y = 1.97, NECK_Y = 2.12, CORE_R = 0.075;
  export const BURY = 2.7, HUSK_H = 2.6;
  export const TILE_STONE = 0.8, TILE_ROOT = 0.3;
  // shape.ts
  export interface HuskShape {
    /** position, normal, uv (metres), aRig vec4: part (0 body, ±1 an arm by its side, 2 the head), weight, creep t, phase. */
    readonly stone: THREE.BufferGeometry;
    readonly root: THREE.BufferGeometry;
    /** IcosahedronGeometry(CORE_R, 2) moved to CORE_AT: 180 triangles (20 × 3²; the mockup's own label of 320 is wrong). */
    readonly core: THREE.BufferGeometry;
    /** PlaneGeometry(1, 1): 2 triangles; the halo's shader places it at the core, toward the eye. */
    readonly halo: THREE.BufferGeometry;
  }
  /** Built on the first call; the same object after (the session's). */
  export function huskShape(): HuskShape;
  ```
- The port is the mockup's geometry section, with every helper `huskC()` calls: `tidy`, `Parts`, the rigs `ARM`, `HEAD`, `CREEP`, `ARM_CREEP`, and `tube`, `strands`, `helix`, `massUV`, `mass`, `plate`, `blob`, `orient`, `shard`, `huskC`.
- The rig attribute is the mockup's: `ARM(s)` is `[s, clamp01((SH_Y + 0.02 − y) / 0.18), 0, 0]`, `HEAD()` is `[2, clamp01((y − NECK_Y + 0.02) / 0.1), 0, 0]`, `CREEP(ph)` is `[0, 0, t, ph]`, and `ARM_CREEP(s, ph)` is `[s, ARM's weight, t · 0.5, ph]`.
- **UVs** are the mockup's copies times their tile (stone × `TILE_STONE`, root × `TILE_ROOT`), because `Surfaces`' sets repeat 1 / metres to a UV metre.

- [ ] **Step 1: Write the failing tests**

```ts
// The mockup's module script, run from its source with THREE, mergeGeometries, mergeVertices and RoundedBoxGeometry passed in:
// searched from `<script type="module">` (the file's first `function mulberry32` is the painters' script's), its helpers from
// `function mulberry32` to the end of `function noise3`, and its geometry from `const CORE_AT` to `const HUSK_INFO`.
// A name the slices miss is a ReferenceError naming it: take that too.
test('the stone and the root are the mockup\'s huskC(), vertex for vertex', () => {
  const theirs = mockup.huskC(), ours = huskShape();
  for (const [k, tile] of [['stone', TILE_STONE], ['root', TILE_ROOT]] as const) {
    expectClose(ours[k].getAttribute('position').array, theirs[k].getAttribute('position').array, 1e-6);
    expectClose(ours[k].getAttribute('normal').array, theirs[k].getAttribute('normal').array, 1e-6);
    expectClose(ours[k].getAttribute('uv').array, scaled(theirs[k].getAttribute('uv').array, tile), 1e-6);
    expect([...ours[k].getAttribute('aRig').array]).toEqual([...theirs[k].getAttribute('aRig').array]);
  }
});
test('it is look C\'s figure: stone 4,168 and root 3,338 triangles, core 180, halo 2: 7,688 a Husk', …);
test('it stands HUSK_H tall on its feet, under 1.2 m wide (husk.test.ts\'s bounds)', () => {
  const b = box(huskShape().stone, huskShape().root);
  expect(b.max.y).toBeCloseTo(HUSK_H, 1); expect(b.min.y).toBeGreaterThan(-0.02); expect(b.max.x - b.min.x).toBeLessThan(1.2);
});
test('the core sits in the chest\'s hollow: its sphere\'s centre is CORE_AT, its radius CORE_R', …);
test('it is built once a session', () => expect(huskShape()).toBe(huskShape()));
test('the frame is the game\'s: husk.ts and storyProps.ts hold the same green, husk.ts the same core, light, shoulders and bury', () => {
  // read as text until Task 9 makes husk.ts import them: `const CORE_COLOR = 0xbfff9a;` in both, and husk.ts's
  // `new THREE.Vector3(0, 1.68, -0.15)`, `new THREE.Vector3(0, 2.5, -0.7)`, `SHOULDER_Y = 1.97`, `SHOULDER_X = 0.26`, `BURY = 2.7`
  // (Task 9 widens it, before its swap, to "the literal, or an import from ./husk/pure/frame")
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, with no module `shape`.
- [ ] **Step 3: Port** the geometry section into `shape.ts`. Put the frame's constants in `pure/frame.ts`.
  - `huskShape()` returns the mockup's `{stone, root}` (UVs scaled), plus the core and halo geometries, and caches the result in a module variable.
  - No `Math.random`: the mockup's seeds (`sd` from 500) stay.
- [ ] **Step 4: Run the tests and the gate.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(husk): the Husk mockup (option C)'s figure, ported vertex for vertex`.

---

### Task 3: The rig and the glow, as numbers — lane-ready now · batch A

**Files:**
- Create:
  - `src/render/husk/pure/rig.ts`
  - `src/render/husk/pure/glow.ts`
- Test:
  - `tests/render/husk/rig.test.ts`
  - `tests/render/husk/glow.test.ts`

**Interfaces:**
- Consumes: `acesFilmic` and `srgbEncode` from `src/render/gfx/tone.ts` (pure); `CORE_R` from `src/render/husk/pure/frame.ts` (Task 2, merged).
- Produces:
  ```ts
  // rig.ts: the mockup's idle layer (HuskFig.update), each figure on its own clock
  export interface Idle { armL: number; armR: number; splay: number; swayX: number; swayZ: number; headX: number; headZ: number }
  /** Today's arm.rotation.z, each arm outward (H3). */
  export const SPLAY = 0.08;
  export function idleLayer(t: number, phase: number, out: Idle): Idle;
  /** Figure i's phase, fixed: ((i · 0.618034) mod 1) · 10. */
  export function idlePhase(i: number): number;
  /** What an exhibit holds a still figure at: the pulse's mean, and a clock. */
  export const EXHIBIT_PULSE = 0.82, EXHIBIT_CLOCK = 1.7;
  // glow.ts
  export type Rgb = [number, number, number];
  /** The core's radiance at the pulse's peak, as CORE_COLOR × CORE_I. Task 8 sets it (H5, C4). */
  export const CORE_I = 1.1;
  /** The stone's glow, as shares of the core's radiance: look C's sGlow [2.4, 0.26, 2.0, 0.01] over its core's 2.8 (H4); fall is metres. */
  export const CRACK = { near: 0.857, fall: 0.26, wrap: 0.714, floor: 0.0036 } as const;
  /** The root's: look C's rGlow [0, 0.1, 0.8, 0]: no crack light, the core's wrap only. */
  export const ROOT = { fall: 0.1, wrap: 0.286 } as const;
  /**
   * The halo: the mockup's uI 0.16 and card half-size 0.6; with Glow off it is noGlow times as strong (H6).
   * hole: the hole over the core's disc, in the card's r (uv · 2 − 1): CORE_R / size = 0.125. The halo's weight is
   * × smoothstep(hole, 1.3 · hole, r), written into Task 5's halo shader as constants.
   */
  export const HALO = { i: 0.16, size: 0.6, noGlow: 1.5, hole: 0.125 } as const;
  /** The materials' uGlow, as shares of the core (H4): [near, fall (m), wrap, floor]; `simple` (Detail distance near) drops the wrap. */
  export function stoneGlow(simple: boolean, out: number[]): number[];
  export function rootGlow(simple: boolean, out: number[]): number[];
  /**
   * The stone's summed glow at one pixel, as a share of the core's own: min(1, crack + wrap + floor), each term already weighted:
   * crack = mask · near · e^(−hd / fall), wrap = wrap · e^(−hd / 0.1) · facing, floor = mask · floor (H4).
   * Task 5's shader clamps its sum the same way: `clamp( hg + hw, 0.0, 1.0 )`.
   */
  export function glowShare(crack: number, wrap: number, floor: number): number;
  /** The unclamped sum's peak over hd ≥ CORE_R, with mask and facing 1: at hd = CORE_R, as every term falls with hd. */
  export function glowPeak(g: Readonly<{ near: number; fall: number; wrap: number; floor: number }>): number;
  /** What three's FogExp2 leaves of a thing `metres` out, times fog first's tail when one is given (stage 1b Task 8). */
  export function fogLeft(metres: number, density: number, tail: { readonly from: number; readonly to: number } | null): number;
  /**
   * How a frame reaches the screen (finish.ts, finishPlan.ts):
   * - 'composed' (finishPlan's 'passes', Medium and up): the scene is drawn linear into a half-float target, the halo adds there,
   *   and OutputPass tone-maps the sum once;
   * - 'direct' (Low, and any device without half-float targets): each material tone-maps and encodes its own pixel, and the
   *   halo's additive blend adds on screen, clipped at 1.
   */
  export type Route = 'composed' | 'direct';
  /**
   * One pixel on screen (display sRGB 0..1): the core at radiance `core`, with the halo's radiance `halo` over it (both in units
   * of `colour`), `left` of each through the fog.
   * - composed: srgbEncode(acesFilmic(colour · (core + halo) · left + fog · (1 − left), exposure));
   * - direct: min(1, srgbEncode(acesFilmic(colour · core · left + fog · (1 − left))) + srgbEncode(acesFilmic(colour · halo · left))).
   */
  export function pixelOnScreen(route: Route, core: number, halo: number, left: number, colour: Readonly<Rgb>, fog: Readonly<Rgb>, exposure: number, out: Rgb): Rgb;
  /** The halo's weight at card radius r (1 is the card's edge): the twin of Task 5's halo, exp(−r² · 6) · (1 − smoothstep(0.55, 1, r²)) · the hole. */
  export function haloA(r: number): number;
  /** The core's centre pixel: pixelOnScreen(route, radiance, halo · haloA(0), …). The hole leaves it the core's alone. */
  export function coreOnScreen(route: Route, radiance: number, halo: number, left: number, colour: Readonly<Rgb>, fog: Readonly<Rgb>, exposure: number, out: Rgb): Rgb;
  /**
   * The core's disc on screen, averaged (C4's green rule), from `metres` out.
   * - Over the disc, the sphere's shading mix(0.5, 1, f²) is uniform in [0.5, 1] by area. DISC_N rings sample it, each ring a pixel of
   *   pixelOnScreen with the halo's weight at that ring's card radius: ρ · CORE_R · (m − min(0.4, m / 2)) / (m · HALO.size).
   * - Allocates nothing a call: the rings use one module scratch, made once, and the mean goes into out.
   */
  export function coreDisc(route: Route, radiance: number, halo: number, metres: number, left: number, colour: Readonly<Rgb>, fog: Readonly<Rgb>, exposure: number, out: Rgb): Rgb;
  export const DISC_N = 16;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// rig.test.ts. The mockup's lines, with ph the phase:
//   armL  = 0.05 sin(0.7t + ph) + 0.02 sin(2.3t + ph)        armR = 0.05 sin(0.7t + ph + 1.7) + 0.02 sin(1.9t + ph)
//   splay = 0.02 sin(0.5t + ph)   (the mockup's 0.04 base is SPLAY's: H3)
//   swayX = 0.035 sin(0.43t + ph)                              swayZ = 0.02 sin(0.31t + ph + 1)
//   headX = 0.06 sin(0.29t + ph)                               headZ = 0.12 · jerk, jerk = sign(tw) · min(1, |tw| · 3), tw = sin(0.37t + ph)
test.each([[0, 0], [1.3, 4.2], [7.9, 9.9]])('idleLayer(%f, %f) is the mockup\'s idle layer', (t, ph) => …);
test('the head holds still, then turns sharply: |headZ| ≤ 0.12, and 0.12 whenever |sin(0.37t + ph)| ≥ 1/3', …);
test('idleLayer writes into the object given and returns it', …);
test('idlePhase is fixed and spreads the pool: in [0, 10), and no two of the 92 within 0.01', …);
test('rig.ts and glow.ts stay pure: no three, no DOM, no Math.random, no performance.now', …);
// glow.test.ts. `night` is lane/gfx-t8's: exposure 0.97, fog 0x1e2a48 in linear light, density √(−ln 0.12) / 25 (0.0582).
// `G` is CORE_COLOR in linear light. Task 8 runs the same tests on the live night once 1b Task 8 merges.
test('the summed glow is a share of the core\'s own (H4): crack + floor + wrap ≤ 1 at every hd ≥ CORE_R', () => {
  let max = 0;
  for (let hd = CORE_R; hd <= 1.3; hd += 0.001) {
    max = Math.max(max, CRACK.near * Math.exp(-hd / CRACK.fall) + CRACK.floor + CRACK.wrap * Math.exp(-hd / 0.1));   // mask 1, facing 1
  }
  expect(max).toBeLessThanOrEqual(1); expect(glowPeak(CRACK)).toBeCloseTo(max, 9);   // 0.983: the peak is at hd = CORE_R
  expect(glowPeak({ ...CRACK, floor: 0.1 })).toBeGreaterThan(1);                      // why Task 8's lever 1 is capped by it
  expect(rootGlow(false, [])[0]).toBe(0); expect(ROOT.wrap).toBeLessThanOrEqual(1);
});
test('glowShare is min(1, the sum), and never below 0 for terms ≥ 0', () => {
  expect(glowShare(0.6, 0.3, 0.01)).toBeCloseTo(0.91, 12); expect(glowShare(0.9, 0.5, 0.1)).toBe(1); expect(glowShare(0, 0, 0)).toBe(0);
});
test('look C\'s proportions: over a core of 2.8 the shares give the mockup\'s 2.4, 2.0, 0.01 and the root\'s 0.8', …);
test('simple (Detail distance near) drops the wrap and nothing else', …);
test('fogLeft is three\'s FogExp2 share, cut to 0 across the tail', () => {
  expect(fogLeft(10, 0.06, null)).toBeCloseTo(Math.exp(-0.36), 12);
  expect(fogLeft(1.84 / 0.06, 0.06, { from: 1.85, to: 2.03 })).toBeCloseTo(Math.exp(-(1.84 ** 2)), 12);
  expect(fogLeft(2.03 / 0.06, 0.06, { from: 1.85, to: 2.03 })).toBe(0);
});
test('pixelOnScreen\'s two routes: composed adds the halo before ACES; direct tone-maps each alone, adds on screen and clips at 1', …);   // each against the formula, written out with acesFilmic and srgbEncode
test('with no halo the routes agree, and at left 0 both show the fog\'s own colour', …);
test('the hole is why Low\'s core stays green (H6, C3): with the halo\'s full weight over it at 10 m on the night, direct clips the centre to near white', () => {
  const left = fogLeft(10, night.density, null), halo = HALO.i * HALO.noGlow;
  const d = pixelOnScreen('direct', CORE_I, halo, left, G, night.fog, night.exposure, [0, 0, 0]);
  const c = pixelOnScreen('composed', CORE_I, HALO.i, left, G, night.fog, night.exposure, [0, 0, 0]);
  expect(d[1] / d[0]).toBeLessThan(1.02); expect(c[1] / c[0]).toBeGreaterThan(1.1);   // the scan's 1.00 and 1.11
});
test('the hole covers the core\'s disc from 1 m to 35 m: haloA is 0 at every ring\'s card radius, and HALO.hole is CORE_R / HALO.size', () => {
  expect(HALO.hole).toBeCloseTo(CORE_R / HALO.size, 12);
  for (let m = 1; m <= 35; m += 0.5) expect(haloA(CORE_R * (m - Math.min(0.4, m / 2)) / (m * HALO.size))).toBe(0);
  expect(haloA(1.3 * HALO.hole)).toBeGreaterThan(0); expect(haloA(1)).toBe(0);
});
test('coreOnScreen is the core\'s alone at its centre, on either route: the same pixel with the halo or without', …);
test('coreDisc is the shading averaged: between coreOnScreen at half the radiance and at the whole, greener than the centre', () => {
  // at the night, 10 m, CORE_I 1.1: the disc's G/R is above the centre's (the scan's 1.18 against 1.13)
});
test('the disc rule\'s ceiling, for the hand-off: at the night, 10 m, the disc keeps G ≥ 1.1 R up to a radiance of about 1.85 (H5)', …);   // prints the ceiling to 0.05; passes between 1.8 and 1.9
test('glow.ts\'s per-call functions allocate nothing: no array, object or closure between `// ---- per call` and `// ---- end of per call`', …);   // nearDetail.test.ts's pattern
```

- [ ] **Step 2: Run them.** Expected: FAIL, with no modules.
- [ ] **Step 3: Write `rig.ts` and `glow.ts`.**
  - Neither makes an object on a call: each writes into `out` and returns it.
  - `pixelOnScreen` uses `tone.ts`'s `acesFilmic` and `srgbEncode`; `coreOnScreen` and `coreDisc` go through it.
  - `glowShare` and `haloA` are the twins of Task 5's GLSL, so Task 5's tests read its shader text against them.
- [ ] **Step 4: Run the tests and the gate.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(husk): the Husk's idle layer and glow, as pure numbers`.

---

### Task 4: Regions and fov on the maze look page — lane-ready now · batch A

**Files:**
- Create: `src/dev/regions.ts`
- Modify:
  - `src/dev/exhibit.ts`: two optional fields.
  - `src/dev/mazelook.ts`: it reads them.
- Test: `tests/dev/regions.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // exhibit.ts
  /** A box in the world whose pixels the page measures at each shot. */
  export interface LookRegion { readonly name: string; readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] }
  // Exhibit gains:  readonly fov?: number;  (VIEW_FOV when absent)   readonly regions?: readonly LookRegion[];
  // regions.ts (pure: no three, no DOM)
  export interface Rect { x0: number; y0: number; x1: number; y1: number }   // pixels, top-down rows, x1 and y1 exclusive
  export interface RegionReading { mean: number; p10: number; rgb: [number, number, number]; px: number }
  /** The pixel box round the corners (normalised device coordinates) that are in front of the eye, clamped to w × h; null when none is, or the box is empty. */
  export function rectOf(corners: readonly (readonly [number, number, number])[], w: number, h: number): Rect | null;
  /**
   * Within `r` of a w × h RGBA frame: tone.ts's `luma` (Rec.709) of display values / 255, its 10th percentile by lumaOf's
   * rank rule (the sorted values' [max(0, ceil(n · p / 100) − 1)]), the mean colour and the pixel count. regions.ts is pure,
   * so it imports tone.ts, not shots.ts.
   */
  export function regionStats(rgba: ArrayLike<number>, w: number, h: number, r: Rect): RegionReading;
  ```
- **On the page:**
  - The camera takes `exhibit.fov ?? VIEW_FOV`.
  - In shots mode, for an exhibit with regions, the page reads the last frame of each view once at full size, into a 2D canvas, right after the draw (as `lumaOf` reads it small).
  - It projects each region's eight corners with the camera (`Vector3.project`).
  - The SHOT line gains `regions: { [name]: RegionReading | null }`. `scripts/shots.mjs` records the line's JSON as it comes, so it needs no change.

- [ ] **Step 1: Write the failing tests**

```ts
test('a box straight ahead is a box round the frame\'s middle', () => {
  expect(rectOf([[-0.1, -0.1, 0.5], [0.1, 0.1, 0.5]], 200, 100)).toEqual({ x0: 90, y0: 45, x1: 110, y1: 55 });
});
test('corners behind the eye are left out; a box all behind is null', …);
test('a box partly off the frame is clamped to it; one wholly off is null', …);
test('regionStats reads a known patch exactly: mean, p10, colour and pixel count', () => {
  // a 4 × 4 frame, its top-left 2 × 2 white, the rest black: {x0 0, y0 0, x1 2, y1 2} is mean 1, p10 1, rgb [1, 1, 1], px 4
});
test('over a whole frame regionStats and shots\' lumaOf agree on mean and 10th percentile', …);
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Write `regions.ts`; edit `exhibit.ts` and `mazelook.ts`** as above.
  - An exhibit with no regions shoots exactly as before: same SHOT fields and same frames.
  - The browser check of the regions is Task 7's step 6: the first exhibits with regions are its own.
- [ ] **Step 4: Run the tests and the gate.** Expected: PASS. `tests/dev/mazeViews.test.ts` is unchanged.
- [ ] **Step 5: Commit** `feat(look): the maze look page measures an exhibit's regions and takes its fov`.

---

### Task 5: The Husk's materials — after Tasks 1, 2 and 3 · batch B

**Files:**
- Create: `src/render/husk/materials.ts`
- Test: `tests/render/husk/materials.test.ts`

**Interfaces:**
- Consumes:
  - from the earlier tasks: `HUSK_SETS`' names (Task 1); `CORE_COLOR`, `CORE_AT` (as `new THREE.Vector3(...CORE_AT)`), `CORE_R`, `SH_X`, `SH_Y`, `NECK_Y`, `HUSK_H` (Task 2); `CORE_I`, `HALO`, `stoneGlow`, `rootGlow`, `glowShare`, `glowPeak`, `haloA` (Task 3);
  - from the codebase: `Surfaces` and `sessionSurfaces` (`gfx/surfaces`), `CANYON` (`maze/stone`), `STOCK_TONEMAPPING` (`gfx/fogFirst`), `Aware` (`gfx/aware`); three's `UniformsUtils` and `UniformsLib`.
- Produces:
  ```ts
  export const HUSK_KEYS = { stone: 'husk:stone', root: 'husk:root', core: 'husk:core', halo: 'husk:halo', depth: 'husk:depth' } as const;
  export const HUSK_LOOK = { stone: { tint: 0xcfc8be, rough: 1, nScale: 2.2 }, root: { tint: 0xe6dccf, rough: 1, nScale: 1.3 } } as const;
  /** The instance attributes every Husk program reads, a slot each: what the herd writes. */
  export const HUSK_ATTRS = { limb: 'aLimb', lean: 'aLean', core: 'aCore' } as const;
  export interface HuskMaterials {
    readonly stone: THREE.MeshStandardMaterial; readonly root: THREE.MeshStandardMaterial;
    readonly core: THREE.ShaderMaterial; readonly halo: THREE.ShaderMaterial;
    /** The stone's and the root's customDepthMaterial: the rig, so the moon's shadow swings with the arms. */
    readonly depth: THREE.MeshDepthMaterial;
  }
  /** One set of materials per Surfaces (the session's by default): the same objects on every call. */
  export function huskMaterials(s?: Surfaces): HuskMaterials;
  /** graphics(v): relief, wrap and halo by Detail distance and Glow. Uniforms only. */
  export function huskHears(m: HuskMaterials): Aware;
  /**
   * The rig's vertex pars, word for word after `#include <common>` in the stone's, the root's and the depth's programs:
   * the attributes, `rigTurn` and `rigPivot()`. No statement of main() is in it.
   */
  export const HUSK_RIG: string;
  ```
- **The stone and the root** are `MeshStandardMaterial`s on their set:
  - maps: `map`, `normalMap`, `roughnessMap` and `aoMap`. The ao map is the roughness map's texture, the set's third map, as stone.ts does: `SurfaceSet` has no `aoMap`;
  - `color` is `HUSK_LOOK`'s tint, `roughness` 1, `metalness` 0, `normalScale` `nScale`;
  - each is patched by `onBeforeCompile` under its key.
- **The attributes.** The mockup's figure uniforms become instance attributes:
  - `uArm` → `aLimb.xy`;
  - `uSway` → `(aLean.x, aLean.y, aLimb.z)`;
  - `uHead` → `(aLimb.w, aLean.z)`;
  - the creep's `uTime` → `aLean.w`;
  - `uPulse` → `aCore`;
  - `uMove` goes (always 1).
- **The rig, in the vertex stage.** `HUSK_RIG` is the pars, after `#include <common>`. Each program works the pivot out in its own **position block**, after `#include <begin_vertex>`. three's instancing applies `instanceMatrix` after it.
  - **The stone and the root** also turn the normal, in a normal block after `#include <beginnormal_vertex>`.
  - **The depth program** has the position block only. Its `beginnormal_vertex` sits inside `#ifdef USE_DISPLACEMENTMAP`, and nothing is ever put there.
  - Each block declares its own names (`rPn` and `rTn` in the normal block, `rP` and `rT` in the position block), so the two never redeclare in one `main()`.

  ```glsl
  // HUSK_RIG, the pars:
  attribute vec4 aRig; attribute vec4 aLimb; attribute vec4 aLean; attribute float aCore;
  vec3 rigTurn( vec3 q, float ax, float az ) {   // about x, then about z (the mockup's)
    float c = cos( ax ), s = sin( ax ); q = vec3( q.x, c * q.y - s * q.z, s * q.y + c * q.z );
    c = cos( az ); s = sin( az ); return vec3( c * q.x - s * q.y, s * q.x + c * q.y, q.z );
  }
  void rigPivot( out vec3 pivot, out vec2 turn );   // from aRig and aLimb/aLean alone; defined in the pars, called in the blocks
  // part = aRig.x, w = aRig.y: an arm (|part| 1) turns about (part · SH_X, SH_Y, 0) by (part < 0 ? aLimb.x : aLimb.y) · w
  // and part · aLimb.z · w; the head (part 2) about (0, NECK_Y, 0) by aLimb.w · w and aLean.z · w; the body: no turn.
  // The normal block (stone, root):   vec3 rPn; vec2 rTn; rigPivot( rPn, rTn ); objectNormal = rigTurn( objectNormal, rTn.x, rTn.y );
  // The position block (all three):   vec3 rP; vec2 rT; rigPivot( rP, rT ); transformed = rP + rigTurn( transformed - rP, rT.x, rT.y );
  // then, by height hy = clamp( y / HUSK_H, 0, 1.2 ): x += aLean.x · hy², z += aLean.y · hy² (the sway).
  // A creeping root (cr = aRig.z > 0), ph = aLean.w · 1.6 − aRig.z · 6 + aRig.w · 6.283:
  //   x += sin( ph ) · 0.03 · cr;  z += cos( ph · 0.8 ) · 0.02 · cr;  y += max( 0, sin( ph · 0.5 ) ) · 0.012 · cr.
  // Stone and root only: vObj = transformed and vObjN = objectNormal (object space, for the glow); vCore = aCore; vHW = the world position (for the mist).
  ```
- **The shadow follows the idle layer.** The arm drift, splay wobble and head twitch ride in `aLimb`, and the sway and the creep's clock in `aLean`. The depth program's position block is the stone's, sway and creep included, so the moon's shadow sways as the figure does.

- **The glow, in the fragment stage.** It is the mockup's `HUSK_FS_GLOW`, after `#include <emissivemap_fragment>`, in shares of the core (H4).
  - `uCore = CORE_AT`.
  - `uGlowCol` is the linear `CORE_COLOR`: the core's own `uCol` object.
  - `uCoreI` is the core's own `uI` object, so one value lights the core and its cracks.
  - `uGlow` comes from `stoneGlow` / `rootGlow`, as shares.
  - The sum is clamped to 1: the twin of `glowShare`.

  ```glsl
  float hd = distance( vObj, uCore );
  float crack = 1.0 - texture2D( map, vMapUv ).a;
  float hg = crack * ( uGlow.x * exp( - hd / max( uGlow.y, 0.01 ) ) + uGlow.w );
  vec3 toC = ( uCore - vObj ) / max( hd, 1e-3 );
  float hw = uGlow.z * exp( - hd / 0.1 ) * clamp( dot( normalize( vObjN ), toC ) * 0.6 + 0.4, 0.0, 1.0 );
  totalEmissiveRadiance += uGlowCol * uCoreI * max( vCore, 0.0 ) * clamp( hg + hw, 0.0, 1.0 );
  ```

- **The mist (H7)** goes before `#include <tonemapping_fragment>`. It is stone.ts's mist block word for word, with its `* ( 1.0 - stoneOpen )` taken out, reading `vHW` for `vWPos`. It takes `uMist`, `uMistColor` and `uDim` from `CANYON` by reference. There is no sky share and no bounce.
- **A bumped face turned from a light gets none of it,** as stone.ts's `lights_fragment_begin` line does.
- **The core** is a `ShaderMaterial` with `fog: true`, `UniformsUtils.clone(UniformsLib.fog)` merged into its uniforms, and `uCol` (linear `CORE_COLOR`) and `uI` (`CORE_I`).
  - Vertex: `instanceMatrix`, and the sway at its own height (`hy = CORE_AT.y / HUSK_H`).
  - Fragment: `f = clamp( dot( n, v ), 0, 1 )`, `c = mix( uCol * 0.5, uCol, f * f ) * uI * vCore` (H5: no white), then `#include <tonemapping_fragment>`, `#include <colorspace_fragment>` and `#include <fog_fragment>`. Fog first mixes the fog inside the first.
- **The halo** is a `ShaderMaterial` with `transparent`, `depthWrite: false`, `blending: AdditiveBlending` and `fog: true` (for `fogDensity` only).
  - Its uniforms are `UniformsUtils.clone(UniformsLib.fog)`, merged with `uCol`, `uI` (`HALO.i`) and `uSize` (`HALO.size`). three's `refreshFogUniforms` writes `fogColor.value` on every material with `fog: true`. The mockup's halo had no fog, and its absence would be a TypeError at the first draw.
  - Its vertex is the mockup's: the centre is `modelViewMatrix · instanceMatrix · (CORE_AT + sway)`, pulled toward the eye by `min( 0.4, d · 0.5 )`, and the card is `uv · 2 − 1` times `uSize`.
  - Its attenuation is `vAtt = exp( −( fogDensity · d )² )` (H6; Task 8 adds the tail).
  - Fragment: `a = exp( − r² · 6 ) · ( 1 − smoothstep( 0.55, 1, r² ) ) · smoothstep( HOLE, HOLE * 1.3, r )`, with `HOLE` written in from `HALO.hole` (`haloA`'s twin: H6's hole over the core's disc). Then `gl_FragColor = vec4( uCol · uI · vCore · a · vAtt, 1 )`, `STOCK_TONEMAPPING` and `#include <colorspace_fragment>`. It never uses the fog-first chunk.
- **The depth** is a `MeshDepthMaterial` (`RGBADepthPacking`) with `HUSK_RIG` and the stone's position block, and nothing else.
- **`huskHears(m).graphics(v)`** sets these from Detail distance and Glow, and nothing else:
  - `normalScale` is 0 at `near`, else `HUSK_LOOK`'s;
  - `uGlow.z` comes from `stoneGlow(v.detail === 'near', …)` and `rootGlow(…)`;
  - the halo's `uI` is `HALO.i × (v.glow ? 1 : HALO.noGlow)`.

- [ ] **Step 1: Write the failing tests**

```ts
// Each patch is run on three's own standard and depth shaders: m.onBeforeCompile({ vertexShader, fragmentShader, uniforms: {} }).
test('five programs, each keyed apart', () => {
  const m = huskMaterials(); const keys = [m.stone, m.root, m.core, m.halo, m.depth].map((x) => x.customProgramCacheKey());
  expect(keys).toEqual(Object.values(HUSK_KEYS)); expect(new Set(keys).size).toBe(5);
});
test('look C\'s surfaces: the stone 0xcfc8be at normalScale 2.2, the root 0xe6dccf at 1.3, each on its own set, roughness map = ao map', …);
test('the stone, the root and their shadow move by one rig: HUSK_RIG after common in each program, reading aRig, aLimb, aLean', …);
test('the pivot is worked out in each program\'s position block; the normal turns in stone and root only', () => {
  // stone and root: rigPivot( rPn, rTn ) after beginnormal_vertex, and rigPivot( rP, rT ) after begin_vertex.
  // depth: rigPivot( rP, rT ) after begin_vertex, and no line of the patch between `#ifdef USE_DISPLACEMENTMAP` and its `#endif`.
  // No name is declared twice in one main().
});
test('the shadow follows the idle sway: the depth\'s position block is the stone\'s, word for word, sway and creep included', …);
test('the cracks glow the core\'s green and no brighter than the core (H4)', () => {
  const m = huskMaterials(), u = patched(m.stone).uniforms, core = patched(m.core).uniforms;
  expect(u.uGlowCol).toBe(core.uCol); expect(u.uCoreI).toBe(core.uI); expect(u.uGlowCol.value.getHex()).toBe(new THREE.Color(CORE_COLOR).getHex());
  expect(u.uGlow.value.toArray()).toEqual(stoneGlow(false, [])); expect(glowPeak(CRACK)).toBeLessThanOrEqual(1);
  expect(patched(m.stone).fragmentShader).toContain('clamp( hg + hw, 0.0, 1.0 )');   // glowShare's twin
});
test('the Husk stands in the canyon\'s mist, not its shade (H7): stone.ts\'s mist block without the Yard, CANYON\'s uniforms, no uVisMin or uBounce', …);
test('the core fades with the fog: fog on, UniformsLib.fog\'s four uniforms cloned in, three\'s tone mapping, encode and fog chunks, in that order', …);
test('the halo is added, never fogged toward the fog\'s colour: additive, no depth write, STOCK_TONEMAPPING and no tonemapping_fragment, attenuated by fogDensity', …);
test('the halo has fog uniforms to write: fogColor, fogDensity, fogNear and fogFar are its own clones, not UniformsLib\'s objects', …);   // refreshFogUniforms would throw on a missing fogColor
test('the halo has its hole over the core\'s disc: HALO.hole written into its shader, the weight haloA\'s at r 0, the hole, 1.3 × the hole and 1', …);
test('a setting changes uniforms only, twice in a row (Review Focus 3)', () => {
  const m = huskMaterials(), hears = huskHears(m), before = programsOf(m);   // keys, defines and version of each
  for (const v of [LOW, HIGH, LOW, MEDIUM, MEDIUM]) hears.graphics!(v);
  expect(programsOf(m)).toEqual(before);
  expect(m.stone.normalScale.x).toBe(2.2);                                  // MEDIUM last: relief on
  hears.graphics!(LOW); expect(m.stone.normalScale.x).toBe(0); expect(patched(m.stone).uniforms.uGlow.value.z).toBe(0);
  expect(patched(m.halo).uniforms.uI.value).toBeCloseTo(HALO.i * HALO.noGlow, 9);
});
test('the session\'s materials: the same objects twice; another Surfaces has its own', …);
test('a patch whose chunk three no longer has throws, naming it', …);
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Write `materials.ts`.**
  - Each patch uses a `swap(src, needle, by)` that throws, naming the needle, as `stone.ts`'s does.
  - The uniforms are set in `onBeforeCompile` from objects made once, which the Aware writes.
- [ ] **Step 4: Run the tests and the gate.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(husk): the Husk's stone, root, core, halo and shadow materials`.

---

### Task 6: The herd — after Tasks 2, 3 and 5 · batch C

**Files:**
- Create: `src/render/husk/herd.ts`
- Test: `tests/render/husk/herd.test.ts`

**Interfaces:**
- Consumes: `huskShape` (Task 2); `idleLayer`, `idlePhase`, `SPLAY` (Task 3); `huskMaterials`, `huskHears`, `HUSK_ATTRS` (Task 5); `canyonAware` (`maze/stone`); `makeAware` (`gfx/aware`).
- Produces:
  ```ts
  /** What the herd reads of a figure each frame (Task 9 makes HuskMesh one). */
  export interface HerdFigure {
    readonly shown: boolean;                 // drawn this frame: today, its group and its body visible
    readonly x: number; readonly z: number;  // where it stands
    readonly yaw: number;                    // its rotation.y
    readonly bodyY: number;                  // its body's y: (rise − 1) · BURY (not `sink`: HuskMesh has a sink())
    readonly armL: number; readonly armR: number;   // its arms' swing: today's arms[0] and arms[1] rotation.x
    readonly core: number;                   // pulse × rise, 0..1: lightLevel / CORE_LIGHT
    readonly clock: number;                  // its own seconds: its pulse's clock
  }
  export const HERD_NAME = 'husks';
  export class HuskHerd {
    /** Named HERD_NAME: the stone, root, core and halo meshes ('husks:stone' …), its Aware (huskHears) and the canyon's. */
    readonly root: THREE.Group;
    readonly capacity: number;
    /**
     * figures: the source read at render time (H15), made once by the caller, never per frame. At build the root's
     * updateMatrixWorld is overridden once, by an own function: sync(figures()), then onSync, then Group.prototype.updateMatrixWorld.
     */
    constructor(capacity: number, figures: () => readonly HerdFigure[], s?: Surfaces);
    /** Run after each render-time sync, in the same updateMatrixWorld: the pool's lights (Task 9). Set once by the owner. */
    onSync: (() => void) | null;
    /**
     * The shown figures, in order, packed into slots 0..n−1 (figure i's idle phase idlePhase(i)); count n on all four.
     * It reads only the figures (no clock of its own), so it is idempotent. Allocates nothing.
     */
    sync(figures: readonly HerdFigure[]): void;
    get count(): number;
  }
  ```
- **Render-time sync (H15).** three's `render()` calls `scene.updateMatrixWorld()` before `projectObject`, and `projectObject` uploads the instance attributes and `instanceMatrix` (`objects.update`, once a frame). So the root's override puts a hide made anywhere in the frame's update into the slots this render uploads. The override does not depend on the meshes being projected: the walk reaches every child.
- **The geometries.** Each herd's four geometries are new `BufferGeometry`s holding the session's shape's attribute objects (one upload of the vertices for the session), plus this herd's own instance attributes:
  - `aLimb` (vec4), `aLean` (vec4) and `aCore` (float), each `DynamicDrawUsage`;
  - the four meshes share one `instanceMatrix`.
- **The meshes.** Stone and root cast and receive, with `customDepthMaterial = depth`. The core and the halo cast nothing; the halo has `renderOrder` 6. All four have `frustumCulled = false` (H12).
- **The slot `n` of figure `i`:**
  - matrix: a turn of `yaw` about y at `(x, bodyY, z)`, written as the 16 floats of `makeRotationY` plus the translation;
  - `aLimb`: `(armL + idle.armL, armR + idle.armR, SPLAY + idle.splay, idle.headX)`;
  - `aLean`: `(idle.swayX, idle.swayZ, idle.headZ, clock)`;
  - `aCore`: `core`.
  - Only the range of the shown slots is marked for upload (`addUpdateRange` and `needsUpdate`, so each attribute's `version` rises).
- **The update path** in `herd.ts` lies between `// ---- the update path` and `// ---- end of the update path`.

- [ ] **Step 1: Write the failing tests**

```ts
const fig = (o: Partial<HerdFigure> = {}): HerdFigure => ({ shown: true, x: 0, z: 0, yaw: 0, bodyY: 0, armL: 0, armR: 0, core: 0.82, clock: 1, ...o });
const none: HerdFigure[] = [];
test('an idle herd draws nothing', () => { const h = new HuskHerd(92, () => none); h.sync([]); expect(drawCost(h.root)).toEqual({ draws: 0, casting: 0, triangles: 0 }); });
test('the shown figures, packed in order: count 3 of 5', () => {
  const f = [fig({ x: 1 }), fig({ shown: false }), fig({ x: 3, yaw: 1 }), fig({ shown: false }), fig({ x: 5, bodyY: -1.35 })], h = new HuskHerd(8, () => f);
  h.sync(f); expect(h.count).toBe(3);
  expectClose(matrixAt(h, 1).elements, new THREE.Matrix4().makeRotationY(1).setPosition(3, 0, 0).elements, 1e-6);
  expect(matrixAt(h, 2).elements[13]).toBeCloseTo(-1.35, 9);
});
test('a figure hidden between frames leaves no slot behind it (Review Focus 1)', …);
test('zero-frame lag: a figure hidden after an explicit sync is out of the slots after one scene.updateMatrixWorld() (H15)', () => {
  const f = [fig({ x: 1 }), fig({ x: 2, armL: 0.4 }), fig({ x: 3, core: 0.5 })], scene = new THREE.Scene(), h = new HuskHerd(8, () => f);
  scene.add(h.root); h.sync(f); const v = versions(h);          // instanceMatrix, aLimb, aLean, aCore
  (f[0] as { shown: boolean }).shown = false;                   // story.ts's hideHusk, after nightFlow's step
  scene.updateMatrixWorld();                                    // what render() does before projectObject uploads
  expect(h.count).toBe(2);
  expect(slot(h, 0)).toEqual(slotOf(f[1], 1)); expect(slot(h, 1)).toEqual(slotOf(f[2], 2));   // matrix, aLimb, aLean, aCore: no stale slot
  for (const k of Object.keys(v)) expect(versions(h)[k], k).toBeGreaterThan(v[k]);           // so this render's objects.update uploads them
});
test('the sync runs from the root\'s own updateMatrixWorld, then onSync, then the original: the root\'s children still get their matrices', …);
test('idempotent: two scene.updateMatrixWorld() calls in one frame give the same arrays and the same count, and onSync runs each time', …);   // the shots tool and compile call it too
test('every herd mesh is frustumCulled false and stays visible through sync([]), a full pool and back; the sync runs with every mesh\'s bounds behind the eye', …);   // H12, H15
test('a hard cut: one sync puts every instance where its figure is now (Review Focus 2)', …);   // a figure moved 40 m and turned π
test('the rig\'s slots: today\'s arms plus the idle layer at idlePhase(i), today\'s splay, the clock and the core', …);
test('the pool full and more: 92 shown are all drawn; 100 figures draw the first 92 shown and never throw (Review Focus 4)', …);
test('the Husks\' ledger: 4 draws and 2 casting, whatever the count; 7,688 triangles a Husk, 7,506 of them cast', () => {
  for (const n of [1, 6, 92]) {
    const f = Array.from({ length: n }, () => fig()), h = new HuskHerd(92, () => f); tell(h.root, HIGH); h.sync(f);
    expect(drawCost(h.root)).toEqual({ draws: 4, casting: 2, triangles: 7_688 * n });   // drawCost's triangles are the colour pass's
    expect(castTriangles(h.root)).toBe(7_506 * n);                                        // the casting meshes' own: stone and root
  }
  // and today's: n × buildHuskMesh()'s draws, casting and triangles, printed for the hand-off
});
test('one instance matrix for the four meshes; no frustum culling; the halo drawn last', …);
test('two herds share the session\'s vertices and have their own instance attributes (Review Focus 5)', …);
test('a herd disposed with its scene (disposeObjects), and a new one, draws as the first did (Review Focus 5)', …);
test('the shadow warm draw: stone and root drawn with husk:depth; core and halo only by the warm draw\'s forced cast', () => {
  // the stub renderer and flags of tests/render/gfx/shadowWarm.test.ts: new ShadowWarm().warm(renderer, scene, camera) with a herd of count 0.
  // ShadowWarm.warm sets castShadow on every new mesh, so all four are drawn; only the two casters carry customDepthMaterial.
});
test('a setting heard through the herd\'s root reaches the materials (huskHears); the canyon\'s Aware is a child', …);
test('sync and everything it calls make no array, object, closure or string', () => {
  // the source between the update path's markers, comments taken out, against nearDetail.test.ts's pattern:
  // no `new`, `=>`, `function (`, array or object literal, spread, template string, or .map/.filter/.slice/.push/.forEach/.concat/Object.*
});
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Write `herd.ts`.**
  - The root is `canyonAware(makeAware(root, huskHears(m)))`.
  - One scratch `Idle` is made at build.
  - The `updateMatrixWorld` override is made once at build, as an own property of the root. It calls `THREE.Group.prototype.updateMatrixWorld.call(root, force)` last. Its body lies between the update path's markers.
  - There are no `onBeforeShadow` or `onBeforeRender` hooks.
- [ ] **Step 4: Run the tests and the gate.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(husk): one herd draws every Husk, in 4 calls and 2 shadow calls`.

---

### Task 7: The exhibits and the first pictures — after Tasks 4 and 6, once stage 3 Task 11 merges · batch D

**Files:**
- Create:
  - `src/dev/huskExhibit.ts`: helpers. It is not in the exhibits' folder, so the page does not take it for an exhibit.
  - The exhibits `src/dev/mazeExhibits/husklineup.ts`, `huskcorridor.ts`, `huskclose.ts`, `huskdusk.ts`, `figurestoday.ts`, `figureshusk.ts`, `threetoday.ts` and `threehusk.ts`.
- Modify:
  - `src/dev/mazeExhibits/figures.ts`. It exports its builder; its own exhibit draws exactly as before.
  - Task 4's files, for the core's disc (C4): `src/dev/regions.ts` (`discStats`), `src/dev/exhibit.ts` (`LookRegion.disc?`), `src/dev/mazelook.ts` (reads it), `tests/dev/regions.test.ts`.
  - `corridor.ts` is not edited: an exhibit adds `fov` and `regions` by spreading `mazeView`'s result, `{ ...mazeView(...), fov: 50, regions }`.
- Test: `tests/dev/huskExhibits.test.ts`

**Interfaces:**
- Consumes: `HuskHerd`, `HerdFigure` (Task 6); `EXHIBIT_PULSE`, `EXHIBIT_CLOCK` (Task 3); `CORE_COLOR`, `CORE_AT`, `LIGHT_AT`, `BURY` (Task 2); `LookRegion` (Task 4); `mazeView`, `along`, `CORRIDOR_EYE`, `CORRIDOR_YAW`, `CORRIDOR_PITCH`, `LOOK_ZONE` (`./mazeExhibits/corridor`); `PEOPLE_AT`, `HUSK_AT`, `HIDE`, `PAGE`, `PERSON_H` (`./mazeExhibits/figures`); `buildHuskMesh`, `CORE_LIGHT`, `CORE_RANGE` (`render/husk`); `buildBurrows`, `buildHideSpots`, `buildPage` (`render/props`); `makeTextures`.
- Produces:
  ```ts
  // huskExhibit.ts
  export type V3 = readonly [number, number, number];
  /** Where a Husk stands: the mockup's [x, z, extra yaw], and how far out of the ground (1 standing). */
  export interface Stand { x: number; z: number; extra?: number; rise?: number }
  /** The mockup's turn to face the eye: atan2(−(eye.x − x), −(eye.z − z)) + extra. */
  export function facing(eye: V3, x: number, z: number, extra?: number): number;
  /**
   * A herd of the stands, held still (core EXHIBIT_PULSE × rise, clock EXHIBIT_CLOCK, arms 0), with the light HuskPool would give each.
   * Its figures array is built once and passed as `() => figs`, so the render-time sync (H15) re-reads the same still figures.
   */
  export function standHusks(root: THREE.Object3D, eye: V3, at: readonly Stand[]): HuskHerd;
  /** Today's figures at the same stands, with the same lights. */
  export function standToday(root: THREE.Object3D, eye: V3, at: readonly Stand[]): THREE.Object3D[];
  /** A person as src/dev/exhibits/bodies.ts makes one (the kit fetched, the first of the cast, the game's proportions, idle), facing the eye. */
  export function standPerson(root: THREE.Object3D, eye: V3, x: number, z: number, extra?: number): Promise<void>;
  /** One Husk's regions, each name + suffix: husk, core (a disc), chest, wall, floor, foot, wallfoot. */
  export function huskRegions(eye: V3, at: Stand, suffix?: string): LookRegion[];
  /** The figures exhibits' regions: huskRegions at HUSK_AT, then person and hide. */
  export function figureRegions(): LookRegion[];
  // exhibit.ts: LookRegion gains  readonly disc?: true;   (the page reads the ellipse inside the region's rect, not the whole rect)
  // regions.ts
  /** regionStats over the ellipse inscribed in r: a pixel counts when its centre is inside it. */
  export function discStats(rgba: ArrayLike<number>, w: number, h: number, r: Rect): RegionReading;
  // figures.ts
  /** The figures corridor with its people, hide spot and page; `placeHusk` stands its Husk at HUSK_AT. */
  export function buildFigures(placeHusk: (root: THREE.Group, at: Stand) => void): THREE.Group;
  ```
- **The pool's light for a stand** is `PointLight(CORE_COLOR, CORE_LIGHT × EXHIBIT_PULSE × rise, CORE_RANGE, 2)` at `LIGHT_AT`, turned with the figure and sunk with it.
- **The views.** Each mockup view is `mazeView(name, eye, yaw, pitch, 12, build)` in the corridor `mazeView` builds by default (`LOOK_ZONE`). The Husk mockup (option C)'s views stand in the same corridor as the maze mockup's:

  | Exhibit | Eye | yaw, pitch | fov | Who stands where |
  |---|---|---|---|---|
  | `husklineup` | [0, 1.45, −0.9] | 0, 0.06 | 50 | person [−0.62, −6.1, 0]; Husk [0.62, −6.2, −0.12] |
  | `huskcorridor` | [0.35, 1.7, 3.2] | 0.02, 0.05 | game's | Husk [0.15, −8.8, 0] |
  | `huskclose` | [0.25, 1.7, −2.7] | 0, 0.02 | game's | Husk [0.05, −5.7, 0.7] |
  | `huskdusk` | [0.3, 1.7, 0.6] | 0, −0.02 | game's | Husk at the burrow cell's centre (0, −4), extra 0.15, rise 0.5, on today's mark `buildBurrows([cellIdx(MID, MID − 1)], makeTextures())` (H10) |
  | `figurestoday` | `figures`' | `figures`' | game's | `buildFigures` with `standToday` at `HUSK_AT`; `regions: figureRegions()` |
  | `figureshusk` | `figures`' | `figures`' | game's | `buildFigures` with `standHusks` at `HUSK_AT`; `regions: figureRegions()` |
  | `threetoday` | `figures`' | `figures`' | game's | three Husks with `standToday`, at `{down: 10, x: −0.6}`, `{down: 15, x: 0.5}` and `{down: 20, x: −0.3}` (z = `CORRIDOR_EYE[2] − down`), facing the eye, each with its pool light; no people; `regions`: `huskRegions` of the 10 m and 20 m Husks, suffixed `10` and `20` |
  | `threehusk` | `figures`' | `figures`' | game's | the same with `standHusks`: the mockup's leftover, the core lights' green wash on the walls when several Husks stand together |

- **The regions,** world boxes 0.02 m deep, from the Husk's stand, `PEOPLE_AT[0]`, `HIDE` and the corridor's walls (x ±1.7 their faces). The Husk faces the eye:

  | Region | x | y | z |
  |---|---|---|---|
  | `husk` (stage 1b's torso crop: the core, the chest's cracks and the halo) | ±0.14 | 1.15–2.05 | — |
  | `core` (`disc: true`: C4's disc) | CORE_AT turned toward the eye, ±CORE_R | ±CORE_R | ±CORE_R |
  | `chest` (the stone beside the core's hollow, where the summed glow peaks) | 0.09–0.2 to the figure's left of CORE_AT | ±0.05 about CORE_AT | CORE_AT's |
  | `wall` (the face beside the Husk) | — | 1.0–2.0 | ±0.3 |
  | `floor` (the path ahead of it) | ±0.3 | 0–0.01 | 1.5–2.1 m toward the eye |
  | `person` (the 8 m person's torso) | ±0.15 | 0.9–1.5 | — |
  | `hide` (the hide spot's face) | — | 0.3–1.6 | ±0.6 |
  | `foot` | ±0.15 | 0–0.3 | — |
  | `wallfoot` | the wall beside the Husk | 0–0.3 | — |

- [ ] **Step 1: Write the failing tests**

```ts
test('each exhibit is named for its file, and stands where the Husk mockup (option C)\'s view does', () => {
  // husklineup: eye [0, 1.45, -0.9], fov 50, target along(eye, 0, 0.06, 12); huskcorridor, huskclose, huskdusk as the table
});
test('huskdusk\'s Husk is half out of its burrow: sunk 1.35 m at the burrow cell\'s centre, its light sunk with it', …);
test('figures draws exactly as before the refactor: the same meshes, names, positions and materials', …);
test('figurestoday and figureshusk differ only in the Husk: the same people, hide spot, page, lights and regions', …);
test('threetoday and threehusk stand three Husks with three lights, and differ only in the Husks', …);
test('every region of the figures and three exhibits is in the frame from their eye at 1512 × 945 (rectOf is not null)', …);
test('standHusks holds each figure still: core EXHIBIT_PULSE × rise, clock EXHIBIT_CLOCK; one light each, as the pool\'s', …);
test('standHusks\' source is made once: two scene.updateMatrixWorld() calls leave the same slots', …);
// regions.test.ts
test('discStats reads a known disc: a white disc on black, read through its bounding rect, is all white; the corners are left out', …);
test('a region with disc is read by discStats, one without by regionStats, as before', …);
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Write `huskExhibit.ts` and the eight exhibits; refactor `figures.ts`; add `discStats` and `LookRegion.disc`.**
  - The lineup's person joins when the kit is in, and the exhibit's `settled()` resolves then.
  - The exhibits wait for the Husk sets as the page waits for every set (`?wait=`).
- [ ] **Step 4: Run the tests and the gate.** Expected: PASS.
- [ ] **Step 5: Shoot** all eight exhibits at afternoon, dusk, night and nightlit, on High and Low, into `shots/s5-7-exhibits/`.
- [ ] **Step 6: Check the regions in the browser** (Task 4's check):
  - each SHOT line of `figurestoday` and `figureshusk` carries the nine regions, and `threetoday` and `threehusk` their fourteen;
  - each has `px` ≥ 16. The 20 m `core20` disc is about 5 px across, some 20 px at fov 70: if it reads under 16, report it and do not move the Husk;
  - `core`'s rect sits inside `husk`'s on screen, and `chest`'s beside it.
- [ ] **Step 7: Compare with the mockup.** Open `husklineup-night`, `huskcorridor-night`, `huskcorridor-nightlit`, `huskclose-nightlit` and `huskdusk-dusk` beside the mockup's `husks-lineup-all.jpg`, `husks-C-corridor-dark.jpg`, `husks-C-corridor-lantern.jpg`, `husks-C-close.jpg` and `husks-C-dusk.jpg`. Say what differs, most visible first. The night is the game's (the mockup's exposure 1.9 is not), so the report names the differences and tunes nothing. That is Task 8.
- [ ] **Step 8: Commit** `feat(look): the Husk in look C on the maze look page, at the Husk mockup (option C)'s views`.

---

### Task 8: The night, tuned on the look page — after Task 7, once stage 1b Task 8 merges · batch E

**Files:**
- Modify:
  - `src/render/husk/pure/glow.ts`: values only.
  - `src/render/husk/materials.ts`: the halo's tail.
  - `HUSK_LOOK.stone.tint`, only if lever 2 is taken.
- Test: extend `tests/render/husk/glow.test.ts` and `tests/render/husk/materials.test.ts`.
- `src/render/storyProps.ts`: never committed. A patch is offered only in step 6's case.

- [ ] **Step 1: Write the failing tests** against the live night. In each:
  - `n = skyAt(LOOK_TIMES.night)`, `d = fogDensity(n.fogFar)`, `fog` is `n.fogColor` in linear light, `e = n.exposure`, and `G` is the core's linear colour;
  - each route has its halo: `haloAt('direct') = HALO.i × HALO.noGlow` (Low, Glow off) and `haloAt('composed') = HALO.i` (High, Glow on);
  - the routes are `ROUTES = ['composed', 'direct']`;
  - the green rule is C4's: the core disc's average (`coreDisc`), not its centre pixel.

```ts
test('the green rule (C4): the core disc\'s average at 10 m and 20 m, at its pulse\'s peak and mean, on both routes: G ≥ 1.10 R and G ≥ 1.20 B', () => {
  for (const route of ROUTES) for (const m of [10, 20]) for (const p of [1, EXHIBIT_PULSE]) {
    const c = coreDisc(route, CORE_I * p, haloAt(route) * p, m, fogLeft(m, d, FOG_TAIL), G, fog, e, [0, 0, 0]);
    expect(c[1], `${route} ${m} m`).toBeGreaterThanOrEqual(1.1 * c[0]); expect(c[1]).toBeGreaterThanOrEqual(1.2 * c[2]);
  }
});
test('closer than 10 m the disc stays green-dominant on both routes: G > R and G > B at 2, 3 and 5 m (C4); the centre pixel is printed beside it, not bound', …);
test('the rule\'s reach, for the report: per route, the last whole metre out to 32 m at which the disc still passes (H16)', …);   // prints; about 25 to 27 m in the scan's model
test('the core is seen to about 32 m and gone by 35 m: at 32 m its centre\'s luma over the fog\'s ≥ 0.05; at FOG_TAIL.to / density, within 1/255', …);
test('the story\'s core passes the same disc rule (C4, H13): a plain emissive sphere, its disc uniform (coreOnScreen), at 10 m and 20 m on both routes', …);   // a second subject, pinned for good (desktop-3a): its colour and emissive are read from storyProps.ts's own core material (imported, never edited), not written as 0xbfff9a and 1.3, and the night is the live one, so a later change to the night's exposure, fog or grade, or to the story core, fails here. Today's margin is thin (G/R ≈ 1.106 at 10 m). If the night's grade is not in the model, say so in the report and add it. A failure is never answered by widening the test: it is H13's patch, offered to desktop-3a.
test('the halo fades as the core does: its attenuation is fogLeft with FOG_TAIL\'s two numbers', …);   // the halo's shader text
test('the summed glow still holds at the tuned values: glowPeak(CRACK) ≤ 1 (H4)', …);
```

- [ ] **Step 2: Run them.** Note which fail at `CORE_I` 1.1.
- [ ] **Step 3: Set `CORE_I` (H5, C4).**
  - Start at the emissive stage 1b Task 8 left on today's core: 3 on `lane/gfx-t8`. Read it from `husk.ts` at that merge.
  - Lower it in steps of 0.05 until the green rule passes on both routes. The model puts that near 1.85. Never raise it above that emissive.
  - Then the 32 m test. **If the two cannot pass at one `CORE_I`, stop and report the table:** two story rules meet head on.
  - Readability is judged in step 5. It ranks above the disc rule (C4), so a `CORE_I` that passes here can still stop the task there.
- [ ] **Step 4: Give the halo the tail.** `vAtt` becomes `fogLeft`'s GLSL twin, with `FOG_TAIL` written in as constants. That is no new uniform.
- [ ] **Step 5: The regions table.**
  - Shoot `figurestoday`, `figureshusk`, `threetoday` and `threehusk` at night, nightlit and dusk, on High (the composed route) and Low (the direct route), into `shots/s5-8-night/`.
  - The green rule is judged with three Husks in one view as well as one. That way the core lights' green wash on the walls counts, the mockup's leftover (C4; `CORE_LIGHT` is today's 2.4 here, Task 9 may raise it).
  - The bounds, from the SHOT lines' regions:
    - (a) The green rule (C4) on the `core` disc's rgb: G ≥ 1.10 R and ≥ 1.20 B, at night and nightlit, on High (bloom on) and Low. It is judged on `figureshusk`'s 12 m Husk and on `threehusk`'s `core10` and `core20`.
    - (b) Readability, first in C4's order: `|husk − wall|` ≥ 0.85 × today's, at night and nightlit, on High and Low. It is judged in `figureshusk` against `figurestoday`, and in `threehusk` against `threetoday` at 10 m and 20 m. The `husk` region holds the core, the chest's cracks and the halo: the whole figure's tell.
    - (c) `person`, `floor` and `hide` within 3 % of `figurestoday`'s: the new Husk changes nothing that is not its own.
    - (d) At dusk, `|foot − wallfoot|` in `figureshusk` ≤ `figurestoday`'s: the feet stand in the mist (H7, M5).
    - (e) The summed glow, rendered (H4): `chest`'s mean luma ≤ the `core` disc's, in every shot of (a). This replaces a "never brighter" sum that only restated Task 3's test.
  - Report each bound with both numbers, and the `core` centre pixel's G/R beside the disc's (C4's third priority, reported).
  - **If (b) is missed,** take these levers in order, re-shooting after each:
    1. `CRACK.floor` up, only while `glowPeak(CRACK)` stays ≤ 1. At today's `near` and `wrap` that is about 0.02.
    2. `HUSK_LOOK.stone.tint` up to 15 % lighter.
    3. `HALO.i` up to 0.24. This is for (b) only: it cannot help (a), since the hole keeps it off the disc.
  - **If (a) is missed,** lower `CORE_I`, then run the 32 m test again. Do this only while (b) still holds.
  - **If (a) and (b) cannot both hold, stop with the crops and the numbers.** (b) is never traded away (C4). Also stop if the levers do not reach.
- [ ] **Step 6: The story's core.** If the story-core test fails the disc rule:
  - write the patch that sets the story prop's `coreMaterial` `emissiveIntensity` to the value that passes, with the test's numbers;
  - hand it to the controller for `desktop-3a`;
  - do not commit it (H13).
- [ ] **Step 7: Pictures for the user.** Shoot `husklineup-night`, `huskcorridor-night`, `huskcorridor-nightlit`, `huskclose-nightlit` and `huskdusk-dusk` on High and Low, into `shots/s5-8-user/`. Put each beside the Husk mockup (option C)'s picture of the same view. The controller sends them.
- [ ] **Step 8: Run the gate and commit** `feat(husk): the core, its cracks and its halo tuned for the game's night`, with the table in the message.

---

### Task 9: The swap in `husk.ts` — after Task 8; with the story session's OK · batch F

**Files:**
- Modify, as the offered hunk:
  - `src/render/husk.ts`
  - `tests/render/husk.test.ts`
- Modify, the graphics session's own files, each its own commit:
  - Before the swap, because after it today's figure draws nothing:
    - `src/dev/mazeExhibits/figures.ts`: it stands its Husk as a herd of one (`standHusks` at `HUSK_AT`).
    - Retire `src/dev/mazeExhibits/figurestoday.ts` and `threetoday.ts` (`git rm`). With them go `standToday` from `src/dev/huskExhibit.ts` and their tests in `tests/dev/huskExhibits.test.ts`. Task 8's report keeps their numbers and pictures.
    - `tests/render/husk/shape.test.ts`: its text check accepts husk.ts's literal, its import from `./husk/pure/frame`, or neither (after step 11). That keeps the gate green on both sides of the swap commit.
  - `src/render/gfx/paint/sets.ts` and `tests/render/gfx/paintSets.test.ts` (the test that pins `DRAWN_SETS`): `DRAWN_SETS` takes `huskstone` and `huskroot`.
  - `src/dev/shots.ts` and `tests/dev/shots.test.ts`: three far views.
  - `src/render/husk/pure/glow.ts` and `src/render/husk/materials.ts`: values only, for step 9's lever 2.
  - `tests/render/gfx/shadowWarm.test.ts`: only if its floor of more than 20 meshes falls, now that 16 Husk meshes are 4.
- No edit: `nightFlow.ts`, `Game.ts`, `bench.ts`, `probe.ts`, `startup.ts`, `main.ts`.

**Interfaces:**
- Consumes: `HuskHerd`, `HerdFigure` (Task 6); `CORE_COLOR`, `LIGHT_AT`, `BURY` (Task 2); `standHusks` (Task 7).
- Produces:
  - **`HuskMesh implements HerdFigure`**, by getters:
    - `shown` is `visible && body.visible`;
    - `x` and `z` are `position.x` and `position.z`;
    - `yaw` is `rotation.y`, and `bodyY` is `body.position.y`;
    - `armL` and `armR` are the arm pivots' `rotation.x`;
    - `core` is `lightLevel / CORE_LIGHT`;
    - `clock` is the pulse's clock (`glowPhase`).
  - **Its body's children** become plain `Object3D`s in today's order: torso, core, the left arm pivot and the right one. So `body.children[2].rotation.x` is still the left arm's swing.
  - **`HuskPool`** builds `new HuskHerd(size, () => this.all)` (the closure made once, in the constructor) and adds its root to `parent` beside the figures and lights. So the herd syncs itself in every `scene.updateMatrixWorld()`, before projection (H15).
  - **The lights ride the same sync** (the story session's ruling on the light lag):
    - `HuskPool` sets `herd.onSync` once, to `placeLights`: today's `updateLights` body, moved, run on the player it last heard.
    - So a figure hidden after the step has its light off, or moved to another figure, on that same render.
    - A light placed there refreshes its own `matrixWorld` (`l.updateMatrixWorld()`), as the scene's walk may already have passed it.
    - `updateLights(player)` keeps its signature: it records the player's x and z (into a field made once) and runs the same sync.
  - `release` and `revealAll` also call `herd.sync(this.all)`, for `compileAll` and the tests.
  - Every export of `husk.ts` keeps its name and signature. `buildHuskMesh` alone changes behaviour: a standalone one draws nothing (C1).

- [ ] **Step 1: The far views.**
  - Write the test first: `husk-night-30`, `husk-night-34` and `husk-night-36` are among the views, each `huskAt(NIGHT, m, false)` with stage 1b's crops. The test asserts membership and the `huskAt` arguments, and the order only if `scripts/shots.mjs` depends on it.
  - Add them to `shots.ts`, run the gate, and commit `feat(shots): a Husk at 30, 34 and 36 m at night`.
- [ ] **Step 2: Record today's numbers** at the head before any `husk.ts` edit, on High and Low, into `shots/s5-9-before/`:
  - `husk-night-10`, `husk-night-20`, their `-lantern` twins, and the three far views (crops and period means);
  - `corridor-night`, `corridor-night-lantern` and `hide-night`;
  - the story's framing: `husk-burns`, `ember-burrow` and `people-scream`;
  - `scripts/bench.sh high medium low`, noting `calls` and triangles at `maze-nightfall`.
- [ ] **Step 3: The look page leaves today's figure**, before the swap, since after it a standalone `buildHuskMesh` draws nothing (C1). Each item is its own commit, and the gate holds after each:
  - `figures.ts` stands its Husk as a herd of one (`standHusks` at `HUSK_AT`). `huskExhibits.test.ts`'s "figures draws exactly as before" becomes "figures draws its people, hide spot and page as before, and one Husk through the herd". Commit `refactor(look): the figures exhibit's Husk is a herd of one`.
  - `figurestoday` and `threetoday` are retired (`git rm`), `standToday` goes from `huskExhibit.ts`, and their tests go from `huskExhibits.test.ts`. Commit `refactor(look): today's Husk leaves the look page (its numbers are in Task 8's report)`.
  - `shape.test.ts`'s text check accepts, for each name, the literal, the import from `./husk/pure/frame`, or neither. Neither is the case after step 11: a name husk.ts no longer has cannot drift. Commit `test(husk): the frame check reads husk.ts before and after the swap`.
- [ ] **Step 4: Change the tests first** in `tests/render/husk.test.ts`. Keep every test of rise, sink, follow, lag, the lights, `nearestLit` and the arm swing. Replace the ones that pin the old meshes:

```ts
test('the figure is 2.6 m tall and under 1.2 m wide', () => {   // now read from the herd's shape
  const b = box(huskShape().stone, huskShape().root); expect(b.max.y).toBeCloseTo(2.6, 1); expect(b.max.x - b.min.x).toBeLessThan(1.2);
});
test('a figure owns no light and no mesh: the pool\'s herd draws it', () => {
  const g = buildHuskMesh(); expect(g.getObjectsByProperty('isMesh', true)).toEqual([]); expect(g.getObjectsByProperty('isLight', true)).toEqual([]);
});
test('the pool\'s herd draws exactly the shown figures after updateLights (Review Focus 1)', () => {
  const parent = new THREE.Group(), pool = new HuskPool(parent, 5), [a, b] = [pool.acquire()!, pool.acquire()!];
  a.emerge(husk()); b.emerge(husk()); b.body.visible = false;          // b frozen
  pool.updateLights({ x: 0, z: 0 }); expect(herdOf(parent).count).toBe(1);
  pool.release(a); expect(herdOf(parent).count).toBe(0);               // at once, not at the next updateLights
});
test('zero-frame lag: hideHusk after updateLights is out of the herd and out of its light on that render (H15)', () => {
  const scene = new THREE.Scene(), pool = new HuskPool(scene, 5), [a, b] = [pool.acquire()!, pool.acquire()!];
  a.emerge(husk()); b.emerge(husk()); pool.updateLights({ x: 0, z: 0 });
  const h = herdOf(scene), v = versions(h); a.body.visible = false;   // story.ts's hideHusk, after the step
  scene.updateMatrixWorld();                                           // what render() does before projectObject uploads
  expect(h.count).toBe(1); expect(slot(h, 0)).toEqual(slotOf(b, 1));  // b's matrix and attributes in slot 0: no stale slot
  for (const k of Object.keys(v)) expect(versions(h)[k], k).toBeGreaterThan(v[k]);
  expect(lightOn(pool, a)).toBe(false);                                // a's light is off, or on b
  for (const l of lightsOf(pool)) expectClose(new THREE.Vector3().setFromMatrixPosition(l.matrixWorld).toArray(), l.position.toArray(), 1e-9);
});
test('the sync is idempotent: two scene.updateMatrixWorld() calls in one frame give the same arrays, the same count and the same lights', …);   // the shots tool and compile call it too
test('revealAll(true) puts every figure in the herd for the compile; revealAll(false) the shown ones again (Review Focus 4)', …);
test('the herd\'s core stands where the pool\'s light expects: lightPosition minus the core\'s instance is LIGHT_AT − CORE_AT, turned with the figure', …);
test('two pools share the session\'s shape and materials, each with its own herd', …);
test('a figure is a HerdFigure: shown, x, z, yaw, bodyY, arms, core and clock read its state', …);
```

- [ ] **Step 5: Run them.** Expected: FAIL. The figure still builds its meshes and the pool has no herd.
- [ ] **Step 6: Edit `husk.ts`**, as little as passes:
  - `CORE_COLOR`, `LIGHT_AT` and `BURY` come from `./husk/pure/frame` (`LIGHT_AT` as `new THREE.Vector3(...LIGHT_AT)`).
  - The constructor makes `Object3D` pivots in place of the four meshes; the arms keep their positions.
  - Add the `HerdFigure` getters.
  - `HuskPool` builds and syncs the herd, and places its lights in the herd's sync, as above.
  - Leave `strand`, `knot`, `bodyGeometry`, `armGeometry`, `sharedParts` and the old colours in the file in this commit.
- [ ] **Step 7: `DRAWN_SETS`.**
  - Test first, in `tests/render/gfx/paintSets.test.ts`: page start paints `huskstone` and `huskroot`. Its `DRAWN_SETS` pins (`toEqual(Object.keys(PEOPLE_SETS))` and the `@512` / `@256` keys) gain the two.
  - Add them, and commit `feat(gfx): the Husk's sets are painted at page start` (`sets.ts` and `paintSets.test.ts`).
- [ ] **Step 8: Run the tests and the gate.** Expected: PASS, `tests/game/**` and `tests/render/gfx/shadowWarm.test.ts` included. If the shadow warm's floor of more than 20 meshes falls, it follows the new count in its own commit, which names the count.
- [ ] **Step 9: After.**
  - Take the same shots and bench as step 2, into `shots/s5-9-after/`, and write the night-readability table, before against after, on Low and High. These must hold:
    - every bound in Global Constraints, readability first (C4's order);
    - the green rule (C4) on the core's disc at `husk-night-10` and `husk-night-20`: G ≥ 1.10 R and ≥ 1.20 B. The disc reading is the one 1b Task 8 reports, with `coreMid` beside it, reported, not bound;
    - at 30 m the core crop over the wall's ≥ 0.03;
    - 34 m and 36 m within 1/255 of each other: faded, with no pop;
    - `maze-nightfall` on High at least 30 calls fewer than before, and under 250.
  - **If a bound is missed,** take these levers in order. Stop and report if they do not reach, or if the green rule and readability cannot both hold (C4: readability is never traded):
    1. `CORE_LIGHT` from 2.4 up to 3.0, for the 10 m wall crop. It rides in the hunk. Re-shoot `threehusk` at night on the look page at the new value, and bounds (a) and (b) of Task 8 must still hold there with three Husks' lights.
    2. Task 8's levers for (b), with the same caps: lever 1 while `glowPeak(CRACK)` ≤ 1, and lever 3 for (b) only.
- [ ] **Step 10: Send the hunk to the story session before committing.**
  - Send `git diff -- src/render/husk.ts tests/render/husk.test.ts` to the controller for `desktop-3a`, with:
    - the table;
    - the before and after pictures of `husk-burns`, `ember-burrow` and `people-scream`, whose framing is theirs;
    - the far views;
    - the lights' move into the herd's sync, with its test.
  - Commit only on their OK: `feat(husk): every Husk is drawn in look C, by one herd [husk.ts]`. That commit holds `husk.ts` and its test, nothing else.
- [ ] **Step 11: A second commit** removes from `husk.ts` what nothing calls now:
  - `strand`, `knot`, `bodyGeometry`, `armGeometry`, `sharedParts`, `Shared`, `STONE`, `STONE_DARK`, `ROOT`, `ROOT_DARK`, `CORE_AT`, `SHOULDER_*` if unused, and the `./props` import.
  - Send its diff to `desktop-3a` first, and commit `refactor(husk): today's figure builders go [husk.ts]`.

---

### Task 10: Measure, rule on the probe, hand off — after Task 9 · batch G

**Files:**
- Modify: values only, each with its test (`src/render/husk/pure/glow.ts`, `materials.ts`); `docs/superpowers/plans/2026-11-27-graphics-device-checklist.md`.
- Create: `docs/superpowers/plans/2026-11-28-graphics-stage5-handoff.md`

- [ ] **Step 1: Measure.** Run `scripts/bench.sh high medium low`, then again with `VSYNC=1`. Record against Task 9 step 2:
  - the average and the 95th-percentile frame;
  - the worst frame after the start settles. **None over 50 ms,** from the `VSYNC=1` run, including the night's first Husk rising in view and a debug jump among Husks;
  - `calls` and triangles on High at `maze-nightfall`;
  - the herd's share of that frame's calls and triangles (`drawCost` of the herd against the frame's);
  - the heap over 60 s of a chase: no saw-tooth.
- [ ] **Step 2: Rule on the probe (H9).**
  - If `maze-nightfall` is slower after than before by more than 1 ms a frame on any preset, or the herd's triangles are over 10 % of the frame's on High, carry "the probe draws the herd" to Part B with the numbers.
  - Otherwise H9 stands, and the hand-off says so with the numbers.
- [ ] **Step 3: Time the start.**
  - Time `huskShape()` and the worker's first paint of `huskstone` and `huskroot` on a first start.
  - If `huskShape()` takes over 50 ms on the dev machine, write the `main.ts` hunk that builds it in `warmWhenIdle` at the title, and offer it to `desktop-3a`. `main.ts` is a hot file.
- [ ] **Step 4: Low on the floor.**
  - With `?preset=low`, the pictures must show 256 px stone, flat-normal relief, lit cracks with no wrap, and the halo standing in for bloom. On that direct route the core's disc must stay green, with the halo's hole round it (H6).
  - The bench's Low rows must be no slower than before by more than 1 ms a frame. If they are, the root stops casting on every preset: −1 shadow call and −3,338 shadow triangles a Husk, with no change made by a setting. That is a ruling with its cost, and the hand-off says so.
  - With Chrome's software renderer, the game still starts and draws Husks.
  - With the dev drill that loses and restores the graphics context, the Husks are drawn after the restore, in their sets (Review Focus 5).
- [ ] **Step 5: Write the device rows** for the Windows laptop and the iPhone or iPad:
  - on Low a Husk rises, chases and sinks with no hitch;
  - the core's disc is green (C4);
  - at night with no lantern the core reads at 30 m in a straight corridor, and with the lantern lit the cracks and roots read at 3 m;
  - the first night's first Husk causes no freeze on the laptop's Direct3D (time it).
- [ ] **Step 6: Run the leak scan.** The controller's leak scan over this stage's commits prints nothing. That is `git log -p --format='COMMIT %h %s%n%b' <stage 5 base>..HEAD`, grepped for home paths, home-relative paths, the system's temp folder, the username and scratch-folder paths.
- [ ] **Step 7: Write the hand-off** in the stage 4 hand-off's format:
  - What landed.
  - Rulings H1–H16, the story session's C4 ruling as applied, and every lever taken, each with its cost if wrong.
  - Measured: the ledger of Global Constraints against what was measured, today's Husk against the herd, and texture memory.
  - The night-readability tables of Tasks 8 and 9.
  - Carried: Part B, the probe if step 2 carries it, the story core patch if step 6 of Task 8 wrote one, H16's measured reach for the story session, device results still owed.
  - For the how-to, one line each with the line of code:
    - a thing in the maze that should stand in the mist takes the Husk's mist block;
    - instanced figures that move are synced from their logic objects, never drawn by them;
    - glow is a share of the core's, and so is its sum;
    - a sync that must show on this frame's render runs in `updateMatrixWorld`, before projection uploads.
  - The device check.
- [ ] **Step 8: Commit** `docs: stage 5 Part A hand-off and device rows`.

---

### Task 11 (Part B): The final night readability and performance pass — outline only

**Entry conditions,** all on `gfx/real-world`:
- stage 2 Task 13 (the base in the game);
- stage 3 Task 14 (the maze in the game);
- stage 3 Task 15 or its recorded decline;
- this plan's Task 9.
- Stage 4's people are in the game, or their hand-off says which parts are not.

The detailed plan is written then, from these and from Task 10's carried list.

**The pass, in outline:**
1. **Baseline.** Before any change, shoot every night and dusk view of every stage on Low, Medium, High and Ultra: the corridors, hide spots, pages, Husk views at 10, 20 and 30 m with the lantern off and on, people at the base at night, the scream, the burn and the burrow. Bench all presets.
2. **One readability table for the whole game.** Each of walls, paths, hide spots, pages, people and Husks against what stands behind it, lantern off and on, by crop and period mean, against the stage 0 baseline and R8-1's bounds. Pictures go to the user.
3. **Tune, one value a commit.** The levers come only from what each stage's hand-off lists. Readability first, then cost.
4. **The probe.** It gains the herd if Task 10 carried it, with `PROBE_LOOK` in `probe.ts` bumped in the same commit (so players on Auto see the graphics test once more), and Auto's choices are re-checked on the test devices.
5. **Devices.** The Windows laptop and the iPhone or iPad at every preset their Auto allows; the device checklist's rows are filled.
6. **The hand-off** for the whole graphics upgrade.

---

## Not in this plan

- The burn's flare, the burn scene's camera, and any change to when or where a Husk rises, moves, catches or sinks.
- `nightFlow.ts`, `Game.ts`, the story's scenes, the clock and collision.
- The burrow's debris (H10) and any new burrow geometry.
- A Husk look page of its own (H14), and a second Husk kind.
- The core's light count, range or decay. Only `CORE_LIGHT`'s value, within 2.4 to 3.0, in Task 9.
- The people (stage 4) and the maze's own light and mist (stage 3), except as Husks stand in them.
